-- PeopleInsight HRIS 2.0 — Migration 0014: G13C.2A Operational RBAC Database Enforcement
-- Scope:
--   1. Operational RBAC evaluation helpers (excluding employee_self from cross-employee privileges)
--   2. Scoped employee & organizational authorization (global, business_unit, department, branch)
--   3. Validated, non-transitive, expiration/revocation-aware manager delegation bridge
--   4. Operational RPC enforcement across all 8 modules (preserving 100% of RPC signatures & self-service ownership)
--   5. RLS & Private Storage policy updates (strict Finance PII/document/photo/medical-evidence isolation)
--   6. Legacy super_admin fallback preserved for profiles.role = 'admin' without explicit user_role_assignments

-- ============================================================================
-- 1. IDEMPOTENT PERMISSION CATALOG EXTENSION FOR MANAGER ATTENDANCE DELEGATION
-- ============================================================================

INSERT INTO public.permissions (code, category, name, description, is_sensitive_delegation)
VALUES (
  'attendance.approve',
  'Absensi',
  'Setujui Koreksi Absensi Tim',
  'Meninjau dan memproses persetujuan koreksi absensi tahap atasan dalam scope.',
  false
)
ON CONFLICT (code) DO UPDATE
SET
  category = EXCLUDED.category,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  is_sensitive_delegation = EXCLUDED.is_sensitive_delegation;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'attendance.approve'
WHERE r.code IN ('super_admin', 'company_admin', 'hr_manager', 'department_manager')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ============================================================================
-- 2. OPERATIONAL RBAC & DELEGATION EVALUATION HELPERS
-- ============================================================================

-- Direct operational permission check for cross-employee / admin operations.
-- Explicitly excludes r.code = 'employee_self' so an employee_self role assignment
-- can NEVER confer cross-employee viewing, analytics, or administrative access.
CREATE OR REPLACE FUNCTION public.profile_has_operational_direct_permission(
  p_profile_id uuid,
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_today date := public.today_wita();
  v_has_explicit boolean := false;
BEGIN
  IF p_profile_id IS NULL OR p_permission_code IS NULL THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role
  FROM public.profiles pr
  WHERE pr.id = p_profile_id;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  IF v_role = 'employee' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.profile_id = p_profile_id AND e.status = 'active'
    ) THEN
      RETURN false;
    END IF;
  END IF;

  -- Legacy Admin Fallback: admin accounts without explicit user_role_assignments retain super_admin access
  IF v_role = 'admin' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_role_assignments ura
      WHERE ura.profile_id = p_profile_id
    ) INTO v_has_explicit;

    IF NOT v_has_explicit THEN
      RETURN EXISTS (
        SELECT 1 FROM public.permissions perm
        WHERE perm.code = trim(p_permission_code)
      );
    END IF;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code <> 'employee_self'
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE ura.profile_id = p_profile_id
      AND ura.is_active = true
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
      AND perm.code = trim(p_permission_code)
      AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, COALESCE(p_scope_type, 'global'), p_scope_id)
  );
END;
$$;

-- Evaluates operational permission (direct non-employee_self role OR active non-expired/non-revoked delegation)
CREATE OR REPLACE FUNCTION public.has_operational_permission(
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perm text := trim(COALESCE(p_permission_code, ''));
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_role text;
BEGIN
  IF v_uid IS NULL OR v_perm = '' THEN
    RETURN false;
  END IF;

  IF v_req_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN
    RETURN false;
  END IF;
  IF (v_req_scope = 'global' AND p_scope_id IS NOT NULL)
     OR (v_req_scope <> 'global' AND p_scope_id IS NULL) THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RETURN false; END IF;
  IF v_role = 'employee' AND NOT public.is_active_employee() THEN
    RETURN false;
  END IF;

  IF public.profile_has_operational_direct_permission(v_uid, v_perm, v_req_scope, p_scope_id) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.permission_delegations pd
    WHERE pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND v_perm = ANY(pd.delegated_permissions)
      AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, v_req_scope, p_scope_id)
      AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm, pd.scope_type, pd.scope_id)
  );
END;
$$;

-- Checks whether caller holds an operational permission at ANY active organizational scope
CREATE OR REPLACE FUNCTION public.has_any_operational_permission(
  p_permission_code text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perm text := trim(COALESCE(p_permission_code, ''));
  v_role text;
  v_today date := public.today_wita();
BEGIN
  IF v_uid IS NULL OR v_perm = '' THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RETURN false; END IF;
  IF v_role = 'employee' AND NOT public.is_active_employee() THEN
    RETURN false;
  END IF;

  IF public.has_operational_permission(v_perm, 'global', NULL) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code <> 'employee_self'
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE ura.profile_id = v_uid
      AND ura.is_active = true
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
      AND perm.code = v_perm
  ) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.permission_delegations pd
    WHERE pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND v_perm = ANY(pd.delegated_permissions)
      AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm, pd.scope_type, pd.scope_id)
  );
END;
$$;

-- Checks whether caller holds p_permission_code covering target p_employee_id's department (incl. BU/ancestor dept/global)
-- OR target p_employee_id's home_branch_id (isolated branch scope).
CREATE OR REPLACE FUNCTION public.has_employee_permission(
  p_permission_code text,
  p_employee_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dept_id uuid;
  v_branch_id uuid;
BEGIN
  IF p_employee_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT e.department_id, e.home_branch_id
  INTO v_dept_id, v_branch_id
  FROM public.employees e
  WHERE e.id = p_employee_id;

  IF v_dept_id IS NULL THEN
    RETURN false;
  END IF;

  IF public.has_operational_permission(p_permission_code, 'department', v_dept_id) THEN
    RETURN true;
  END IF;

  IF v_branch_id IS NOT NULL AND public.has_operational_permission(p_permission_code, 'branch', v_branch_id) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- Stage-1 Manager & Validated Delegation Bridge:
-- Allows ONLY:
--   (a) The active employee directly matching p_assigned_manager_emp_id, OR
--   (b) An active employee holding a non-expired, non-revoked delegation specifically FROM
--       p_assigned_manager_emp_id's active profile for p_permission_code covering p_requester_emp_id's scope.
-- Strictly blocks self-approval even under delegation.
CREATE OR REPLACE FUNCTION public.can_act_as_assigned_manager(
  p_permission_code text,
  p_assigned_manager_emp_id uuid,
  p_requester_emp_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_emp_id uuid;
  v_mgr_profile_id uuid;
  v_mgr_status text;
  v_req_dept_id uuid;
  v_req_branch_id uuid;
BEGIN
  IF v_uid IS NULL OR p_assigned_manager_emp_id IS NULL OR p_requester_emp_id IS NULL THEN
    RETURN false;
  END IF;

  IF NOT public.is_active_employee() THEN
    RETURN false;
  END IF;

  v_actor_emp_id := public.current_employee_id();
  IF v_actor_emp_id IS NULL THEN
    RETURN false;
  END IF;

  -- Absolute anti-self-approval guard
  IF v_actor_emp_id = p_requester_emp_id THEN
    RETURN false;
  END IF;

  -- Direct assigned manager (G6/G8 baseline behavior preserved)
  IF v_actor_emp_id = p_assigned_manager_emp_id THEN
    RETURN true;
  END IF;

  SELECT e.profile_id, e.status
  INTO v_mgr_profile_id, v_mgr_status
  FROM public.employees e
  WHERE e.id = p_assigned_manager_emp_id;

  IF v_mgr_profile_id IS NULL OR v_mgr_status IS DISTINCT FROM 'active' THEN
    RETURN false;
  END IF;

  SELECT e.department_id, e.home_branch_id
  INTO v_req_dept_id, v_req_branch_id
  FROM public.employees e
  WHERE e.id = p_requester_emp_id;

  IF v_req_dept_id IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.permission_delegations pd
    WHERE pd.delegator_profile_id = v_mgr_profile_id
      AND pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND trim(p_permission_code) = ANY(pd.delegated_permissions)
      AND public.profile_has_operational_direct_permission(v_mgr_profile_id, p_permission_code, pd.scope_type, pd.scope_id)
      AND (
        public.rbac_scope_covers(pd.scope_type, pd.scope_id, 'department', v_req_dept_id)
        OR (v_req_branch_id IS NOT NULL AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, 'branch', v_req_branch_id))
      )
  );
END;
$$;

-- ============================================================================
-- 3. UPDATED RLS & STORAGE POLICIES (STRICT PII & SCOPE ISOLATION)
-- ============================================================================

-- 3.1 Foundation tables (0001)
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.has_operational_permission('access_control.view', 'global', NULL)
    OR public.has_operational_permission('employee.manage', 'global', NULL)
  );

DROP POLICY IF EXISTS departments_select_admin_or_active_emp ON public.departments;
CREATE POLICY departments_select_admin_or_active_emp ON public.departments
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND is_active = true)
    OR id = (
      SELECT e.department_id
      FROM public.employees e
      WHERE e.profile_id = auth.uid()
      LIMIT 1
    )
    OR public.has_operational_permission('organization.view', 'department', id)
    OR public.has_operational_permission('organization.manage', 'department', id)
  );

-- employees contains PII (nik_demo, phone, address, birth_date, emergency_contact):
-- Strictly own row OR scoped HR/Admin with employee.manage / employee.update.
-- Finance Approver & Department Manager get 0 direct rows on other employees!
DROP POLICY IF EXISTS employees_select_own_or_admin ON public.employees;
CREATE POLICY employees_select_own_or_admin ON public.employees
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.has_employee_permission('employee.manage', id)
    OR public.has_employee_permission('employee.update', id)
  );

DROP POLICY IF EXISTS office_locations_select_admin_or_active_emp ON public.office_locations;
CREATE POLICY office_locations_select_admin_or_active_emp ON public.office_locations
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND is_active = true)
    OR public.has_any_operational_permission('attendance.view')
    OR public.has_any_operational_permission('attendance.manage')
    OR public.has_any_operational_permission('organization.view')
  );

-- 3.2 Employee Documents & Storage (0002) — Finance & Managers strictly excluded
DROP POLICY IF EXISTS employee_documents_select_own_or_admin ON public.employee_documents;
CREATE POLICY employee_documents_select_own_or_admin ON public.employee_documents
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('employee.manage', employee_id)
  );

DROP POLICY IF EXISTS employee_documents_storage_select ON storage.objects;
CREATE POLICY employee_documents_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'employee-documents'
    AND (
      (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR EXISTS (
        SELECT 1
        FROM public.employee_documents ed
        WHERE ed.storage_path = name
          AND public.has_employee_permission('employee.manage', ed.employee_id)
      )
    )
  );

-- 3.3 Attendance, Leave & Storage Buckets (0003, 0006)
DROP POLICY IF EXISTS attendances_select_own_or_admin ON public.attendances;
CREATE POLICY attendances_select_own_or_admin ON public.attendances
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('attendance.manage', employee_id)
    OR public.has_employee_permission('attendance.view', employee_id)
  );

-- Attendance selfie photos: strictly owner OR scoped attendance.manage (blocks Finance & Dept Managers)
DROP POLICY IF EXISTS attendance_photos_storage_select ON storage.objects;
CREATE POLICY attendance_photos_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'attendance-photos'
    AND (
      (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR EXISTS (
        SELECT 1
        FROM public.attendances a
        WHERE (a.in_photo_path = name OR a.out_photo_path = name)
          AND public.has_employee_permission('attendance.manage', a.employee_id)
      )
    )
  );

DROP POLICY IF EXISTS leave_requests_select_own_mgr_or_admin ON public.leave_requests;
CREATE POLICY leave_requests_select_own_mgr_or_admin ON public.leave_requests
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.can_act_as_assigned_manager('leave.approve', assigned_manager_id, employee_id)
    OR public.has_employee_permission('leave.manage', employee_id)
  );

DROP POLICY IF EXISTS leave_approval_logs_select ON public.leave_approval_logs;
CREATE POLICY leave_approval_logs_select ON public.leave_approval_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.leave_requests lr
      WHERE lr.id = leave_approval_logs.leave_request_id
        AND (
          (public.is_active_employee() AND lr.employee_id = public.current_employee_id())
          OR public.can_act_as_assigned_manager('leave.approve', lr.assigned_manager_id, lr.employee_id)
          OR public.has_employee_permission('leave.manage', lr.employee_id)
        )
    )
  );

-- Medical / leave evidence: strictly owner, assigned manager (or active valid delegate), or scoped HR leave.manage
DROP POLICY IF EXISTS leave_evidence_storage_select ON storage.objects;
CREATE POLICY leave_evidence_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'leave-evidence'
    AND (
      (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR EXISTS (
        SELECT 1
        FROM public.leave_requests lr
        WHERE lr.evidence_path = name
          AND (
            public.can_act_as_assigned_manager('leave.approve', lr.assigned_manager_id, lr.employee_id)
            OR public.has_employee_permission('leave.manage', lr.employee_id)
          )
      )
    )
  );

-- 3.4 Payroll (0004)
DROP POLICY IF EXISTS salary_components_admin_select ON public.salary_components;
CREATE POLICY salary_components_admin_select ON public.salary_components
  FOR SELECT TO authenticated
  USING (public.has_employee_permission('payroll.manage', employee_id));

DROP POLICY IF EXISTS payroll_periods_select ON public.payroll_periods;
CREATE POLICY payroll_periods_select ON public.payroll_periods
  FOR SELECT TO authenticated
  USING (
    public.has_any_operational_permission('payroll.manage')
    OR public.has_any_operational_permission('payroll.approve')
    OR public.has_any_operational_permission('payroll.view')
    OR (
      status = 'finalized'
      AND public.is_active_employee()
      AND public.employee_has_finalized_payslip(id)
    )
  );

DROP POLICY IF EXISTS payroll_records_select ON public.payroll_records;
CREATE POLICY payroll_records_select ON public.payroll_records
  FOR SELECT TO authenticated
  USING (
    public.has_employee_permission('payroll.manage', employee_id)
    OR public.has_employee_permission('payroll.approve', employee_id)
    OR public.has_employee_permission('payroll.view', employee_id)
    OR (
      public.is_active_employee()
      AND employee_id = public.current_employee_id()
      AND EXISTS (
        SELECT 1 FROM public.payroll_periods pp
        WHERE pp.id = payroll_records.period_id
          AND pp.status = 'finalized'
      )
    )
  );

-- 3.5 Analytics & ETL (0005)
DROP POLICY IF EXISTS attendance_daily_facts_admin_only ON public.attendance_daily_facts;
CREATE POLICY attendance_daily_facts_admin_only ON public.attendance_daily_facts
  FOR SELECT TO authenticated
  USING (
    public.has_operational_permission('reports.view', 'department', department_id)
    OR public.has_operational_permission('attendance.manage', 'department', department_id)
  );

DROP POLICY IF EXISTS etl_runs_admin_only ON public.etl_runs;
CREATE POLICY etl_runs_admin_only ON public.etl_runs
  FOR SELECT TO authenticated
  USING (
    public.has_operational_permission('attendance.manage', 'global', NULL)
    OR public.has_operational_permission('employee.manage', 'global', NULL)
  );

-- 3.6 Advanced Leave Management (0007)
DROP POLICY IF EXISTS leave_types_select_authenticated ON public.leave_types;
CREATE POLICY leave_types_select_authenticated ON public.leave_types
  FOR SELECT TO authenticated
  USING (public.is_active_employee() OR public.has_any_operational_permission('leave.manage') OR public.has_any_operational_permission('leave.view'));

DROP POLICY IF EXISTS leave_policies_select_authenticated ON public.leave_policies;
CREATE POLICY leave_policies_select_authenticated ON public.leave_policies
  FOR SELECT TO authenticated
  USING (public.is_active_employee() OR public.has_any_operational_permission('leave.manage') OR public.has_any_operational_permission('leave.view'));

DROP POLICY IF EXISTS leave_policy_eligibilities_select_authenticated ON public.leave_policy_eligibilities;
CREATE POLICY leave_policy_eligibilities_select_authenticated ON public.leave_policy_eligibilities
  FOR SELECT TO authenticated
  USING (public.is_active_employee() OR public.has_any_operational_permission('leave.manage') OR public.has_any_operational_permission('leave.view'));

DROP POLICY IF EXISTS employee_leave_policies_select_own_or_admin ON public.employee_leave_policies;
CREATE POLICY employee_leave_policies_select_own_or_admin ON public.employee_leave_policies
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('leave.manage', employee_id)
  );

DROP POLICY IF EXISTS leave_balance_ledger_select_own_or_admin ON public.leave_balance_ledger;
CREATE POLICY leave_balance_ledger_select_own_or_admin ON public.leave_balance_ledger
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('leave.manage', employee_id)
  );

DROP POLICY IF EXISTS leave_balance_allocations_select_own_or_admin ON public.leave_balance_allocations;
CREATE POLICY leave_balance_allocations_select_own_or_admin ON public.leave_balance_allocations
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('leave.manage', employee_id)
  );

DROP POLICY IF EXISTS leave_balance_alloc_reversals_select_own_or_admin ON public.leave_balance_allocation_reversals;
CREATE POLICY leave_balance_alloc_reversals_select_own_or_admin ON public.leave_balance_allocation_reversals
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('leave.manage', employee_id)
  );

-- 3.7 Workforce Scheduling (0008)
DROP POLICY IF EXISTS workforce_policies_select_authenticated ON public.workforce_policies;
CREATE POLICY workforce_policies_select_authenticated ON public.workforce_policies
  FOR SELECT TO authenticated
  USING (public.is_active_employee() OR public.has_any_operational_permission('attendance.manage') OR public.has_any_operational_permission('attendance.view'));

DROP POLICY IF EXISTS shifts_select_authenticated ON public.shifts;
CREATE POLICY shifts_select_authenticated ON public.shifts
  FOR SELECT TO authenticated
  USING (public.is_active_employee() OR public.has_any_operational_permission('attendance.manage') OR public.has_any_operational_permission('attendance.view'));

DROP POLICY IF EXISTS shift_templates_select_authenticated ON public.shift_templates;
CREATE POLICY shift_templates_select_authenticated ON public.shift_templates
  FOR SELECT TO authenticated
  USING (public.is_active_employee() OR public.has_any_operational_permission('attendance.manage') OR public.has_any_operational_permission('attendance.view'));

DROP POLICY IF EXISTS shift_template_slots_select_authenticated ON public.shift_template_slots;
CREATE POLICY shift_template_slots_select_authenticated ON public.shift_template_slots
  FOR SELECT TO authenticated
  USING (public.is_active_employee() OR public.has_any_operational_permission('attendance.manage') OR public.has_any_operational_permission('attendance.view'));

DROP POLICY IF EXISTS employee_schedules_select_own_or_admin ON public.employee_schedules;
CREATE POLICY employee_schedules_select_own_or_admin ON public.employee_schedules
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('attendance.manage', employee_id)
  );

DROP POLICY IF EXISTS schedule_change_logs_select_own_or_admin ON public.schedule_change_logs;
CREATE POLICY schedule_change_logs_select_own_or_admin ON public.schedule_change_logs
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('attendance.manage', employee_id)
  );

-- 3.8 Overtime (0009)
DROP POLICY IF EXISTS overtime_policies_select_authenticated ON public.overtime_policies;
CREATE POLICY overtime_policies_select_authenticated ON public.overtime_policies
  FOR SELECT TO authenticated
  USING (public.is_active_employee() OR public.has_any_operational_permission('overtime.view') OR public.has_any_operational_permission('payroll.view'));

DROP POLICY IF EXISTS overtime_requests_select_own_mgr_or_admin ON public.overtime_requests;
CREATE POLICY overtime_requests_select_own_mgr_or_admin ON public.overtime_requests
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.can_act_as_assigned_manager('overtime.approve', assigned_manager_id, employee_id)
    OR (
      public.has_employee_permission('overtime.view', employee_id)
      AND (
        public.has_employee_permission('attendance.manage', employee_id)
        OR public.has_employee_permission('payroll.view', employee_id)
      )
    )
  );

DROP POLICY IF EXISTS overtime_approval_logs_select_own_mgr_or_admin ON public.overtime_approval_logs;
CREATE POLICY overtime_approval_logs_select_own_mgr_or_admin ON public.overtime_approval_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.overtime_requests r
      WHERE r.id = overtime_request_id
        AND (
          (public.is_active_employee() AND r.employee_id = public.current_employee_id())
          OR public.can_act_as_assigned_manager('overtime.approve', r.assigned_manager_id, r.employee_id)
          OR (
            public.has_employee_permission('overtime.view', r.employee_id)
            AND (
              public.has_employee_permission('attendance.manage', r.employee_id)
              OR public.has_employee_permission('payroll.view', r.employee_id)
            )
          )
        )
    )
  );

-- 3.9 Attendance Corrections & Storage (0010)
DROP POLICY IF EXISTS att_corr_select_own_mgr_or_admin ON public.attendance_correction_requests;
CREATE POLICY att_corr_select_own_mgr_or_admin ON public.attendance_correction_requests
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.can_act_as_assigned_manager('attendance.approve', assigned_manager_id, employee_id)
    OR public.can_act_as_assigned_manager('attendance.manage', assigned_manager_id, employee_id)
    OR public.has_employee_permission('attendance.manage', employee_id)
  );

