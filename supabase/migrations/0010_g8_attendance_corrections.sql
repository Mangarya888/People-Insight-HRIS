-- PeopleInsight — Migration 0010: G8 Task 08D Attendance Correction Workflow
-- Additive migration preserving G1-G7 (0001-0007) & G8 Tasks 08B-08C (0008-0009)
-- Tables: attendance_correction_requests, attendance_correction_logs
-- Storage: correction-evidence (private bucket, JPG/PNG/PDF <= 1 MB)

-- ============================================================
-- 1. TABLES & ATTENDANCE EXTENSIONS
-- ============================================================

CREATE TABLE public.attendance_correction_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  attendance_id uuid REFERENCES public.attendances(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  correction_type text NOT NULL CHECK (correction_type IN (
    'missing_checkin',
    'missing_checkout',
    'incorrect_checkin',
    'incorrect_checkout',
    'both_times'
  )),
  proposed_check_in_at timestamptz,
  proposed_check_out_at timestamptz,
  original_check_in_at timestamptz,
  original_check_out_at timestamptz,
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 5 AND 500),
  evidence_path text UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  assigned_manager_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  approval_stage text NOT NULL DEFAULT 'hr' CHECK (approval_stage IN ('manager', 'hr', 'returned', 'completed')),
  manager_reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  manager_reviewed_at timestamptz,
  manager_note text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  review_note text,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT att_corr_stage_consistency CHECK (
    (status = 'pending' AND approval_stage IN ('manager', 'hr', 'returned'))
    OR (status IN ('approved', 'rejected', 'cancelled') AND approval_stage = 'completed')
  ),
  CONSTRAINT att_corr_times_present CHECK (
    (correction_type = 'missing_checkin' AND proposed_check_in_at IS NOT NULL)
    OR (correction_type = 'missing_checkout' AND proposed_check_out_at IS NOT NULL)
    OR (correction_type = 'incorrect_checkin' AND proposed_check_in_at IS NOT NULL)
    OR (correction_type = 'incorrect_checkout' AND proposed_check_out_at IS NOT NULL)
    OR (correction_type = 'both_times' AND proposed_check_in_at IS NOT NULL AND proposed_check_out_at IS NOT NULL)
  ),
  CONSTRAINT att_corr_valid_chronology CHECK (
    proposed_check_in_at IS NULL
    OR proposed_check_out_at IS NULL
    OR proposed_check_out_at >= proposed_check_in_at
  )
);

-- Prevent duplicate pending corrections for the same employee and work_date
CREATE UNIQUE INDEX uq_att_corr_pending_emp_date
  ON public.attendance_correction_requests(employee_id, work_date)
  WHERE status = 'pending';

CREATE INDEX idx_att_corr_emp_date ON public.attendance_correction_requests(employee_id, work_date DESC);
CREATE INDEX idx_att_corr_stage ON public.attendance_correction_requests(status, approval_stage, assigned_manager_id);

CREATE TRIGGER trg_att_corr_requests_updated_at
  BEFORE UPDATE ON public.attendance_correction_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.attendance_correction_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  correction_request_id uuid NOT NULL REFERENCES public.attendance_correction_requests(id) ON DELETE RESTRICT,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role_label text NOT NULL CHECK (actor_role_label IN ('employee', 'manager', 'hr')),
  action text NOT NULL CHECK (action IN ('submitted', 'resubmitted', 'approved', 'rejected', 'returned', 'cancelled', 'applied')),
  before_check_in_at timestamptz,
  before_check_out_at timestamptz,
  after_check_in_at timestamptz,
  after_check_out_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_att_corr_logs_req ON public.attendance_correction_logs(correction_request_id, created_at ASC);

CREATE OR REPLACE FUNCTION public.prevent_correction_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'CORRECTION_LOG_IMMUTABLE: Riwayat koreksi absensi tidak boleh diubah atau dihapus.';
END;
$$;

CREATE TRIGGER trg_att_corr_logs_immutable
  BEFORE UPDATE OR DELETE ON public.attendance_correction_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_correction_log_mutation();

