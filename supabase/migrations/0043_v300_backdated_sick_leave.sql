-- ============================================================================
-- Migration 0043: v3.0.0 Wave B — Backdated H-7 Sick/Emergency Leave & Group Radar
-- 1. Updates public.create_leave_request & public.resubmit_leave_request:
--    - Computes v_today in the employee's company timezone ((now() AT TIME ZONE v_tz)::date)
--      instead of hardcoded today_wita().
--    - Allows backdated p_start_date >= v_today - 7 specifically for 'sick' and 'permission'
--      leave types, while keeping p_start_date >= v_today for regular annual/planned leaves.
--    - Rejects dates inside a locked attendance period (PERIOD_LOCKED) or finalized payroll
--      period (PERIOD_FINALIZED).
-- 2. Adds read-only public.get_group_expiring_contracts_radar for multi-entity <= 60-day
--    contract & probation expiry radar across authorized companies.
-- All functions strictly preserve SECURITY DEFINER, SET search_path = '', REVOKE ALL FROM anon,
-- and GRANT EXECUTE TO authenticated.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_leave_request(
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_evidence_path text DEFAULT NULL::text
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_lt public.leave_types;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_tz text := 'Asia/Makassar';
  v_today date;
  v_min_start_date date;
  v_allows_backdate boolean := false;
  v_working_days integer;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_avail numeric(6,2);
  v_stage text;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF NOT public.can_access_company(v_emp.company_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT COALESCE(NULLIF(trim(c.timezone), ''), 'Asia/Makassar')
  INTO v_tz
  FROM public.companies c
  WHERE c.id = v_emp.company_id;

  v_today := (now() AT TIME ZONE COALESCE(v_tz, 'Asia/Makassar'))::date;

  -- Strictly resolve leave type within the authenticated employee's own company
  SELECT * INTO v_lt
  FROM public.leave_types
  WHERE company_id = v_emp.company_id
    AND lower(code) = v_type
    AND is_active = true;

  IF v_lt.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid atau tidak aktif pada perusahaan Anda.';
  END IF;

  v_allows_backdate := lower(v_lt.code) IN ('sick', 'permission');
  v_min_start_date := CASE WHEN v_allows_backdate THEN (v_today - 7) ELSE v_today END;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid.';
  END IF;

  IF p_start_date < v_min_start_date THEN
    IF v_allows_backdate THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin sakit atau izin mendesak susulan maksimal 7 hari ke belakang (H-7).';
    ELSE
      RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal cuti terencana minimal mulai hari ini sesuai zona waktu perusahaan.';
    END IF;
  END IF;

  IF (p_end_date - p_start_date + 1) > v_lt.max_days_per_request THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin melebihi batas maksimal (%) hari.', v_lt.max_days_per_request;
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  v_working_days := public.count_leave_working_days(p_start_date, p_end_date);
  IF v_working_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
  END IF;

  IF (v_lt.requires_evidence OR (v_lt.evidence_required_after_days IS NOT NULL AND v_working_days >= v_lt.evidence_required_after_days))
     AND v_path IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin ini mewajibkan lampiran bukti.';
  END IF;

  IF v_path IS NOT NULL THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN
      RAISE EXCEPTION 'FORBIDDEN: Path bukti bukan milik Anda.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'leave-evidence' AND o.name = v_path
    ) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID: File bukti izin tidak ditemukan.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  -- Reject dates inside a finalized payroll period or locked attendance period
  IF EXISTS (
    SELECT 1
    FROM public.payroll_periods pp
    WHERE pp.company_id = v_emp.company_id
      AND pp.status = 'finalized'
      AND pp.period_start <= p_end_date
      AND pp.period_end >= p_start_date
  ) THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.attendance_locked_periods alp
    WHERE alp.company_id = v_emp.company_id
      AND alp.period_start <= p_end_date
      AND alp.period_end >= p_start_date
  ) THEN
    RAISE EXCEPTION 'PERIOD_LOCKED';
  END IF;

  IF v_lt.deducts_balance THEN
    SELECT a.* INTO v_assign
    FROM public.employee_leave_policies a
    WHERE a.employee_id = v_emp.id
      AND a.company_id = v_emp.company_id
      AND a.leave_type_id = v_lt.id
      AND a.effective_from <= p_end_date
      AND (a.effective_to IS NULL OR a.effective_to >= p_start_date)
    ORDER BY a.effective_from ASC
    LIMIT 1;

    IF v_assign.id IS NULL THEN
      RAISE EXCEPTION 'POLICY_NOT_ASSIGNED: Anda belum memiliki kebijakan cuti aktif untuk jenis cuti ini.';
    END IF;

    SELECT * INTO v_pol
    FROM public.leave_policies
    WHERE id = v_assign.policy_id
      AND company_id = v_emp.company_id;

    IF v_pol.id IS NULL THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti tidak sesuai dengan perusahaan karyawan.';
    END IF;

    IF p_start_date < v_assign.effective_from
       OR (v_assign.effective_to IS NOT NULL AND p_end_date > v_assign.effective_to)
       OR p_start_date < v_pol.effective_from
       OR (v_pol.effective_to IS NOT NULL AND p_end_date > v_pol.effective_to) THEN
      RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
    END IF;

    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0)
    INTO v_avail
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = v_emp.id
      AND c.company_id = v_emp.company_id
      AND c.leave_type_id = v_lt.id
      AND c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_end_date
      AND (c.expires_at IS NULL OR c.expires_at >= p_start_date);

    IF v_avail < v_working_days THEN
      RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id
      AND lr.status IN ('pending', 'approved')
      AND lr.start_date <= p_end_date
      AND lr.end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp.id
      AND a.work_date IN (SELECT public.leave_working_dates(p_start_date, p_end_date))
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  v_stage := CASE WHEN v_emp.manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  INSERT INTO public.leave_requests (
    company_id, employee_id, leave_type, leave_type_id, policy_id, employee_leave_policy_id,
    start_date, end_date, reason, evidence_path,
    status, assigned_manager_id, approval_stage
  )
  VALUES (
    v_emp.company_id, v_emp.id, v_lt.code, v_lt.id, v_assign.policy_id, v_assign.id,
    p_start_date, p_end_date, v_reason, v_path,
    'pending', v_emp.manager_id, v_stage
  )
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'employee', 'submitted', NULL
  );

  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_leave_request(text, date, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_leave_request(text, date, date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.resubmit_leave_request(
  p_leave_id uuid,
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_evidence_path text DEFAULT NULL::text
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_existing public.leave_requests;
  v_lt public.leave_types;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_tz text := 'Asia/Makassar';
  v_today date;
  v_min_start_date date;
  v_allows_backdate boolean := false;
  v_working_days integer;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_policy_id uuid;
  v_assign_id uuid;
  v_avail numeric(6,2);
  v_next_stage text;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF NOT public.can_access_company(v_emp.company_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT COALESCE(NULLIF(trim(c.timezone), ''), 'Asia/Makassar')
  INTO v_tz
  FROM public.companies c
  WHERE c.id = v_emp.company_id;

  v_today := (now() AT TIME ZONE COALESCE(v_tz, 'Asia/Makassar'))::date;

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:leave:' || p_leave_id::text));

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp.id OR v_existing.company_id IS DISTINCT FROM v_emp.company_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  SELECT * INTO v_lt
  FROM public.leave_types
  WHERE company_id = v_emp.company_id
    AND lower(code) = v_type
    AND is_active = true;

  IF v_lt.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid atau tidak aktif pada perusahaan Anda.';
  END IF;

  v_allows_backdate := lower(v_lt.code) IN ('sick', 'permission');
  v_min_start_date := CASE WHEN v_allows_backdate THEN (v_today - 7) ELSE v_today END;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid.';
  END IF;

  IF p_start_date < v_min_start_date THEN
    IF v_allows_backdate THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin sakit atau izin mendesak susulan maksimal 7 hari ke belakang (H-7).';
    ELSE
      RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal cuti terencana minimal mulai hari ini sesuai zona waktu perusahaan.';
    END IF;
  END IF;

  IF (p_end_date - p_start_date + 1) > v_lt.max_days_per_request THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin melebihi batas maksimal (%) hari.', v_lt.max_days_per_request;
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  v_working_days := public.count_leave_working_days(p_start_date, p_end_date);
  IF v_working_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
  END IF;

  IF (v_lt.requires_evidence OR (v_lt.evidence_required_after_days IS NOT NULL AND v_working_days >= v_lt.evidence_required_after_days))
     AND v_path IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin ini mewajibkan lampiran bukti.';
  END IF;

  IF v_path IS NOT NULL AND v_path IS DISTINCT FROM v_existing.evidence_path THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN RAISE EXCEPTION 'FORBIDDEN: Path bukti bukan milik Anda.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'leave-evidence' AND o.name = v_path) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID: File bukti izin tidak ditemukan.';
    END IF;
  END IF;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('approval_instance:' || v_existing.approval_instance_id::text));
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  -- Reject dates inside a finalized payroll period or locked attendance period
  IF EXISTS (
    SELECT 1
    FROM public.payroll_periods pp
    WHERE pp.company_id = v_emp.company_id
      AND pp.status = 'finalized'
      AND pp.period_start <= p_end_date
      AND pp.period_end >= p_start_date
  ) THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.attendance_locked_periods alp
    WHERE alp.company_id = v_emp.company_id
      AND alp.period_start <= p_end_date
      AND alp.period_end >= p_start_date
  ) THEN
    RAISE EXCEPTION 'PERIOD_LOCKED';
  END IF;

  IF v_lt.deducts_balance THEN
    IF v_existing.leave_type_id = v_lt.id AND v_existing.start_date = p_start_date AND v_existing.end_date = p_end_date AND v_existing.policy_id IS NOT NULL THEN
      v_policy_id := v_existing.policy_id;
      v_assign_id := v_existing.employee_leave_policy_id;
    ELSE
      SELECT a.* INTO v_assign
      FROM public.employee_leave_policies a
      WHERE a.employee_id = v_emp.id
        AND a.company_id = v_emp.company_id
        AND a.leave_type_id = v_lt.id
        AND a.effective_from <= p_end_date
        AND (a.effective_to IS NULL OR a.effective_to >= p_start_date)
      ORDER BY a.effective_from ASC
      LIMIT 1;
      IF v_assign.id IS NULL THEN
        RAISE EXCEPTION 'POLICY_NOT_ASSIGNED: Anda belum memiliki kebijakan cuti aktif untuk tanggal/jenis cuti baru.';
      END IF;
      SELECT * INTO v_pol
      FROM public.leave_policies
      WHERE id = v_assign.policy_id
        AND company_id = v_emp.company_id;
      IF v_pol.id IS NULL THEN
        RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti tidak sesuai dengan perusahaan karyawan.';
      END IF;
      IF p_start_date < v_assign.effective_from
         OR (v_assign.effective_to IS NOT NULL AND p_end_date > v_assign.effective_to)
         OR p_start_date < v_pol.effective_from
         OR (v_pol.effective_to IS NOT NULL AND p_end_date > v_pol.effective_to) THEN
        RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
      END IF;
      v_policy_id := v_assign.policy_id;
      v_assign_id := v_assign.id;
    END IF;

    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0)
    INTO v_avail
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = v_emp.id
      AND c.company_id = v_emp.company_id
      AND c.leave_type_id = v_lt.id
      AND c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_end_date
      AND (c.expires_at IS NULL OR c.expires_at >= p_start_date);
    IF v_avail < v_working_days THEN
      RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
    END IF;
  ELSE
    v_policy_id := NULL;
    v_assign_id := NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id
      AND lr.id <> v_existing.id
      AND lr.status IN ('pending', 'approved')
      AND lr.start_date <= p_end_date
      AND lr.end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp.id
      AND a.work_date IN (SELECT public.leave_working_dates(p_start_date, p_end_date))
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM set_config('peopleinsight.approval_engine_ctx', 'active', true);
  END IF;

  UPDATE public.leave_requests
  SET leave_type = v_lt.code,
      leave_type_id = v_lt.id,
      policy_id = v_policy_id,
      employee_leave_policy_id = v_assign_id,
      start_date = p_start_date,
      end_date = p_end_date,
      reason = v_reason,
      evidence_path = v_path,
      approval_stage = v_next_stage
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM public.process_approval_action(v_existing.approval_instance_id, 'resubmitted', 'Revisi pengajuan izin', NULL, NULL);
    SELECT * INTO v_row FROM public.leave_requests WHERE id = p_leave_id;
  END IF;

  INSERT INTO public.leave_approval_logs (leave_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'resubmitted', NULL);

  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.resubmit_leave_request(uuid, text, date, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resubmit_leave_request(uuid, text, date, date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_group_expiring_contracts_radar(
  p_group_id uuid DEFAULT NULL::uuid,
  p_company_id uuid DEFAULT NULL::uuid,
  p_max_days integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_horizon integer := LEAST(GREATEST(COALESCE(p_max_days, 60), 1), 180);
  v_result jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.has_any_operational_permission('reports.view')
    OR public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('employee.view')
    OR public.has_any_operational_permission('employee.manage')
    OR public.has_any_operational_permission('payroll.approve')
    OR public.has_any_operational_permission('access_control.view')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_company_id IS NOT NULL AND NOT public.can_access_company(p_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Perusahaan yang diminta berada di luar otorisasi Anda.';
  END IF;

  IF p_group_id IS NOT NULL AND NOT (
    public.is_explicit_global_super_admin(v_uid)
    OR EXISTS (
      SELECT 1 FROM public.companies c WHERE c.group_id = p_group_id AND public.can_access_company(c.id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Grup perusahaan yang diminta berada di luar otorisasi Anda.';
  END IF;

  WITH auth_companies AS MATERIALIZED (
    SELECT
      c.id,
      c.code,
      c.display_name,
      (now() AT TIME ZONE COALESCE(NULLIF(trim(c.timezone), ''), 'Asia/Makassar'))::date AS co_today,
      (
        public.has_operational_permission('reports.view', 'company', c.id)
        OR public.has_operational_permission('organization.view', 'company', c.id)
        OR public.has_operational_permission('employee.view', 'company', c.id)
        OR public.has_operational_permission('employee.manage', 'company', c.id)
        OR public.has_operational_permission('payroll.approve', 'company', c.id)
        OR public.has_operational_permission('access_control.view', 'company', c.id)
      ) AS has_company_scope
    FROM public.companies c
    WHERE public.can_access_company(c.id)
      AND (p_group_id IS NULL OR c.group_id = p_group_id)
      AND (p_company_id IS NULL OR c.id = p_company_id)
  ),
  auth_depts AS MATERIALIZED (
    SELECT d.id, d.company_id, d.name
    FROM public.departments d
    JOIN auth_companies ac ON ac.id = d.company_id
    WHERE ac.has_company_scope
       OR public.has_operational_permission('reports.view', 'department', d.id)
       OR public.has_operational_permission('employee.view', 'department', d.id)
  ),
  candidates AS (
    SELECT
      ac.id AS company_id,
      ac.code AS company_code,
      ac.display_name AS company_name,
      e.id AS employee_id,
      e.employee_code,
      e.full_name,
      COALESCE(ad.name, 'Tanpa Departemen') AS department_name,
      ec.contract_type,
      ec.contract_number,
      ec.valid_to AS end_date,
      (ec.valid_to - ac.co_today)::integer AS days_remaining
    FROM public.employee_contracts ec
    JOIN public.employees e ON e.id = ec.employee_id AND e.company_id = ec.company_id
    JOIN auth_companies ac ON ac.id = e.company_id
    JOIN auth_depts ad ON ad.id = e.department_id AND ad.company_id = e.company_id
    WHERE e.status = 'active'
      AND ec.status = 'active'
      AND ec.valid_to IS NOT NULL
      AND ec.valid_to BETWEEN ac.co_today AND (ac.co_today + v_horizon)

    UNION ALL

    SELECT
      ac.id AS company_id,
      ac.code AS company_code,
      ac.display_name AS company_name,
      e.id AS employee_id,
      e.employee_code,
      e.full_name,
      COALESCE(ad.name, 'Tanpa Departemen') AS department_name,
      e.employment_type AS contract_type,
      NULL::text AS contract_number,
      e.end_date,
      (e.end_date - ac.co_today)::integer AS days_remaining
    FROM public.employees e
    JOIN auth_companies ac ON ac.id = e.company_id
    JOIN auth_depts ad ON ad.id = e.department_id AND ad.company_id = e.company_id
    WHERE e.status = 'active'
      AND e.end_date IS NOT NULL
      AND e.end_date BETWEEN ac.co_today AND (ac.co_today + v_horizon)
  ),
  deduped AS (
    SELECT DISTINCT ON (c.employee_id)
      c.company_id,
      c.company_code,
      c.company_name,
      c.employee_id,
      c.employee_code,
      c.full_name,
      c.department_name,
      c.contract_type,
      c.contract_number,
      c.end_date,
      c.days_remaining
    FROM candidates c
    ORDER BY c.employee_id, c.days_remaining ASC, c.contract_number NULLS LAST
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'company_id', d.company_id,
        'company_code', d.company_code,
        'company_name', d.company_name,
        'employee_id', d.employee_id,
        'employee_code', d.employee_code,
        'full_name', d.full_name,
        'department_name', d.department_name,
        'contract_type', d.contract_type,
        'contract_number', d.contract_number,
        'end_date', d.end_date,
        'days_remaining', d.days_remaining
      )
      ORDER BY d.days_remaining ASC, d.company_code ASC, d.full_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM deduped d;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_group_expiring_contracts_radar(uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_expiring_contracts_radar(uuid, uuid, integer) TO authenticated;