DROP POLICY IF EXISTS att_corr_logs_select_own_mgr_or_admin ON public.attendance_correction_logs;
CREATE POLICY att_corr_logs_select_own_mgr_or_admin ON public.attendance_correction_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.attendance_correction_requests cr
      WHERE cr.id = correction_request_id
        AND (
          (public.is_active_employee() AND cr.employee_id = public.current_employee_id())
          OR public.can_act_as_assigned_manager('attendance.approve', cr.assigned_manager_id, cr.employee_id)
          OR public.can_act_as_assigned_manager('attendance.manage', cr.assigned_manager_id, cr.employee_id)
          OR public.has_employee_permission('attendance.manage', cr.employee_id)
        )
    )
  );

DROP POLICY IF EXISTS correction_evidence_storage_select ON storage.objects;
CREATE POLICY correction_evidence_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'correction-evidence'
    AND (
      (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR EXISTS (
        SELECT 1
        FROM public.attendance_correction_requests cr
        WHERE cr.evidence_path = name
          AND (
            public.can_act_as_assigned_manager('attendance.approve', cr.assigned_manager_id, cr.employee_id)
            OR public.can_act_as_assigned_manager('attendance.manage', cr.assigned_manager_id, cr.employee_id)
            OR public.has_employee_permission('attendance.manage', cr.employee_id)
          )
      )
    )
  );

-- 3.10 Organization Structure (0012)
DROP POLICY IF EXISTS business_units_select_auth ON public.business_units;
CREATE POLICY business_units_select_auth ON public.business_units
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND is_active = true)
    OR public.has_operational_permission('organization.view', 'business_unit', id)
    OR public.has_operational_permission('organization.manage', 'business_unit', id)
  );

DROP POLICY IF EXISTS branches_select_auth ON public.branches;
CREATE POLICY branches_select_auth ON public.branches
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND is_active = true)
    OR public.has_operational_permission('organization.view', 'branch', id)
    OR public.has_operational_permission('organization.manage', 'branch', id)
  );

DROP POLICY IF EXISTS job_grades_select_auth ON public.job_grades;
CREATE POLICY job_grades_select_auth ON public.job_grades
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND is_active = true)
    OR public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('organization.manage')
  );

DROP POLICY IF EXISTS job_positions_select_auth ON public.job_positions;
CREATE POLICY job_positions_select_auth ON public.job_positions
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND is_active = true)
    OR public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('organization.manage')
  );