-- Allow HR-approved corrected attendance rows without inventing fake GPS/photo telemetry,
-- while still requiring full telemetry for all normal check-ins (is_corrected = false).
ALTER TABLE public.attendances
  ALTER COLUMN in_photo_path DROP NOT NULL,
  ALTER COLUMN in_lat DROP NOT NULL,
  ALTER COLUMN in_lng DROP NOT NULL,
  ALTER COLUMN in_accuracy_m DROP NOT NULL,
  ALTER COLUMN in_distance_m DROP NOT NULL,
  ALTER COLUMN in_office_lat DROP NOT NULL,
  ALTER COLUMN in_office_lng DROP NOT NULL,
  ALTER COLUMN in_radius_m DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS last_correction_id uuid REFERENCES public.attendance_correction_requests(id) ON DELETE RESTRICT;

ALTER TABLE public.attendances
  DROP CONSTRAINT IF EXISTS attendances_telemetry_or_corrected;

ALTER TABLE public.attendances
  ADD CONSTRAINT attendances_telemetry_or_corrected CHECK (
    is_corrected = true
    OR (
      in_photo_path IS NOT NULL
      AND in_lat IS NOT NULL
      AND in_lng IS NOT NULL
      AND in_accuracy_m IS NOT NULL
      AND in_distance_m IS NOT NULL
      AND in_office_lat IS NOT NULL
      AND in_office_lng IS NOT NULL
      AND in_radius_m IS NOT NULL
    )
  );

-- ============================================================
-- 2. PRIVATE STORAGE BUCKET & RLS
-- ============================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('correction-evidence', 'correction-evidence', false, 1048576, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY correction_evidence_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'correction-evidence'
    AND public.is_active_employee()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY correction_evidence_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'correction-evidence'
    AND (
      public.is_admin()
      OR (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR (
        public.is_active_employee()
        AND EXISTS (
          SELECT 1
          FROM public.attendance_correction_requests cr
          WHERE cr.evidence_path = name
            AND cr.assigned_manager_id = public.current_employee_id()
        )
      )
    )
  );

CREATE POLICY correction_evidence_storage_delete_orphan ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'correction-evidence'
    AND public.is_active_employee()
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND NOT EXISTS (
      SELECT 1 FROM public.attendance_correction_requests cr
      WHERE cr.evidence_path = name
    )
  );

REVOKE ALL ON TABLE
  public.attendance_correction_requests,
  public.attendance_correction_logs
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.attendance_correction_requests,
  public.attendance_correction_logs
TO authenticated;

ALTER TABLE public.attendance_correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_correction_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY att_corr_select_own_mgr_or_admin ON public.attendance_correction_requests
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_employee()
      AND (
        employee_id = public.current_employee_id()
        OR assigned_manager_id = public.current_employee_id()
      )
    )
  );

CREATE POLICY att_corr_logs_select_own_mgr_or_admin ON public.attendance_correction_logs
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_employee()
      AND EXISTS (
        SELECT 1 FROM public.attendance_correction_requests cr
        WHERE cr.id = correction_request_id
          AND (
            cr.employee_id = public.current_employee_id()
            OR cr.assigned_manager_id = public.current_employee_id()
          )
      )
    )
  );

-- ============================================================
-- 3. ATTENDANCE CORRECTION RPCs
-- ============================================================

