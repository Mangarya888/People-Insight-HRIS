-- PeopleInsight HRIS 2.0 — Migration 0023 (G9.3F Company-Scoped Payroll Guards & Canonical Advisory Locks)
-- Strictly additive migration preserving 0001-0022.
-- Fixes:
--   1. DEF-G9.3-15 (P1): Enforce company_id scoping on all finalized payroll_periods checks across 6
--      operational RPCs so finalizing payroll in Company B never blocks Company A operations, and
--      explicitly stamp validated employee company_id on INSERTs.
--   2. DEF-G9.3-16 (P1): Standardize advisory lock keys across all 4 operational RPCs (+ salary component)
--      to the exact canonical format `payroll:<company_id>:<month_start>` matching generate_payroll()
--      and finalize_payroll(), preserving deterministic acyclic lock ordering (`att_leave:<emp>` ->
--      `payroll:<company_id>:<month_start>` ascending) to prevent deadlocks and races.

BEGIN;

-- ============================================================================
-- 1. admin_set_salary_component (DEF-G9.3-15 + canonical payroll lock)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_set_salary_component(
  p_employee_id uuid,
  p_effective_from date,
  p_base_salary bigint,
  p_fixed_allowance bigint,
  p_meal_rate bigint
)
RETURNS public.salary_components
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp_company_id uuid;
  v_row public.salary_components;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT e.company_id INTO v_emp_company_id
  FROM public.employees e
  WHERE e.id = p_employee_id;

  IF p_employee_id IS NULL OR v_emp_company_id IS NULL THEN
    IF NOT public.has_any_operational_permission('payroll.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengatur komponen gaji milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('payroll.manage', p_employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_effective_from IS NULL OR EXTRACT(DAY FROM p_effective_from) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif komponen gaji harus tanggal 1 awal bulan.';
  END IF;
  IF p_base_salary IS NULL OR p_base_salary < 0 OR p_base_salary > 1000000000
     OR p_fixed_allowance IS NULL OR p_fixed_allowance < 0 OR p_fixed_allowance > 1000000000
     OR p_meal_rate IS NULL OR p_meal_rate < 0 OR p_meal_rate > 1000000000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nominal komponen gaji harus integer 0 s.d. Rp1.000.000.000.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp_company_id::text || ':' || p_effective_from::text));

  IF EXISTS (
    SELECT 1 FROM public.payroll_periods pp
    WHERE pp.company_id = v_emp_company_id
      AND pp.status = 'finalized'
      AND pp.period_start >= p_effective_from
  ) THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  INSERT INTO public.salary_components (
    company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate
  )
  VALUES (
    v_emp_company_id, p_employee_id, p_effective_from, p_base_salary, p_fixed_allowance, p_meal_rate
  )
  ON CONFLICT (employee_id, effective_from) DO UPDATE
  SET
    base_salary = EXCLUDED.base_salary,
    fixed_allowance = EXCLUDED.fixed_allowance,
    meal_rate = EXCLUDED.meal_rate
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_salary_component(uuid, date, bigint, bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_salary_component(uuid, date, bigint, bigint, bigint) TO authenticated;

-- ============================================================================
-- 2. create_overtime_request (DEF-G9.3-15)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_overtime_request(
  p_work_date date,
  p_requested_start_at timestamp with time zone,
  p_requested_end_at timestamp with time zone,
  p_reason text
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_reason text := trim(COALESCE(p_reason, ''));
  v_est integer;
  v_stage text;
  v_period_finalized boolean := false;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_emp FROM public.employees WHERE profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_work_date IS NULL OR p_requested_start_at IS NULL OR p_requested_end_at IS NULL OR p_requested_end_at <= p_requested_start_at THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang waktu lembur tidak valid.';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan lembur harus 5-500 karakter.';
  END IF;

  v_est := FLOOR(EXTRACT(EPOCH FROM (p_requested_end_at - p_requested_start_at)) / 60.0)::integer;
  IF v_est < 15 OR v_est > 720 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Durasi pengajuan lembur harus antara 15 dan 720 menit.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  SELECT EXISTS(
    SELECT 1 FROM public.payroll_periods pp
    WHERE pp.company_id = v_emp.company_id
      AND pp.status = 'finalized'
      AND p_work_date BETWEEN pp.period_start AND pp.period_end
  ) INTO v_period_finalized;
  IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  v_stage := CASE WHEN v_emp.manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  INSERT INTO public.overtime_requests (
    company_id, employee_id, work_date, requested_start_at, requested_end_at, estimated_minutes,
    reason, status, assigned_manager_id, approval_stage
  )
  VALUES (
    v_emp.company_id, v_emp.id, p_work_date, p_requested_start_at, p_requested_end_at, v_est,
    v_reason, 'pending', v_emp.manager_id, v_stage
  )
  RETURNING * INTO v_row;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'submitted', NULL);

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'OVERTIME_OVERLAP: Waktu lembur bertumpang tindih dengan pengajuan lain.';
END;
$$;

REVOKE ALL ON FUNCTION public.create_overtime_request(date, timestamp with time zone, timestamp with time zone, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_overtime_request(date, timestamp with time zone, timestamp with time zone, text) TO authenticated;

-- ============================================================================
-- 3. review_overtime_request (DEF-G9.3-15 + DEF-G9.3-16)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.review_overtime_request(
  p_overtime_id uuid,
  p_decision text,
  p_note text DEFAULT NULL::text
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.overtime_requests;
  v_emp_company_id uuid;
  v_pol public.overtime_policies;
  v_calc record;
  v_month_start date;
  v_period_finalized boolean := false;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    IF NOT public.has_any_operational_permission('overtime.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_existing.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Self-approval dilarang.';
  END IF;

  IF NOT (
    public.has_employee_permission('overtime.approve', v_existing.employee_id)
    AND (
      public.has_employee_permission('attendance.manage', v_existing.employee_id)
      OR public.has_employee_permission('payroll.manage', v_existing.employee_id)
      OR public.has_employee_permission('payroll.approve', v_existing.employee_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  SELECT e.company_id INTO v_emp_company_id
  FROM public.employees e
  WHERE e.id = v_existing.employee_id;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));
  v_month_start := date_trunc('month', v_existing.work_date)::date;
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp_company_id::text || ':' || v_month_start::text));

  IF v_decision = 'approved' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.company_id = v_emp_company_id
        AND pp.status = 'finalized'
        AND v_existing.work_date BETWEEN pp.period_start AND pp.period_end
    ) INTO v_period_finalized;
    IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

    SELECT * INTO v_pol
    FROM public.overtime_policies
    WHERE company_id = v_emp_company_id
      AND is_active = true
    ORDER BY created_at DESC
    LIMIT 1;
    IF v_pol.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan lembur aktif belum tersedia.'; END IF;

    SELECT * INTO v_calc FROM public.compute_verified_overtime(v_existing, v_pol);
    IF v_calc.approved_minutes <= 0 THEN
      RAISE EXCEPTION 'OVERTIME_UNVERIFIED: Durasi lembur terverifikasi 0 menit (tidak memenuhi durasi minimum atau tidak ada jam lembur aktual).';
    END IF;

    UPDATE public.overtime_requests
    SET
      status = 'approved',
      approval_stage = 'completed',
      reviewed_by = v_uid,
      reviewed_at = now(),
      review_note = v_note,
      policy_id = v_pol.id,
      attendance_id = v_calc.attendance_id,
      is_holiday_rate = v_calc.is_holiday_rate,
      actual_verified_minutes = v_calc.raw_verified_minutes,
      approved_minutes = v_calc.approved_minutes,
      hourly_rate_snapshot = v_calc.hourly_rate_snapshot,
      calculated_amount = v_calc.calculated_amount
    WHERE id = p_overtime_id
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.overtime_requests
    SET
      status = 'rejected',
      approval_stage = 'completed',
      reviewed_by = v_uid,
      reviewed_at = now(),
      review_note = v_note
    WHERE id = p_overtime_id
    RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'hr', v_decision, v_note);

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.review_overtime_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_overtime_request(uuid, text, text) TO authenticated;

-- ============================================================================
-- 4. create_attendance_correction_request (DEF-G9.3-15)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_attendance_correction_request(
  p_work_date date,
  p_correction_type text,
  p_proposed_check_in_at timestamp with time zone,
  p_proposed_check_out_at timestamp with time zone,
  p_reason text,
  p_evidence_path text DEFAULT NULL::text
)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_wp public.workforce_policies;
  v_type text := lower(trim(COALESCE(p_correction_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_att public.attendances;
  v_sched public.employee_schedules;
  v_period_finalized boolean := false;
  v_stage text;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_emp FROM public.employees WHERE profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_wp
  FROM public.workforce_policies
  WHERE company_id = v_emp.company_id
    AND is_active = true
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_wp.id IS NOT NULL AND NOT v_wp.allow_self_correction THEN
    RAISE EXCEPTION 'FORBIDDEN: Pengajuan koreksi absensi mandiri sedang dinonaktifkan oleh HR.';
  END IF;

  IF v_type NOT IN ('missing_checkin', 'missing_checkout', 'incorrect_checkin', 'incorrect_checkout', 'both_times') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis koreksi absensi tidak valid.';
  END IF;
  IF p_work_date IS NULL OR p_work_date > v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal koreksi tidak boleh di masa depan.';
  END IF;
  IF v_wp.id IS NOT NULL AND (v_today - p_work_date) > v_wp.correction_window_days THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Batas pengajuan koreksi maksimal % hari ke belakang.', v_wp.correction_window_days;
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan koreksi wajib 5-500 karakter.';
  END IF;

  IF v_path IS NOT NULL THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN
      RAISE EXCEPTION 'FORBIDDEN: Path bukti bukan milik Anda.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'correction-evidence' AND o.name = v_path
    ) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID: File bukti koreksi tidak ditemukan.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  SELECT EXISTS(
    SELECT 1 FROM public.payroll_periods pp
    WHERE pp.company_id = v_emp.company_id
      AND pp.status = 'finalized'
      AND p_work_date BETWEEN pp.period_start AND pp.period_end
  ) INTO v_period_finalized;
  IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id AND lr.status = 'approved' AND p_work_date BETWEEN lr.start_date AND lr.end_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  SELECT * INTO v_sched FROM public.employee_schedules es
  WHERE es.employee_id = v_emp.id AND es.work_date = p_work_date LIMIT 1;

  IF v_sched.id IS NOT NULL THEN
    IF v_sched.is_day_off THEN RAISE EXCEPTION 'DAY_OFF_SCHEDULED'; END IF;
  ELSIF EXTRACT(ISODOW FROM p_work_date) NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'NOT_WORKDAY';
  END IF;

  SELECT * INTO v_att FROM public.attendances a
  WHERE a.employee_id = v_emp.id AND a.work_date = p_work_date LIMIT 1;

  IF v_type = 'missing_checkin' THEN
    IF v_att.id IS NOT NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Absensi tanggal ini sudah ada; gunakan jenis koreksi jam masuk/pulang.';
    END IF;
    IF p_proposed_check_in_at IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jam masuk usulan wajib diisi.';
    END IF;
  ELSIF v_type = 'missing_checkout' THEN
    IF v_att.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Data check-in belum ada; gunakan missing_checkin atau both_times.';
    END IF;
    IF v_att.check_out_at IS NOT NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Absen pulang sudah tercatat; gunakan koreksi jam pulang.';
    END IF;
    IF p_proposed_check_out_at IS NULL OR p_proposed_check_out_at < v_att.check_in_at THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jam pulang usulan tidak boleh lebih awal dari check-in.';
    END IF;
  ELSIF v_type = 'incorrect_checkin' THEN
    IF v_att.id IS NULL OR p_proposed_check_in_at IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Catatan absensi dan jam masuk usulan wajib tersedia.';
    END IF;
    IF v_att.check_out_at IS NOT NULL AND p_proposed_check_in_at > v_att.check_out_at THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jam masuk usulan melebihi jam pulang tercatat.';
    END IF;
  ELSIF v_type = 'incorrect_checkout' THEN
    IF v_att.id IS NULL OR p_proposed_check_out_at IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Catatan absensi dan jam pulang usulan wajib tersedia.';
    END IF;
    IF p_proposed_check_out_at < v_att.check_in_at THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jam pulang usulan tidak boleh lebih awal dari jam masuk.';
    END IF;
  ELSIF v_type = 'both_times' THEN
    IF p_proposed_check_in_at IS NULL OR p_proposed_check_out_at IS NULL OR p_proposed_check_out_at < p_proposed_check_in_at THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jam masuk dan jam pulang usulan tidak valid.';
    END IF;
  END IF;

  v_stage := CASE WHEN v_emp.manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  INSERT INTO public.attendance_correction_requests (
    company_id, employee_id, attendance_id, work_date, correction_type,
    proposed_check_in_at, proposed_check_out_at, original_check_in_at, original_check_out_at,
    reason, evidence_path, status, assigned_manager_id, approval_stage
  )
  VALUES (
    v_emp.company_id, v_emp.id, v_att.id, p_work_date, v_type,
    p_proposed_check_in_at, p_proposed_check_out_at, v_att.check_in_at, v_att.check_out_at,
    v_reason, v_path, 'pending', v_emp.manager_id, v_stage
  )
  RETURNING * INTO v_row;

  INSERT INTO public.attendance_correction_logs (
    correction_request_id, actor_profile_id, actor_role_label, action,
    before_check_in_at, before_check_out_at, note
  )
  VALUES (
    v_row.id, v_uid, 'employee', 'submitted',
    v_att.check_in_at, v_att.check_out_at, NULL
  );

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'CORRECTION_DUPLICATE: Masih terdapat pengajuan koreksi aktif untuk tanggal tersebut.';
END;
$$;

REVOKE ALL ON FUNCTION public.create_attendance_correction_request(date, text, timestamp with time zone, timestamp with time zone, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_attendance_correction_request(date, text, timestamp with time zone, timestamp with time zone, text, text) TO authenticated;

-- ============================================================================
-- 5. review_attendance_correction (DEF-G9.3-15 + DEF-G9.3-16)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.review_attendance_correction(
  p_correction_id uuid,
  p_decision text,
  p_note text DEFAULT NULL::text
)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.attendance_correction_requests;
  v_emp public.employees;
  v_office public.office_locations;
  v_sched public.employee_schedules;
  v_shift public.shifts;
  v_att public.attendances;
  v_period_finalized boolean := false;
  v_month_start date;
  v_new_in timestamptz;
  v_new_out timestamptz;
  v_sched_start time;
  v_sched_end time;
  v_sched_start_at timestamptz;
  v_sched_end_at timestamptz;
  v_grace integer;
  v_late_threshold timestamptz;
  v_late_secs double precision;
  v_late_mins integer := 0;
  v_raw_mins integer;
  v_break_ded integer := 0;
  v_worked_mins integer := NULL;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    IF NOT public.has_any_operational_permission('attendance.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_existing.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Self-approval dilarang.';
  END IF;
  IF NOT public.has_employee_permission('attendance.manage', v_existing.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan wajib diisi minimal 3 karakter.';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  IF v_existing.applied_at IS NOT NULL THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_existing.employee_id;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));
  v_month_start := date_trunc('month', v_existing.work_date)::date;
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp.company_id::text || ':' || v_month_start::text));

  IF v_decision = 'approved' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.company_id = v_emp.company_id
        AND pp.status = 'finalized'
        AND v_existing.work_date BETWEEN pp.period_start AND pp.period_end
    ) INTO v_period_finalized;
    IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.employee_id = v_existing.employee_id AND lr.status = 'approved'
        AND v_existing.work_date BETWEEN lr.start_date AND lr.end_date
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    SELECT * INTO v_office
    FROM public.office_locations
    WHERE company_id = v_emp.company_id
      AND is_active = true
    LIMIT 1;
    IF v_office.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor aktif belum ada.'; END IF;

    SELECT * INTO v_sched FROM public.employee_schedules es
    WHERE es.employee_id = v_existing.employee_id AND es.work_date = v_existing.work_date LIMIT 1;
    IF v_sched.id IS NOT NULL THEN
      IF v_sched.is_day_off THEN RAISE EXCEPTION 'DAY_OFF_SCHEDULED'; END IF;
      SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_sched.shift_id;
      v_sched_start := v_shift.start_time;
      v_sched_end := v_shift.end_time;
      v_sched_start_at := v_sched.scheduled_start_at;
      v_sched_end_at := v_sched.scheduled_end_at;
      v_grace := v_shift.grace_minutes;
      v_late_threshold := v_sched_start_at + make_interval(mins => (v_shift.flex_window_minutes + v_grace));
    ELSE
      IF EXTRACT(ISODOW FROM v_existing.work_date) NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'NOT_WORKDAY';
      END IF;
      v_sched_start := v_office.work_start;
      v_sched_end := v_office.work_end;
      SELECT w.start_at, w.end_at INTO v_sched_start_at, v_sched_end_at
      FROM public.compute_shift_window_wita(v_existing.work_date, v_office.work_start, v_office.work_end, v_office.work_end <= v_office.work_start) w;
      v_grace := v_office.late_grace_minutes;
      v_late_threshold := v_sched_start_at + make_interval(mins => v_grace);
    END IF;

    SELECT * INTO v_att FROM public.attendances a
    WHERE a.employee_id = v_existing.employee_id AND a.work_date = v_existing.work_date
    FOR UPDATE;

    v_new_in := COALESCE(v_existing.proposed_check_in_at, v_att.check_in_at);
    v_new_out := COALESCE(v_existing.proposed_check_out_at, v_att.check_out_at);

    IF v_new_in IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Waktu check-in hasil koreksi tidak tersedia.';
    END IF;
    IF v_new_out IS NOT NULL AND v_new_out < v_new_in THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jam pulang lebih awal dari jam masuk.';
    END IF;

    v_late_secs := EXTRACT(EPOCH FROM (v_new_in - v_late_threshold));
    IF v_late_secs > 0 THEN
      v_late_mins := CEIL(v_late_secs / 60.0)::integer;
    END IF;

    IF v_new_out IS NOT NULL THEN
      v_raw_mins := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_new_out - v_new_in)) / 60.0)::integer);
      IF v_shift.id IS NOT NULL AND NOT v_shift.break_is_paid AND v_raw_mins >= v_shift.break_minutes THEN
        v_break_ded := v_shift.break_minutes;
      END IF;
      v_worked_mins := GREATEST(0, v_raw_mins - v_break_ded);
    END IF;

    IF v_att.id IS NULL THEN
      INSERT INTO public.attendances (
        company_id, employee_id, work_date, office_id, department_id,
        check_in_at, check_out_at,
        scheduled_start, scheduled_end, grace_minutes, late_minutes,
        schedule_id, shift_id, scheduled_start_at, scheduled_end_at,
        worked_minutes, is_corrected, last_correction_id
      )
      VALUES (
        v_emp.company_id, v_existing.employee_id, v_existing.work_date, v_office.id, v_emp.department_id,
        v_new_in, v_new_out,
        v_sched_start, v_sched_end, v_grace, v_late_mins,
        v_sched.id, v_shift.id, v_sched_start_at, v_sched_end_at,
        v_worked_mins, true, v_existing.id
      )
      RETURNING * INTO v_att;
    ELSE
      UPDATE public.attendances
      SET
        check_in_at = v_new_in,
        check_out_at = v_new_out,
        late_minutes = v_late_mins,
        worked_minutes = v_worked_mins,
        is_corrected = true,
        last_correction_id = v_existing.id
      WHERE id = v_att.id;
    END IF;

    UPDATE public.attendance_correction_requests
    SET
      attendance_id = v_att.id,
      status = 'approved',
      approval_stage = 'completed',
      reviewed_by = v_uid,
      reviewed_at = now(),
      review_note = v_note,
      applied_at = now()
    WHERE id = p_correction_id
    RETURNING * INTO v_row;

    INSERT INTO public.attendance_correction_logs (
      correction_request_id, actor_profile_id, actor_role_label, action,
      before_check_in_at, before_check_out_at, after_check_in_at, after_check_out_at, note
    )
    VALUES (
      v_row.id, v_uid, 'hr', 'applied',
      v_existing.original_check_in_at, v_existing.original_check_out_at,
      v_new_in, v_new_out, v_note
    );
  ELSE
    UPDATE public.attendance_correction_requests
    SET
      status = CASE WHEN v_decision = 'rejected' THEN 'rejected' ELSE 'pending' END,
      approval_stage = CASE WHEN v_decision = 'returned' THEN 'returned' ELSE 'completed' END,
      reviewed_by = v_uid,
      reviewed_at = now(),
      review_note = v_note
    WHERE id = p_correction_id
    RETURNING * INTO v_row;

    INSERT INTO public.attendance_correction_logs (
      correction_request_id, actor_profile_id, actor_role_label, action, note
    )
    VALUES (v_row.id, v_uid, 'hr', v_decision, v_note);
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.review_attendance_correction(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_attendance_correction(uuid, text, text) TO authenticated;

-- ============================================================================
-- 6. review_leave_request (DEF-G9.3-15 + DEF-G9.3-16)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_note text DEFAULT NULL::text
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.leave_requests;
  v_emp_company_id uuid;
  v_lt public.leave_types;
  v_pol public.leave_policies;
  v_assign public.employee_leave_policies;
  v_row public.leave_requests;
  v_period_finalized boolean := false;
  v_month_start date;
  v_working_days integer := 0;
  v_debit_row public.leave_balance_ledger;
  v_idem text;
  v_hash text;
  v_d date;
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_lot record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    IF NOT public.has_any_operational_permission('leave.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_existing.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Self-approval dilarang.';
  END IF;
  IF NOT (
    public.has_employee_permission('leave.approve', v_existing.employee_id)
    AND public.has_employee_permission('leave.manage', v_existing.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  SELECT e.company_id INTO v_emp_company_id
  FROM public.employees e
  WHERE e.id = v_existing.employee_id;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  IF v_decision = 'approved' THEN
    FOR v_month_start IN
      SELECT DISTINCT date_trunc('month', d)::date AS m_start
      FROM generate_series(v_existing.start_date, v_existing.end_date, interval '1 day') AS d
      ORDER BY m_start ASC
    LOOP
      PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp_company_id::text || ':' || v_month_start::text));
    END LOOP;

    IF EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.employee_id = v_existing.employee_id
        AND lr.id <> v_existing.id
        AND lr.status = 'approved'
        AND lr.start_date <= v_existing.end_date
        AND lr.end_date >= v_existing.start_date
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.attendances a
      WHERE a.employee_id = v_existing.employee_id
        AND a.work_date IN (SELECT public.leave_working_dates(v_existing.start_date, v_existing.end_date))
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    IF to_regclass('public.payroll_periods') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE company_id = $1 AND status = ''finalized'' AND period_start <= $2 AND period_end >= $3)'
      INTO v_period_finalized
      USING v_emp_company_id, v_existing.end_date, v_existing.start_date;

      IF v_period_finalized THEN
        RAISE EXCEPTION 'PERIOD_FINALIZED';
      END IF;
    END IF;

    SELECT * INTO v_lt FROM public.leave_types WHERE id = v_existing.leave_type_id;
    v_working_days := public.count_leave_working_days(v_existing.start_date, v_existing.end_date);

    IF v_lt.deducts_balance THEN
      IF v_existing.policy_id IS NULL THEN
        RAISE EXCEPTION 'POLICY_SNAPSHOT_REQUIRED: Pengajuan legacy belum memiliki snapshot kebijakan cuti.';
      END IF;

      SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_existing.policy_id;
      IF v_pol.id IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Snapshot kebijakan cuti tidak ditemukan.';
      END IF;

      IF v_existing.start_date < v_pol.effective_from
         OR (v_pol.effective_to IS NOT NULL AND v_existing.end_date > v_pol.effective_to) THEN
        RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku kebijakan.';
      END IF;

      IF v_existing.employee_leave_policy_id IS NOT NULL THEN
        SELECT * INTO v_assign FROM public.employee_leave_policies WHERE id = v_existing.employee_leave_policy_id;
        IF v_assign.id IS NULL
           OR v_existing.start_date < v_assign.effective_from
           OR (v_assign.effective_to IS NOT NULL AND v_existing.end_date > v_assign.effective_to) THEN
          RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan kebijakan.';
        END IF;
      END IF;

      v_idem := 'deduct:' || v_existing.id::text;
      v_hash := md5(v_existing.id::text || '|' || v_existing.employee_id::text || '|' || v_lt.id::text || '|' || v_working_days::text);

      IF NOT EXISTS (SELECT 1 FROM public.leave_balance_ledger WHERE idempotency_key = v_idem) THEN
        INSERT INTO public.leave_balance_ledger (
          company_id, employee_id, leave_type_id, policy_id, leave_request_id, entry_type,
          delta_days, effective_date, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_emp_company_id, v_existing.employee_id, v_lt.id, v_pol.id, v_existing.id, 'approved_deduction',
          -v_working_days, v_existing.start_date, v_idem, v_hash,
          'Potongan cuti disetujui HR (' || v_working_days::text || ' hari kerja)', v_uid
        )
        RETURNING * INTO v_debit_row;

        FOR v_d IN
          SELECT d FROM public.leave_working_dates(v_existing.start_date, v_existing.end_date) AS d
        LOOP
          v_need := 1.00;
          FOR v_lot IN
            SELECT c.id, public.get_lot_remaining_days(c.id) AS rem
            FROM public.leave_balance_ledger c
            WHERE c.employee_id = v_existing.employee_id
              AND c.leave_type_id = v_lt.id
              AND c.delta_days > 0
              AND c.entry_type <> 'reversal'
              AND c.effective_date <= v_d
              AND (c.expires_at IS NULL OR c.expires_at >= v_d)
            ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
          LOOP
            EXIT WHEN v_need <= 0;
            IF v_lot.rem > 0 THEN
              v_take := LEAST(v_need, v_lot.rem);
              INSERT INTO public.leave_balance_allocations (
                employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
              )
              VALUES (
                v_existing.employee_id, v_lt.id, v_debit_row.id, v_lot.id, v_d, v_take
              );
              v_need := v_need - v_take;
            END IF;
          END LOOP;

          IF v_need > 0 THEN
            RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
          END IF;
        END LOOP;
      END IF;
    END IF;
  END IF;

  UPDATE public.leave_requests
  SET
    status = v_decision,
    approval_stage = 'completed',
    reviewed_by = v_uid,
    reviewed_at = now(),
    review_note = v_note,
    deducted_working_days = CASE WHEN v_decision = 'approved' AND v_lt.deducts_balance THEN v_working_days ELSE NULL END
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'hr', v_decision, v_note
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.review_leave_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_leave_request(uuid, text, text) TO authenticated;

-- ============================================================================
-- 7. internal_upsert_employee_schedule (DEF-G9.3-16 canonical payroll lock)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.internal_upsert_employee_schedule(
  p_actor_uid uuid,
  p_employee_id uuid,
  p_work_date date,
  p_shift_id uuid,
  p_template_id uuid,
  p_is_day_off boolean,
  p_source_type text,
  p_note text,
  p_allow_overwrite boolean
)
RETURNS public.employee_schedules
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_emp public.employees;
  v_shift public.shifts;
  v_existing public.employee_schedules;
  v_start_at timestamptz := NULL;
  v_end_at timestamptz := NULL;
  v_period_finalized boolean := false;
  v_row public.employee_schedules;
BEGIN
  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id;
  IF v_emp.id IS NULL OR v_emp.status <> 'active' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan atau tidak aktif.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || p_employee_id::text));
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp.company_id::text || ':' || date_trunc('month', p_work_date)::date::text));

  IF to_regclass('public.payroll_periods') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE company_id = $1 AND status = ''finalized'' AND period_start <= $2 AND period_end >= $2)'
    INTO v_period_finalized
    USING v_emp.company_id, p_work_date;
    IF v_period_finalized THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = p_employee_id AND a.work_date = p_work_date
  ) THEN
    RAISE EXCEPTION 'SCHEDULE_CONFLICT: Absensi sudah tercatat pada tanggal tersebut.';
  END IF;

  IF NOT p_is_day_off THEN
    SELECT * INTO v_shift
    FROM public.shifts
    WHERE id = p_shift_id
      AND company_id = v_emp.company_id
      AND is_active = true;
    IF v_shift.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Shift tidak ditemukan atau tidak aktif.';
    END IF;
    SELECT w.start_at, w.end_at INTO v_start_at, v_end_at
    FROM public.compute_shift_window_wita(
      p_work_date, v_shift.start_time, v_shift.end_time, v_shift.is_overnight
    ) AS w;
  END IF;

  SELECT * INTO v_existing
  FROM public.employee_schedules s
  WHERE s.employee_id = p_employee_id AND s.work_date = p_work_date
  FOR UPDATE;

  IF v_existing.id IS NOT NULL AND NOT p_allow_overwrite THEN
    RAISE EXCEPTION 'SCHEDULE_CONFLICT: Jadwal karyawan pada tanggal % sudah ada.', p_work_date;
  END IF;

  IF NOT p_is_day_off THEN
    IF EXISTS (
      SELECT 1 FROM public.employee_schedules other
      WHERE other.employee_id = p_employee_id
        AND other.work_date <> p_work_date
        AND other.is_day_off = false
        AND tstzrange(other.scheduled_start_at, other.scheduled_end_at, '[)') &&
            tstzrange(v_start_at, v_end_at, '[)')
    ) THEN
      RAISE EXCEPTION 'SCHEDULE_CONFLICT: Jam shift bertumpang tindih dengan jadwal hari berdekatan.';
    END IF;
  END IF;

  IF v_existing.id IS NULL THEN
    INSERT INTO public.employee_schedules (
      company_id, employee_id, work_date, shift_id, template_id, scheduled_start_at, scheduled_end_at,
      is_day_off, source_type, version, note, created_by
    )
    VALUES (
      v_emp.company_id, p_employee_id, p_work_date,
      CASE WHEN p_is_day_off THEN NULL ELSE v_shift.id END,
      p_template_id,
      v_start_at,
      v_end_at,
      p_is_day_off, p_source_type, 1, NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.employee_schedules
    SET
      shift_id = CASE WHEN p_is_day_off THEN NULL ELSE v_shift.id END,
      template_id = p_template_id,
      scheduled_start_at = v_start_at,
      scheduled_end_at = v_end_at,
      is_day_off = p_is_day_off,
      source_type = p_source_type,
      version = v_existing.version + 1,
      note = NULLIF(trim(COALESCE(p_note, '')), '')
    WHERE id = v_existing.id
    RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.schedule_change_logs (
    schedule_id, employee_id, work_date, old_shift_id, new_shift_id,
    old_is_day_off, new_is_day_off, version, reason, changed_by
  )
  VALUES (
    v_row.id, p_employee_id, p_work_date, v_existing.shift_id, v_row.shift_id,
    v_existing.is_day_off, v_row.is_day_off, v_row.version,
    NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_uid
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.internal_upsert_employee_schedule(uuid, uuid, date, uuid, uuid, boolean, text, text, boolean) FROM PUBLIC, authenticated, anon;

COMMIT;