DROP POLICY IF EXISTS employee_assignments_select_own_or_admin ON public.employee_assignments;
CREATE POLICY employee_assignments_select_own_or_admin ON public.employee_assignments
  FOR SELECT TO authenticated
  USING (
    (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR public.has_employee_permission('organization.manage', employee_id)
    OR public.has_employee_permission('employee.manage', employee_id)
  );

DROP POLICY IF EXISTS reporting_lines_select_own_mgr_or_admin ON public.reporting_lines;
CREATE POLICY reporting_lines_select_own_mgr_or_admin ON public.reporting_lines
  FOR SELECT TO authenticated
  USING (
    (
      public.is_active_employee()
      AND (
        employee_id = public.current_employee_id()
        OR manager_employee_id = public.current_employee_id()
      )
    )
    OR public.has_employee_permission('organization.manage', employee_id)
  );

-- ============================================================================
-- 4. MODULE 1 RPCs — EMPLOYEE MANAGEMENT & DOCUMENT REVIEW
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_list_provisioned_profiles()
RETURNS TABLE (
  id uuid,
  role text,
  created_at timestamptz,
  linked_employee_id uuid,
  linked_employee_code text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('employee.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.role,
    p.created_at,
    e.id AS linked_employee_id,
    e.employee_code AS linked_employee_code
  FROM public.profiles p
  LEFT JOIN public.employees e ON e.profile_id = p.id
  ORDER BY p.created_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_department(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.departments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.departments;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_id IS NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'global', NULL) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    IF NOT public.has_operational_permission('organization.manage', 'department', p_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF char_length(v_code) < 1 OR char_length(v_code) > 20 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode departemen harus 1-20 karakter.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama departemen harus 2-100 karakter.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.departments (code, name, is_active)
    VALUES (v_code, v_name, COALESCE(p_is_active, true))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.departments
    SET
      code = v_code,
      name = v_name,
      is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode departemen sudah digunakan.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_employee(
  p_id uuid DEFAULT NULL,
  p_profile_id uuid DEFAULT NULL,
  p_employee_code text DEFAULT NULL,
  p_full_name text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_position text DEFAULT NULL,
  p_hire_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_employment_type text DEFAULT 'permanent',
  p_manager_id uuid DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_employee_code, '')));
  v_name text := trim(COALESCE(p_full_name, ''));
  v_pos text := trim(COALESCE(p_position, ''));
  v_type text := lower(trim(COALESCE(p_employment_type, '')));
  v_dept_active boolean;
  v_existing public.employees;
  v_row public.employees;
  v_has_tx boolean := false;
  v_mgr_status text;
  v_mgr_profile_id uuid;
  v_cycle_found boolean := false;
  v_depth_exceeded boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen wajib dipilih.';
  END IF;

  IF p_id IS NULL THEN
    IF NOT (
      public.has_operational_permission('employee.create', 'department', p_department_id)
      OR public.has_operational_permission('employee.manage', 'department', p_department_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF p_profile_id IS NOT NULL AND NOT public.has_operational_permission('employee.manage', 'department', p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    IF public.current_employee_id() IS NOT NULL AND p_id = public.current_employee_id() THEN
      RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengubah master kepegawaian milik sendiri melalui jalur admin.';
    END IF;
    IF NOT (
      public.has_employee_permission('employee.update', p_id)
      OR public.has_employee_permission('employee.manage', p_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF char_length(v_code) < 2 OR char_length(v_code) > 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode karyawan harus 2-30 karakter.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama lengkap harus 2-100 karakter.';
  END IF;
  IF char_length(v_pos) < 2 OR char_length(v_pos) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jabatan harus 2-100 karakter.';
  END IF;
  IF p_hire_date IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal bergabung wajib diisi.';
  END IF;
  IF p_end_date IS NOT NULL AND p_end_date < p_hire_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal selesai tidak boleh sebelum tanggal bergabung.';
  END IF;
  IF v_type NOT IN ('permanent', 'contract', 'intern') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis kepegawaian tidak valid.';
  END IF;

  SELECT d.is_active INTO v_dept_active
  FROM public.departments d
  WHERE d.id = p_department_id;

  IF v_dept_active IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak ditemukan.';
  END IF;

  IF p_profile_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = p_profile_id AND pr.role = 'employee') THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Akun profil tidak ditemukan atau bukan role employee.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('employee_hierarchy'));

  IF p_manager_id IS NOT NULL THEN
    IF p_id IS NOT NULL AND p_manager_id = p_id THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak dapat menjadi atasan bagi dirinya sendiri.';
    END IF;

    SELECT e.status, e.profile_id
    INTO v_mgr_status, v_mgr_profile_id
    FROM public.employees e
    WHERE e.id = p_manager_id;

    IF v_mgr_status IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Atasan langsung tidak ditemukan.';
    END IF;
    IF v_mgr_status <> 'active' THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Atasan langsung harus berstatus aktif.';
    END IF;
    IF v_mgr_profile_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Atasan langsung harus sudah tertaut ke akun login.';
    END IF;

    IF p_id IS NOT NULL THEN
      WITH RECURSIVE ancestors(id, manager_id, depth) AS (
        SELECT e.id, e.manager_id, 1
        FROM public.employees e
        WHERE e.id = p_manager_id
        UNION ALL
        SELECT parent.id, parent.manager_id, a.depth + 1
        FROM public.employees parent
        JOIN ancestors a ON a.manager_id = parent.id
        WHERE a.depth < 50
      )
      SELECT
        EXISTS (SELECT 1 FROM ancestors WHERE id = p_id),
        EXISTS (SELECT 1 FROM ancestors WHERE depth >= 50)
      INTO v_cycle_found, v_depth_exceeded;

      IF v_cycle_found IS DISTINCT FROM false OR v_depth_exceeded IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Penunjukan atasan menyebabkan siklus hierarki atau melebihi batas kedalaman.';
      END IF;
    END IF;
  END IF;

  IF p_id IS NULL THEN
    IF NOT v_dept_active THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Tidak dapat menambahkan karyawan ke departemen nonaktif.';
    END IF;

    INSERT INTO public.employees (
      profile_id, employee_code, full_name, department_id, position,
      hire_date, end_date, employment_type, status, manager_id
    )
    VALUES (
      p_profile_id, v_code, v_name, p_department_id, v_pos,
      p_hire_date, p_end_date, v_type, 'active', p_manager_id
    )
    RETURNING * INTO v_row;
  ELSE
    SELECT * INTO v_existing
    FROM public.employees e
    WHERE e.id = p_id
    FOR UPDATE;

    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
    END IF;

    IF v_existing.profile_id IS DISTINCT FROM p_profile_id
       AND NOT public.has_employee_permission('employee.manage', p_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;

    IF v_existing.department_id <> p_department_id THEN
      IF NOT (
        public.has_operational_permission('employee.update', 'department', p_department_id)
        OR public.has_operational_permission('employee.manage', 'department', p_department_id)
      ) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      END IF;

      IF NOT v_dept_active THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tujuan sedang nonaktif.';
      END IF;

      IF to_regclass('public.attendances') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.attendances WHERE employee_id = $1)' INTO v_has_tx USING p_id;
        IF v_has_tx THEN
          RAISE EXCEPTION 'VALIDATION_FAILED: Perpindahan departemen ditolak karena karyawan sudah memiliki catatan absensi.';
        END IF;
      END IF;
      IF to_regclass('public.leave_requests') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.leave_requests WHERE employee_id = $1)' INTO v_has_tx USING p_id;
        IF v_has_tx THEN
          RAISE EXCEPTION 'VALIDATION_FAILED: Perpindahan departemen ditolak karena karyawan sudah memiliki pengajuan izin.';
        END IF;
      END IF;
      IF to_regclass('public.payroll_records') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_records WHERE employee_id = $1)' INTO v_has_tx USING p_id;
        IF v_has_tx THEN
          RAISE EXCEPTION 'VALIDATION_FAILED: Perpindahan departemen ditolak karena karyawan sudah memiliki catatan payroll.';
        END IF;
      END IF;
    END IF;

    UPDATE public.employees
    SET
      profile_id = p_profile_id,
      employee_code = v_code,
      full_name = v_name,
      department_id = p_department_id,
      position = v_pos,
      hire_date = p_hire_date,
      end_date = p_end_date,
      employment_type = v_type,
      manager_id = p_manager_id
    WHERE id = p_id
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode karyawan atau akun profil sudah tertaut ke karyawan lain.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_employee_status(
  p_employee_id uuid,
  p_status text
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text := lower(trim(COALESCE(p_status, '')));
  v_existing public.employees;
  v_row public.employees;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_employee_id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.'; END IF;
  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menonaktifkan akun karyawan milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('employee.manage', p_employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_status NOT IN ('active', 'inactive') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Status karyawan tidak valid.';
  END IF;

  SELECT * INTO v_existing
  FROM public.employees e
  WHERE e.id = p_employee_id
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;

  IF v_existing.status = 'inactive' AND v_status = 'active' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Reaktivasi karyawan nonaktif berada di luar ruang lingkup MVP.';
  END IF;

  IF v_existing.status = v_status THEN
    RETURN v_existing;
  END IF;

  UPDATE public.employees
  SET
    status = 'inactive',
    end_date = COALESCE(end_date, GREATEST(hire_date, public.today_wita()))
  WHERE id = p_employee_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_document(
  p_document_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.employee_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.employee_documents;
  v_row public.employee_documents;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_existing
  FROM public.employee_documents ed
  WHERE ed.id = p_document_id
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    IF NOT public.has_any_operational_permission('employee.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Dokumen tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_existing.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat memverifikasi dokumen milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('employee.manage', v_existing.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_decision NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus verified atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;
  IF v_existing.status <> 'pending' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Dokumen ini sudah ditinjau sebelumnya.';
  END IF;

  UPDATE public.employee_documents
  SET
    status = v_decision,
    reviewed_by = v_uid,
    reviewed_at = now(),
    review_note = v_note
  WHERE id = p_document_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 5. MODULE 2 RPCs — ORGANIZATION STRUCTURE (G13B)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_upsert_business_unit(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_head_employee_id uuid DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.business_units
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_desc text := NULLIF(trim(COALESCE(p_description, '')), '');
  v_row public.business_units;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_id IS NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'global', NULL) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    IF NOT public.has_operational_permission('organization.manage', 'business_unit', p_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF char_length(v_code) < 1 OR char_length(v_code) > 24 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode unit bisnis harus 1-24 karakter.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama unit bisnis harus 2-120 karakter.';
  END IF;

  IF p_head_employee_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_head_employee_id AND e.status = 'active') THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kepala unit bisnis harus karyawan aktif.';
    END IF;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.business_units (code, name, description, head_employee_id, is_active)
    VALUES (v_code, v_name, v_desc, p_head_employee_id, COALESCE(p_is_active, true))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.business_units
    SET
      code = v_code,
      name = v_name,
      description = v_desc,
      head_employee_id = p_head_employee_id,
      is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Unit bisnis tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode unit bisnis sudah digunakan.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_branch(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_office_location_id uuid DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_timezone text DEFAULT 'Asia/Makassar',
  p_is_headquarters boolean DEFAULT false,
  p_is_active boolean DEFAULT true
)
RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_tz text := COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), 'Asia/Makassar');
  v_row public.branches;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_id IS NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'global', NULL) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    IF NOT public.has_operational_permission('organization.manage', 'branch', p_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF char_length(v_code) < 1 OR char_length(v_code) > 24 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode cabang harus 1-24 karakter.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama cabang harus 2-120 karakter.';
  END IF;
  IF p_office_location_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.office_locations o WHERE o.id = p_office_location_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor geofence tidak ditemukan.';
    END IF;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.branches (
      office_location_id, code, name, city, address, timezone, is_headquarters, is_active
    )
    VALUES (
      p_office_location_id, v_code, v_name,
      NULLIF(trim(COALESCE(p_city, '')), ''),
      NULLIF(trim(COALESCE(p_address, '')), ''),
      v_tz,
      COALESCE(p_is_headquarters, false),
      COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.branches
    SET
      office_location_id = p_office_location_id,
      code = v_code,
      name = v_name,
      city = NULLIF(trim(COALESCE(p_city, '')), ''),
      address = NULLIF(trim(COALESCE(p_address, '')), ''),
      timezone = v_tz,
      is_headquarters = COALESCE(p_is_headquarters, is_headquarters),
      is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Cabang tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode cabang sudah digunakan.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_department_hierarchy(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_parent_department_id uuid DEFAULT NULL,
  p_business_unit_id uuid DEFAULT NULL,
  p_branch_id uuid DEFAULT NULL,
  p_head_employee_id uuid DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.departments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_cycle boolean := false;
  v_depth_exceeded boolean := false;
  v_row public.departments;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_id IS NULL THEN
    IF p_parent_department_id IS NOT NULL THEN
      IF NOT public.has_operational_permission('organization.manage', 'department', p_parent_department_id) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      END IF;
    ELSIF p_business_unit_id IS NOT NULL THEN
      IF NOT public.has_operational_permission('organization.manage', 'business_unit', p_business_unit_id) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      END IF;
    ELSE
      IF NOT public.has_operational_permission('organization.manage', 'global', NULL) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      END IF;
    END IF;
  ELSE
    IF NOT public.has_operational_permission('organization.manage', 'department', p_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF p_parent_department_id IS NOT NULL
       AND NOT public.has_operational_permission('organization.manage', 'department', p_parent_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF char_length(v_code) < 1 OR char_length(v_code) > 20 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode departemen harus 1-20 karakter.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama departemen harus 2-100 karakter.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('department_hierarchy'));

  IF p_parent_department_id IS NOT NULL THEN
    IF p_id IS NOT NULL AND p_parent_department_id = p_id THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak dapat menjadi induk bagi dirinya sendiri.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.departments d WHERE d.id = p_parent_department_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen induk tidak ditemukan.';
    END IF;

    IF p_id IS NOT NULL THEN
      WITH RECURSIVE dept_ancestors(id, parent_id, depth) AS (
        SELECT d.id, d.parent_department_id, 1
        FROM public.departments d
        WHERE d.id = p_parent_department_id
        UNION ALL
        SELECT p.id, p.parent_department_id, a.depth + 1
        FROM public.departments p
        JOIN dept_ancestors a ON a.parent_id = p.id
        WHERE a.depth < 30
      )
      SELECT
        EXISTS (SELECT 1 FROM dept_ancestors WHERE id = p_id),
        EXISTS (SELECT 1 FROM dept_ancestors WHERE depth >= 30)
      INTO v_cycle, v_depth_exceeded;

      IF v_cycle IS DISTINCT FROM false OR v_depth_exceeded IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Hierarki departemen membentuk siklus atau melebihi batas kedalaman.';
      END IF;
    END IF;
  END IF;

  IF p_business_unit_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.business_units WHERE id = p_business_unit_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Unit bisnis tidak ditemukan.';
  END IF;
  IF p_branch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Cabang tidak ditemukan.';
  END IF;
  IF p_head_employee_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.employees e WHERE e.id = p_head_employee_id AND e.status = 'active'
  ) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kepala departemen harus karyawan aktif.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.departments (
      code, name, parent_department_id, business_unit_id, branch_id, head_employee_id, is_active
    )
    VALUES (
      v_code, v_name, p_parent_department_id, p_business_unit_id, p_branch_id, p_head_employee_id, COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.departments
    SET
      code = v_code,
      name = v_name,
      parent_department_id = p_parent_department_id,
      business_unit_id = p_business_unit_id,
      branch_id = p_branch_id,
      head_employee_id = p_head_employee_id,
      is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode departemen sudah digunakan.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_job_grade(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_grade_level integer DEFAULT 1,
  p_description text DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.job_grades
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.job_grades;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('organization.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF char_length(v_code) < 1 OR char_length(v_code) > 24 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode grade harus 1-24 karakter.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama grade harus 2-100 karakter.';
  END IF;
  IF p_grade_level IS NULL OR p_grade_level < 1 OR p_grade_level > 99 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Level grade harus antara 1 dan 99.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.job_grades (code, name, grade_level, description, is_active)
    VALUES (v_code, v_name, p_grade_level, NULLIF(trim(COALESCE(p_description, '')), ''), COALESCE(p_is_active, true))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.job_grades
    SET
      code = v_code,
      name = v_name,
      grade_level = p_grade_level,
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Grade tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode grade sudah digunakan.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_job_position(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_title text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_business_unit_id uuid DEFAULT NULL,
  p_job_grade_id uuid DEFAULT NULL,
  p_employment_classification text DEFAULT 'staff',
  p_description text DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.job_positions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_title text := trim(COALESCE(p_title, ''));
  v_class text := lower(trim(COALESCE(p_employment_classification, 'staff')));
  v_existing public.job_positions;
  v_row public.job_positions;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_department_id IS NOT NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'department', p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSIF p_business_unit_id IS NOT NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'business_unit', p_business_unit_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    IF NOT public.has_operational_permission('organization.manage', 'global', NULL) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.job_positions WHERE id = p_id;
    IF v_existing.id IS NOT NULL THEN
      IF v_existing.department_id IS NOT NULL AND NOT public.has_operational_permission('organization.manage', 'department', v_existing.department_id) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      ELSIF v_existing.department_id IS NULL AND v_existing.business_unit_id IS NOT NULL AND NOT public.has_operational_permission('organization.manage', 'business_unit', v_existing.business_unit_id) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      ELSIF v_existing.department_id IS NULL AND v_existing.business_unit_id IS NULL AND NOT public.has_operational_permission('organization.manage', 'global', NULL) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      END IF;
    END IF;
  END IF;

  IF char_length(v_code) < 1 OR char_length(v_code) > 24 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode posisi harus 1-24 karakter.';
  END IF;
  IF char_length(v_title) < 2 OR char_length(v_title) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama posisi harus 2-120 karakter.';
  END IF;
  IF v_class NOT IN ('executive', 'managerial', 'specialist', 'staff', 'operational', 'intern') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Klasifikasi posisi tidak valid.';
  END IF;
  IF p_department_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.departments WHERE id = p_department_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak ditemukan.';
  END IF;
  IF p_business_unit_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.business_units WHERE id = p_business_unit_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Unit bisnis tidak ditemukan.';
  END IF;
  IF p_job_grade_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.job_grades WHERE id = p_job_grade_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Grade tidak ditemukan.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.job_positions (
      code, title, department_id, business_unit_id, job_grade_id,
      employment_classification, description, is_active
    )
    VALUES (
      v_code, v_title, p_department_id, p_business_unit_id, p_job_grade_id,
      v_class, NULLIF(trim(COALESCE(p_description, '')), ''), COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.job_positions
    SET
      code = v_code,
      title = v_title,
      department_id = p_department_id,
      business_unit_id = p_business_unit_id,
      job_grade_id = p_job_grade_id,
      employment_classification = v_class,
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Posisi jabatan tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode posisi sudah digunakan.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_employee(
  p_employee_id uuid,
  p_assignment_type text,
  p_department_id uuid,
  p_job_position_id uuid DEFAULT NULL,
  p_job_grade_id uuid DEFAULT NULL,
  p_branch_id uuid DEFAULT NULL,
  p_business_unit_id uuid DEFAULT NULL,
  p_effective_from date DEFAULT NULL,
  p_effective_to date DEFAULT NULL,
  p_allocation_pct integer DEFAULT 100,
  p_note text DEFAULT NULL,
  p_auto_close_previous boolean DEFAULT true
)
RETURNS public.employee_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_type text := lower(trim(COALESCE(p_assignment_type, '')));
  v_from date := COALESCE(p_effective_from, public.today_wita());
  v_today date := public.today_wita();
  v_emp public.employees;
  v_dept public.departments;
  v_pos public.job_positions;
  v_pos_title text;
  v_grade_id uuid;
  v_bu_id uuid;
  v_branch_id uuid;
  v_has_final_payroll boolean := false;
  v_row public.employee_assignments;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_employee_id IS NULL OR p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan dan departemen wajib dipilih.';
  END IF;
  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menetapkan penugasan organisasi untuk diri sendiri.';
  END IF;

  IF NOT (
    public.has_employee_permission('organization.manage', p_employee_id)
    AND public.has_employee_permission('employee.manage', p_employee_id)
    AND (
      public.has_operational_permission('organization.manage', 'department', p_department_id)
      OR (p_branch_id IS NOT NULL AND public.has_operational_permission('organization.manage', 'branch', p_branch_id))
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_type NOT IN ('primary', 'secondary', 'acting') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tipe penugasan harus primary, secondary, atau acting.';
  END IF;
  IF p_effective_to IS NOT NULL AND p_effective_to < v_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal selesai penugasan tidak boleh sebelum tanggal mulai.';
  END IF;
  IF v_type = 'acting' AND p_effective_to IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan acting wajib memiliki tanggal berakhir.';
  END IF;
  IF p_allocation_pct IS NULL OR p_allocation_pct < 1 OR p_allocation_pct > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Persentase alokasi harus antara 1 dan 100.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('employee_org:' || p_employee_id::text));

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id FOR UPDATE;
  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;
  IF v_emp.status <> 'active' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Hanya karyawan aktif yang dapat menerima penugasan baru.';
  END IF;

  SELECT * INTO v_dept FROM public.departments WHERE id = p_department_id;
  IF v_dept.id IS NULL OR NOT v_dept.is_active THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak ditemukan atau sedang nonaktif.';
  END IF;

  IF p_job_position_id IS NOT NULL THEN
    SELECT * INTO v_pos FROM public.job_positions WHERE id = p_job_position_id;
    IF v_pos.id IS NULL OR NOT v_pos.is_active THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Posisi jabatan tidak ditemukan atau nonaktif.';
    END IF;
    v_pos_title := v_pos.title;
    v_grade_id := COALESCE(p_job_grade_id, v_pos.job_grade_id);
  ELSE
    v_pos_title := v_emp.position;
    v_grade_id := p_job_grade_id;
  END IF;

  v_bu_id := COALESCE(p_business_unit_id, v_pos.business_unit_id, v_dept.business_unit_id);
  v_branch_id := COALESCE(p_branch_id, v_dept.branch_id);

  IF v_grade_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.job_grades WHERE id = v_grade_id AND is_active = true) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Job grade tidak ditemukan atau nonaktif.';
  END IF;
  IF v_branch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.branches WHERE id = v_branch_id AND is_active = true) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Cabang tidak ditemukan atau nonaktif.';
  END IF;
  IF v_bu_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.business_units WHERE id = v_bu_id AND is_active = true) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Unit bisnis tidak ditemukan atau nonaktif.';
  END IF;

  IF v_type = 'primary' THEN
    IF to_regclass('public.payroll_periods') IS NOT NULL AND to_regclass('public.payroll_records') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (
        SELECT 1
        FROM public.payroll_records pr
        JOIN public.payroll_periods pp ON pp.id = pr.period_id
        WHERE pr.employee_id = $1
          AND pp.status = ''finalized''
          AND pp.period_end >= $2
      )' INTO v_has_final_payroll USING p_employee_id, v_from;
      IF v_has_final_payroll THEN
        RAISE EXCEPTION 'PERIOD_FINALIZED: Tidak dapat mengubah penugasan utama mundur menembus periode payroll yang sudah final.';
      END IF;
    END IF;

    IF COALESCE(p_auto_close_previous, true) THEN
      UPDATE public.employee_assignments ea
      SET effective_to = v_from - 1
      WHERE ea.employee_id = p_employee_id
        AND ea.assignment_type = 'primary'
        AND ea.is_active = true
        AND ea.effective_from < v_from
        AND (ea.effective_to IS NULL OR ea.effective_to >= v_from);
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.employee_assignments ea
      WHERE ea.employee_id = p_employee_id
        AND ea.assignment_type = v_type
        AND ea.department_id = p_department_id
        AND COALESCE(ea.job_position_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(p_job_position_id, '00000000-0000-0000-0000-000000000000'::uuid)
        AND ea.is_active = true
        AND daterange(ea.effective_from, COALESCE(ea.effective_to, '9999-12-31'::date), '[]')
            && daterange(v_from, COALESCE(p_effective_to, '9999-12-31'::date), '[]')
    ) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan sekunder/acting serupa bertumpang tindih pada rentang tanggal tersebut.';
    END IF;
  END IF;

  INSERT INTO public.employee_assignments (
    employee_id, assignment_type, business_unit_id, department_id, branch_id,
    job_position_id, job_grade_id, position_title_snapshot,
    effective_from, effective_to, allocation_pct, note, is_active
  )
  VALUES (
    p_employee_id, v_type, v_bu_id, p_department_id, v_branch_id,
    p_job_position_id, v_grade_id, v_pos_title,
    v_from, p_effective_to, p_allocation_pct, NULLIF(trim(COALESCE(p_note, '')), ''), true
  )
  RETURNING * INTO v_row;

  IF v_type = 'primary' AND v_today BETWEEN v_from AND COALESCE(p_effective_to, '9999-12-31'::date) THEN
    UPDATE public.employees
    SET
      department_id = p_department_id,
      position = v_pos_title,
      job_position_id = p_job_position_id,
      job_grade_id = v_grade_id,
      home_branch_id = v_branch_id
    WHERE id = p_employee_id;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan utama bertumpang tindih dengan penugasan utama lain pada rentang tanggal tersebut.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_end_employee_assignment(
  p_assignment_id uuid,
  p_effective_to date,
  p_note text DEFAULT NULL
)
RETURNS public.employee_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_curr public.employee_assignments;
  v_today date := public.today_wita();
  v_emp_status text;
  v_has_other_active_primary boolean := false;
  v_row public.employee_assignments;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_assignment_id IS NULL OR p_effective_to IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID penugasan dan tanggal berakhir wajib diisi.';
  END IF;

  SELECT * INTO v_curr FROM public.employee_assignments WHERE id = p_assignment_id;
  IF v_curr.id IS NULL THEN
    IF NOT public.has_any_operational_permission('organization.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_curr.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT (
    public.has_employee_permission('organization.manage', v_curr.employee_id)
    AND public.has_employee_permission('employee.manage', v_curr.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('employee_org:' || v_curr.employee_id::text));

  IF p_effective_to < v_curr.effective_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.';
  END IF;

  IF v_curr.assignment_type = 'primary' THEN
    IF to_regclass('public.payroll_periods') IS NOT NULL AND to_regclass('public.payroll_records') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (
        SELECT 1
        FROM public.payroll_records pr
        JOIN public.payroll_periods pp ON pp.id = pr.period_id
        WHERE pr.employee_id = $1
          AND pp.status = ''finalized''
          AND pp.period_end >= $2
      )' INTO v_has_other_active_primary USING v_curr.employee_id, p_effective_to;
      IF v_has_other_active_primary THEN
        RAISE EXCEPTION 'PERIOD_FINALIZED: Tidak dapat mengakhiri penugasan utama mundur menembus periode payroll yang sudah final.';
      END IF;
    END IF;
    v_has_other_active_primary := false;
  END IF;

  IF v_curr.assignment_type = 'primary' AND p_effective_to < v_today THEN
    SELECT e.status INTO v_emp_status FROM public.employees e WHERE e.id = v_curr.employee_id;
    SELECT EXISTS (
      SELECT 1
      FROM public.employee_assignments ea
      WHERE ea.employee_id = v_curr.employee_id
        AND ea.id <> v_curr.id
        AND ea.assignment_type = 'primary'
        AND ea.is_active = true
        AND v_today BETWEEN ea.effective_from AND COALESCE(ea.effective_to, '9999-12-31'::date)
    ) INTO v_has_other_active_primary;

    IF v_emp_status = 'active' AND NOT v_has_other_active_primary THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan aktif wajib memiliki penugasan utama yang berlaku. Buat penugasan utama baru terlebih dahulu.';
    END IF;
  END IF;

  UPDATE public.employee_assignments
  SET
    effective_to = p_effective_to,
    note = COALESCE(NULLIF(trim(COALESCE(p_note, '')), ''), note)
  WHERE id = p_assignment_id
  RETURNING * INTO v_row;

  IF v_row.assignment_type = 'primary' THEN
    UPDATE public.employees e
    SET
      department_id = COALESCE(act.department_id, e.department_id),
      position = COALESCE(act.position_title_snapshot, e.position),
      job_position_id = act.job_position_id,
      job_grade_id = act.job_grade_id,
      home_branch_id = act.branch_id
    FROM (
      SELECT
        ea.department_id,
        ea.position_title_snapshot,
        ea.job_position_id,
        ea.job_grade_id,
        ea.branch_id
      FROM public.employee_assignments ea
      WHERE ea.employee_id = v_row.employee_id
        AND ea.assignment_type = 'primary'
        AND ea.is_active = true
        AND v_today BETWEEN ea.effective_from AND COALESCE(ea.effective_to, '9999-12-31'::date)
      ORDER BY ea.effective_from DESC
      LIMIT 1
    ) act
    WHERE e.id = v_row.employee_id;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_reporting_line(
  p_id uuid DEFAULT NULL,
  p_employee_id uuid DEFAULT NULL,
  p_manager_employee_id uuid DEFAULT NULL,
  p_line_type text DEFAULT 'solid',
  p_department_id uuid DEFAULT NULL,
  p_effective_from date DEFAULT NULL,
  p_effective_to date DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_is_active boolean DEFAULT true,
  p_auto_close_previous boolean DEFAULT true
)
RETURNS public.reporting_lines
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_type text := lower(trim(COALESCE(p_line_type, 'solid')));
  v_from date := COALESCE(p_effective_from, public.today_wita());
  v_today date := public.today_wita();
  v_emp public.employees;
  v_mgr public.employees;
  v_cycle boolean := false;
  v_depth boolean := false;
  v_row public.reporting_lines;
  v_active_flag boolean := COALESCE(p_is_active, true);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_employee_id IS NULL OR p_manager_employee_id IS NULL THEN
    IF NOT public.has_any_operational_permission('organization.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan dan atasan wajib dipilih.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengubah atasan pelaporan milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('organization.manage', p_employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_employee_id = p_manager_employee_id THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak dapat melapor ke dirinya sendiri.';
  END IF;
  IF v_type NOT IN ('solid', 'dotted') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis garis pelaporan harus solid atau dotted.';
  END IF;
  IF p_effective_to IS NOT NULL AND p_effective_to < v_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal berakhir tidak boleh sebelum tanggal mulai.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('employee_hierarchy'));

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id FOR UPDATE;
  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;

  SELECT * INTO v_mgr FROM public.employees WHERE id = p_manager_employee_id;
  IF v_mgr.id IS NULL OR v_mgr.status <> 'active' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Atasan pelaporan harus karyawan berstatus aktif.';
  END IF;
  IF v_mgr.profile_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Atasan pelaporan harus sudah tertaut ke akun login.';
  END IF;

  IF v_active_flag THEN
    WITH RECURSIVE graph(node_id, depth) AS (
      SELECT p_manager_employee_id, 1
      UNION ALL
      SELECT rl.manager_employee_id, g.depth + 1
      FROM public.reporting_lines rl
      JOIN graph g ON g.node_id = rl.employee_id
      WHERE rl.is_active = true
        AND (p_id IS NULL OR rl.id <> p_id)
        AND daterange(rl.effective_from, COALESCE(rl.effective_to, '9999-12-31'::date), '[]')
            && daterange(v_from, COALESCE(p_effective_to, '9999-12-31'::date), '[]')
        AND g.depth < 50
    )
    SELECT
      EXISTS (SELECT 1 FROM graph WHERE node_id = p_employee_id),
      EXISTS (SELECT 1 FROM graph WHERE depth >= 50)
    INTO v_cycle, v_depth;

    IF v_cycle IS DISTINCT FROM false OR v_depth IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Garis pelaporan menimbulkan siklus hierarki atau melebihi batas kedalaman.';
    END IF;
  END IF;

  IF p_id IS NULL THEN
    IF v_type = 'solid' AND v_active_flag AND COALESCE(p_auto_close_previous, true) THEN
      UPDATE public.reporting_lines rl
      SET effective_to = v_from - 1
      WHERE rl.employee_id = p_employee_id
        AND rl.line_type = 'solid'
        AND rl.is_active = true
        AND rl.effective_from < v_from
        AND (rl.effective_to IS NULL OR rl.effective_to >= v_from);
    END IF;

    INSERT INTO public.reporting_lines (
      employee_id, manager_employee_id, line_type, department_id,
      effective_from, effective_to, note, is_active
    )
    VALUES (
      p_employee_id, p_manager_employee_id, v_type, p_department_id,
      v_from, p_effective_to, NULLIF(trim(COALESCE(p_note, '')), ''), v_active_flag
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.reporting_lines
    SET
      manager_employee_id = p_manager_employee_id,
      line_type = v_type,
      department_id = p_department_id,
      effective_from = v_from,
      effective_to = p_effective_to,
      note = NULLIF(trim(COALESCE(p_note, '')), ''),
      is_active = v_active_flag
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Garis pelaporan tidak ditemukan.';
    END IF;
  END IF;

  IF v_type = 'solid' THEN
    IF v_active_flag AND v_today BETWEEN v_from AND COALESCE(p_effective_to, '9999-12-31'::date) THEN
      UPDATE public.employees
      SET manager_id = p_manager_employee_id
      WHERE id = p_employee_id;
    ELSE
      UPDATE public.employees e
      SET manager_id = (
        SELECT rl.manager_employee_id
        FROM public.reporting_lines rl
        WHERE rl.employee_id = e.id
          AND rl.line_type = 'solid'
          AND rl.is_active = true
          AND v_today BETWEEN rl.effective_from AND COALESCE(rl.effective_to, '9999-12-31'::date)
        ORDER BY rl.effective_from DESC
        LIMIT 1
      )
      WHERE e.id = p_employee_id;
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Garis pelaporan bertumpang tindih atau duplikat pada rentang tanggal tersebut.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_organization_tree(
  p_include_inactive boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := public.today_wita();
  v_is_global boolean := false;
  v_summary jsonb;
  v_bus jsonb;
  v_branches jsonb;
  v_depts jsonb;
  v_grades jsonb;
  v_positions jsonb;
  v_assignments jsonb;
  v_reporting jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('organization.manage')
    OR public.has_any_operational_permission('access_control.view')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_is_global := (
    public.has_operational_permission('organization.view', 'global', NULL)
    OR public.has_operational_permission('organization.manage', 'global', NULL)
    OR public.has_operational_permission('access_control.view', 'global', NULL)
  );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', bu.id,
    'code', bu.code,
    'name', bu.name,
    'description', bu.description,
    'head_employee_id', bu.head_employee_id,
    'head_name', he.full_name,
    'is_active', bu.is_active
  ) ORDER BY bu.code ASC), '[]'::jsonb)
  INTO v_bus
  FROM public.business_units bu
  LEFT JOIN public.employees he ON he.id = bu.head_employee_id
  WHERE (p_include_inactive OR bu.is_active = true)
    AND (
      v_is_global
      OR public.has_operational_permission('organization.view', 'business_unit', bu.id)
      OR public.has_operational_permission('organization.manage', 'business_unit', bu.id)
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', b.id,
    'code', b.code,
    'name', b.name,
    'city', b.city,
    'address', b.address,
    'timezone', b.timezone,
    'office_location_id', b.office_location_id,
    'office_location_name', ol.name,
    'is_headquarters', b.is_headquarters,
    'is_active', b.is_active
  ) ORDER BY b.is_headquarters DESC, b.code ASC), '[]'::jsonb)
  INTO v_branches
  FROM public.branches b
  LEFT JOIN public.office_locations ol ON ol.id = b.office_location_id
  WHERE (p_include_inactive OR b.is_active = true)
    AND (
      v_is_global
      OR public.has_operational_permission('organization.view', 'branch', b.id)
      OR public.has_operational_permission('organization.manage', 'branch', b.id)
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'code', d.code,
    'name', d.name,
    'parent_department_id', d.parent_department_id,
    'business_unit_id', d.business_unit_id,
    'branch_id', d.branch_id,
    'head_employee_id', d.head_employee_id,
    'head_name', he.full_name,
    'is_active', d.is_active,
    'active_assignment_count', (
      SELECT count(*)::integer
      FROM public.employee_assignments ea
      WHERE ea.department_id = d.id
        AND ea.is_active = true
        AND v_today BETWEEN ea.effective_from AND COALESCE(ea.effective_to, '9999-12-31'::date)
    )
  ) ORDER BY d.code ASC), '[]'::jsonb)
  INTO v_depts
  FROM public.departments d
  LEFT JOIN public.employees he ON he.id = d.head_employee_id
  WHERE (p_include_inactive OR d.is_active = true)
    AND (
      v_is_global
      OR public.has_operational_permission('organization.view', 'department', d.id)
      OR public.has_operational_permission('organization.manage', 'department', d.id)
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', jg.id,
    'code', jg.code,
    'name', jg.name,
    'grade_level', jg.grade_level,
    'description', jg.description,
    'is_active', jg.is_active
  ) ORDER BY jg.grade_level ASC, jg.code ASC), '[]'::jsonb)
  INTO v_grades
  FROM public.job_grades jg
  WHERE p_include_inactive OR jg.is_active = true;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', jp.id,
    'code', jp.code,
    'title', jp.title,
    'department_id', jp.department_id,
    'department_name', d.name,
    'business_unit_id', jp.business_unit_id,
    'job_grade_id', jp.job_grade_id,
    'job_grade_code', jg.code,
    'employment_classification', jp.employment_classification,
    'description', jp.description,
    'is_active', jp.is_active
  ) ORDER BY jp.code ASC), '[]'::jsonb)
  INTO v_positions
  FROM public.job_positions jp
  LEFT JOIN public.departments d ON d.id = jp.department_id
  LEFT JOIN public.job_grades jg ON jg.id = jp.job_grade_id
  WHERE (p_include_inactive OR jp.is_active = true)
    AND (
      v_is_global
      OR jp.department_id IS NULL
      OR public.has_operational_permission('organization.view', 'department', jp.department_id)
      OR public.has_operational_permission('organization.manage', 'department', jp.department_id)
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ea.id,
    'employee_id', ea.employee_id,
    'employee_code', e.employee_code,
    'full_name', e.full_name,
    'assignment_type', ea.assignment_type,
    'department_id', ea.department_id,
    'department_name', d.name,
    'branch_id', ea.branch_id,
    'business_unit_id', ea.business_unit_id,
    'job_position_id', ea.job_position_id,
    'job_grade_id', ea.job_grade_id,
    'position_title_snapshot', ea.position_title_snapshot,
    'effective_from', ea.effective_from,
    'effective_to', ea.effective_to,
    'allocation_pct', ea.allocation_pct,
    'is_active', ea.is_active
  ) ORDER BY e.employee_code ASC, ea.assignment_type ASC, ea.effective_from DESC), '[]'::jsonb)
  INTO v_assignments
  FROM public.employee_assignments ea
  JOIN public.employees e ON e.id = ea.employee_id
  JOIN public.departments d ON d.id = ea.department_id
  WHERE ea.is_active = true
    AND (p_include_inactive OR v_today BETWEEN ea.effective_from AND COALESCE(ea.effective_to, '9999-12-31'::date))
    AND (
      v_is_global
      OR public.has_operational_permission('organization.view', 'department', ea.department_id)
      OR public.has_operational_permission('organization.manage', 'department', ea.department_id)
      OR (ea.branch_id IS NOT NULL AND (
        public.has_operational_permission('organization.view', 'branch', ea.branch_id)
        OR public.has_operational_permission('organization.manage', 'branch', ea.branch_id)
      ))
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', rl.id,
    'employee_id', rl.employee_id,
    'employee_code', e.employee_code,
    'employee_name', e.full_name,
    'manager_employee_id', rl.manager_employee_id,
    'manager_code', m.employee_code,
    'manager_name', m.full_name,
    'line_type', rl.line_type,
    'department_id', rl.department_id,
    'effective_from', rl.effective_from,
    'effective_to', rl.effective_to,
    'is_active', rl.is_active
  ) ORDER BY e.employee_code ASC, rl.line_type ASC), '[]'::jsonb)
  INTO v_reporting
  FROM public.reporting_lines rl
  JOIN public.employees e ON e.id = rl.employee_id
  JOIN public.employees m ON m.id = rl.manager_employee_id
  WHERE rl.is_active = true
    AND (p_include_inactive OR v_today BETWEEN rl.effective_from AND COALESCE(rl.effective_to, '9999-12-31'::date))
    AND (
      v_is_global
      OR public.has_employee_permission('organization.view', rl.employee_id)
      OR public.has_employee_permission('organization.manage', rl.employee_id)
    );

  SELECT jsonb_build_object(
    'total_business_units', jsonb_array_length(v_bus),
    'total_branches', jsonb_array_length(v_branches),
    'total_departments', jsonb_array_length(v_depts),
    'total_positions', jsonb_array_length(v_positions),
    'total_active_assignments', jsonb_array_length(v_assignments)
  ) INTO v_summary;

  RETURN jsonb_build_object(
    'summary', v_summary,
    'business_units', v_bus,
    'branches', v_branches,
    'departments', v_depts,
    'job_grades', v_grades,
    'job_positions', v_positions,
    'active_assignments', v_assignments,
    'reporting_lines', v_reporting
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_employee_assignment_history(
  p_employee_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_assignments jsonb;
  v_reporting jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_employee_id IS NULL THEN
    IF NOT public.has_any_operational_permission('organization.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: ID karyawan wajib diisi.';
  END IF;

  IF NOT (
    public.has_employee_permission('organization.manage', p_employee_id)
    OR public.has_employee_permission('employee.manage', p_employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ea.id,
    'employee_id', ea.employee_id,
    'assignment_type', ea.assignment_type,
    'department_id', ea.department_id,
    'department_name', d.name,
    'branch_id', ea.branch_id,
    'branch_name', b.name,
    'business_unit_id', ea.business_unit_id,
    'business_unit_name', bu.name,
    'job_position_id', ea.job_position_id,
    'job_grade_id', ea.job_grade_id,
    'job_grade_code', jg.code,
    'position_title_snapshot', ea.position_title_snapshot,
    'effective_from', ea.effective_from,
    'effective_to', ea.effective_to,
    'allocation_pct', ea.allocation_pct,
    'note', ea.note,
    'is_active', ea.is_active,
    'created_at', ea.created_at
  ) ORDER BY ea.effective_from DESC, ea.created_at DESC), '[]'::jsonb)
  INTO v_assignments
  FROM public.employee_assignments ea
  JOIN public.departments d ON d.id = ea.department_id
  LEFT JOIN public.branches b ON b.id = ea.branch_id
  LEFT JOIN public.business_units bu ON bu.id = ea.business_unit_id
  LEFT JOIN public.job_grades jg ON jg.id = ea.job_grade_id
  WHERE ea.employee_id = p_employee_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', rl.id,
    'employee_id', rl.employee_id,
    'manager_employee_id', rl.manager_employee_id,
    'manager_code', m.employee_code,
    'manager_name', m.full_name,
    'line_type', rl.line_type,
    'department_id', rl.department_id,
    'effective_from', rl.effective_from,
    'effective_to', rl.effective_to,
    'note', rl.note,
    'is_active', rl.is_active,
    'created_at', rl.created_at
  ) ORDER BY rl.effective_from DESC, rl.created_at DESC), '[]'::jsonb)
  INTO v_reporting
  FROM public.reporting_lines rl
  JOIN public.employees m ON m.id = rl.manager_employee_id
  WHERE rl.employee_id = p_employee_id;

  RETURN jsonb_build_object(
    'assignments', v_assignments,
    'reporting_lines', v_reporting
  );