-- 3.1 create_attendance_correction_request
CREATE OR REPLACE FUNCTION public.create_attendance_correction_request(
  p_work_date date,
  p_correction_type text,
  p_proposed_check_in_at timestamptz,
  p_proposed_check_out_at timestamptz,
  p_reason text,
  p_evidence_path text DEFAULT NULL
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

  SELECT * INTO v_wp FROM public.workforce_policies WHERE is_active = true ORDER BY created_at DESC LIMIT 1;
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
    WHERE pp.status = 'finalized' AND p_work_date BETWEEN pp.period_start AND pp.period_end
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
    employee_id, attendance_id, work_date, correction_type,
    proposed_check_in_at, proposed_check_out_at, original_check_in_at, original_check_out_at,
    reason, evidence_path, status, assigned_manager_id, approval_stage
  )
  VALUES (
    v_emp.id, v_att.id, p_work_date, v_type,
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

-- 3.2 resubmit_attendance_correction_request
CREATE OR REPLACE FUNCTION public.resubmit_attendance_correction_request(
  p_correction_id uuid,
  p_correction_type text,
  p_proposed_check_in_at timestamptz,
  p_proposed_check_out_at timestamptz,
  p_reason text,
  p_evidence_path text DEFAULT NULL
)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.attendance_correction_requests;
  v_type text := lower(trim(COALESCE(p_correction_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_next_stage text;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  IF v_type NOT IN ('missing_checkin', 'missing_checkout', 'incorrect_checkin', 'incorrect_checkout', 'both_times') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis koreksi tidak valid.';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan koreksi wajib 5-500 karakter.';
  END IF;

  IF v_path IS NOT NULL AND v_path IS DISTINCT FROM v_existing.evidence_path THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'correction-evidence' AND o.name = v_path) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));

  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  UPDATE public.attendance_correction_requests
  SET
    correction_type = v_type,
    proposed_check_in_at = p_proposed_check_in_at,
    proposed_check_out_at = p_proposed_check_out_at,
    reason = v_reason,
    evidence_path = v_path,
    approval_stage = v_next_stage
  WHERE id = p_correction_id
  RETURNING * INTO v_row;

  INSERT INTO public.attendance_correction_logs (
    correction_request_id, actor_profile_id, actor_role_label, action,
    before_check_in_at, before_check_out_at, after_check_in_at, after_check_out_at, note
  )
  VALUES (
    v_row.id, v_uid, 'employee', 'resubmitted',
    v_existing.original_check_in_at, v_existing.original_check_out_at,
    v_row.proposed_check_in_at, v_row.proposed_check_out_at, NULL
  );

  RETURN v_row;
END;
$$;

-- 3.3 cancel_attendance_correction_request
CREATE OR REPLACE FUNCTION public.cancel_attendance_correction_request(p_correction_id uuid)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.attendance_correction_requests;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  UPDATE public.attendance_correction_requests
  SET status = 'cancelled', approval_stage = 'completed'
  WHERE id = p_correction_id
  RETURNING * INTO v_row;

  INSERT INTO public.attendance_correction_logs (
    correction_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (v_row.id, v_uid, 'employee', 'cancelled', NULL);

  RETURN v_row;
END;
$$;

-- 3.4 manager_review_attendance_correction
CREATE OR REPLACE FUNCTION public.manager_review_attendance_correction(
  p_correction_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mgr_emp_id uuid;
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.attendance_correction_requests;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_mgr_emp_id := public.current_employee_id();

  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.'; END IF;
  IF v_existing.employee_id = v_mgr_emp_id THEN RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menyetujui pengajuan sendiri.'; END IF;
  IF v_existing.assigned_manager_id IS DISTINCT FROM v_mgr_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  UPDATE public.attendance_correction_requests
  SET
    status = CASE WHEN v_decision = 'rejected' THEN 'rejected' ELSE 'pending' END,
    approval_stage = CASE v_decision
      WHEN 'approved' THEN 'hr'
      WHEN 'returned' THEN 'returned'
      ELSE 'completed'
    END,
    manager_reviewed_by = v_uid,
    manager_reviewed_at = now(),
    manager_note = v_note
  WHERE id = p_correction_id
  RETURNING * INTO v_row;

  INSERT INTO public.attendance_correction_logs (
    correction_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (v_row.id, v_uid, 'manager', v_decision, v_note);

  RETURN v_row;
END;
$$;

-- 3.5 review_attendance_correction (HR final: approved, returned, or rejected; atomic attendance update + recalculation)
CREATE OR REPLACE FUNCTION public.review_attendance_correction(
  p_correction_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.'; END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  IF v_existing.applied_at IS NOT NULL THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));
  v_month_start := date_trunc('month', v_existing.work_date)::date;
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_month_start::text));

  IF v_decision = 'approved' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.status = 'finalized' AND v_existing.work_date BETWEEN pp.period_start AND pp.period_end
    ) INTO v_period_finalized;
    IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.employee_id = v_existing.employee_id AND lr.status = 'approved'
        AND v_existing.work_date BETWEEN lr.start_date AND lr.end_date
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    SELECT * INTO v_emp FROM public.employees WHERE id = v_existing.employee_id;
    SELECT * INTO v_office FROM public.office_locations WHERE is_active = true LIMIT 1;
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
        employee_id, work_date, office_id, department_id,
        check_in_at, check_out_at,
        scheduled_start, scheduled_end, grace_minutes, late_minutes,
        schedule_id, shift_id, scheduled_start_at, scheduled_end_at,
        worked_minutes, is_corrected, last_correction_id
      )
      VALUES (
        v_existing.employee_id, v_existing.work_date, v_office.id, v_emp.department_id,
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

-- 3.6 get_manager_attendance_corrections
CREATE OR REPLACE FUNCTION public.get_manager_attendance_corrections()
RETURNS TABLE (
  id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  work_date date,
  correction_type text,
  original_check_in_at timestamptz,
  original_check_out_at timestamptz,
  proposed_check_in_at timestamptz,
  proposed_check_out_at timestamptz,
  reason text,
  evidence_path text,
  status text,
  approval_stage text,
  manager_note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mgr_emp_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_mgr_emp_id := public.current_employee_id();

  RETURN QUERY
  SELECT
    c.id, c.employee_id, e.employee_code, e.full_name,
    c.work_date, c.correction_type,
    c.original_check_in_at, c.original_check_out_at,
    c.proposed_check_in_at, c.proposed_check_out_at,
    c.reason, c.evidence_path, c.status, c.approval_stage, c.manager_note, c.created_at
  FROM public.attendance_correction_requests c
  JOIN public.employees e ON e.id = c.employee_id
  WHERE c.assigned_manager_id = v_mgr_emp_id
  ORDER BY (c.status = 'pending' AND c.approval_stage = 'manager') DESC, c.created_at DESC;
END;
$$;

-- 3.7 get_attendance_correction_logs
CREATE OR REPLACE FUNCTION public.get_attendance_correction_logs(p_correction_id uuid)
RETURNS TABLE (
  id uuid,
  correction_request_id uuid,
  actor_role_label text,
  action text,
  before_check_in_at timestamptz,
  before_check_out_at timestamptz,
  after_check_in_at timestamptz,
  after_check_out_at timestamptz,
  note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid := public.current_employee_id();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN
    IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.attendance_correction_requests c
      WHERE c.id = p_correction_id
        AND (c.employee_id = v_emp_id OR c.assigned_manager_id = v_emp_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    l.id, l.correction_request_id, l.actor_role_label, l.action,
    l.before_check_in_at, l.before_check_out_at,
    l.after_check_in_at, l.after_check_out_at,
    l.note, l.created_at
  FROM public.attendance_correction_logs l
  WHERE l.correction_request_id = p_correction_id
  ORDER BY l.created_at ASC;
END;
$$;

-- ============================================================
-- 4. GRANTS
-- ============================================================

REVOKE ALL ON FUNCTION
  public.create_attendance_correction_request(date, text, timestamptz, timestamptz, text, text),
  public.resubmit_attendance_correction_request(uuid, text, timestamptz, timestamptz, text, text),
  public.cancel_attendance_correction_request(uuid),
  public.manager_review_attendance_correction(uuid, text, text),
  public.review_attendance_correction(uuid, text, text),
  public.get_manager_attendance_corrections(),
  public.get_attendance_correction_logs(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.create_attendance_correction_request(date, text, timestamptz, timestamptz, text, text),
  public.resubmit_attendance_correction_request(uuid, text, timestamptz, timestamptz, text, text),
  public.cancel_attendance_correction_request(uuid),
  public.manager_review_attendance_correction(uuid, text, text),
  public.review_attendance_correction(uuid, text, text),
  public.get_manager_attendance_corrections(),
  public.get_attendance_correction_logs(uuid)
TO authenticated;