END;
$$;

-- ============================================================================
-- 6. MODULE 3 RPCs — ATTENDANCE, SCHEDULING & ATTENDANCE CORRECTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_set_office(
  p_name text,
  p_latitude double precision,
  p_longitude double precision,
  p_radius_m integer DEFAULT 100,
  p_work_start time DEFAULT '08:00:00',
  p_work_end time DEFAULT '17:00:00',
  p_late_grace_minutes integer DEFAULT 0
)
RETURNS public.office_locations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_id uuid;
  v_row public.office_locations;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('attendance.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama kantor harus 2-120 karakter.';
  END IF;
  IF p_latitude IS NULL OR p_latitude < -90 OR p_latitude > 90 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Latitude harus di antara -90 dan 90.';
  END IF;
  IF p_longitude IS NULL OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Longitude harus di antara -180 dan 180.';
  END IF;
  IF p_radius_m IS NULL OR p_radius_m < 50 OR p_radius_m > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Radius absensi harus 50-500 meter.';
  END IF;
  IF p_work_start IS NULL OR p_work_end IS NULL OR p_work_start >= p_work_end THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jam masuk harus sebelum jam pulang.';
  END IF;
  IF p_late_grace_minutes IS NULL OR p_late_grace_minutes < 0 OR p_late_grace_minutes > 60 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Toleransi keterlambatan harus 0-60 menit.';
  END IF;

  SELECT id INTO v_existing_id
  FROM public.office_locations
  WHERE is_active = true
  LIMIT 1
  FOR UPDATE;

  IF v_existing_id IS NULL THEN
    INSERT INTO public.office_locations (
      name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active
    )
    VALUES (
      v_name, p_latitude, p_longitude, p_radius_m, p_work_start, p_work_end, p_late_grace_minutes, true
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.office_locations
    SET
      name = v_name,
      latitude = p_latitude,
      longitude = p_longitude,
      radius_m = p_radius_m,
      work_start = p_work_start,
      work_end = p_work_end,
      late_grace_minutes = p_late_grace_minutes
    WHERE id = v_existing_id
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_workforce_policy(
  p_id uuid,
  p_code text,
  p_name text,
  p_default_grace_minutes integer,
  p_default_break_minutes integer,
  p_default_break_is_paid boolean,
  p_allow_flexible_shifts boolean,
  p_default_flex_window_minutes integer,
  p_max_daily_overtime_minutes integer,
  p_max_weekly_overtime_minutes integer,
  p_allow_self_correction boolean,
  p_correction_window_days integer,
  p_is_active boolean
)
RETURNS public.workforce_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.workforce_policies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('attendance.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan harus huruf kecil/angka/underscore.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan harus 2-100 karakter.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.workforce_policies (
      code, name, default_grace_minutes, default_break_minutes, default_break_is_paid,
      allow_flexible_shifts, default_flex_window_minutes, max_daily_overtime_minutes,
      max_weekly_overtime_minutes, allow_self_correction, correction_window_days,
      is_active, created_by
    )
    VALUES (
      v_code, v_name, COALESCE(p_default_grace_minutes, 0), COALESCE(p_default_break_minutes, 60),
      COALESCE(p_default_break_is_paid, false), COALESCE(p_allow_flexible_shifts, true),
      COALESCE(p_default_flex_window_minutes, 60), COALESCE(p_max_daily_overtime_minutes, 240),
      COALESCE(p_max_weekly_overtime_minutes, 1080), COALESCE(p_allow_self_correction, true),
      COALESCE(p_correction_window_days, 7), COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.workforce_policies
    SET
      name = v_name,
      default_grace_minutes = COALESCE(p_default_grace_minutes, 0),
      default_break_minutes = COALESCE(p_default_break_minutes, 60),
      default_break_is_paid = COALESCE(p_default_break_is_paid, false),
      allow_flexible_shifts = COALESCE(p_allow_flexible_shifts, true),
      default_flex_window_minutes = COALESCE(p_default_flex_window_minutes, 60),
      max_daily_overtime_minutes = COALESCE(p_max_daily_overtime_minutes, 240),
      max_weekly_overtime_minutes = COALESCE(p_max_weekly_overtime_minutes, 1080),
      allow_self_correction = COALESCE(p_allow_self_correction, true),
      correction_window_days = COALESCE(p_correction_window_days, 7),
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan tenaga kerja tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_shift(
  p_id uuid,
  p_code text,
  p_name text,
  p_start_time time,
  p_end_time time,
  p_is_overnight boolean,
  p_is_flexible boolean,
  p_flex_window_minutes integer,
  p_break_minutes integer,
  p_break_is_paid boolean,
  p_grace_minutes integer,
  p_is_active boolean
)
RETURNS public.shifts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := trim(COALESCE(p_code, ''));
  v_name text := trim(COALESCE(p_name, ''));
  v_overnight boolean;
  v_flex_win integer;
  v_gross_mins integer;
  v_expected_mins integer;
  v_row public.shifts;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('attendance.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_code !~ '^[a-zA-Z0-9_-]{2,30}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode shift harus 2-30 karakter alfanumerik/dash/underscore.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama shift harus 2-100 karakter.';
  END IF;
  IF p_start_time IS NULL OR p_end_time IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jam mulai dan selesai shift wajib diisi.';
  END IF;

  v_overnight := COALESCE(p_is_overnight, false) OR (p_end_time <= p_start_time);
  v_flex_win := CASE WHEN COALESCE(p_is_flexible, false) THEN COALESCE(p_flex_window_minutes, 0) ELSE 0 END;

  IF COALESCE(p_is_flexible, false) AND v_flex_win <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Shift fleksibel wajib memiliki jendela fleksibilitas > 0 menit.';
  END IF;

  v_gross_mins := CASE
    WHEN v_overnight THEN ((EXTRACT(EPOCH FROM (p_end_time - p_start_time)) / 60.0)::integer + 1440)
    ELSE (EXTRACT(EPOCH FROM (p_end_time - p_start_time)) / 60.0)::integer
  END;

  v_expected_mins := v_gross_mins - CASE WHEN COALESCE(p_break_is_paid, false) THEN 0 ELSE COALESCE(p_break_minutes, 0) END;
  IF v_expected_mins < 60 OR v_expected_mins > 1440 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Durasi kerja efektif shift harus antara 60 dan 1440 menit.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.shifts (
      code, name, start_time, end_time, is_overnight, is_flexible,
      flex_window_minutes, break_minutes, break_is_paid, grace_minutes,
      expected_work_minutes, is_active, created_by
    )
    VALUES (
      v_code, v_name, p_start_time, p_end_time, v_overnight, COALESCE(p_is_flexible, false),
      v_flex_win, COALESCE(p_break_minutes, 0), COALESCE(p_break_is_paid, false),
      COALESCE(p_grace_minutes, 0), v_expected_mins, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.shifts
    SET
      code = v_code,
      name = v_name,
      start_time = p_start_time,
      end_time = p_end_time,
      is_overnight = v_overnight,
      is_flexible = COALESCE(p_is_flexible, false),
      flex_window_minutes = v_flex_win,
      break_minutes = COALESCE(p_break_minutes, 0),
      break_is_paid = COALESCE(p_break_is_paid, false),
      grace_minutes = COALESCE(p_grace_minutes, 0),
      expected_work_minutes = v_expected_mins,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Shift tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_shift_template(
  p_id uuid,
  p_code text,
  p_name text,
  p_cycle_days integer,
  p_description text,
  p_is_active boolean,
  p_slots jsonb
)
RETURNS public.shift_templates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := trim(COALESCE(p_code, ''));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.shift_templates;
  v_item jsonb;
  v_offset integer;
  v_shift_id uuid;
  v_off boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('attendance.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_code !~ '^[a-zA-Z0-9_-]{2,40}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode template tidak valid.';
  END IF;
  IF p_cycle_days NOT IN (7, 14, 28) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Siklus template harus 7, 14, atau 28 hari.';
  END IF;
  IF p_slots IS NULL OR jsonb_typeof(p_slots) <> 'array' OR jsonb_array_length(p_slots) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Slot jadwal template wajib diisi.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.shift_templates (code, name, cycle_days, description, is_active, created_by)
    VALUES (
      v_code, v_name, p_cycle_days, NULLIF(trim(COALESCE(p_description, '')), ''),
      COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.shift_templates
    SET
      code = v_code,
      name = v_name,
      cycle_days = p_cycle_days,
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Template shift tidak ditemukan.';
    END IF;

    DELETE FROM public.shift_template_slots WHERE template_id = v_row.id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_slots)
  LOOP
    v_offset := (v_item->>'day_offset')::integer;
    v_off := COALESCE((v_item->>'is_day_off')::boolean, false);
    v_shift_id := NULLIF(trim(COALESCE(v_item->>'shift_id', '')), '')::uuid;

    IF v_offset < 0 OR v_offset >= p_cycle_days THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: day_offset di luar siklus template.';
    END IF;

    INSERT INTO public.shift_template_slots (template_id, day_offset, shift_id, is_day_off)
    VALUES (v_row.id, v_offset, CASE WHEN v_off THEN NULL ELSE v_shift_id END, v_off);
  END LOOP;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_employee_schedule(
  p_employee_id uuid,
  p_work_date date,
  p_shift_id uuid,
  p_is_day_off boolean DEFAULT false,
  p_note text DEFAULT NULL,
  p_allow_overwrite boolean DEFAULT true
)
RETURNS public.employee_schedules
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_employee_id IS NULL THEN
    IF NOT public.has_any_operational_permission('attendance.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;
  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menetapkan jadwal shift milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('attendance.manage', p_employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF p_work_date IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal jadwal wajib diisi.';
  END IF;

  RETURN public.internal_upsert_employee_schedule(
    v_uid, p_employee_id, p_work_date, p_shift_id, NULL,
    COALESCE(p_is_day_off, false), 'manual', p_note, COALESCE(p_allow_overwrite, true)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_generate_schedules_from_template(
  p_template_id uuid,
  p_start_date date,
  p_end_date date,
  p_employee_id uuid DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_overwrite boolean DEFAULT false,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tpl public.shift_templates;
  v_emp record;
  v_d date;
  v_offset integer;
  v_slot public.shift_template_slots;
  v_source text;
  v_created_or_updated integer := 0;
  v_skipped integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_employee_id IS NULL AND p_department_id IS NULL THEN
    IF NOT public.has_any_operational_permission('attendance.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih karyawan atau departemen target.';
  END IF;

  IF p_employee_id IS NOT NULL THEN
    IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF NOT public.has_employee_permission('attendance.manage', p_employee_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;
  IF p_department_id IS NOT NULL THEN
    IF NOT public.has_operational_permission('attendance.manage', 'department', p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date OR (p_end_date - p_start_date + 1) > 93 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang generate jadwal tidak valid (maks 93 hari).';
  END IF;

  SELECT * INTO v_tpl FROM public.shift_templates WHERE id = p_template_id AND is_active = true;
  IF v_tpl.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Template shift tidak ditemukan atau tidak aktif.';
  END IF;

  v_source := CASE WHEN p_employee_id IS NULL THEN 'department' ELSE 'template_rotation' END;

  FOR v_emp IN
    SELECT e.id
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.status = 'active'
      AND COALESCE(p.role, 'employee') = 'employee'
      AND (p_employee_id IS NULL OR e.id = p_employee_id)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
      AND (public.current_employee_id() IS NULL OR e.id <> public.current_employee_id())
    ORDER BY e.id ASC
  LOOP
    FOR v_d IN SELECT d::date FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d LOOP
      v_offset := ((v_d - p_start_date) % v_tpl.cycle_days);
      SELECT * INTO v_slot
      FROM public.shift_template_slots s
      WHERE s.template_id = v_tpl.id AND s.day_offset = v_offset;

      IF v_slot.id IS NULL THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      IF NOT p_overwrite AND EXISTS (
        SELECT 1 FROM public.employee_schedules es WHERE es.employee_id = v_emp.id AND es.work_date = v_d
      ) THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      PERFORM public.internal_upsert_employee_schedule(
        v_uid, v_emp.id, v_d, v_slot.shift_id, v_tpl.id,
        v_slot.is_day_off, v_source, COALESCE(p_note, 'Generate template ' || v_tpl.code), true
      );
      v_created_or_updated := v_created_or_updated + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('applied', v_created_or_updated, 'skipped', v_skipped);
END;
$$;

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
  v_actor_emp_id uuid;
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_log_note text;
  v_existing public.attendance_correction_requests;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_actor_emp_id := public.current_employee_id();

  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.'; END IF;
  IF v_existing.employee_id = v_actor_emp_id THEN RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menyetujui pengajuan sendiri.'; END IF;

  IF NOT (
    public.can_act_as_assigned_manager('attendance.approve', v_existing.assigned_manager_id, v_existing.employee_id)
    OR public.can_act_as_assigned_manager('attendance.manage', v_existing.assigned_manager_id, v_existing.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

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

  v_log_note := CASE
    WHEN v_actor_emp_id IS DISTINCT FROM v_existing.assigned_manager_id THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]')
    ELSE v_note
  END;

  INSERT INTO public.attendance_correction_logs (
    correction_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (v_row.id, v_uid, 'manager', v_decision, v_log_note);

  RETURN v_row;
END;
$$;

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
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  RETURN QUERY
  SELECT
    c.id, c.employee_id, e.employee_code, e.full_name,
    c.work_date, c.correction_type,
    c.original_check_in_at, c.original_check_out_at,
    c.proposed_check_in_at, c.proposed_check_out_at,
    c.reason, c.evidence_path, c.status, c.approval_stage, c.manager_note, c.created_at
  FROM public.attendance_correction_requests c
  JOIN public.employees e ON e.id = c.employee_id
  WHERE public.can_act_as_assigned_manager('attendance.approve', c.assigned_manager_id, c.employee_id)
     OR public.can_act_as_assigned_manager('attendance.manage', c.assigned_manager_id, c.employee_id)
  ORDER BY (c.status = 'pending' AND c.approval_stage = 'manager') DESC, c.created_at DESC;
END;
$$;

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
  v_req public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_req FROM public.attendance_correction_requests WHERE id = p_correction_id;
  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.';
  END IF;

  IF NOT (
    (public.is_active_employee() AND v_req.employee_id = v_emp_id)
    OR public.can_act_as_assigned_manager('attendance.approve', v_req.assigned_manager_id, v_req.employee_id)
    OR public.can_act_as_assigned_manager('attendance.manage', v_req.assigned_manager_id, v_req.employee_id)
    OR public.has_employee_permission('attendance.manage', v_req.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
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

-- ============================================================================
-- 7. MODULE 4 RPCs — LEAVE MANAGEMENT & BALANCE LEDGER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.manager_review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_emp_id uuid;
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_log_note text;
  v_existing public.leave_requests;
  v_next_status text;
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

  v_actor_emp_id := public.current_employee_id();
  IF v_actor_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_decision NOT IN ('approved', 'rejected', 'returned') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan atasan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('rejected', 'returned') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter saat menolak atau mengembalikan.';
  END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  IF v_existing.employee_id = v_actor_emp_id
     OR NOT public.can_act_as_assigned_manager('leave.approve', v_existing.assigned_manager_id, v_existing.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  IF v_decision = 'approved' THEN
    v_next_status := 'pending';
    v_next_stage := 'hr';
  ELSIF v_decision = 'returned' THEN
    v_next_status := 'pending';
    v_next_stage := 'returned';
  ELSE
    v_next_status := 'rejected';
    v_next_stage := 'completed';
  END IF;

  UPDATE public.leave_requests
  SET
    status = v_next_status,
    approval_stage = v_next_stage,
    manager_reviewed_by = v_uid,
    manager_reviewed_at = now(),
    manager_note = v_note
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  v_log_note := CASE
    WHEN v_actor_emp_id IS DISTINCT FROM v_existing.assigned_manager_id THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]')
    ELSE v_note
  END;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'manager', v_decision, v_log_note
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_manager_leave_requests()
RETURNS TABLE (
  id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  leave_type text,
  start_date date,
  end_date date,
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
  v_actor_emp_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_actor_emp_id := public.current_employee_id();
  IF v_actor_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  RETURN QUERY
  SELECT
    lr.id,
    lr.employee_id,
    e.employee_code,
    e.full_name,
    lr.leave_type,
    lr.start_date,
    lr.end_date,
    lr.reason,
    lr.evidence_path,
    lr.status,
    lr.approval_stage,
    lr.manager_note,
    lr.created_at
  FROM public.leave_requests lr
  JOIN public.employees e ON e.id = lr.employee_id
  WHERE lr.employee_id <> v_actor_emp_id
    AND public.can_act_as_assigned_manager('leave.approve', lr.assigned_manager_id, lr.employee_id)
  ORDER BY
    CASE WHEN lr.status = 'pending' AND lr.approval_stage = 'manager' THEN 0 ELSE 1 END,
    lr.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_leave_approval_logs(p_leave_id uuid)
RETURNS TABLE (
  id uuid,
  leave_request_id uuid,
  actor_role_label text,
  action text,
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
  v_req public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_req FROM public.leave_requests lr WHERE lr.id = p_leave_id;
  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  IF NOT (
    (public.is_active_employee() AND v_req.employee_id = v_emp_id)
    OR public.can_act_as_assigned_manager('leave.approve', v_req.assigned_manager_id, v_req.employee_id)
    OR public.has_employee_permission('leave.manage', v_req.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT
    l.id,
    l.leave_request_id,
    l.actor_role_label,
    l.action,
    l.note,
    l.created_at
  FROM public.leave_approval_logs l
  WHERE l.leave_request_id = p_leave_id
  ORDER BY l.created_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_escalate_leave_to_hr(
  p_leave_id uuid,
  p_note text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.leave_requests;
  v_mgr_status text;
  v_mgr_profile uuid;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    IF NOT public.has_any_operational_permission('leave.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_existing.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT public.has_employee_permission('leave.manage', v_existing.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  IF v_existing.assigned_manager_id IS NOT NULL THEN
    SELECT e.status, e.profile_id
    INTO v_mgr_status, v_mgr_profile
    FROM public.employees e
    WHERE e.id = v_existing.assigned_manager_id;

    IF v_mgr_status = 'active' AND v_mgr_profile IS NOT NULL THEN
      RAISE EXCEPTION 'INVALID_STATUS: Atasan langsung masih aktif; eskalasi hanya untuk atasan nonaktif.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  UPDATE public.leave_requests
  SET approval_stage = 'hr'
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'hr', 'escalated', COALESCE(v_note, 'Dieskalasi ke HR karena atasan tidak aktif.')
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_leave_type(
  p_id uuid,
  p_code text,
  p_name text,
  p_description text,
  p_is_paid boolean,
  p_deducts_balance boolean,
  p_requires_evidence boolean,
  p_evidence_required_after_days integer,
  p_max_days_per_request integer,
  p_is_active boolean
)
RETURNS public.leave_types
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.leave_types;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('leave.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode jenis izin harus huruf kecil/angka/underscore (2-50 karakter).';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama jenis izin harus 2-80 karakter.';
  END IF;
  IF p_max_days_per_request IS NULL OR p_max_days_per_request NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Maksimal hari per pengajuan harus antara 1 dan 30.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.leave_types (
      code, name, description, is_paid, deducts_balance, requires_evidence,
      evidence_required_after_days, max_days_per_request, is_system, is_active
    )
    VALUES (
      v_code, v_name, NULLIF(trim(COALESCE(p_description, '')), ''),
      COALESCE(p_is_paid, true), COALESCE(p_deducts_balance, false),
      COALESCE(p_requires_evidence, false), p_evidence_required_after_days,
      p_max_days_per_request, false, COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.leave_types
    SET
      code = v_code,
      name = v_name,
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      is_paid = COALESCE(p_is_paid, true),
      deducts_balance = COALESCE(p_deducts_balance, false),
      requires_evidence = COALESCE(p_requires_evidence, false),
      evidence_required_after_days = p_evidence_required_after_days,
      max_days_per_request = p_max_days_per_request,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_leave_policy(
  p_id uuid,
  p_policy_code text,
  p_leave_type_id uuid,
  p_name text,
  p_effective_from date,
  p_effective_to date,
  p_annual_entitlement_days numeric,
  p_accrual_method text,
  p_proration_cutoff_day integer,
  p_require_full_month_end boolean,
  p_rounding_mode text,
  p_allow_carry_forward boolean,
  p_max_carry_forward_days numeric,
  p_carry_forward_expiry_months integer,
  p_allow_negative_balance boolean,
  p_is_active boolean,
  p_eligibilities jsonb DEFAULT '[]'::jsonb
)
RETURNS public.leave_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_policy_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing public.leave_policies;
  v_next_ver integer;
  v_row public.leave_policies;
  v_item jsonb;
  v_emp_types text[];
  v_min_tenure integer;
  v_dept_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('leave.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF COALESCE(p_allow_negative_balance, false) = true THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Saldo negatif belum didukung pada rilis ini.';
  END IF;
  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan tidak valid.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan harus 2-100 karakter.';
  END IF;
  IF p_effective_from IS NULL OR (p_effective_to IS NOT NULL AND p_effective_to < p_effective_from) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif kebijakan tidak valid.';
  END IF;
  IF p_annual_entitlement_days IS NULL OR p_annual_entitlement_days < 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kuota tahunan tidak valid.';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.leave_policies WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan.';
    END IF;
  END IF;

  IF p_id IS NOT NULL AND NOT public.policy_is_used(p_id) THEN
    UPDATE public.leave_policies
    SET
      policy_code = v_code,
      leave_type_id = p_leave_type_id,
      name = v_name,
      effective_from = p_effective_from,
      effective_to = p_effective_to,
      annual_entitlement_days = p_annual_entitlement_days,
      accrual_method = p_accrual_method,
      proration_cutoff_day = COALESCE(p_proration_cutoff_day, 15),
      require_full_month_end = COALESCE(p_require_full_month_end, true),
      rounding_mode = COALESCE(p_rounding_mode, 'half_up_2dp'),
      allow_carry_forward = COALESCE(p_allow_carry_forward, false),
      max_carry_forward_days = CASE WHEN COALESCE(p_allow_carry_forward, false) THEN COALESCE(p_max_carry_forward_days, 0) ELSE 0 END,
      carry_forward_expiry_months = CASE WHEN COALESCE(p_allow_carry_forward, false) THEN p_carry_forward_expiry_months ELSE NULL END,
      allow_negative_balance = false,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    DELETE FROM public.leave_policy_eligibilities WHERE policy_id = v_row.id;
  ELSE
    SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_ver
    FROM public.leave_policies
    WHERE policy_code = v_code;

    INSERT INTO public.leave_policies (
      policy_code, version, leave_type_id, name, effective_from, effective_to,
      annual_entitlement_days, accrual_method, proration_cutoff_day, require_full_month_end,
      rounding_mode, allow_carry_forward, max_carry_forward_days, carry_forward_expiry_months,
      allow_negative_balance, is_active, created_by
    )
    VALUES (
      v_code, v_next_ver, p_leave_type_id, v_name, p_effective_from, p_effective_to,
      p_annual_entitlement_days, p_accrual_method, COALESCE(p_proration_cutoff_day, 15),
      COALESCE(p_require_full_month_end, true), COALESCE(p_rounding_mode, 'half_up_2dp'),
      COALESCE(p_allow_carry_forward, false),
      CASE WHEN COALESCE(p_allow_carry_forward, false) THEN COALESCE(p_max_carry_forward_days, 0) ELSE 0 END,
      CASE WHEN COALESCE(p_allow_carry_forward, false) THEN p_carry_forward_expiry_months ELSE NULL END,
      false, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  END IF;

  IF p_eligibilities IS NOT NULL AND jsonb_typeof(p_eligibilities) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_eligibilities)
    LOOP
      SELECT array_agg(val) INTO v_emp_types
      FROM jsonb_array_elements_text(COALESCE(v_item->'employment_types', '["permanent"]'::jsonb)) AS val;

      v_min_tenure := COALESCE((v_item->>'min_tenure_months')::integer, 0);
      v_dept_id := NULLIF(trim(COALESCE(v_item->>'department_id', '')), '')::uuid;

      INSERT INTO public.leave_policy_eligibilities (policy_id, employment_types, min_tenure_months, department_id)
      VALUES (v_row.id, v_emp_types, v_min_tenure, v_dept_id);
    END LOOP;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_employee_leave_policy(
  p_employee_id uuid,
  p_policy_id uuid,
  p_effective_from date,
  p_effective_to date DEFAULT NULL
)
RETURNS public.employee_leave_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_pol public.leave_policies;
  v_row public.employee_leave_policies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_employee_id IS NULL THEN
    IF NOT public.has_any_operational_permission('leave.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;
  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menetapkan kebijakan cuti untuk diri sendiri.';
  END IF;
  IF NOT public.has_employee_permission('leave.manage', p_employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF p_effective_from IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif wajib diisi.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || p_employee_id::text));

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id;
  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;

  SELECT * INTO v_pol FROM public.leave_policies WHERE id = p_policy_id;
  IF v_pol.id IS NULL OR NOT v_pol.is_active THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan atau tidak aktif.';
  END IF;

  IF NOT public.is_employee_eligible_for_policy(v_emp, v_pol.id, p_effective_from) THEN
    RAISE EXCEPTION 'ELIGIBILITY_FAILED: Karyawan tidak memenuhi syarat kelayakan kebijakan pada tanggal efektif tersebut.';
  END IF;

  INSERT INTO public.employee_leave_policies (
    employee_id, leave_type_id, policy_id, effective_from, effective_to, assigned_by
  )
  VALUES (
    p_employee_id, v_pol.leave_type_id, v_pol.id, p_effective_from, p_effective_to, v_uid
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_attach_leave_policy_snapshot(
  p_leave_id uuid,
  p_employee_leave_policy_id uuid
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_lr public.leave_requests;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_lr FROM public.leave_requests WHERE id = p_leave_id FOR UPDATE;
  IF v_lr.id IS NULL THEN
    IF NOT public.has_any_operational_permission('leave.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_lr.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT public.has_employee_permission('leave.manage', v_lr.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_lr.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_lr.employee_id::text));

  SELECT * INTO v_assign FROM public.employee_leave_policies WHERE id = p_employee_leave_policy_id;
  IF v_assign.id IS NULL OR v_assign.employee_id <> v_lr.employee_id OR v_assign.leave_type_id <> v_lr.leave_type_id THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan kebijakan tidak sesuai dengan karyawan atau jenis cuti.';
  END IF;

  SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_assign.policy_id;
  IF v_pol.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan.';
  END IF;

  IF v_lr.start_date < v_assign.effective_from
     OR (v_assign.effective_to IS NOT NULL AND v_lr.end_date > v_assign.effective_to)
     OR v_lr.start_date < v_pol.effective_from
     OR (v_pol.effective_to IS NOT NULL AND v_lr.end_date > v_pol.effective_to) THEN
    RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
  END IF;

  UPDATE public.leave_requests
  SET
    policy_id = v_assign.policy_id,
    employee_leave_policy_id = v_assign.id
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_adjust_leave_balance(
  p_employee_id uuid,
  p_leave_type_id uuid,
  p_entry_type text,
  p_delta_days numeric,
  p_effective_date date,
  p_note text,
  p_expires_at date DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.leave_balance_ledger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_type text := lower(trim(COALESCE(p_entry_type, '')));
  v_note text := trim(COALESCE(p_note, ''));
  v_idem text;
  v_hash text;
  v_existing public.leave_balance_ledger;
  v_row public.leave_balance_ledger;
  v_rem numeric(6,2);
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_lot record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_employee_id IS NULL THEN
    IF NOT public.has_any_operational_permission('leave.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;
  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menyesuaikan saldo cuti milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('leave.manage', p_employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_type NOT IN ('opening_balance', 'hr_adjustment') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: entry_type harus opening_balance atau hr_adjustment.';
  END IF;
  IF p_delta_days IS NULL OR p_delta_days = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: delta_days tidak boleh 0.';
  END IF;
  IF v_type = 'opening_balance' AND p_delta_days < 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: opening_balance harus positif.';
  END IF;
  IF p_effective_date IS NULL OR char_length(v_note) < 5 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif dan catatan (min 5 karakter) wajib diisi.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || p_employee_id::text));

  v_idem := COALESCE(
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    v_type || ':' || p_employee_id::text || ':' || p_leave_type_id::text || ':' || p_effective_date::text || ':' || gen_random_uuid()::text
  );
  v_hash := md5(p_employee_id::text || '|' || p_leave_type_id::text || '|' || v_type || '|' || p_delta_days::text || '|' || p_effective_date::text || '|' || COALESCE(p_expires_at::text, ''));

  SELECT * INTO v_existing FROM public.leave_balance_ledger WHERE idempotency_key = v_idem;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.payload_hash = v_hash THEN
      RETURN v_existing;
    END IF;
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;

  IF p_delta_days < 0 THEN
    v_need := ABS(p_delta_days);
    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0)
    INTO v_rem
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = p_employee_id
      AND c.leave_type_id = p_leave_type_id
      AND c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_effective_date
      AND (c.expires_at IS NULL OR c.expires_at >= p_effective_date);

    IF v_rem < v_need THEN
      RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
    END IF;
  END IF;

  INSERT INTO public.leave_balance_ledger (
    employee_id, leave_type_id, entry_type, delta_days, effective_date, expires_at,
    idempotency_key, payload_hash, note, created_by
  )
  VALUES (
    p_employee_id, p_leave_type_id, v_type, p_delta_days, p_effective_date, p_expires_at,
    v_idem, v_hash, v_note, v_uid
  )
  RETURNING * INTO v_row;

  IF p_delta_days < 0 THEN
    v_need := ABS(p_delta_days);
    FOR v_lot IN
      SELECT c.id, public.get_lot_remaining_days(c.id) AS rem
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = p_employee_id
        AND c.leave_type_id = p_leave_type_id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= p_effective_date
        AND (c.expires_at IS NULL OR c.expires_at >= p_effective_date)
      ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
    LOOP
      EXIT WHEN v_need <= 0;
      IF v_lot.rem > 0 THEN
        v_take := LEAST(v_need, v_lot.rem);
        INSERT INTO public.leave_balance_allocations (
          employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
        )
        VALUES (
          p_employee_id, p_leave_type_id, v_row.id, v_lot.id, p_effective_date, v_take
        );
        v_need := v_need - v_take;
      END IF;
    END LOOP;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reverse_leave_deduction(
  p_original_debit_ledger_id uuid,
  p_reverse_days numeric,
  p_note text,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.leave_balance_ledger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_debit public.leave_balance_ledger;
  v_note text := trim(COALESCE(p_note, ''));
  v_idem text;
  v_hash text;
  v_existing public.leave_balance_ledger;
  v_row public.leave_balance_ledger;
  v_reversible numeric(6,2);
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_alloc record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_debit FROM public.leave_balance_ledger WHERE id = p_original_debit_ledger_id;
  IF v_debit.id IS NULL OR v_debit.delta_days >= 0 THEN
    IF NOT public.has_any_operational_permission('leave.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Transaksi debit asal tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_debit.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat me-reverse potongan cuti milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('leave.manage', v_debit.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_reverse_days IS NULL OR p_reverse_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jumlah reversal harus lebih dari 0.';
  END IF;
  IF char_length(v_note) < 5 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan reversal wajib minimal 5 karakter.';
  END IF;
  IF v_debit.entry_type NOT IN ('approved_deduction', 'hr_adjustment') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Reversal hanya berlaku untuk approved_deduction atau hr_adjustment.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_debit.employee_id::text));

  v_idem := COALESCE(
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    'reversal:' || p_original_debit_ledger_id::text || ':' || gen_random_uuid()::text
  );
  v_hash := md5(p_original_debit_ledger_id::text || '|' || p_reverse_days::text || '|' || v_note);

  SELECT * INTO v_existing FROM public.leave_balance_ledger WHERE idempotency_key = v_idem;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.payload_hash = v_hash THEN
      RETURN v_existing;
    END IF;
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;

  SELECT COALESCE(SUM(
    a.allocated_days - COALESCE((
      SELECT SUM(r.reversed_days)
      FROM public.leave_balance_allocation_reversals r
      WHERE r.original_allocation_id = a.id
    ), 0)
  ), 0)
  INTO v_reversible
  FROM public.leave_balance_allocations a
  WHERE a.debit_ledger_id = v_debit.id;

  IF v_reversible < p_reverse_days THEN
    RAISE EXCEPTION 'REVERSAL_EXCEEDS_ALLOCATION: Jumlah reversal melebihi sisa alokasi yang dapat dikembalikan.';
  END IF;

  INSERT INTO public.leave_balance_ledger (
    employee_id, leave_type_id, policy_id, leave_request_id, source_ledger_id,
    entry_type, delta_days, effective_date, idempotency_key, payload_hash, note, created_by
  )
  VALUES (
    v_debit.employee_id, v_debit.leave_type_id, v_debit.policy_id, v_debit.leave_request_id, v_debit.id,
    'reversal', p_reverse_days, public.today_wita(), v_idem, v_hash, v_note, v_uid
  )
  RETURNING * INTO v_row;

  v_need := p_reverse_days;
  FOR v_alloc IN
    SELECT
      a.id AS alloc_id,
      a.credit_ledger_id,
      (a.allocated_days - COALESCE((
        SELECT SUM(r.reversed_days)
        FROM public.leave_balance_allocation_reversals r
        WHERE r.original_allocation_id = a.id
      ), 0)) AS avail_rev
    FROM public.leave_balance_allocations a
    WHERE a.debit_ledger_id = v_debit.id
    ORDER BY a.allocation_effective_date DESC, a.created_at DESC, a.id DESC
  LOOP
    EXIT WHEN v_need <= 0;
    IF v_alloc.avail_rev > 0 THEN
      v_take := LEAST(v_need, v_alloc.avail_rev);
      INSERT INTO public.leave_balance_allocation_reversals (
        employee_id, leave_type_id, reversal_ledger_id, original_allocation_id,
        original_debit_ledger_id, credit_ledger_id, reversed_days
      )
      VALUES (
        v_debit.employee_id, v_debit.leave_type_id, v_row.id, v_alloc.alloc_id,
        v_debit.id, v_alloc.credit_ledger_id, v_take
      );
      v_need := v_need - v_take;
    END IF;
  END LOOP;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_run_leave_accrual(
  p_period_month date,
  p_policy_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_month_start date := date_trunc('month', p_period_month)::date;
  v_month_end date := (date_trunc('month', p_period_month) + interval '1 month - 1 day')::date;
  v_year integer := EXTRACT(YEAR FROM p_period_month)::integer;
  v_year_start date := make_date(v_year, 1, 1);
  v_year_end date := make_date(v_year, 12, 31);
  v_emp public.employees;
  v_lt_rec record;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_credit numeric(6,2);
  v_k integer;
  v_m integer;
  v_ms date;
  v_me date;
  v_elig_start date;
  v_elig_end date;
  v_min_tenure integer;
  v_entry_type text;
  v_period_key text;
  v_idem text;
  v_hash text;
  v_existing public.leave_balance_ledger;
  v_processed integer := 0;
  v_created integer := 0;
  v_skipped integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('leave.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF p_period_month IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode bulan wajib diisi.'; END IF;

  FOR v_emp IN
    SELECT * FROM public.employees ORDER BY id ASC
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

    FOR v_lt_rec IN
      SELECT DISTINCT a.leave_type_id
      FROM public.employee_leave_policies a
      JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id
        AND (p_policy_id IS NULL OR p.id = p_policy_id)
        AND p.accrual_method IN ('upfront_annual', 'monthly_pro_rata')
        AND a.effective_from <= v_month_end
        AND (a.effective_to IS NULL OR a.effective_to >= v_month_start)
      ORDER BY a.leave_type_id ASC
    LOOP
      SELECT a.* INTO v_assign
      FROM public.employee_leave_policies a
      JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id
        AND a.leave_type_id = v_lt_rec.leave_type_id
        AND (p_policy_id IS NULL OR p.id = p_policy_id)
        AND p.accrual_method IN ('upfront_annual', 'monthly_pro_rata')
        AND a.effective_from <= v_month_end
        AND (a.effective_to IS NULL OR a.effective_to >= v_month_start)
      ORDER BY (a.effective_to IS NULL OR a.effective_to >= v_month_end) DESC, a.effective_from DESC
      LIMIT 1;

      v_processed := v_processed + 1;
      SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_assign.policy_id;

      SELECT COALESCE(MIN(el.min_tenure_months), 0) INTO v_min_tenure
      FROM public.leave_policy_eligibilities el
      WHERE el.policy_id = v_pol.id
        AND v_emp.employment_type = ANY(el.employment_types)
        AND (el.department_id IS NULL OR el.department_id = v_emp.department_id);

      v_elig_start := GREATEST(
        (v_emp.hire_date + make_interval(months => COALESCE(v_min_tenure, 0)))::date,
        v_assign.effective_from,
        v_pol.effective_from
      );
      v_elig_end := LEAST(
        COALESCE(v_emp.end_date, '9999-12-31'::date),
        COALESCE(v_assign.effective_to, '9999-12-31'::date),
        COALESCE(v_pol.effective_to, '9999-12-31'::date)
      );

      v_credit := 0;
      IF v_pol.accrual_method = 'monthly_pro_rata' THEN
        IF public.is_employee_eligible_for_policy(v_emp, v_pol.id, v_month_end)
           AND v_elig_start <= (v_month_start + (v_pol.proration_cutoff_day - 1))
           AND (NOT v_pol.require_full_month_end OR v_elig_end >= v_month_end) THEN
          v_credit := public.round_leave_days(v_pol.annual_entitlement_days / 12.0, v_pol.rounding_mode);
        END IF;
        v_entry_type := 'periodic_accrual';
        v_period_key := to_char(v_month_start, 'YYYY-MM');
        v_idem := 'accrual:' || v_emp.id::text || ':' || v_pol.leave_type_id::text || ':' || v_assign.id::text || ':' || v_pol.id::text || ':' || v_period_key;
      ELSE
        v_k := 0;
        FOR v_m IN 1..12 LOOP
          v_ms := make_date(v_year, v_m, 1);
          v_me := (v_ms + interval '1 month - 1 day')::date;
          IF public.is_employee_eligible_for_policy(v_emp, v_pol.id, v_me)
             AND v_elig_start <= (v_ms + (v_pol.proration_cutoff_day - 1))
             AND (NOT v_pol.require_full_month_end OR v_elig_end >= v_me) THEN
            v_k := v_k + 1;
          END IF;
        END LOOP;
        IF v_k > 0 THEN
          v_credit := public.round_leave_days((v_pol.annual_entitlement_days * v_k) / 12.0, v_pol.rounding_mode);
        END IF;
        v_entry_type := 'entitlement_grant';
        v_period_key := v_year::text;
        v_idem := 'grant:' || v_emp.id::text || ':' || v_pol.leave_type_id::text || ':' || v_assign.id::text || ':' || v_pol.id::text || ':' || v_period_key;
      END IF;

      IF v_credit <= 0 THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      v_hash := md5(
        v_emp.id::text || '|' || v_pol.leave_type_id::text || '|' || v_assign.id::text || '|' ||
        v_pol.id::text || '|' || v_entry_type || '|' || v_credit::text || '|' || v_period_key
      );

      SELECT * INTO v_existing
      FROM public.leave_balance_ledger l
      WHERE l.employee_id = v_emp.id
        AND l.leave_type_id = v_pol.leave_type_id
        AND l.entry_type = v_entry_type
        AND l.period_key = v_period_key
      LIMIT 1;

      IF v_existing.id IS NOT NULL THEN
        IF v_existing.idempotency_key = v_idem AND v_existing.payload_hash = v_hash THEN
          v_skipped := v_skipped + 1;
          CONTINUE;
        END IF;
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
      END IF;

      INSERT INTO public.leave_balance_ledger (
        employee_id, leave_type_id, policy_id, entry_type, delta_days,
        effective_date, expires_at, period_key, idempotency_key, payload_hash, note, created_by
      )
      VALUES (
        v_emp.id, v_pol.leave_type_id, v_pol.id, v_entry_type, v_credit,
        CASE WHEN v_entry_type = 'periodic_accrual' THEN v_month_start ELSE GREATEST(v_year_start, v_elig_start) END,
        v_year_end,
        v_period_key,
        v_idem,
        v_hash,
        CASE WHEN v_entry_type = 'periodic_accrual' THEN 'Accrual bulanan ' || v_period_key ELSE 'Kuota tahunan ' || v_period_key END,
        v_uid
      );
      v_created := v_created + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('processed', v_processed, 'created', v_created, 'skipped', v_skipped);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_run_leave_carry_forward(
  p_from_year integer,
  p_to_year integer,
  p_leave_type_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cutoff date;
  v_dest_date date;
  v_period_key text;
  v_emp public.employees;
  v_lt record;
  v_pol public.leave_policies;
  v_total_rem numeric(6,2);
  v_transfer numeric(6,2);
  v_excess numeric(6,2);
  v_idem_out text;
  v_idem_in text;
  v_idem_exp text;
  v_hash text;
  v_existing_out public.leave_balance_ledger;
  v_existing_in public.leave_balance_ledger;
  v_existing_exp public.leave_balance_ledger;
  v_out_row public.leave_balance_ledger;
  v_exp_row public.leave_balance_ledger;
  v_dest_exp date;
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_lot record;
  v_transferred integer := 0;
  v_expired integer := 0;
  v_skipped integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('leave.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF p_from_year IS NULL OR p_to_year IS NULL OR p_to_year <> (p_from_year + 1) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: p_to_year harus p_from_year + 1.';
  END IF;

  v_cutoff := make_date(p_from_year, 12, 31);
  v_dest_date := make_date(p_to_year, 1, 1);
  v_period_key := p_from_year::text || '->' || p_to_year::text;

  FOR v_emp IN SELECT * FROM public.employees ORDER BY id ASC LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

    FOR v_lt IN
      SELECT DISTINCT l.leave_type_id
      FROM public.leave_balance_ledger l
      WHERE l.employee_id = v_emp.id
        AND (p_leave_type_id IS NULL OR l.leave_type_id = p_leave_type_id)
        AND l.effective_date <= v_cutoff
      ORDER BY l.leave_type_id ASC
    LOOP
      SELECT p.* INTO v_pol
      FROM public.employee_leave_policies a
      JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id
        AND a.leave_type_id = v_lt.leave_type_id
        AND a.effective_from <= v_cutoff
        AND (a.effective_to IS NULL OR a.effective_to >= v_cutoff)
      ORDER BY a.effective_from DESC
      LIMIT 1;

      v_idem_out := 'cf_out:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;
      v_idem_in := 'cf_in:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;
      v_idem_exp := 'cf_exp:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;

      SELECT * INTO v_existing_out FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_out;
      SELECT * INTO v_existing_in FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_in;
      SELECT * INTO v_existing_exp FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_exp;

      IF v_existing_out.id IS NOT NULL OR v_existing_in.id IS NOT NULL OR v_existing_exp.id IS NOT NULL THEN
        IF (v_existing_out.id IS NOT NULL) <> (v_existing_in.id IS NOT NULL) THEN
          RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
        END IF;
        IF v_existing_out.id IS NOT NULL AND v_existing_in.delta_days <> ABS(v_existing_out.delta_days) THEN
          RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
        END IF;
        IF COALESCE(v_existing_out.policy_id, v_existing_exp.policy_id) IS DISTINCT FROM v_pol.id THEN
          RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
        END IF;
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id, v_cutoff)), 0)
      INTO v_total_rem
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp.id
        AND c.leave_type_id = v_lt.leave_type_id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= v_cutoff
        AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff);

      IF v_total_rem <= 0 THEN
        CONTINUE;
      END IF;

      IF v_pol.id IS NOT NULL AND v_pol.allow_carry_forward THEN
        v_transfer := LEAST(v_total_rem, v_pol.max_carry_forward_days);
      ELSE
        v_transfer := 0;
      END IF;
      v_excess := v_total_rem - v_transfer;

      v_hash := md5(
        v_emp.id::text || '|' || v_lt.leave_type_id::text || '|' || COALESCE(v_pol.id::text, '') || '|' ||
        v_total_rem::text || '|' || v_transfer::text || '|' || v_excess::text
      );

      IF v_transfer > 0 THEN
        INSERT INTO public.leave_balance_ledger (
          employee_id, leave_type_id, policy_id, entry_type, delta_days, effective_date,
          period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_emp.id, v_lt.leave_type_id, v_pol.id, 'carry_forward_out', -v_transfer, v_cutoff,
          v_period_key, v_idem_out, v_hash, 'Transfer carry-forward keluar ' || p_from_year::text, v_uid
        )
        RETURNING * INTO v_out_row;

        v_need := v_transfer;
        FOR v_lot IN
          SELECT c.id, public.get_lot_remaining_days(c.id, v_cutoff) AS rem
          FROM public.leave_balance_ledger c
          WHERE c.employee_id = v_emp.id
            AND c.leave_type_id = v_lt.leave_type_id
            AND c.delta_days > 0
            AND c.entry_type <> 'reversal'
            AND c.effective_date <= v_cutoff
            AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff)
          ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
        LOOP
          EXIT WHEN v_need <= 0;
          IF v_lot.rem > 0 THEN
            v_take := LEAST(v_need, v_lot.rem);
            INSERT INTO public.leave_balance_allocations (
              employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
            )
            VALUES (
              v_emp.id, v_lt.leave_type_id, v_out_row.id, v_lot.id, v_cutoff, v_take
            );
            v_need := v_need - v_take;
          END IF;
        END LOOP;

        v_dest_exp := CASE
          WHEN v_pol.carry_forward_expiry_months IS NOT NULL
          THEN (v_dest_date + make_interval(months => v_pol.carry_forward_expiry_months) - interval '1 day')::date
          ELSE make_date(p_to_year, 12, 31)
        END;

        INSERT INTO public.leave_balance_ledger (
          employee_id, leave_type_id, policy_id, source_ledger_id, entry_type, delta_days,
          effective_date, expires_at, period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_emp.id, v_lt.leave_type_id, v_pol.id, v_out_row.id, 'carry_forward', v_transfer,
          v_dest_date, v_dest_exp, v_period_key, v_idem_in, v_hash,
          'Saldo carry-forward dari ' || p_from_year::text, v_uid
        );
        v_transferred := v_transferred + 1;
      END IF;

      IF v_excess > 0 THEN
        INSERT INTO public.leave_balance_ledger (
          employee_id, leave_type_id, policy_id, entry_type, delta_days, effective_date,
          period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_emp.id, v_lt.leave_type_id, v_pol.id, 'expiry', -v_excess, v_cutoff,
          v_period_key, v_idem_exp, v_hash, 'Kelebihan kuota akhir tahun hangus', v_uid
        )
        RETURNING * INTO v_exp_row;

        v_need := v_excess;
        FOR v_lot IN
          SELECT c.id, public.get_lot_remaining_days(c.id, v_cutoff) AS rem
          FROM public.leave_balance_ledger c
          WHERE c.employee_id = v_emp.id
            AND c.leave_type_id = v_lt.leave_type_id
            AND c.delta_days > 0
            AND c.entry_type <> 'reversal'
            AND c.effective_date <= v_cutoff
            AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff)
          ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
        LOOP
          EXIT WHEN v_need <= 0;
          IF v_lot.rem > 0 THEN
            v_take := LEAST(v_need, v_lot.rem);
            INSERT INTO public.leave_balance_allocations (
              employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
            )
            VALUES (
              v_emp.id, v_lt.leave_type_id, v_exp_row.id, v_lot.id, v_cutoff, v_take
            );
            v_need := v_need - v_take;
          END IF;
        END LOOP;
        v_expired := v_expired + 1;
      END IF;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('transferred', v_transferred, 'expired', v_expired, 'skipped', v_skipped);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_expire_leave_balances(p_as_of_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_as_of date := COALESCE(p_as_of_date, public.today_wita());
  v_lot record;
  v_rem numeric(6,2);
  v_idem text;
  v_hash text;
  v_existing public.leave_balance_ledger;
  v_exp_row public.leave_balance_ledger;
  v_expired_count integer := 0;
  v_skipped integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('leave.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  FOR v_lot IN
    SELECT c.*
    FROM public.leave_balance_ledger c
    WHERE c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.expires_at IS NOT NULL
      AND c.expires_at < v_as_of
    ORDER BY c.employee_id ASC, c.expires_at ASC, c.id ASC
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_lot.employee_id::text));

    v_idem := 'expiry:' || v_lot.id::text;
    SELECT * INTO v_existing FROM public.leave_balance_ledger WHERE idempotency_key = v_idem;
    IF v_existing.id IS NOT NULL THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    v_rem := public.get_lot_remaining_days(v_lot.id, v_lot.expires_at);
    IF v_rem <= 0 THEN
      CONTINUE;
    END IF;

    v_hash := md5(v_lot.id::text || '|' || v_rem::text || '|' || v_lot.expires_at::text);

    INSERT INTO public.leave_balance_ledger (
      employee_id, leave_type_id, policy_id, source_ledger_id, entry_type, delta_days,
      effective_date, idempotency_key, payload_hash, note, created_by
    )
    VALUES (
      v_lot.employee_id, v_lot.leave_type_id, v_lot.policy_id, v_lot.id, 'expiry', -v_rem,
      v_lot.expires_at, v_idem, v_hash, 'Saldo lot kedaluwarsa per ' || v_lot.expires_at::text, v_uid
    )
    RETURNING * INTO v_exp_row;

    INSERT INTO public.leave_balance_allocations (
      employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
    )
    VALUES (
      v_lot.employee_id, v_lot.leave_type_id, v_exp_row.id, v_lot.id, v_lot.expires_at, v_rem
    );

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN jsonb_build_object('expired_lots', v_expired_count, 'skipped', v_skipped);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_employee_leave_ledger(
  p_employee_id uuid DEFAULT NULL,
  p_leave_type_id uuid DEFAULT NULL
)
RETURNS SETOF public.leave_balance_ledger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_own_emp uuid := public.current_employee_id();
  v_target_emp uuid := COALESCE(p_employee_id, v_own_emp);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_target_emp IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF public.is_active_employee() AND v_target_emp = v_own_emp THEN
    NULL;
  ELSIF public.has_employee_permission('leave.manage', v_target_emp) THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT l.*
  FROM public.leave_balance_ledger l
  WHERE l.employee_id = v_target_emp
    AND (p_leave_type_id IS NULL OR l.leave_type_id = p_leave_type_id)
  ORDER BY l.effective_date DESC, l.created_at DESC;
END;
$$;

-- Stage-2 HR Final Leave Approval (requires both leave.approve & leave.manage so Stage-1 managers cannot bypass Stage-2)
CREATE OR REPLACE FUNCTION public.review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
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

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  IF v_decision = 'approved' THEN
    FOR v_month_start IN
      SELECT DISTINCT date_trunc('month', d)::date AS m_start
      FROM generate_series(v_existing.start_date, v_existing.end_date, interval '1 day') AS d
      ORDER BY m_start ASC
    LOOP
      PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_month_start::text));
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
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE status = ''finalized'' AND period_start <= $1 AND period_end >= $2)'
      INTO v_period_finalized
      USING v_existing.end_date, v_existing.start_date;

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
          employee_id, leave_type_id, policy_id, leave_request_id, entry_type,
          delta_days, effective_date, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_existing.employee_id, v_lt.id, v_pol.id, v_existing.id, 'approved_deduction',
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

-- ============================================================================
-- 8. MODULE 5 RPCs — OVERTIME MANAGEMENT
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_upsert_overtime_policy(
  p_id uuid,
  p_code text,
  p_name text,
  p_rounding_minutes integer,
  p_rounding_mode text,
  p_min_overtime_minutes integer,
  p_salary_basis_divisor integer,
  p_weekday_first_hour_multiplier numeric,
  p_weekday_subsequent_multiplier numeric,
  p_holiday_first_hour_multiplier numeric,
  p_holiday_subsequent_multiplier numeric,
  p_max_daily_minutes integer,
  p_max_weekly_minutes integer,
  p_is_active boolean
)
RETURNS public.overtime_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.overtime_policies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('payroll.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan lembur tidak valid.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan lembur harus 2-100 karakter.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.overtime_policies (
      code, name, rounding_minutes, rounding_mode, min_overtime_minutes, salary_basis_divisor,
      weekday_first_hour_multiplier, weekday_subsequent_multiplier,
      holiday_first_hour_multiplier, holiday_subsequent_multiplier,
      max_daily_minutes, max_weekly_minutes, is_active, created_by
    )
    VALUES (
      v_code, v_name, p_rounding_minutes, p_rounding_mode, p_min_overtime_minutes, p_salary_basis_divisor,
      p_weekday_first_hour_multiplier, p_weekday_subsequent_multiplier,
      p_holiday_first_hour_multiplier, p_holiday_subsequent_multiplier,
      p_max_daily_minutes, p_max_weekly_minutes, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.overtime_policies
    SET
      name = v_name,
      rounding_minutes = p_rounding_minutes,
      rounding_mode = p_rounding_mode,
      min_overtime_minutes = p_min_overtime_minutes,
      salary_basis_divisor = p_salary_basis_divisor,
      weekday_first_hour_multiplier = p_weekday_first_hour_multiplier,
      weekday_subsequent_multiplier = p_weekday_subsequent_multiplier,
      holiday_first_hour_multiplier = p_holiday_first_hour_multiplier,
      holiday_subsequent_multiplier = p_holiday_subsequent_multiplier,
      max_daily_minutes = p_max_daily_minutes,
      max_weekly_minutes = p_max_weekly_minutes,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan lembur tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.manager_review_overtime_request(
  p_overtime_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_emp_id uuid;
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_log_note text;
  v_existing public.overtime_requests;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_actor_emp_id := public.current_employee_id();

  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.'; END IF;
  IF v_existing.employee_id = v_actor_emp_id THEN RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menyetujui pengajuan sendiri.'; END IF;
  IF NOT public.can_act_as_assigned_manager('overtime.approve', v_existing.assigned_manager_id, v_existing.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  UPDATE public.overtime_requests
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
  WHERE id = p_overtime_id
  RETURNING * INTO v_row;

  v_log_note := CASE
    WHEN v_actor_emp_id IS DISTINCT FROM v_existing.assigned_manager_id THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]')
    ELSE v_note
  END;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'manager', v_decision, v_log_note);

  RETURN v_row;
END;
$$;

-- Stage-2 Final Overtime Verification & Approval (HR / Finance only; Stage-1 department_manager excluded)
CREATE OR REPLACE FUNCTION public.review_overtime_request(
  p_overtime_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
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

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));
  v_month_start := date_trunc('month', v_existing.work_date)::date;
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_month_start::text));

  IF v_decision = 'approved' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.status = 'finalized' AND v_existing.work_date BETWEEN pp.period_start AND pp.period_end
    ) INTO v_period_finalized;
    IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

    SELECT * INTO v_pol FROM public.overtime_policies WHERE is_active = true ORDER BY created_at DESC LIMIT 1;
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

CREATE OR REPLACE FUNCTION public.get_manager_overtime_requests()
RETURNS TABLE (
  id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  work_date date,
  requested_start_at timestamptz,
  requested_end_at timestamptz,
  estimated_minutes integer,
  reason text,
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
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  RETURN QUERY
  SELECT
    o.id, o.employee_id, e.employee_code, e.full_name,
    o.work_date, o.requested_start_at, o.requested_end_at, o.estimated_minutes,
    o.reason, o.status, o.approval_stage, o.manager_note, o.created_at
  FROM public.overtime_requests o
  JOIN public.employees e ON e.id = o.employee_id
  WHERE public.can_act_as_assigned_manager('overtime.approve', o.assigned_manager_id, o.employee_id)
  ORDER BY (o.status = 'pending' AND o.approval_stage = 'manager') DESC, o.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_overtime_approval_logs(p_overtime_id uuid)
RETURNS TABLE (
  id uuid,
  overtime_request_id uuid,
  actor_role_label text,
  action text,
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
  v_req public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_req FROM public.overtime_requests WHERE id = p_overtime_id;
  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.';
  END IF;

  IF NOT (
    (public.is_active_employee() AND v_req.employee_id = v_emp_id)
    OR public.can_act_as_assigned_manager('overtime.approve', v_req.assigned_manager_id, v_req.employee_id)
    OR (
      public.has_employee_permission('overtime.view', v_req.employee_id)
      AND (
        public.has_employee_permission('attendance.manage', v_req.employee_id)
        OR public.has_employee_permission('payroll.view', v_req.employee_id)
      )
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT l.id, l.overtime_request_id, l.actor_role_label, l.action, l.note, l.created_at
  FROM public.overtime_approval_logs l
  WHERE l.overtime_request_id = p_overtime_id
  ORDER BY l.created_at ASC;
END;
$$;

-- ============================================================================
-- 9. MODULE 6 RPCs — PAYROLL (SEPARATION OF DUTIES: MANAGE vs APPROVE)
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
  v_row public.salary_components;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_employee_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee_id) THEN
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

  IF EXISTS (
    SELECT 1 FROM public.payroll_periods pp
    WHERE pp.status = 'finalized'
      AND pp.period_start >= p_effective_from
  ) THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  INSERT INTO public.salary_components (
    employee_id, effective_from, base_salary, fixed_allowance, meal_rate
  )
  VALUES (
    p_employee_id, p_effective_from, p_base_salary, p_fixed_allowance, p_meal_rate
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

CREATE OR REPLACE FUNCTION public.generate_payroll(p_period_start date)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := public.today_wita();
  v_period_end date;
  v_period public.payroll_periods;
  v_missing text;
  v_emp record;
  v_comp public.salary_components;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_gross bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('payroll.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_period_start IS NULL OR EXTRACT(DAY FROM p_period_start) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Awal periode harus tanggal 1 bulan kalender.';
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::date + interval '1 month - 1 day')::date;
  IF v_period_end >= v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payroll hanya dapat di-generate untuk bulan kalender yang sudah selesai (WITA).';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || p_period_start::text));

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.period_start = p_period_start FOR UPDATE;
  IF v_period.id IS NOT NULL AND v_period.status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  SELECT string_agg(e.employee_code || ' (' || e.full_name || ')', ', ' ORDER BY e.employee_code)
  INTO v_missing
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period_end
    AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.effective_from <= p_period_start
    );

  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'MISSING_SALARY: %', v_missing; END IF;

  IF v_period.id IS NULL THEN
    INSERT INTO public.payroll_periods (period_start, period_end, status)
    VALUES (p_period_start, v_period_end, 'draft')
    RETURNING * INTO v_period;
  ELSE
    UPDATE public.overtime_requests
    SET payroll_period_id = NULL
    WHERE payroll_period_id = v_period.id
      AND is_locked_in_payroll = false;

    DELETE FROM public.payroll_records WHERE period_id = v_period.id;
  END IF;

  FOR v_emp IN
    SELECT e.id, e.employee_code, e.full_name, e.department_id, d.name AS department_name
    FROM public.employees e
    JOIN public.departments d ON d.id = e.department_id
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= v_period_end
      AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    ORDER BY e.id ASC
  LOOP
    SELECT * INTO v_comp
    FROM public.salary_components sc
    WHERE sc.employee_id = v_emp.id AND sc.effective_from <= p_period_start
    ORDER BY sc.effective_from DESC
    LIMIT 1;

    SELECT count(*)::integer INTO v_present
    FROM public.attendances a
    WHERE a.employee_id = v_emp.id
      AND a.work_date BETWEEN p_period_start AND v_period_end
      AND (
        EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5
        OR EXISTS (
          SELECT 1 FROM public.employee_schedules es
          WHERE es.employee_id = a.employee_id AND es.work_date = a.work_date AND es.is_day_off = false
        )
      );

    SELECT COALESCE(SUM(o.calculated_amount), 0)::bigint INTO v_ot_auto
    FROM public.overtime_requests o
    WHERE o.employee_id = v_emp.id
      AND o.status = 'approved'
      AND o.work_date BETWEEN p_period_start AND v_period_end
      AND o.is_locked_in_payroll = false
      AND (o.payroll_period_id IS NULL OR o.payroll_period_id = v_period.id);

    UPDATE public.overtime_requests
    SET payroll_period_id = v_period.id
    WHERE employee_id = v_emp.id
      AND status = 'approved'
      AND work_date BETWEEN p_period_start AND v_period_end
      AND is_locked_in_payroll = false
      AND payroll_period_id IS NULL;

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_gross := v_comp.base_salary + v_comp.fixed_allowance + v_meal + v_ot_auto;

    INSERT INTO public.payroll_records (
      period_id, employee_id, employee_code_snapshot, name_snapshot,
      department_id, department_name_snapshot,
      base_salary, fixed_allowance, meal_rate, present_days,
      meal_total, overtime_auto, overtime_manual_adjustment, overtime, bonus, deduction, gross, net, payment_status
    )
    VALUES (
      v_period.id, v_emp.id, v_emp.employee_code, v_emp.full_name,
      v_emp.department_id, v_emp.department_name,
      v_comp.base_salary, v_comp.fixed_allowance, v_comp.meal_rate, v_present,
      v_meal, v_ot_auto, 0, v_ot_auto, 0, 0, v_gross, v_gross, 'unpaid'
    );
  END LOOP;

  RETURN v_period;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_payroll_draft(
  p_record_id uuid,
  p_overtime bigint,
  p_bonus bigint,
  p_deduction bigint
)
RETURNS public.payroll_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec public.payroll_records;
  v_period public.payroll_periods;
  v_manual_ot bigint;
  v_gross bigint;
  v_net bigint;
  v_updated public.payroll_records;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_rec FROM public.payroll_records pr WHERE pr.id = p_record_id FOR UPDATE;
  IF v_rec.id IS NULL THEN
    IF NOT public.has_any_operational_permission('payroll.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_rec.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengubah draft payroll milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('payroll.manage', v_rec.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_overtime IS NULL OR p_overtime < 0 OR p_overtime > 1000000000
     OR p_bonus IS NULL OR p_bonus < 0 OR p_bonus > 1000000000
     OR p_deduction IS NULL OR p_deduction < 0 OR p_deduction > 1000000000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nilai lembur, bonus, dan potongan harus 0 s.d. Rp1.000.000.000.';
  END IF;

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = v_rec.period_id FOR UPDATE;
  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  IF p_overtime < v_rec.overtime_auto THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Total lembur tidak boleh lebih kecil dari lembur otomatis terverifikasi (Rp%).', v_rec.overtime_auto;
  END IF;

  v_manual_ot := p_overtime - v_rec.overtime_auto;
  v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_rec.meal_total + p_overtime + p_bonus;
  v_net := v_gross - p_deduction;

  IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih (net) tidak boleh negatif.'; END IF;

  UPDATE public.payroll_records
  SET
    overtime_manual_adjustment = v_manual_ot,
    overtime = p_overtime,
    bonus = p_bonus,
    deduction = p_deduction,
    gross = v_gross,
    net = v_net
  WHERE id = p_record_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_payroll(p_period_id uuid)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_period public.payroll_periods;
  v_eligible_count integer;
  v_record_count integer;
  v_missing text;
  v_rec record;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_total_ot bigint;
  v_gross bigint;
  v_net bigint;
  v_final public.payroll_periods;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('payroll.approve', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = p_period_id FOR UPDATE;
  IF v_period.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;
  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_period.period_start::text));

  SELECT string_agg(e.employee_code, ', ')
  INTO v_missing
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end
    AND (e.end_date IS NULL OR e.end_date >= v_period.period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.effective_from <= v_period.period_start
    );

  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'MISSING_SALARY: %', v_missing; END IF;

  SELECT count(*)::integer INTO v_eligible_count
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end
    AND (e.end_date IS NULL OR e.end_date >= v_period.period_start);

  SELECT count(*)::integer INTO v_record_count
  FROM public.payroll_records pr WHERE pr.period_id = v_period.id;

  IF v_eligible_count = 0 OR v_record_count <> v_eligible_count THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Daftar record draft tidak cocok dengan jumlah karyawan eligible. Lakukan generate ulang.';
  END IF;

  FOR v_rec IN
    SELECT * FROM public.payroll_records pr WHERE pr.period_id = v_period.id ORDER BY pr.employee_id ASC FOR UPDATE
  LOOP
    SELECT count(*)::integer INTO v_present
    FROM public.attendances a
    WHERE a.employee_id = v_rec.employee_id
      AND a.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND (
        EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5
        OR EXISTS (
          SELECT 1 FROM public.employee_schedules es
          WHERE es.employee_id = a.employee_id AND es.work_date = a.work_date AND es.is_day_off = false
        )
      );

    SELECT COALESCE(SUM(o.calculated_amount), 0)::bigint INTO v_ot_auto
    FROM public.overtime_requests o
    WHERE o.employee_id = v_rec.employee_id
      AND o.status = 'approved'
      AND o.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND (o.is_locked_in_payroll = false)
      AND (o.payroll_period_id IS NULL OR o.payroll_period_id = v_period.id);

    UPDATE public.overtime_requests
    SET payroll_period_id = v_period.id, is_locked_in_payroll = true
    WHERE employee_id = v_rec.employee_id
      AND status = 'approved'
      AND work_date BETWEEN v_period.period_start AND v_period.period_end
      AND is_locked_in_payroll = false
      AND (payroll_period_id IS NULL OR payroll_period_id = v_period.id);

    v_meal := v_present::bigint * v_rec.meal_rate;
    v_total_ot := v_ot_auto + v_rec.overtime_manual_adjustment;
    v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_meal + v_total_ot + v_rec.bonus;
    v_net := v_gross - v_rec.deduction;

    IF v_net < 0 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Terdapat gaji bersih negatif pada %.', v_rec.employee_code_snapshot;
    END IF;

    UPDATE public.payroll_records
    SET
      present_days = v_present,
      meal_total = v_meal,
      overtime_auto = v_ot_auto,
      overtime = v_total_ot,
      gross = v_gross,
      net = v_net
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.payroll_periods
  SET status = 'finalized', finalized_by = v_uid, finalized_at = now()
  WHERE id = v_period.id
  RETURNING * INTO v_final;

  RETURN v_final;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_payroll_paid(p_record_id uuid)
RETURNS public.payroll_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec public.payroll_records;
  v_period_status text;
  v_updated public.payroll_records;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_rec FROM public.payroll_records pr WHERE pr.id = p_record_id FOR UPDATE;
  IF v_rec.id IS NULL THEN
    IF NOT public.has_any_operational_permission('payroll.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  IF NOT (
    public.has_employee_permission('payroll.approve', v_rec.employee_id)
    OR public.has_operational_permission('payroll.approve', 'department', v_rec.department_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT pp.status INTO v_period_status
  FROM public.payroll_periods pp WHERE pp.id = v_rec.period_id;

  IF v_period_status <> 'finalized' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Hanya payroll yang sudah final dapat ditandai dibayar.';
  END IF;

  UPDATE public.payroll_records
  SET
    payment_status = 'paid',
    paid_at = COALESCE(paid_at, now())
  WHERE id = p_record_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 10. MODULES 7 & 8 RPCs — WORKFORCE ANALYTICS, ETL & REPORTS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.import_employee_rows(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_total integer;
  v_written integer := 0;
  v_rejected integer := 0;
  v_rejections jsonb := '[]'::jsonb;
  v_run_id uuid;
  v_idx integer := 0;
  v_item jsonb;
  v_code text;
  v_name text;
  v_dept_code text;
  v_pos text;
  v_hire_str text;
  v_hire_date date;
  v_type text;
  v_dept_id uuid;
  v_reason text;
  v_dup_codes text[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.has_any_operational_permission('employee.create')
    AND public.has_any_operational_permission('employee.manage')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payload import harus berupa array baris CSV.';
  END IF;

  v_total := jsonb_array_length(p_rows);
  IF v_total = 0 OR v_total > 1000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jumlah baris import harus 1 s.d. 1000 baris.';
  END IF;

  SELECT array_agg(code) INTO v_dup_codes
  FROM (
    SELECT upper(trim(COALESCE(elem->>'employee_code', ''))) AS code
    FROM jsonb_array_elements(p_rows) AS elem
    WHERE trim(COALESCE(elem->>'employee_code', '')) <> ''
    GROUP BY 1
    HAVING count(*) > 1
  ) d;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_rows)
  LOOP
    v_idx := v_idx + 1;
    v_reason := NULL;

    v_code := upper(trim(COALESCE(v_item->>'employee_code', '')));
    v_name := trim(COALESCE(v_item->>'full_name', ''));
    v_dept_code := upper(trim(COALESCE(v_item->>'department_code', '')));
    v_pos := trim(COALESCE(v_item->>'position', ''));
    v_hire_str := trim(COALESCE(v_item->>'hire_date', ''));
    v_type := lower(trim(COALESCE(v_item->>'employment_type', '')));

    IF char_length(v_code) < 2 OR char_length(v_code) > 30 THEN
      v_reason := 'employee_code tidak valid (2-30 karakter)';
    ELSIF v_dup_codes IS NOT NULL AND v_code = ANY(v_dup_codes) THEN
      v_reason := 'employee_code duplikat di dalam batch CSV';
    ELSIF EXISTS (SELECT 1 FROM public.employees e WHERE e.employee_code = v_code) THEN
      v_reason := 'employee_code sudah terdaftar di database';
    ELSIF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
      v_reason := 'full_name tidak valid (2-100 karakter)';
    ELSIF char_length(v_pos) < 2 OR char_length(v_pos) > 100 THEN
      v_reason := 'position tidak valid (2-100 karakter)';
    ELSIF v_type NOT IN ('permanent', 'contract', 'intern') THEN
      v_reason := 'employment_type harus permanent, contract, atau intern';
    ELSIF v_hire_str !~ '^\d{4}-\d{2}-\d{2}$' THEN
      v_reason := 'hire_date harus format YYYY-MM-DD';
    ELSE
      BEGIN
        v_hire_date := v_hire_str::date;
      EXCEPTION WHEN OTHERS THEN
        v_reason := 'hire_date bukan tanggal kalender valid';
      END;
    END IF;

    IF v_reason IS NULL THEN
      SELECT d.id INTO v_dept_id
      FROM public.departments d
      WHERE d.code = v_dept_code AND d.is_active = true
      LIMIT 1;

      IF v_dept_id IS NULL THEN
        v_reason := 'department_code tidak ditemukan atau nonaktif';
      ELSIF NOT (
        public.has_operational_permission('employee.create', 'department', v_dept_id)
        AND public.has_operational_permission('employee.manage', 'department', v_dept_id)
      ) THEN
        RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki otorisasi impor karyawan untuk departemen %.', v_dept_code;
      END IF;
    END IF;

    IF v_reason IS NOT NULL THEN
      v_rejected := v_rejected + 1;
      v_rejections := v_rejections || jsonb_build_object(
        'row', v_idx,
        'employee_code', v_code,
        'reason', v_reason
      );
    ELSE
      INSERT INTO public.employees (
        employee_code, full_name, department_id, position, hire_date, employment_type, status
      )
      VALUES (
        v_code, v_name, v_dept_id, v_pos, v_hire_date, v_type, 'active'
      );
      v_written := v_written + 1;
    END IF;
  END LOOP;

  INSERT INTO public.etl_runs (
    run_type, started_by, finished_at, status, rows_read, rows_written, rows_rejected
  )
  VALUES (
    'import_employees', v_uid, now(), 'success', v_total, v_written, v_rejected
  )
  RETURNING id INTO v_run_id;

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'rows_read', v_total,
    'rows_written', v_written,
    'rows_rejected', v_rejected,
    'rejections', v_rejections
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_attendance_facts(
  p_start_date date,
  p_end_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.today_wita();
  v_now timestamptz := now();
  v_office_end time := '17:00:00'::time;
  v_rows_written integer := 0;
  v_run_id uuid;
  v_started_at timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_operational_permission('attendance.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal ETL tidak valid.';
  END IF;
  IF p_end_date > v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal akhir ETL tidak boleh melebihi hari ini (WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang ETL maksimal 366 hari per eksekusi.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('etl:attendance_facts'));

  SELECT COALESCE(o.work_end, '17:00:00'::time)
  INTO v_office_end
  FROM public.office_locations o
  WHERE o.is_active = true
  LIMIT 1;

  DELETE FROM public.attendance_daily_facts
  WHERE work_date BETWEEN p_start_date AND p_end_date;

  WITH all_dates AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
  ),
  eligible_emp_days AS (
    SELECT
      e.id AS employee_id,
      e.department_id AS current_dept_id,
      ad.work_date,
      es.shift_id,
      (es.id IS NOT NULL) AS has_schedule,
      COALESCE(es.is_day_off, false) AS is_day_off,
      sh.expected_work_minutes AS shift_expected_minutes,
      es.scheduled_end_at AS sched_end_at
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN all_dates ad
    LEFT JOIN public.employee_schedules es
      ON es.employee_id = e.id
     AND es.work_date = ad.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= ad.work_date
      AND (e.end_date IS NULL OR e.end_date >= ad.work_date)
      AND (
        (es.id IS NOT NULL AND es.is_day_off = false)
        OR (es.id IS NULL AND EXTRACT(ISODOW FROM ad.work_date) BETWEEN 1 AND 5)
      )
  ),
  joined AS (
    SELECT
      eed.employee_id,
      eed.work_date,
      COALESCE(a.department_id, eed.current_dept_id) AS department_id,
      CASE
        WHEN a.id IS NOT NULL THEN 'present'
        WHEN lr.id IS NOT NULL THEN 'leave'
        WHEN eed.work_date = v_today AND COALESCE(eed.sched_end_at, (eed.work_date::text || ' ' || v_office_end::text)::timestamp AT TIME ZONE 'Asia/Makassar') >= v_now THEN 'pending'
        ELSE 'absent'
      END AS status,
      CASE
        WHEN a.id IS NULL AND lr.id IS NOT NULL THEN lr.leave_type
        ELSE NULL
      END AS leave_type,
      CASE
        WHEN a.id IS NOT NULL AND a.late_minutes > 0 THEN true
        ELSE false
      END AS is_late,
      COALESCE(a.late_minutes, 0) AS late_minutes,
      CASE
        WHEN a.id IS NOT NULL
             AND a.check_out_at IS NULL
             AND v_now > COALESCE(a.scheduled_end_at, eed.sched_end_at, (eed.work_date::text || ' ' || a.scheduled_end::text)::timestamp AT TIME ZONE 'Asia/Makassar')
        THEN true
        ELSE false
      END AS is_incomplete,
      eed.shift_id,
      eed.has_schedule AS is_scheduled_day,
      CASE WHEN eed.has_schedule THEN eed.shift_expected_minutes ELSE NULL END AS scheduled_minutes,
      CASE
        WHEN a.id IS NULL THEN NULL
        WHEN a.worked_minutes IS NOT NULL THEN a.worked_minutes
        WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer)
        ELSE NULL
      END AS actual_minutes,
      COALESCE((
        SELECT SUM(o.approved_minutes)::integer
        FROM public.overtime_requests o
        WHERE o.employee_id = eed.employee_id
          AND o.work_date = eed.work_date
          AND o.status = 'approved'
      ), 0) AS overtime_minutes
    FROM eligible_emp_days eed
    LEFT JOIN public.attendances a
      ON a.employee_id = eed.employee_id
     AND a.work_date = eed.work_date
    LEFT JOIN LATERAL (
      SELECT l.id, l.leave_type
      FROM public.leave_requests l
      WHERE l.employee_id = eed.employee_id
        AND l.status = 'approved'
        AND eed.work_date BETWEEN l.start_date AND l.end_date
      ORDER BY l.created_at DESC
      LIMIT 1
    ) lr ON true
  )
  INSERT INTO public.attendance_daily_facts (
    employee_id, work_date, department_id, status, leave_type,
    is_late, late_minutes, is_incomplete,
    shift_id, is_scheduled_day, scheduled_minutes, actual_minutes, overtime_minutes,
    refreshed_at
  )
  SELECT
    j.employee_id, j.work_date, j.department_id, j.status, j.leave_type,
    j.is_late, j.late_minutes, j.is_incomplete,
    j.shift_id, j.is_scheduled_day, j.scheduled_minutes, j.actual_minutes, j.overtime_minutes,
    now()
  FROM joined j;

  GET DIAGNOSTICS v_rows_written = ROW_COUNT;

  INSERT INTO public.etl_runs (
    run_type, range_start, range_end, started_by, started_at, finished_at,
    status, rows_read, rows_written, rows_rejected
  )
  VALUES (
    'attendance_facts', p_start_date, p_end_date, v_uid, v_started_at, now(),
    'success', v_rows_written, v_rows_written, 0
  )
  RETURNING id INTO v_run_id;

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'rows_written', v_rows_written,
    'status', 'success'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_hr_analytics(
  p_start_date date,
  p_end_date date,
  p_department_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := public.today_wita();
  v_now_time time := (now() AT TIME ZONE 'Asia/Makassar')::time;
  v_office_end time := '17:00:00'::time;
  v_can_view_payroll boolean := false;
  v_last_refreshed timestamptz;
  v_latest_source_update timestamptz;
  v_expected_weekdays integer := 0;
  v_covered_weekdays integer := 0;
  v_is_stale boolean := false;
  v_stale_reason text := NULL;
  v_headcount integer := 0;
  v_kpis jsonb;
  v_dept_headcount jsonb;
  v_status_dist jsonb;
  v_weekly_trend jsonb;
  v_late_by_dept jsonb;
  v_payroll_monthly jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_department_id IS NULL THEN
    IF NOT public.has_operational_permission('reports.view', 'global', NULL) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    v_can_view_payroll := public.has_operational_permission('payroll.view', 'global', NULL);
  ELSE
    IF NOT public.has_operational_permission('reports.view', 'department', p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    v_can_view_payroll := public.has_operational_permission('payroll.view', 'department', p_department_id);
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal analitik tidak valid.';
  END IF;

  SELECT COALESCE(o.work_end, '17:00:00'::time)
  INTO v_office_end
  FROM public.office_locations o
  WHERE o.is_active = true
  LIMIT 1;

  SELECT max(f.refreshed_at), count(DISTINCT f.work_date)::integer
  INTO v_last_refreshed, v_covered_weekdays
  FROM public.attendance_daily_facts f
  WHERE f.work_date BETWEEN p_start_date AND p_end_date
    AND (p_department_id IS NULL OR f.department_id = p_department_id);

  SELECT count(*)::integer
  INTO v_expected_weekdays
  FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5;

  SELECT GREATEST(
    COALESCE((SELECT max(updated_at) FROM public.employees), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.attendances), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.leave_requests), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.departments), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.office_locations), '1970-01-01'::timestamptz)
  ) INTO v_latest_source_update;

  IF v_last_refreshed IS NULL THEN
    v_is_stale := true;
    v_stale_reason := 'Data fakta belum diproses untuk rentang ini.';
  ELSIF v_covered_weekdays < v_expected_weekdays THEN
    v_is_stale := true;
    v_stale_reason := 'Cakupan hari kerja belum lengkap. Klik Perbarui analitik.';
  ELSIF v_latest_source_update > v_last_refreshed THEN
    v_is_stale := true;
    v_stale_reason := 'Terdapat transaksi baru setelah refresh ETL terakhir.';
  ELSIF p_end_date >= v_today
        AND (v_last_refreshed AT TIME ZONE 'Asia/Makassar')::date = v_today
        AND (v_last_refreshed AT TIME ZONE 'Asia/Makassar')::time <= v_office_end
        AND v_now_time > v_office_end THEN
    v_is_stale := true;
    v_stale_reason := 'Jam pulang hari ini telah lewat sejak refresh terakhir.';
  END IF;

  SELECT count(*)::integer INTO v_headcount
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= LEAST(p_end_date, v_today)
    AND (e.end_date IS NULL OR e.end_date >= LEAST(p_end_date, v_today))
    AND (p_department_id IS NULL OR e.department_id = p_department_id);

  SELECT jsonb_build_object(
    'active_headcount', v_headcount,
    'expected_workdays', count(*)::integer,
    'present_days', count(*) FILTER (WHERE f.status = 'present')::integer,
    'late_days', count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer,
    'absent_days', count(*) FILTER (WHERE f.status = 'absent')::integer,
    'leave_days', count(*) FILTER (WHERE f.status = 'leave')::integer,
    'pending_days', count(*) FILTER (WHERE f.status = 'pending')::integer,
    'incomplete_days', count(*) FILTER (WHERE f.status = 'present' AND f.is_incomplete)::integer
  )
  INTO v_kpis
  FROM public.attendance_daily_facts f
  WHERE f.work_date BETWEEN p_start_date AND p_end_date
    AND (p_department_id IS NULL OR f.department_id = p_department_id);

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_dept_headcount
  FROM (
    SELECT
      d.name AS departemen,
      count(e.id)::integer AS aktif
    FROM public.departments d
    LEFT JOIN public.employees e
      ON e.department_id = d.id
     AND e.hire_date <= LEAST(p_end_date, v_today)
     AND (e.end_date IS NULL OR e.end_date >= LEAST(p_end_date, v_today))
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p WHERE p.id = e.profile_id AND p.role = 'admin'
     )
    WHERE d.is_active = true
      AND (p_department_id IS NULL OR d.id = p_department_id)
    GROUP BY d.id, d.name
    ORDER BY d.name
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_status_dist
  FROM (
    SELECT
      f.status,
      count(*)::integer AS total
    FROM public.attendance_daily_facts f
    WHERE f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY f.status
    ORDER BY f.status
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_weekly_trend
  FROM (
    SELECT
      to_char(date_trunc('week', f.work_date)::date, 'YYYY-MM-DD') AS minggu,
      count(*)::integer AS expected_days,
      count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
      count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days
    FROM public.attendance_daily_facts f
    WHERE f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY date_trunc('week', f.work_date)::date
    ORDER BY date_trunc('week', f.work_date)::date
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_late_by_dept
  FROM (
    SELECT
      d.name AS departemen,
      count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS telat,
      count(*) FILTER (WHERE f.status = 'present')::integer AS hadir
    FROM public.attendance_daily_facts f
    JOIN public.departments d ON d.id = f.department_id
    WHERE f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY d.id, d.name
    ORDER BY d.name
  ) t;

  IF v_can_view_payroll THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    INTO v_payroll_monthly
    FROM (
      SELECT
        to_char(pp.period_start, 'YYYY-MM') AS bulan,
        COALESCE(sum(pr.gross), 0)::bigint AS gross,
        COALESCE(sum(pr.net), 0)::bigint AS net
      FROM public.payroll_periods pp
      JOIN public.payroll_records pr ON pr.period_id = pp.id
      WHERE pp.status = 'finalized'
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      GROUP BY pp.period_start
      ORDER BY pp.period_start
    ) t;
  END IF;

  RETURN jsonb_build_object(
    'freshness', jsonb_build_object(
      'last_refreshed_at', v_last_refreshed,
      'is_stale', v_is_stale,
      'stale_reason', v_stale_reason,
      'has_facts', (v_last_refreshed IS NOT NULL)
    ),
    'kpis', v_kpis,
    'headcount_by_department', v_dept_headcount,
    'status_distribution', v_status_dist,
    'weekly_trend', v_weekly_trend,
    'late_by_department', v_late_by_dept,
    'monthly_payroll', v_payroll_monthly
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_workforce_analytics(
  p_start_date date,
  p_end_date date,
  p_department_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.today_wita();
  v_now timestamptz := now();
  v_office_end time := '17:00:00'::time;
  v_can_view_attendance boolean := false;
  v_summary jsonb;
  v_att_trends jsonb;
  v_dept_metrics jsonb;
  v_ot_trends jsonb;
  v_ot_by_emp jsonb;
  v_corr_patterns jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_department_id IS NULL THEN
    IF NOT public.has_operational_permission('reports.view', 'global', NULL) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    v_can_view_attendance := public.has_operational_permission('attendance.view', 'global', NULL)
                          OR public.has_operational_permission('attendance.manage', 'global', NULL);
  ELSE
    IF NOT public.has_operational_permission('reports.view', 'department', p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    v_can_view_attendance := public.has_operational_permission('attendance.view', 'department', p_department_id)
                          OR public.has_operational_permission('attendance.manage', 'department', p_department_id);
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal analitik tidak valid.';
  END IF;
  IF (p_end_date - p_start_date + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang analitik maksimal 366 hari.';
  END IF;

  SELECT COALESCE(o.work_end, '17:00:00'::time)
  INTO v_office_end
  FROM public.office_locations o
  WHERE o.is_active = true
  LIMIT 1;

  WITH dates AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  ),
  emp_days AS (
    SELECT
      e.id AS employee_id,
      e.department_id,
      d.work_date,
      es.id AS schedule_id,
      es.is_day_off,
      es.scheduled_end_at,
      sh.expected_work_minutes,
      a.id AS attendance_id,
      a.check_in_at,
      a.check_out_at,
      a.late_minutes,
      COALESCE(
        a.worked_minutes,
        CASE
          WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer)
          ELSE NULL
        END
      ) AS eff_worked_minutes,
      COALESCE(
        a.scheduled_end_at,
        es.scheduled_end_at,
        (d.work_date::text || ' ' || COALESCE(a.scheduled_end, v_office_end)::text)::timestamp AT TIME ZONE 'Asia/Makassar'
      ) AS eff_sched_end_at,
      EXISTS (
        SELECT 1 FROM public.leave_requests lr
        WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date
      ) AS on_approved_leave
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es
      ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    LEFT JOIN public.attendances a
      ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= d.work_date
      AND (e.end_date IS NULL OR e.end_date >= d.work_date)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  ),
  work_days AS (
    SELECT *
    FROM emp_days
    WHERE (schedule_id IS NOT NULL AND is_day_off = false)
       OR (schedule_id IS NULL AND EXTRACT(ISODOW FROM work_date) BETWEEN 1 AND 5)
  ),
  ot_agg AS (
    SELECT
      COALESCE(SUM(o.approved_minutes), 0) AS total_ot_mins,
      COALESCE(SUM(o.calculated_amount), 0)::bigint AS total_ot_cost,
      COALESCE(SUM(o.approved_minutes) FILTER (WHERE NOT o.is_holiday_rate), 0) AS weekday_ot_mins,
      COALESCE(SUM(o.approved_minutes) FILTER (WHERE o.is_holiday_rate), 0) AS holiday_ot_mins
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.status = 'approved'
      AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  ),
  corr_agg AS (
    SELECT
      count(*)::integer AS total_corr,
      count(*) FILTER (WHERE c.status = 'approved')::integer AS approved_corr,
      count(*) FILTER (WHERE c.status = 'rejected')::integer AS rejected_corr,
      count(*) FILTER (WHERE c.status = 'pending')::integer AS pending_corr,
      count(*) FILTER (WHERE c.correction_type = 'missing_checkin')::integer AS missing_in,
      count(*) FILTER (WHERE c.correction_type = 'missing_checkout')::integer AS missing_out
    FROM public.attendance_correction_requests c
    JOIN public.employees e ON e.id = c.employee_id
    WHERE c.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  )
  SELECT jsonb_build_object(
    'scheduled_working_days', count(*) FILTER (WHERE NOT on_approved_leave)::integer,
    'present_count', count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer,
    'late_arrivals', count(*) FILTER (WHERE attendance_id IS NOT NULL AND late_minutes > 0)::integer,
    'early_departures', count(*) FILTER (
      WHERE attendance_id IS NOT NULL AND check_out_at IS NOT NULL AND check_out_at < eff_sched_end_at
    )::integer,
    'absences', count(*) FILTER (
      WHERE attendance_id IS NULL AND NOT on_approved_leave AND NOT (work_date = v_today AND eff_sched_end_at >= v_now)
    )::integer,
    'approved_leave_days', count(*) FILTER (WHERE attendance_id IS NULL AND on_approved_leave)::integer,
    'scheduled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false)::integer,
    'filled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false AND attendance_id IS NOT NULL)::integer,
    'unfilled_shifts', count(*) FILTER (
      WHERE schedule_id IS NOT NULL AND is_day_off = false AND attendance_id IS NULL AND NOT on_approved_leave
    )::integer,
    'schedule_conflicts', count(*) FILTER (
      WHERE schedule_id IS NOT NULL AND is_day_off = false AND on_approved_leave
    )::integer,
    'scheduled_hours', CASE
      WHEN count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false) > 0
      THEN ROUND(SUM(COALESCE(expected_work_minutes, 0)) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false) / 60.0, 2)
      ELSE NULL
    END,
    'actual_hours', CASE
      WHEN count(*) FILTER (WHERE eff_worked_minutes IS NOT NULL) > 0
      THEN ROUND(SUM(eff_worked_minutes) / 60.0, 2)
      ELSE NULL
    END,
    'total_overtime_hours', ROUND((SELECT total_ot_mins FROM ot_agg) / 60.0, 2),
    'total_overtime_cost', (SELECT total_ot_cost FROM ot_agg),
    'weekday_overtime_hours', ROUND((SELECT weekday_ot_mins FROM ot_agg) / 60.0, 2),
    'holiday_overtime_hours', ROUND((SELECT holiday_ot_mins FROM ot_agg) / 60.0, 2),
    'total_corrections', (SELECT total_corr FROM corr_agg),
    'approved_corrections', (SELECT approved_corr FROM corr_agg),
    'rejected_corrections', (SELECT rejected_corr FROM corr_agg),
    'pending_corrections', (SELECT pending_corr FROM corr_agg),
    'missing_checkin_count', (SELECT missing_in FROM corr_agg),
    'missing_checkout_count', (SELECT missing_out FROM corr_agg)
  ) INTO v_summary
  FROM work_days;

  WITH dates AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  ),
  work_days AS (
    SELECT
      date_trunc('week', d.work_date)::date AS week_start,
      d.work_date,
      a.id AS attendance_id,
      a.late_minutes,
      a.check_out_at,
      COALESCE(
        a.scheduled_end_at,
        es.scheduled_end_at,
        (d.work_date::text || ' ' || COALESCE(a.scheduled_end, v_office_end)::text)::timestamp AT TIME ZONE 'Asia/Makassar'
      ) AS eff_sched_end_at,
      EXISTS (
        SELECT 1 FROM public.leave_requests lr
        WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date
      ) AS on_approved_leave
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.attendances a ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= d.work_date
      AND (e.end_date IS NULL OR e.end_date >= d.work_date)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
      AND ((es.id IS NOT NULL AND es.is_day_off = false) OR (es.id IS NULL AND EXTRACT(ISODOW FROM d.work_date) BETWEEN 1 AND 5))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'week', to_char(w.week_start, 'YYYY-MM-DD'),
    'present', w.present_cnt,
    'late', w.late_cnt,
    'early_departure', w.early_cnt,
    'absent', w.absent_cnt,
    'leave', w.leave_cnt
  ) ORDER BY w.week_start ASC), '[]'::jsonb)
  INTO v_att_trends
  FROM (
    SELECT
      week_start,
      count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer AS present_cnt,
      count(*) FILTER (WHERE attendance_id IS NOT NULL AND late_minutes > 0)::integer AS late_cnt,
      count(*) FILTER (WHERE attendance_id IS NOT NULL AND check_out_at IS NOT NULL AND check_out_at < eff_sched_end_at)::integer AS early_cnt,
      count(*) FILTER (WHERE attendance_id IS NULL AND NOT on_approved_leave AND NOT (work_date = v_today AND eff_sched_end_at >= v_now))::integer AS absent_cnt,
      count(*) FILTER (WHERE attendance_id IS NULL AND on_approved_leave)::integer AS leave_cnt
    FROM work_days
    GROUP BY week_start
  ) w;

  WITH dates AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  ),
  dept_days AS (
    SELECT
      dept.id AS dept_id,
      dept.name AS dept_name,
      e.id AS employee_id,
      d.work_date,
      es.id AS schedule_id,
      es.is_day_off,
      sh.expected_work_minutes,
      a.id AS attendance_id,
      a.late_minutes,
      COALESCE(
        a.worked_minutes,
        CASE
          WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer)
          ELSE NULL
        END
      ) AS eff_worked_minutes,
      EXISTS (
        SELECT 1 FROM public.leave_requests lr
        WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date
      ) AS on_approved_leave
    FROM public.departments dept
    LEFT JOIN public.employees e ON e.department_id = dept.id
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    LEFT JOIN public.attendances a ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE dept.is_active = true
      AND (p_department_id IS NULL OR dept.id = p_department_id)
      AND (e.id IS NULL OR (
        COALESCE(p.role, 'employee') = 'employee'
        AND e.hire_date <= d.work_date
        AND (e.end_date IS NULL OR e.end_date >= d.work_date)
        AND ((es.id IS NOT NULL AND es.is_day_off = false) OR (es.id IS NULL AND EXTRACT(ISODOW FROM d.work_date) BETWEEN 1 AND 5))
      ))
  ),
  dept_ot AS (
    SELECT
      e.department_id,
      COALESCE(SUM(o.approved_minutes), 0) AS ot_mins,
      COALESCE(SUM(o.calculated_amount), 0)::bigint AS ot_cost
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.status = 'approved' AND o.work_date BETWEEN p_start_date AND p_end_date
    GROUP BY e.department_id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'department_id', dd.dept_id,
    'department_name', dd.dept_name,
    'scheduled_days', count(*) FILTER (WHERE dd.employee_id IS NOT NULL AND NOT dd.on_approved_leave)::integer,
    'present_days', count(*) FILTER (WHERE dd.attendance_id IS NOT NULL)::integer,
    'late_days', count(*) FILTER (WHERE dd.attendance_id IS NOT NULL AND dd.late_minutes > 0)::integer,
    'absent_days', count(*) FILTER (WHERE dd.employee_id IS NOT NULL AND dd.attendance_id IS NULL AND NOT dd.on_approved_leave AND dd.work_date < v_today)::integer,
    'scheduled_shifts', count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false)::integer,
    'filled_shifts', count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false AND dd.attendance_id IS NOT NULL)::integer,
    'scheduled_hours', CASE
      WHEN count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false) > 0
      THEN ROUND(SUM(COALESCE(dd.expected_work_minutes, 0)) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false) / 60.0, 2)
      ELSE NULL
    END,
    'actual_hours', CASE
      WHEN count(*) FILTER (WHERE dd.eff_worked_minutes IS NOT NULL) > 0
      THEN ROUND(SUM(dd.eff_worked_minutes) / 60.0, 2)
      ELSE NULL
    END,
    'overtime_hours', ROUND(COALESCE(MAX(dot.ot_mins), 0) / 60.0, 2),
    'overtime_cost', COALESCE(MAX(dot.ot_cost), 0)
  ) ORDER BY dd.dept_name ASC), '[]'::jsonb)
  INTO v_dept_metrics
  FROM dept_days dd
  LEFT JOIN dept_ot dot ON dot.department_id = dd.dept_id
  GROUP BY dd.dept_id, dd.dept_name;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'month', m.m_key,
    'weekday_hours', ROUND(m.wd_mins / 60.0, 2),
    'holiday_hours', ROUND(m.hol_mins / 60.0, 2),
    'total_hours', ROUND(m.tot_mins / 60.0, 2),
    'total_cost', m.tot_cost
  ) ORDER BY m.m_key ASC), '[]'::jsonb)
  INTO v_ot_trends
  FROM (
    SELECT
      to_char(date_trunc('month', o.work_date), 'YYYY-MM') AS m_key,
      COALESCE(SUM(o.approved_minutes) FILTER (WHERE NOT o.is_holiday_rate), 0) AS wd_mins,
      COALESCE(SUM(o.approved_minutes) FILTER (WHERE o.is_holiday_rate), 0) AS hol_mins,
      COALESCE(SUM(o.approved_minutes), 0) AS tot_mins,
      COALESCE(SUM(o.calculated_amount), 0)::bigint AS tot_cost
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.status = 'approved'
      AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    GROUP BY to_char(date_trunc('month', o.work_date), 'YYYY-MM')
  ) m;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'employee_code', oe.employee_code,
    'full_name', oe.full_name,
    'department_name', oe.department_name,
    'approved_hours', ROUND(oe.mins / 60.0, 2),
    'total_cost', oe.cost,
    'request_count', oe.req_cnt
  ) ORDER BY oe.mins DESC, oe.employee_code ASC), '[]'::jsonb)
  INTO v_ot_by_emp
  FROM (
    SELECT
      e.employee_code, e.full_name, d.name AS department_name,
      SUM(o.approved_minutes) AS mins,
      SUM(o.calculated_amount)::bigint AS cost,
      count(*)::integer AS req_cnt
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    JOIN public.departments d ON d.id = e.department_id
    WHERE o.status = 'approved'
      AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    GROUP BY e.id, e.employee_code, e.full_name, d.name
    LIMIT 20
  ) oe;

  -- Individual attendance correction patterns are omitted for roles without attendance.view/manage (e.g. Finance Approver)
  IF v_can_view_attendance THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'employee_code', cp.employee_code,
      'full_name', cp.full_name,
      'total_requests', cp.total_req,
      'missing_checkin', cp.m_in,
      'missing_checkout', cp.m_out,
      'approved', cp.app_cnt,
      'rejected', cp.rej_cnt,
      'pending', cp.pend_cnt
    ) ORDER BY cp.total_req DESC, cp.employee_code ASC), '[]'::jsonb)
    INTO v_corr_patterns
    FROM (
      SELECT
        e.employee_code, e.full_name,
        count(*)::integer AS total_req,
        count(*) FILTER (WHERE c.correction_type = 'missing_checkin')::integer AS m_in,
        count(*) FILTER (WHERE c.correction_type = 'missing_checkout')::integer AS m_out,
        count(*) FILTER (WHERE c.status = 'approved')::integer AS app_cnt,
        count(*) FILTER (WHERE c.status = 'rejected')::integer AS rej_cnt,
        count(*) FILTER (WHERE c.status = 'pending')::integer AS pend_cnt
      FROM public.attendance_correction_requests c
      JOIN public.employees e ON e.id = c.employee_id
      WHERE c.work_date BETWEEN p_start_date AND p_end_date
        AND c.status <> 'cancelled'
        AND (p_department_id IS NULL OR e.department_id = p_department_id)
      GROUP BY e.id, e.employee_code, e.full_name
      HAVING count(*) >= 2
    ) cp;
  END IF;

  RETURN jsonb_build_object(
    'summary', v_summary,
    'attendance_trends', v_att_trends,
    'department_metrics', v_dept_metrics,
    'overtime_trends', v_ot_trends,
    'overtime_by_employee', v_ot_by_emp,
    'correction_patterns', v_corr_patterns
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_hr_report(
  p_report_type text,
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_department_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_type text := lower(trim(COALESCE(p_report_type, '')));
  v_scope_type text := CASE WHEN p_department_id IS NULL THEN 'global' ELSE 'department' END;
  v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF NOT (
    public.has_operational_permission('reports.view', v_scope_type, p_department_id)
    AND public.has_operational_permission('reports.export', v_scope_type, p_department_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_type = 'employees' THEN
    IF NOT public.has_operational_permission('employee.view', v_scope_type, p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT
        e.employee_code,
        e.full_name,
        d.code AS department_code,
        d.name AS department_name,
        e.position,
        e.hire_date,
        e.end_date,
        e.employment_type,
        e.status
      FROM public.employees e
      JOIN public.departments d ON d.id = e.department_id
      WHERE (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY e.employee_code
    ) t;
  ELSIF v_type = 'attendance_summary' THEN
    IF NOT public.has_operational_permission('attendance.view', v_scope_type, p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT
        e.employee_code,
        e.full_name,
        d.name AS department_name,
        count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
        count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days,
        COALESCE(sum(f.late_minutes), 0)::integer AS total_late_minutes,
        count(*) FILTER (WHERE f.status = 'leave')::integer AS leave_days,
        count(*) FILTER (WHERE f.status = 'absent')::integer AS absent_days,
        count(*) FILTER (WHERE f.status = 'present' AND f.is_incomplete)::integer AS incomplete_days
      FROM public.attendance_daily_facts f
      JOIN public.employees e ON e.id = f.employee_id
      JOIN public.departments d ON d.id = f.department_id
      WHERE (p_start_date IS NULL OR f.work_date >= p_start_date)
        AND (p_end_date IS NULL OR f.work_date <= p_end_date)
        AND (p_department_id IS NULL OR f.department_id = p_department_id)
      GROUP BY e.id, e.employee_code, e.full_name, d.name
      ORDER BY e.employee_code
    ) t;
  ELSIF v_type = 'leave_summary' THEN
    IF NOT public.has_operational_permission('leave.view', v_scope_type, p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT
        e.employee_code,
        e.full_name,
        d.name AS department_name,
        lr.leave_type,
        lr.start_date,
        lr.end_date,
        lr.status
      FROM public.leave_requests lr
      JOIN public.employees e ON e.id = lr.employee_id
      JOIN public.departments d ON d.id = e.department_id
      WHERE (p_start_date IS NULL OR lr.end_date >= p_start_date)
        AND (p_end_date IS NULL OR lr.start_date <= p_end_date)
        AND (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY lr.start_date DESC
    ) t;
  ELSIF v_type = 'payroll_final' THEN
    IF NOT public.has_operational_permission('payroll.view', v_scope_type, p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT
        to_char(pp.period_start, 'YYYY-MM') AS period,
        pr.employee_code_snapshot AS employee_code,
        pr.name_snapshot AS full_name,
        pr.department_name_snapshot AS department_name,
        pr.present_days,
        pr.base_salary,
        pr.fixed_allowance,
        pr.meal_total,
        pr.overtime,
        pr.bonus,
        pr.deduction,
        pr.gross,
        pr.net,
        pr.payment_status
      FROM public.payroll_records pr
      JOIN public.payroll_periods pp ON pp.id = pr.period_id
      WHERE pp.status = 'finalized'
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      ORDER BY pp.period_start DESC, pr.employee_code_snapshot
    ) t;
  ELSE
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis laporan tidak valid.';
  END IF;

  RETURN COALESCE(v_rows, '[]'::jsonb);
END;
$$;

-- ============================================================================
-- 11. FUNCTION EXECUTION GRANTS
-- ============================================================================

REVOKE ALL ON FUNCTION
  public.profile_has_operational_direct_permission(uuid, text, text, uuid),
  public.has_operational_permission(text, text, uuid),
  public.has_any_operational_permission(text),
  public.has_employee_permission(text, uuid),
  public.can_act_as_assigned_manager(text, uuid, uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.has_operational_permission(text, text, uuid),
  public.has_any_operational_permission(text),
  public.has_employee_permission(text, uuid),
  public.can_act_as_assigned_manager(text, uuid, uuid)
TO authenticated;
