-- PeopleInsight HRIS 2.0 — Migration 0017: G14.1 Multi-Tenant Security Audit Remediation
-- Additive hardening only (migrations 0001-0016 remain untouched).
-- Resolves Verified Audit Findings:
--   F01 & F14 : Legacy admin fallback restricted strictly to default company PI-HQ (never global/Company B)
--   F02 & F10 : Active-company-scoped RLS across 30+ operational, master, child, RBAC, approval & Storage policies
--   F03       : Company-scoped Payroll, Analytics, Reports, ETL, Org Tree, and Leave Batch Engines
--   F04       : Deterministic company_id stamping triggers + company-scoped check-in/out geofence & office config
--   F05       : G13D Approval Engine company isolation + anti-dual-execution guard on legacy review_* RPCs
--   F06 & F11 : Cross-group authorization fix on admin_upsert_company_group + deactivation/reactivation fix
--   F07       : Cross-company RBAC assignment & delegation prevention + active-company RBAC overview
--   F08       : Cross-company FK integrity triggers on all 10 relational tables
--   F09       : Group Dashboard forged p_group_id rejection + non-payroll cost masking

-- ============================================================================
-- 1. EXPLICIT GLOBAL SUPER ADMIN HELPER & LEGACY ADMIN ISOLATION (F01 & F14)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_explicit_global_super_admin(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code = 'super_admin'
    WHERE ura.profile_id = p_profile_id
      AND ura.is_active = true
      AND ura.scope_type = 'global'
      AND public.today_wita() BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
  );
$$;

-- Helper: resolve owning company_id for any RBAC scope (company / business_unit / department / branch)
CREATE OR REPLACE FUNCTION public.resolve_scope_company_id(
  p_scope_type text,
  p_scope_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_scope text := lower(trim(COALESCE(p_scope_type, '')));
  v_co uuid;
BEGIN
  IF v_scope = 'global' OR p_scope_id IS NULL THEN
    RETURN NULL;
  ELSIF v_scope = 'company' THEN
    SELECT id INTO v_co FROM public.companies WHERE id = p_scope_id;
    RETURN v_co;
  ELSIF v_scope = 'business_unit' THEN
    SELECT company_id INTO v_co FROM public.business_units WHERE id = p_scope_id;
    RETURN v_co;
  ELSIF v_scope = 'department' THEN
    SELECT company_id INTO v_co FROM public.departments WHERE id = p_scope_id;
    RETURN v_co;
  ELSIF v_scope = 'branch' THEN
    SELECT company_id INTO v_co FROM public.branches WHERE id = p_scope_id;
    RETURN v_co;
  END IF;
  RETURN NULL;
END;
$$;

-- F01: Legacy admin fallback (0 explicit user_role_assignments) is strictly scoped to default company PI-HQ ONLY!
CREATE OR REPLACE FUNCTION public.profile_has_direct_permission(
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
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_req_co uuid;
BEGIN
  IF p_profile_id IS NULL OR p_permission_code IS NULL THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = p_profile_id;
  IF v_role IS NULL THEN RETURN false; END IF;

  IF v_role = 'employee' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.employees e WHERE e.profile_id = p_profile_id AND e.status = 'active'
    ) THEN
      RETURN false;
    END IF;
  END IF;

  IF v_role = 'admin' THEN
    SELECT EXISTS (SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = p_profile_id)
    INTO v_has_explicit;

    IF NOT v_has_explicit THEN
      -- STRICT TENANT ISOLATION: Legacy admin fallback NEVER grants global or Company B access
      IF v_req_scope = 'global' THEN
        RETURN false;
      END IF;
      v_req_co := public.resolve_scope_company_id(v_req_scope, p_scope_id);
      IF v_req_co IS DISTINCT FROM v_default_co THEN
        RETURN false;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.user_company_memberships ucm
        JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
        WHERE ucm.profile_id = p_profile_id AND ucm.company_id = v_default_co
          AND ucm.is_active = true AND ucm.revoked_at IS NULL
      ) THEN
        RETURN false;
      END IF;
      RETURN EXISTS (SELECT 1 FROM public.permissions perm WHERE perm.code = trim(p_permission_code));
    END IF;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE ura.profile_id = p_profile_id
      AND ura.is_active = true
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
      AND perm.code = trim(p_permission_code)
      AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, v_req_scope, p_scope_id)
  );
END;
$$;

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
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_req_co uuid;
BEGIN
  IF p_profile_id IS NULL OR p_permission_code IS NULL THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = p_profile_id;
  IF v_role IS NULL THEN RETURN false; END IF;

  IF v_role = 'employee' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.employees e WHERE e.profile_id = p_profile_id AND e.status = 'active'
    ) THEN
      RETURN false;
    END IF;
  END IF;

  IF v_role = 'admin' THEN
    SELECT EXISTS (SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = p_profile_id)
    INTO v_has_explicit;

    IF NOT v_has_explicit THEN
      -- STRICT TENANT ISOLATION: Legacy admin fallback is bound to PI-HQ ONLY (never global, never Company B)
      IF v_req_scope = 'global' THEN
        RETURN false;
      END IF;
      v_req_co := public.resolve_scope_company_id(v_req_scope, p_scope_id);
      IF v_req_co IS DISTINCT FROM v_default_co THEN
        RETURN false;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.user_company_memberships ucm
        JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
        WHERE ucm.profile_id = p_profile_id AND ucm.company_id = v_default_co
          AND ucm.is_active = true AND ucm.revoked_at IS NULL
      ) THEN
        RETURN false;
      END IF;
      RETURN EXISTS (SELECT 1 FROM public.permissions perm WHERE perm.code = trim(p_permission_code));
    END IF;
  END IF;

  -- Tenant membership check for non-global requests
  IF v_req_scope <> 'global' THEN
    v_req_co := public.resolve_scope_company_id(v_req_scope, p_scope_id);
    IF v_req_co IS NULL THEN
      RETURN false;
    END IF;
    IF NOT public.is_explicit_global_super_admin(p_profile_id) AND NOT EXISTS (
      SELECT 1
      FROM public.user_company_memberships ucm
      JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
      WHERE ucm.profile_id = p_profile_id
        AND ucm.is_active = true
        AND ucm.revoked_at IS NULL
        AND (
          ucm.company_id = v_req_co
          OR (
            ucm.membership_role = 'group_admin'
            AND c.group_id = (SELECT c2.group_id FROM public.companies c2 WHERE c2.id = v_req_co AND c2.is_active = true)
          )
        )
    ) THEN
      RETURN false;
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
      AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, v_req_scope, p_scope_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.actor_max_rbac_rank(p_profile_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_has_explicit boolean;
  v_rank integer;
  v_today date := public.today_wita();
BEGIN
  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = p_profile_id;
  IF v_role = 'admin' THEN
    SELECT EXISTS (SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = p_profile_id)
    INTO v_has_explicit;
    IF NOT v_has_explicit THEN
      -- Legacy admin fallback is capped at company_admin rank (80), never super_admin (100)
      RETURN 80;
    END IF;
  END IF;

  SELECT COALESCE(MAX(r.hierarchy_rank), 0)
  INTO v_rank
  FROM public.user_role_assignments ura
  JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
  WHERE ura.profile_id = p_profile_id
    AND ura.is_active = true
    AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date);

  RETURN COALESCE(v_rank, 0);
END;
$$;

-- F14: get_my_permissions() returns company-scoped PI-HQ grants (rank 80) for legacy admin fallback
CREATE OR REPLACE FUNCTION public.get_my_permissions()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_today date := public.today_wita();
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_is_legacy_fallback boolean := false;
  v_max_rank integer := 0;
  v_roles jsonb;
  v_grants jsonb;
  v_delegations jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF v_role = 'employee' AND NOT public.is_active_employee() THEN
    RETURN jsonb_build_object(
      'is_legacy_admin_fallback', false,
      'max_rank', 0,
      'roles', '[]'::jsonb,
      'grants', '[]'::jsonb,
      'delegated_grants', '[]'::jsonb
    );
  END IF;

  v_max_rank := public.actor_max_rbac_rank(v_uid);

  IF v_role = 'admin' AND NOT EXISTS (
    SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = v_uid
  ) THEN
    v_is_legacy_fallback := true;
  END IF;

  IF v_is_legacy_fallback THEN
    v_roles := jsonb_build_array(jsonb_build_object(
      'role_code', 'company_admin',
      'role_name', 'Company Admin (Legacy PI-HQ Fallback)',
      'hierarchy_rank', 80,
      'scope_type', 'company',
      'scope_id', v_default_co
    ));
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'permission_code', p.code,
      'scope_type', 'company',
      'scope_id', v_default_co,
      'source', 'legacy_admin_fallback'
    ) ORDER BY p.code), '[]'::jsonb)
    INTO v_grants
    FROM public.permissions p;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'assignment_id', ura.id,
      'role_code', r.code,
      'role_name', r.name,
      'hierarchy_rank', r.hierarchy_rank,
      'scope_type', ura.scope_type,
      'scope_id', ura.scope_id,
      'effective_from', ura.effective_from,
      'effective_to', ura.effective_to
    ) ORDER BY r.hierarchy_rank DESC), '[]'::jsonb)
    INTO v_roles
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
    WHERE ura.profile_id = v_uid
      AND ura.is_active = true
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date);

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'permission_code', sub.code,
      'scope_type', sub.scope_type,
      'scope_id', sub.scope_id,
      'source', 'role'
    ) ORDER BY sub.code), '[]'::jsonb)
    INTO v_grants
    FROM (
      SELECT DISTINCT perm.code, ura.scope_type, ura.scope_id
      FROM public.user_role_assignments ura
      JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
      JOIN public.role_permissions rp ON rp.role_id = r.id
      JOIN public.permissions perm ON perm.id = rp.permission_id
      WHERE ura.profile_id = v_uid
        AND ura.is_active = true
        AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
    ) sub;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'delegation_id', pd.id,
    'permission_code', perm_code,
    'scope_type', pd.scope_type,
    'scope_id', pd.scope_id,
    'valid_until', pd.valid_until,
    'source', 'delegation'
  )), '[]'::jsonb)
  INTO v_delegations
  FROM public.permission_delegations pd
  CROSS JOIN LATERAL unnest(pd.delegated_permissions) AS perm_code
  WHERE pd.delegate_profile_id = v_uid
    AND pd.revoked_at IS NULL
    AND now() BETWEEN pd.valid_from AND pd.valid_until
    AND (pd.company_id IS NULL OR public.can_access_company(pd.company_id))
    AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, perm_code, pd.scope_type, pd.scope_id);

  RETURN jsonb_build_object(
    'is_legacy_admin_fallback', v_is_legacy_fallback,
    'max_rank', v_max_rank,
    'roles', v_roles,
    'grants', v_grants,
    'delegated_grants', v_delegations
  );
END;
$$;

-- Tighten has_any_operational_permission so legacy admin passes on active PI-HQ only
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
  v_active_co uuid := public.current_active_company_id();
  v_role text;
  v_today date := public.today_wita();
BEGIN
  IF v_uid IS NULL OR v_perm = '' THEN RETURN false; END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RETURN false; END IF;
  IF v_role = 'employee' AND NOT public.is_active_employee() THEN RETURN false; END IF;

  IF public.has_operational_permission(v_perm, 'global', NULL) THEN
    RETURN true;
  END IF;

  IF v_active_co IS NOT NULL AND public.has_operational_permission(v_perm, 'company', v_active_co) THEN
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
      AND (
        v_active_co IS NULL
        OR ura.scope_type = 'global'
        OR public.resolve_scope_company_id(ura.scope_type, ura.scope_id) = v_active_co
      )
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
      AND (v_active_co IS NULL OR pd.company_id IS NULL OR pd.company_id = v_active_co)
      AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm, pd.scope_type, pd.scope_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.current_active_company_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_active uuid;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;

  SELECT active_company_id INTO v_active FROM public.profiles WHERE id = v_uid;
  IF v_active IS NOT NULL AND public.can_access_company(v_active) THEN
    RETURN v_active;
  END IF;

  SELECT ucm.company_id INTO v_active
  FROM public.user_company_memberships ucm
  JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
  WHERE ucm.profile_id = v_uid
    AND ucm.is_active = true
    AND ucm.revoked_at IS NULL
  ORDER BY ucm.is_default DESC, ucm.created_at ASC
  LIMIT 1;

  IF v_active IS NULL AND public.is_explicit_global_super_admin(v_uid) THEN
    SELECT c.id INTO v_active
    FROM public.companies c
    WHERE c.is_active = true
    ORDER BY c.is_default DESC, c.created_at ASC
    LIMIT 1;
  END IF;

  RETURN v_active;
END;
$$;

-- ============================================================================
-- 2. DETERMINISTIC COMPANY_ID STAMPING TRIGGERS & MULTI-COMPANY CHECK-IN (F04)
-- ============================================================================

-- Trigger A: Automatically derive company_id from employees.company_id for employee-owned rows
CREATE OR REPLACE FUNCTION public.sync_company_id_from_employee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp_co uuid;
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
BEGIN
  IF NEW.employee_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT company_id INTO v_emp_co FROM public.employees WHERE id = NEW.employee_id;
  IF v_emp_co IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan referensi tidak ditemukan.';
  END IF;

  -- If INSERT omitted company_id (received default PI-HQ) while employee belongs to Company B, stamp employee's company_id
  IF TG_OP = 'INSERT' AND (NEW.company_id IS NULL OR NEW.company_id = v_default_co) THEN
    NEW.company_id := v_emp_co;
  ELSIF NEW.company_id IS DISTINCT FROM v_emp_co THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: company_id transaksi (%) tidak cocok dengan perusahaan karyawan (%).', NEW.company_id, v_emp_co;
  END IF;

  RETURN NEW;
END;
$$;

-- Trigger B: Automatically stamp company_id from current_active_company_id() for company-level master/config INSERTs
CREATE OR REPLACE FUNCTION public.sync_company_id_from_active_context()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_active_co uuid := public.current_active_company_id();
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_active_co IS NOT NULL AND (NEW.company_id IS NULL OR NEW.company_id = v_default_co) THEN
      NEW.company_id := v_active_co;
    END IF;
  END IF;

  IF NEW.company_id IS NOT NULL AND NOT public.can_access_company(NEW.company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Tidak berwenang menulis data pada perusahaan tersebut.';
  END IF;

  RETURN NEW;
END;
$$;

-- Attach Trigger A (employee-owned tables) & Trigger B (company master tables)
DO $$
DECLARE
  v_emp_tables text[] := ARRAY[
    'employee_documents', 'attendances', 'leave_requests',
    'salary_components', 'payroll_records', 'attendance_daily_facts',
    'employee_leave_policies', 'leave_balance_ledger', 'employee_schedules',
    'overtime_requests', 'attendance_correction_requests',
    'employee_assignments', 'reporting_lines'
  ];
  v_co_tables text[] := ARRAY[
    'departments', 'office_locations', 'etl_runs',
    'leave_types', 'leave_policies', 'workforce_policies',
    'shifts', 'shift_templates', 'overtime_policies',
    'business_units', 'branches', 'job_grades', 'job_positions'
  ];
  v_t text;
BEGIN
  FOREACH v_t IN ARRAY v_emp_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_sync_emp_company ON public.%I', v_t, v_t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_sync_emp_company BEFORE INSERT OR UPDATE OF company_id, employee_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sync_company_id_from_employee()',
      v_t, v_t
    );
  END LOOP;

  FOREACH v_t IN ARRAY v_co_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_sync_active_company ON public.%I', v_t, v_t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_sync_active_company BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sync_company_id_from_active_context()',
      v_t, v_t
    );
  END LOOP;
END;
$$;

-- Sync leave_approval_logs.company_id from leave_requests.company_id
CREATE OR REPLACE FUNCTION public.sync_leave_log_company_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_co uuid;
BEGIN
  SELECT company_id INTO v_co FROM public.leave_requests WHERE id = NEW.leave_request_id;
  IF v_co IS NOT NULL THEN NEW.company_id := v_co; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_approval_logs_sync_co ON public.leave_approval_logs;
CREATE TRIGGER trg_leave_approval_logs_sync_co
  BEFORE INSERT ON public.leave_approval_logs
  FOR EACH ROW EXECUTE FUNCTION public.sync_leave_log_company_id();

-- Sync employees.company_id on INSERT from department.company_id when omitted
CREATE OR REPLACE FUNCTION public.sync_employee_company_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dept_co uuid;
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
BEGIN
  IF NEW.department_id IS NOT NULL AND (NEW.company_id IS NULL OR NEW.company_id = v_default_co) THEN
    SELECT company_id INTO v_dept_co FROM public.departments WHERE id = NEW.department_id;
    IF v_dept_co IS NOT NULL THEN
      NEW.company_id := v_dept_co;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_01_employees_sync_company ON public.employees;
CREATE TRIGGER trg_01_employees_sync_company
  BEFORE INSERT ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.sync_employee_company_on_insert();

-- F04: Update record_check_in & record_check_out to use v_emp.company_id office geofence & stamp company_id
CREATE OR REPLACE FUNCTION public.record_check_in(
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision,
  p_photo_path text
)
RETURNS public.attendances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_office public.office_locations;
  v_sched public.employee_schedules;
  v_shift public.shifts;
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Makassar')::date;
  v_distance double precision;
  v_sched_start time;
  v_sched_end time;
  v_sched_start_at timestamptz;
  v_sched_end_at timestamptz;
  v_grace integer;
  v_late_threshold timestamptz;
  v_late_seconds double precision;
  v_late_minutes integer := 0;
  v_path text := trim(COALESCE(p_photo_path, ''));
  v_row public.attendances;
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

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Koordinat lokasi tidak valid.';
  END IF;
  IF p_accuracy_m IS NULL OR p_accuracy_m < 0 OR p_accuracy_m > 50 THEN
    RAISE EXCEPTION 'GPS_INACCURATE';
  END IF;

  IF v_path NOT LIKE (v_uid::text || '/%') THEN
    RAISE EXCEPTION 'FORBIDDEN: Path foto bukan milik Anda.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'attendance-photos' AND o.name = v_path
  ) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto absensi tidak ditemukan.';
  END IF;

  -- Strictly load active office location belonging to v_emp.company_id
  SELECT * INTO v_office
  FROM public.office_locations
  WHERE company_id = v_emp.company_id AND is_active = true
  LIMIT 1;
  IF v_office.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor perusahaan belum dikonfigurasi oleh HR.';
  END IF;

  v_distance := public.haversine_distance_m(p_lat, p_lng, v_office.latitude, v_office.longitude);
  IF v_distance > v_office.radius_m THEN RAISE EXCEPTION 'OUTSIDE_RADIUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  SELECT * INTO v_sched FROM public.employee_schedules es
  WHERE es.employee_id = v_emp.id AND es.work_date = v_today LIMIT 1;

  IF v_sched.id IS NOT NULL THEN
    IF v_sched.is_day_off THEN RAISE EXCEPTION 'DAY_OFF_SCHEDULED: Hari ini merupakan jadwal libur Anda.'; END IF;
    SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_sched.shift_id;
    v_sched_start := v_shift.start_time;
    v_sched_end := v_shift.end_time;
    v_sched_start_at := v_sched.scheduled_start_at;
    v_sched_end_at := v_sched.scheduled_end_at;
    v_grace := v_shift.grace_minutes;
    v_late_threshold := v_sched_start_at + make_interval(mins => (v_shift.flex_window_minutes + v_grace));
  ELSE
    IF EXTRACT(ISODOW FROM v_today) NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'NOT_WORKDAY'; END IF;
    v_sched_start := v_office.work_start;
    v_sched_end := v_office.work_end;
    SELECT w.start_at, w.end_at INTO v_sched_start_at, v_sched_end_at
    FROM public.compute_shift_window_wita(v_today, v_office.work_start, v_office.work_end, v_office.work_end <= v_office.work_start) w;
    v_grace := v_office.late_grace_minutes;
    v_late_threshold := v_sched_start_at + make_interval(mins => v_grace);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id AND lr.status = 'approved' AND v_today BETWEEN lr.start_date AND lr.end_date
  ) THEN RAISE EXCEPTION 'LEAVE_CONFLICT'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a WHERE a.employee_id = v_emp.id AND a.work_date = v_today
  ) THEN RAISE EXCEPTION 'ALREADY_CHECKED_IN'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a WHERE a.in_photo_path = v_path OR a.out_photo_path = v_path
  ) THEN RAISE EXCEPTION 'UPLOAD_INVALID: Foto sudah digunakan pada transaksi lain.'; END IF;

  v_late_seconds := EXTRACT(EPOCH FROM (v_now - v_late_threshold));
  IF v_late_seconds > 0 THEN v_late_minutes := CEIL(v_late_seconds / 60.0)::integer; END IF;

  INSERT INTO public.attendances (
    company_id, employee_id, work_date, office_id, department_id,
    check_in_at, in_photo_path,
    in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m,
    scheduled_start, scheduled_end, grace_minutes, late_minutes,
    schedule_id, shift_id, scheduled_start_at, scheduled_end_at
  )
  VALUES (
    v_emp.company_id, v_emp.id, v_today, v_office.id, v_emp.department_id,
    v_now, v_path,
    p_lat, p_lng, p_accuracy_m, v_distance,
    v_office.latitude, v_office.longitude, v_office.radius_m,
    v_sched_start, v_sched_end, v_grace, v_late_minutes,
    v_sched.id, v_shift.id, v_sched_start_at, v_sched_end_at
  )
  RETURNING * INTO v_row;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN RAISE EXCEPTION 'ALREADY_CHECKED_IN';
END;
$$;

CREATE OR REPLACE FUNCTION public.record_check_out(
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision,
  p_photo_path text
)
RETURNS public.attendances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_office public.office_locations;
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Makassar')::date;
  v_distance double precision;
  v_path text := trim(COALESCE(p_photo_path, ''));
  v_existing public.attendances;
  v_shift public.shifts;
  v_raw_minutes integer;
  v_break_deduction integer := 0;
  v_worked_minutes integer;
  v_row public.attendances;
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

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Koordinat lokasi tidak valid.';
  END IF;
  IF p_accuracy_m IS NULL OR p_accuracy_m < 0 OR p_accuracy_m > 50 THEN RAISE EXCEPTION 'GPS_INACCURATE'; END IF;
  IF v_path NOT LIKE (v_uid::text || '/%') THEN RAISE EXCEPTION 'FORBIDDEN: Path foto bukan milik Anda.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'attendance-photos' AND o.name = v_path) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto absensi tidak ditemukan.';
  END IF;

  SELECT * INTO v_office FROM public.office_locations WHERE company_id = v_emp.company_id AND is_active = true LIMIT 1;
  IF v_office.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor perusahaan belum dikonfigurasi oleh HR.'; END IF;

  v_distance := public.haversine_distance_m(p_lat, p_lng, v_office.latitude, v_office.longitude);
  IF v_distance > v_office.radius_m THEN RAISE EXCEPTION 'OUTSIDE_RADIUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  SELECT * INTO v_existing
  FROM public.attendances a
  WHERE a.employee_id = v_emp.id AND a.check_out_at IS NULL
    AND (a.work_date = v_today OR (a.work_date = (v_today - 1) AND a.scheduled_end_at IS NOT NULL AND v_now <= (a.scheduled_end_at + interval '12 hours')))
  ORDER BY a.work_date DESC LIMIT 1 FOR UPDATE;

  IF v_existing.id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.attendances a WHERE a.employee_id = v_emp.id AND a.work_date = v_today AND a.check_out_at IS NOT NULL) THEN
      RAISE EXCEPTION 'ALREADY_CHECKED_OUT';
    END IF;
    RAISE EXCEPTION 'NO_CHECK_IN';
  END IF;

  IF EXISTS (SELECT 1 FROM public.attendances a WHERE a.in_photo_path = v_path OR a.out_photo_path = v_path) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto sudah digunakan pada transaksi lain.';
  END IF;

  v_raw_minutes := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_existing.check_in_at)) / 60.0)::integer);
  IF v_existing.shift_id IS NOT NULL THEN
    SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_existing.shift_id;
    IF v_shift.id IS NOT NULL AND NOT v_shift.break_is_paid AND v_raw_minutes > v_shift.break_minutes THEN
      v_break_deduction := v_shift.break_minutes;
    END IF;
  END IF;
  v_worked_minutes := GREATEST(0, v_raw_minutes - v_break_deduction);

  UPDATE public.attendances
  SET
    check_out_at = v_now,
    out_photo_path = v_path,
    out_lat = p_lat, out_lng = p_lng, out_accuracy_m = p_accuracy_m, out_distance_m = v_distance,
    out_office_lat = v_office.latitude, out_office_lng = v_office.longitude, out_radius_m = v_office.radius_m,
    worked_minutes = v_worked_minutes
  WHERE id = v_existing.id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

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
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_id uuid;
  v_row public.office_locations;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama kantor harus 2-120 karakter.'; END IF;
  IF p_latitude IS NULL OR p_latitude < -90 OR p_latitude > 90 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Latitude tidak valid.'; END IF;
  IF p_longitude IS NULL OR p_longitude < -180 OR p_longitude > 180 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Longitude tidak valid.'; END IF;
  IF p_radius_m IS NULL OR p_radius_m < 50 OR p_radius_m > 500 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Radius absensi harus 50-500 meter.'; END IF;
  IF p_work_start IS NULL OR p_work_end IS NULL OR p_work_start = p_work_end THEN RAISE EXCEPTION 'VALIDATION_FAILED: Jam masuk dan jam pulang tidak boleh sama.'; END IF;
  IF p_late_grace_minutes IS NULL OR p_late_grace_minutes < 0 OR p_late_grace_minutes > 60 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Toleransi keterlambatan harus 0-60 menit.'; END IF;

  SELECT id INTO v_existing_id FROM public.office_locations
  WHERE company_id = v_company_id AND is_active = true LIMIT 1 FOR UPDATE;

  IF v_existing_id IS NULL THEN
    INSERT INTO public.office_locations (
      company_id, name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active
    )
    VALUES (
      v_company_id, v_name, p_latitude, p_longitude, p_radius_m, p_work_start, p_work_end, p_late_grace_minutes, true
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.office_locations
    SET name = v_name, latitude = p_latitude, longitude = p_longitude, radius_m = p_radius_m,
        work_start = p_work_start, work_end = p_work_end, late_grace_minutes = p_late_grace_minutes
    WHERE id = v_existing_id
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 3. CROSS-COMPANY FOREIGN KEY INTEGRITY TRIGGERS ON ALL 10 TABLES (F08)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_same_company_department_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF NEW.parent_department_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.parent_department_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen induk lintas perusahaan.'; END IF;
  END IF;
  IF NEW.business_unit_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.business_units WHERE id = NEW.business_unit_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Unit bisnis lintas perusahaan.'; END IF;
  END IF;
  IF NEW.branch_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.branches WHERE id = NEW.branch_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Cabang lintas perusahaan.'; END IF;
  END IF;
  IF NEW.head_employee_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.employees WHERE id = NEW.head_employee_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kepala departemen lintas perusahaan.'; END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_departments_same_company ON public.departments;
CREATE TRIGGER trg_departments_same_company
  BEFORE INSERT OR UPDATE OF company_id, parent_department_id, business_unit_id, branch_id, head_employee_id ON public.departments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_department_links();

CREATE OR REPLACE FUNCTION public.enforce_same_company_org_master_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF TG_TABLE_NAME = 'business_units' AND NEW.head_employee_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.employees WHERE id = NEW.head_employee_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Pimpinan BU lintas perusahaan.'; END IF;
  ELSIF TG_TABLE_NAME = 'branches' AND NEW.office_location_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.office_locations WHERE id = NEW.office_location_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Lokasi kantor cabang lintas perusahaan.'; END IF;
  ELSIF TG_TABLE_NAME = 'job_positions' THEN
    IF NEW.department_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.department_id;
      IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen jabatan lintas perusahaan.'; END IF;
    END IF;
    IF NEW.job_grade_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.job_grades WHERE id = NEW.job_grade_id;
      IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Job grade lintas perusahaan.'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bu_same_company ON public.business_units;
CREATE TRIGGER trg_bu_same_company BEFORE INSERT OR UPDATE ON public.business_units FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_org_master_links();

DROP TRIGGER IF EXISTS trg_branches_same_company ON public.branches;
CREATE TRIGGER trg_branches_same_company BEFORE INSERT OR UPDATE ON public.branches FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_org_master_links();

DROP TRIGGER IF EXISTS trg_job_positions_same_company ON public.job_positions;
CREATE TRIGGER trg_job_positions_same_company BEFORE INSERT OR UPDATE ON public.job_positions FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_org_master_links();

CREATE OR REPLACE FUNCTION public.enforce_same_company_operational_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF TG_TABLE_NAME = 'employee_assignments' THEN
    IF NEW.department_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.department_id;
      IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan departemen lintas perusahaan.'; END IF;
    END IF;
    IF NEW.branch_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.branches WHERE id = NEW.branch_id;
      IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan cabang lintas perusahaan.'; END IF;
    END IF;
    IF NEW.business_unit_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.business_units WHERE id = NEW.business_unit_id;
      IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan BU lintas perusahaan.'; END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'reporting_lines' THEN
    SELECT company_id INTO v_co FROM public.employees WHERE id = NEW.manager_employee_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Garis pelaporan lintas perusahaan.'; END IF;
  ELSIF TG_TABLE_NAME = 'employee_schedules' AND NEW.shift_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.shifts WHERE id = NEW.shift_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Shift jadwal lintas perusahaan.'; END IF;
  ELSIF TG_TABLE_NAME = 'employee_leave_policies' THEN
    SELECT company_id INTO v_co FROM public.leave_policies WHERE id = NEW.policy_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti lintas perusahaan.'; END IF;
  ELSIF TG_TABLE_NAME = 'payroll_records' THEN
    SELECT company_id INTO v_co FROM public.payroll_periods WHERE id = NEW.period_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Periode payroll lintas perusahaan.'; END IF;
    SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.department_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen payroll lintas perusahaan.'; END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ea_same_company ON public.employee_assignments;
CREATE TRIGGER trg_ea_same_company BEFORE INSERT OR UPDATE ON public.employee_assignments FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_operational_links();

DROP TRIGGER IF EXISTS trg_rl_same_company ON public.reporting_lines;
CREATE TRIGGER trg_rl_same_company BEFORE INSERT OR UPDATE ON public.reporting_lines FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_operational_links();

DROP TRIGGER IF EXISTS trg_es_same_company ON public.employee_schedules;
CREATE TRIGGER trg_es_same_company BEFORE INSERT OR UPDATE ON public.employee_schedules FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_operational_links();

DROP TRIGGER IF EXISTS trg_elp_same_company ON public.employee_leave_policies;
CREATE TRIGGER trg_elp_same_company BEFORE INSERT OR UPDATE ON public.employee_leave_policies FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_operational_links();

DROP TRIGGER IF EXISTS trg_pr_same_company ON public.payroll_records;
CREATE TRIGGER trg_pr_same_company BEFORE INSERT OR UPDATE ON public.payroll_records FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_operational_links();

-- ============================================================================
-- 4. COMPLETE ACTIVE-COMPANY RLS & STORAGE ISOLATION (F02 & F10)
-- ============================================================================

-- Companies & Groups: use explicit global super_admin (NEVER legacy admin fallback!)
DROP POLICY IF EXISTS company_groups_select_authorized ON public.company_groups;
CREATE POLICY company_groups_select_authorized ON public.company_groups
  FOR SELECT TO authenticated
  USING (
    public.is_explicit_global_super_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.group_id = company_groups.id AND public.can_access_company(c.id)
    )
  );

DROP POLICY IF EXISTS companies_select_authorized ON public.companies;
CREATE POLICY companies_select_authorized ON public.companies
  FOR SELECT TO authenticated
  USING (
    public.is_explicit_global_super_admin(auth.uid())
    OR public.can_access_company(id)
  );

DROP POLICY IF EXISTS ecm_select_own_or_hr ON public.employee_company_memberships;
CREATE POLICY ecm_select_own_or_hr ON public.employee_company_memberships
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      employee_id = public.current_employee_id()
      OR (company_id = public.current_active_company_id() AND public.has_employee_permission('employee.view', employee_id))
    )
  );

-- Active-company-scoped RLS for core operational & employee tables
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_explicit_global_super_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.user_company_memberships ucm
      WHERE ucm.profile_id = profiles.id
        AND ucm.company_id = public.current_active_company_id()
        AND public.can_access_company(ucm.company_id)
        AND (
          public.has_operational_permission('access_control.view', 'company', ucm.company_id)
          OR public.has_operational_permission('employee.manage', 'company', ucm.company_id)
        )
    )
  );

DROP POLICY IF EXISTS employees_select_own_or_admin ON public.employees;
CREATE POLICY employees_select_own_or_admin ON public.employees
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      profile_id = auth.uid()
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('employee.manage', id)
          OR public.has_employee_permission('employee.update', id)
        )
      )
    )
  );

DROP POLICY IF EXISTS departments_select_admin_or_active_emp ON public.departments;
CREATE POLICY departments_select_admin_or_active_emp ON public.departments
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('organization.view', 'department', id)
      OR public.has_operational_permission('organization.manage', 'department', id)
      OR public.has_operational_permission('employee.view', 'department', id)
    )
  );

DROP POLICY IF EXISTS office_locations_select_admin_or_active_emp ON public.office_locations;
CREATE POLICY office_locations_select_admin_or_active_emp ON public.office_locations
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('attendance.view', 'company', company_id)
      OR public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('organization.view', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS business_units_select_auth ON public.business_units;
CREATE POLICY business_units_select_auth ON public.business_units
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('organization.view', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS branches_select_auth ON public.branches;
CREATE POLICY branches_select_auth ON public.branches
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('organization.view', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS job_grades_select_auth ON public.job_grades;
CREATE POLICY job_grades_select_auth ON public.job_grades
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_operational_permission('organization.view', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
      OR public.has_operational_permission('employee.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS job_positions_select_auth ON public.job_positions;
CREATE POLICY job_positions_select_auth ON public.job_positions
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('organization.view', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS leave_types_select_authenticated ON public.leave_types;
CREATE POLICY leave_types_select_authenticated ON public.leave_types
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('leave.view', 'company', company_id)
      OR public.has_operational_permission('leave.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS leave_policies_select_authenticated ON public.leave_policies;
CREATE POLICY leave_policies_select_authenticated ON public.leave_policies
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.is_active_employee()
      OR public.has_operational_permission('leave.view', 'company', company_id)
      OR public.has_operational_permission('leave.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS leave_policy_eligibilities_select_authenticated ON public.leave_policy_eligibilities;
CREATE POLICY leave_policy_eligibilities_select_authenticated ON public.leave_policy_eligibilities
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leave_policies lp
      WHERE lp.id = policy_id
        AND lp.company_id = public.current_active_company_id()
        AND public.can_access_company(lp.company_id)
    )
  );

DROP POLICY IF EXISTS workforce_policies_select_authenticated ON public.workforce_policies;
CREATE POLICY workforce_policies_select_authenticated ON public.workforce_policies
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('attendance.view', 'company', company_id)
      OR public.has_operational_permission('attendance.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS shifts_select_authenticated ON public.shifts;
CREATE POLICY shifts_select_authenticated ON public.shifts
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('attendance.view', 'company', company_id)
      OR public.has_operational_permission('attendance.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS shift_templates_select_authenticated ON public.shift_templates;
CREATE POLICY shift_templates_select_authenticated ON public.shift_templates
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_operational_permission('attendance.view', 'company', company_id)
      OR public.has_operational_permission('attendance.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS shift_template_slots_select_authenticated ON public.shift_template_slots;
CREATE POLICY shift_template_slots_select_authenticated ON public.shift_template_slots
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shift_templates st
      WHERE st.id = template_id
        AND st.company_id = public.current_active_company_id()
        AND public.can_access_company(st.company_id)
    )
  );

DROP POLICY IF EXISTS overtime_policies_select_authenticated ON public.overtime_policies;
CREATE POLICY overtime_policies_select_authenticated ON public.overtime_policies
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND is_active = true)
      OR public.has_operational_permission('overtime.view', 'company', company_id)
      OR public.has_operational_permission('payroll.manage', 'company', company_id)
      OR public.has_operational_permission('payroll.approve', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS attendance_daily_facts_admin_only ON public.attendance_daily_facts;
CREATE POLICY attendance_daily_facts_admin_only ON public.attendance_daily_facts
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_operational_permission('reports.view', 'department', department_id)
      OR public.has_operational_permission('attendance.manage', 'department', department_id)
    )
  );

DROP POLICY IF EXISTS etl_runs_admin_only ON public.etl_runs;
CREATE POLICY etl_runs_admin_only ON public.etl_runs
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('employee.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS payroll_periods_select ON public.payroll_periods;
CREATE POLICY payroll_periods_select ON public.payroll_periods
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (
        company_id = public.current_active_company_id()
        AND (
          public.has_operational_permission('payroll.view', 'company', company_id)
          OR public.has_operational_permission('payroll.manage', 'company', company_id)
          OR public.has_operational_permission('payroll.approve', 'company', company_id)
        )
      )
      OR (
        status = 'finalized'
        AND public.is_active_employee()
        AND public.employee_has_finalized_payslip(id)
      )
    )
  );

DROP POLICY IF EXISTS payroll_records_select ON public.payroll_records;
CREATE POLICY payroll_records_select ON public.payroll_records
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('payroll.view', employee_id)
          OR public.has_employee_permission('payroll.manage', employee_id)
          OR public.has_employee_permission('payroll.approve', employee_id)
        )
      )
      OR (
        public.is_active_employee()
        AND employee_id = public.current_employee_id()
        AND EXISTS (SELECT 1 FROM public.payroll_periods pp WHERE pp.id = period_id AND pp.status = 'finalized')
      )
    )
  );

-- Active-company RLS for remaining 17 operational & child tables (F02 & F10)
DROP POLICY IF EXISTS employee_documents_select_own_or_admin ON public.employee_documents;
CREATE POLICY employee_documents_select_own_or_admin ON public.employee_documents
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (company_id = public.current_active_company_id() AND public.has_employee_permission('employee.manage', employee_id))
    )
  );

DROP POLICY IF EXISTS attendances_select_own_or_admin ON public.attendances;
CREATE POLICY attendances_select_own_or_admin ON public.attendances
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('attendance.view', employee_id)
          OR public.has_employee_permission('attendance.manage', employee_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS leave_requests_select_own_mgr_or_admin ON public.leave_requests;
CREATE POLICY leave_requests_select_own_mgr_or_admin ON public.leave_requests
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR public.can_act_as_assigned_manager('leave.approve', assigned_manager_id, employee_id)
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('leave.view', employee_id)
          OR public.has_employee_permission('leave.manage', employee_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS leave_approval_logs_select ON public.leave_approval_logs;
CREATE POLICY leave_approval_logs_select ON public.leave_approval_logs
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.id = leave_request_id
        AND public.can_access_company(lr.company_id)
        AND (
          (public.is_active_employee() AND lr.employee_id = public.current_employee_id())
          OR public.can_act_as_assigned_manager('leave.approve', lr.assigned_manager_id, lr.employee_id)
          OR (
            lr.company_id = public.current_active_company_id()
            AND (
              public.has_employee_permission('leave.view', lr.employee_id)
              OR public.has_employee_permission('leave.manage', lr.employee_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS salary_components_admin_select ON public.salary_components;
CREATE POLICY salary_components_admin_select ON public.salary_components
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_employee_permission('payroll.view', employee_id)
      OR public.has_employee_permission('payroll.manage', employee_id)
      OR public.has_employee_permission('payroll.approve', employee_id)
    )
  );

DROP POLICY IF EXISTS employee_leave_policies_select_own_or_admin ON public.employee_leave_policies;
CREATE POLICY employee_leave_policies_select_own_or_admin ON public.employee_leave_policies
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('leave.view', employee_id)
          OR public.has_employee_permission('leave.manage', employee_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS leave_balance_ledger_select_own_or_admin ON public.leave_balance_ledger;
CREATE POLICY leave_balance_ledger_select_own_or_admin ON public.leave_balance_ledger
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('leave.view', employee_id)
          OR public.has_employee_permission('leave.manage', employee_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS leave_balance_allocations_select_own_or_admin ON public.leave_balance_allocations;
CREATE POLICY leave_balance_allocations_select_own_or_admin ON public.leave_balance_allocations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leave_balance_ledger l
      WHERE l.id = debit_ledger_id
        AND public.can_access_company(l.company_id)
        AND (
          (public.is_active_employee() AND l.employee_id = public.current_employee_id())
          OR (
            l.company_id = public.current_active_company_id()
            AND (
              public.has_employee_permission('leave.view', l.employee_id)
              OR public.has_employee_permission('leave.manage', l.employee_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS leave_balance_alloc_reversals_select_own_or_admin ON public.leave_balance_allocation_reversals;
CREATE POLICY leave_balance_alloc_reversals_select_own_or_admin ON public.leave_balance_allocation_reversals
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.leave_balance_allocations a
      JOIN public.leave_balance_ledger l ON l.id = a.debit_ledger_id
      WHERE a.id = original_allocation_id
        AND public.can_access_company(l.company_id)
        AND (
          (public.is_active_employee() AND l.employee_id = public.current_employee_id())
          OR (
            l.company_id = public.current_active_company_id()
            AND (
              public.has_employee_permission('leave.view', l.employee_id)
              OR public.has_employee_permission('leave.manage', l.employee_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS employee_schedules_select_own_or_admin ON public.employee_schedules;
CREATE POLICY employee_schedules_select_own_or_admin ON public.employee_schedules
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('attendance.view', employee_id)
          OR public.has_employee_permission('attendance.manage', employee_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS schedule_change_logs_select_own_or_admin ON public.schedule_change_logs;
CREATE POLICY schedule_change_logs_select_own_or_admin ON public.schedule_change_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_id
        AND public.can_access_company(e.company_id)
        AND (
          (public.is_active_employee() AND e.id = public.current_employee_id())
          OR (
            e.company_id = public.current_active_company_id()
            AND (
              public.has_employee_permission('attendance.view', e.id)
              OR public.has_employee_permission('attendance.manage', e.id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS overtime_requests_select_own_mgr_or_admin ON public.overtime_requests;
CREATE POLICY overtime_requests_select_own_mgr_or_admin ON public.overtime_requests
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR public.can_act_as_assigned_manager('overtime.approve', assigned_manager_id, employee_id)
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('overtime.view', employee_id)
          OR public.has_employee_permission('overtime.approve', employee_id)
          OR public.has_employee_permission('payroll.manage', employee_id)
          OR public.has_employee_permission('payroll.approve', employee_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS overtime_approval_logs_select_own_mgr_or_admin ON public.overtime_approval_logs;
CREATE POLICY overtime_approval_logs_select_own_mgr_or_admin ON public.overtime_approval_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.overtime_requests o
      WHERE o.id = overtime_request_id
        AND public.can_access_company(o.company_id)
        AND (
          (public.is_active_employee() AND o.employee_id = public.current_employee_id())
          OR public.can_act_as_assigned_manager('overtime.approve', o.assigned_manager_id, o.employee_id)
          OR (
            o.company_id = public.current_active_company_id()
            AND (
              public.has_employee_permission('overtime.view', o.employee_id)
              OR public.has_employee_permission('overtime.approve', o.employee_id)
              OR public.has_employee_permission('payroll.manage', o.employee_id)
              OR public.has_employee_permission('payroll.approve', o.employee_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS att_corr_select_own_mgr_or_admin ON public.attendance_correction_requests;
CREATE POLICY att_corr_select_own_mgr_or_admin ON public.attendance_correction_requests
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR public.can_act_as_assigned_manager('attendance.approve', assigned_manager_id, employee_id)
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('attendance.view', employee_id)
          OR public.has_employee_permission('attendance.manage', employee_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS att_corr_logs_select_own_mgr_or_admin ON public.attendance_correction_logs;
CREATE POLICY att_corr_logs_select_own_mgr_or_admin ON public.attendance_correction_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.attendance_correction_requests c
      WHERE c.id = correction_request_id
        AND public.can_access_company(c.company_id)
        AND (
          (public.is_active_employee() AND c.employee_id = public.current_employee_id())
          OR public.can_act_as_assigned_manager('attendance.approve', c.assigned_manager_id, c.employee_id)
          OR (
            c.company_id = public.current_active_company_id()
            AND (
              public.has_employee_permission('attendance.view', c.employee_id)
              OR public.has_employee_permission('attendance.manage', c.employee_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS employee_assignments_select_own_or_admin ON public.employee_assignments;
CREATE POLICY employee_assignments_select_own_or_admin ON public.employee_assignments
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('organization.view', employee_id)
          OR public.has_employee_permission('organization.manage', employee_id)
          OR public.has_employee_permission('employee.manage', employee_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS reporting_lines_select_own_mgr_or_admin ON public.reporting_lines;
CREATE POLICY reporting_lines_select_own_mgr_or_admin ON public.reporting_lines
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND (employee_id = public.current_employee_id() OR manager_employee_id = public.current_employee_id()))
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('organization.view', employee_id)
          OR public.has_employee_permission('organization.manage', employee_id)
          OR public.has_employee_permission('employee.manage', employee_id)
        )
      )
    )
  );

-- Active-company RLS for RBAC & Approval tables
DROP POLICY IF EXISTS ura_select_own_or_admin ON public.user_role_assignments;
CREATE POLICY ura_select_own_or_admin ON public.user_role_assignments
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.is_explicit_global_super_admin(auth.uid())
    OR (
      company_id = public.current_active_company_id()
      AND public.can_access_company(company_id)
      AND public.has_operational_permission('access_control.view', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS pd_select_involved_or_admin ON public.permission_delegations;
CREATE POLICY pd_select_involved_or_admin ON public.permission_delegations
  FOR SELECT TO authenticated
  USING (
    delegator_profile_id = auth.uid()
    OR delegate_profile_id = auth.uid()
    OR public.is_explicit_global_super_admin(auth.uid())
    OR (
      company_id = public.current_active_company_id()
      AND public.can_access_company(company_id)
      AND public.has_operational_permission('access_control.view', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS rbac_audit_logs_select_authorized ON public.rbac_audit_logs;
CREATE POLICY rbac_audit_logs_select_authorized ON public.rbac_audit_logs
  FOR SELECT TO authenticated
  USING (
    public.is_explicit_global_super_admin(auth.uid())
    OR (
      company_id = public.current_active_company_id()
      AND public.can_access_company(company_id)
      AND public.has_operational_permission('access_control.view', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS approval_workflows_select_auth ON public.approval_workflows;
CREATE POLICY approval_workflows_select_auth ON public.approval_workflows
  FOR SELECT TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      company_id IS NULL
      OR (company_id = public.current_active_company_id() AND public.can_access_company(company_id))
    )
    AND (
      is_active = true
      OR public.has_any_operational_permission('access_control.view')
      OR public.has_any_operational_permission('organization.manage')
    )
  );

DROP POLICY IF EXISTS approval_workflow_steps_select_auth ON public.approval_workflow_steps;
CREATE POLICY approval_workflow_steps_select_auth ON public.approval_workflow_steps
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.approval_workflows w
      WHERE w.id = workflow_id
        AND (w.company_id IS NULL OR (w.company_id = public.current_active_company_id() AND public.can_access_company(w.company_id)))
    )
  );

DROP POLICY IF EXISTS approval_instances_select_authorized ON public.approval_instances;
CREATE POLICY approval_instances_select_authorized ON public.approval_instances
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      requester_profile_id = auth.uid()
      OR (
        company_id = public.current_active_company_id()
        AND (
          (module_type IN ('payroll', 'overtime') AND public.has_operational_permission('payroll.approve', 'company', company_id))
          OR (module_type = 'leave' AND requester_employee_id IS NOT NULL AND public.has_employee_permission('leave.manage', requester_employee_id))
          OR (module_type = 'overtime' AND requester_employee_id IS NOT NULL AND public.has_employee_permission('overtime.view', requester_employee_id))
          OR (module_type = 'attendance_correction' AND requester_employee_id IS NOT NULL AND public.has_employee_permission('attendance.manage', requester_employee_id))
          OR public.has_operational_permission('access_control.view', 'company', company_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS approval_step_decisions_select_authorized ON public.approval_step_decisions;
CREATE POLICY approval_step_decisions_select_authorized ON public.approval_step_decisions
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      actor_profile_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.approval_instances ai WHERE ai.id = instance_id)
    )
  );

-- Active-company guard on Storage buckets (Finance PII isolation + active tenant isolation)
DROP POLICY IF EXISTS employee_documents_storage_select ON storage.objects;
CREATE POLICY employee_documents_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'employee-documents'
    AND (
      (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR EXISTS (
        SELECT 1 FROM public.employee_documents ed
        WHERE ed.storage_path = name
          AND ed.company_id = public.current_active_company_id()
          AND public.can_access_company(ed.company_id)
          AND public.has_employee_permission('employee.manage', ed.employee_id)
      )
    )
  );

DROP POLICY IF EXISTS attendance_photos_storage_select ON storage.objects;
CREATE POLICY attendance_photos_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'attendance-photos'
    AND (
      (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR EXISTS (
        SELECT 1 FROM public.attendances a
        WHERE (a.in_photo_path = name OR a.out_photo_path = name)
          AND a.company_id = public.current_active_company_id()
          AND public.can_access_company(a.company_id)
          AND public.has_employee_permission('attendance.manage', a.employee_id)
      )
    )
  );

DROP POLICY IF EXISTS leave_evidence_storage_select ON storage.objects;
CREATE POLICY leave_evidence_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'leave-evidence'
    AND (
      (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR EXISTS (
        SELECT 1 FROM public.leave_requests lr
        WHERE lr.evidence_path = name
          AND public.can_access_company(lr.company_id)
          AND (
            public.can_act_as_assigned_manager('leave.approve', lr.assigned_manager_id, lr.employee_id)
            OR (lr.company_id = public.current_active_company_id() AND public.has_employee_permission('leave.manage', lr.employee_id))
          )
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
        SELECT 1 FROM public.attendance_correction_requests cr
        WHERE cr.evidence_path = name
          AND public.can_access_company(cr.company_id)
          AND (
            public.can_act_as_assigned_manager('attendance.approve', cr.assigned_manager_id, cr.employee_id)
            OR (cr.company_id = public.current_active_company_id() AND public.has_employee_permission('attendance.manage', cr.employee_id))
          )
      )
    )
  );

-- ============================================================================
-- 5. MULTI-COMPANY ADMIN & GROUP DASHBOARD HARDENING (F06, F09, F11)
-- ============================================================================

-- F06: Prevent cross-group modification by Group 1 admin against Group 2
CREATE OR REPLACE FUNCTION public.admin_upsert_company_group(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.company_groups
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.company_groups;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_id IS NULL THEN
    -- Only explicit global super_admin may create brand-new company groups
    IF NOT public.is_explicit_global_super_admin(v_uid) THEN
      RAISE EXCEPTION 'FORBIDDEN: Hanya Super Admin global yang dapat membuat grup perusahaan baru.';
    END IF;
  ELSE
    -- Must be explicit global super_admin OR group_admin specifically belonging to p_id
    IF NOT (
      public.is_explicit_global_super_admin(v_uid)
      OR EXISTS (
        SELECT 1
        FROM public.user_company_memberships ucm
        JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
        WHERE ucm.profile_id = v_uid
          AND ucm.membership_role = 'group_admin'
          AND ucm.is_active = true
          AND ucm.revoked_at IS NULL
          AND c.group_id = p_id
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Anda tidak berwenang mengubah grup perusahaan ini.';
    END IF;
  END IF;

  IF v_code !~ '^[A-Z0-9_-]{2,40}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode grup tidak valid.'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama grup harus 2-120 karakter.'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.company_groups (code, name, description, is_active, created_by)
    VALUES (v_code, v_name, NULLIF(trim(COALESCE(p_description, '')), ''), COALESCE(p_is_active, true), v_uid)
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.company_groups
    SET name = v_name, description = NULLIF(trim(COALESCE(p_description, '')), ''), is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;
    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Grup perusahaan tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- F11: Prevent default-company deactivation, clear active_company_id on deactivation, allow reactivation by super_admin/group_admin
CREATE OR REPLACE FUNCTION public.admin_upsert_company(
  p_id uuid DEFAULT NULL,
  p_group_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_display_name text DEFAULT NULL,
  p_registration_number_demo text DEFAULT NULL,
  p_tax_id_demo text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_logo_url text DEFAULT NULL,
  p_timezone text DEFAULT 'Asia/Makassar',
  p_currency text DEFAULT 'IDR',
  p_is_active boolean DEFAULT true
)
RETURNS public.companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_curr text := upper(trim(COALESCE(p_currency, 'IDR')));
  v_tz text := trim(COALESCE(p_timezone, 'Asia/Makassar'));
  v_group_id uuid := COALESCE(p_group_id, '00000000-0000-4000-8000-000000000001'::uuid);
  v_existing public.companies;
  v_is_group_admin boolean := false;
  v_row public.companies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_id IS NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_company_memberships ucm
      JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
      WHERE ucm.profile_id = v_uid AND ucm.membership_role = 'group_admin'
        AND ucm.is_active = true AND ucm.revoked_at IS NULL AND c.group_id = v_group_id
    ) INTO v_is_group_admin;

    IF NOT (public.is_explicit_global_super_admin(v_uid) OR v_is_group_admin) THEN
      RAISE EXCEPTION 'FORBIDDEN: Pembuatan perusahaan baru memerlukan hak Group Admin grup terkait atau Super Admin global.';
    END IF;
  ELSE
    SELECT * INTO v_existing FROM public.companies WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan tidak ditemukan.'; END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.user_company_memberships ucm
      JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
      WHERE ucm.profile_id = v_uid AND ucm.membership_role = 'group_admin'
        AND ucm.is_active = true AND ucm.revoked_at IS NULL AND c.group_id = v_existing.group_id
    ) INTO v_is_group_admin;

    -- Allow reactivation of inactive company by explicit global super_admin or group_admin of that group!
    IF NOT (
      public.is_explicit_global_super_admin(v_uid)
      OR v_is_group_admin
      OR (
        public.can_access_company(p_id)
        AND (
          public.has_operational_permission('organization.manage', 'company', p_id)
          OR public.has_operational_permission('access_control.manage', 'company', p_id)
        )
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Anda tidak berwenang mengubah profil perusahaan ini.';
    END IF;

    IF v_existing.is_default AND COALESCE(p_is_active, true) = false THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan bawaan (default) tidak dapat dinonaktifkan.';
    END IF;
  END IF;

  IF v_code !~ '^[A-Z0-9_-]{2,40}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode perusahaan tidak valid.'; END IF;
  IF v_curr !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode mata uang harus 3 huruf ISO.'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.companies (
      group_id, code, legal_name, display_name, registration_number_demo, tax_id_demo,
      address, city, logo_url, timezone, currency, is_active, is_default, created_by
    )
    VALUES (
      v_group_id, v_code, trim(p_legal_name), trim(p_display_name),
      NULLIF(trim(COALESCE(p_registration_number_demo, '')), ''),
      NULLIF(trim(COALESCE(p_tax_id_demo, '')), ''),
      NULLIF(trim(COALESCE(p_address, '')), ''),
      NULLIF(trim(COALESCE(p_city, '')), ''),
      NULLIF(trim(COALESCE(p_logo_url, '')), ''),
      v_tz, v_curr, COALESCE(p_is_active, true), false, v_uid
    )
    RETURNING * INTO v_row;

    INSERT INTO public.company_configs (company_id, employee_code_prefix)
    VALUES (v_row.id, left(v_code, 8) || '-') ON CONFLICT (company_id) DO NOTHING;

    INSERT INTO public.user_company_memberships (profile_id, company_id, membership_role, is_default, is_active, created_by)
    VALUES (v_uid, v_row.id, 'company_admin', false, true, v_uid) ON CONFLICT (profile_id, company_id) DO NOTHING;
  ELSE
    UPDATE public.companies
    SET
      legal_name = trim(p_legal_name), display_name = trim(p_display_name),
      registration_number_demo = NULLIF(trim(COALESCE(p_registration_number_demo, '')), ''),
      tax_id_demo = NULLIF(trim(COALESCE(p_tax_id_demo, '')), ''),
      address = NULLIF(trim(COALESCE(p_address, '')), ''),
      city = NULLIF(trim(COALESCE(p_city, '')), ''),
      logo_url = NULLIF(trim(COALESCE(p_logo_url, '')), ''),
      timezone = v_tz, currency = v_curr, is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    -- Immediately clear active_company_id for all profiles pointing to a deactivated company
    IF NOT v_row.is_active THEN
      UPDATE public.profiles SET active_company_id = NULL WHERE active_company_id = p_id;
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- F09: Group Dashboard rejects unauthorized p_group_id and masks payroll costs for non-payroll roles
CREATE OR REPLACE FUNCTION public.get_group_dashboard(
  p_group_id uuid DEFAULT NULL,
  p_company_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_total_companies integer := 0;
  v_total_active_employees integer := 0;
  v_pending_approvals integer := 0;
  v_company_breakdown jsonb;
  v_payroll_by_currency jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.has_any_operational_permission('reports.view')
    OR public.has_any_operational_permission('organization.view')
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

  SELECT
    count(DISTINCT c.id)::integer,
    COALESCE(SUM(emp_stats.active_count), 0)::integer,
    COALESCE(SUM(app_stats.pending_count), 0)::integer,
    COALESCE(jsonb_agg(jsonb_build_object(
      'company_id', c.id,
      'company_code', c.code,
      'display_name', c.display_name,
      'currency', c.currency,
      'timezone', c.timezone,
      'active_employees', COALESCE(emp_stats.active_count, 0),
      'present_days_30d', COALESCE(att_stats.present_days, 0),
      'late_days_30d', COALESCE(att_stats.late_days, 0),
      'approved_leave_days_30d', COALESCE(lv_stats.leave_days, 0),
      'approved_overtime_hours_30d', COALESCE(ot_stats.overtime_hours, 0),
      'pending_approvals', COALESCE(app_stats.pending_count, 0),
      'finalized_payroll_net', CASE
        WHEN public.has_operational_permission('payroll.view', 'company', c.id)
          OR public.has_operational_permission('payroll.approve', 'company', c.id)
        THEN COALESCE(pay_stats.total_net, 0)
        ELSE NULL
      END
    ) ORDER BY c.display_name ASC), '[]'::jsonb)
  INTO v_total_companies, v_total_active_employees, v_pending_approvals, v_company_breakdown
  FROM public.companies c
  LEFT JOIN LATERAL (SELECT count(*)::integer AS active_count FROM public.employees e WHERE e.company_id = c.id AND e.status = 'active') emp_stats ON true
  LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
           count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days
    FROM public.attendance_daily_facts f WHERE f.company_id = c.id AND f.work_date >= public.today_wita() - 30
  ) att_stats ON true
  LEFT JOIN LATERAL (SELECT count(*)::integer AS leave_days FROM public.leave_requests lr WHERE lr.company_id = c.id AND lr.status = 'approved' AND lr.start_date >= public.today_wita() - 30) lv_stats ON true
  LEFT JOIN LATERAL (SELECT ROUND(COALESCE(SUM(o.approved_minutes), 0) / 60.0, 2) AS overtime_hours FROM public.overtime_requests o WHERE o.company_id = c.id AND o.status = 'approved' AND o.work_date >= public.today_wita() - 30) ot_stats ON true
  LEFT JOIN LATERAL (SELECT count(*)::integer AS pending_count FROM public.approval_instances ai WHERE ai.company_id = c.id AND ai.overall_status = 'pending') app_stats ON true
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(pr.net), 0)::bigint AS total_net
    FROM public.payroll_records pr JOIN public.payroll_periods pp ON pp.id = pr.period_id AND pp.status = 'finalized'
    WHERE pr.company_id = c.id
  ) pay_stats ON true
  WHERE public.can_access_company(c.id)
    AND (p_group_id IS NULL OR c.group_id = p_group_id)
    AND (p_company_id IS NULL OR c.id = p_company_id);

  -- Only aggregate payroll costs for companies where caller actually holds payroll.view or payroll.approve
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'currency', sub.currency,
    'company_count', sub.company_count,
    'total_finalized_net', sub.total_net
  ) ORDER BY sub.currency ASC), '[]'::jsonb)
  INTO v_payroll_by_currency
  FROM (
    SELECT c.currency, count(DISTINCT c.id)::integer AS company_count, COALESCE(SUM(pr.net), 0)::bigint AS total_net
    FROM public.companies c
    LEFT JOIN public.payroll_records pr ON pr.company_id = c.id
    LEFT JOIN public.payroll_periods pp ON pp.id = pr.period_id AND pp.status = 'finalized'
    WHERE public.can_access_company(c.id)
      AND (
        public.has_operational_permission('payroll.view', 'company', c.id)
        OR public.has_operational_permission('payroll.approve', 'company', c.id)
      )
      AND (p_group_id IS NULL OR c.group_id = p_group_id)
      AND (p_company_id IS NULL OR c.id = p_company_id)
      AND (pr.id IS NULL OR pp.id IS NOT NULL)
    GROUP BY c.currency
  ) sub;

  RETURN jsonb_build_object(
    'total_companies', v_total_companies,
    'total_active_employees', v_total_active_employees,
    'pending_approvals', v_pending_approvals,
    'payroll_by_currency', v_payroll_by_currency,
    'companies', v_company_breakdown
  );
END;
$$;

-- ============================================================================
-- 6. CROSS-COMPANY RBAC & DELEGATION HARDENING (F07)
-- ============================================================================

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
  v_actor_emp public.employees;
  v_mgr public.employees;
  v_req public.employees;
BEGIN
  IF v_uid IS NULL OR p_assigned_manager_emp_id IS NULL OR p_requester_emp_id IS NULL THEN RETURN false; END IF;
  IF NOT public.is_active_employee() THEN RETURN false; END IF;

  SELECT * INTO v_actor_emp FROM public.employees WHERE profile_id = v_uid AND status = 'active' LIMIT 1;
  SELECT * INTO v_req FROM public.employees WHERE id = p_requester_emp_id;
  IF v_actor_emp.id IS NULL OR v_req.id IS NULL THEN RETURN false; END IF;

  -- Strict anti-self-approval + same-company tenant boundary
  IF v_actor_emp.id = p_requester_emp_id THEN RETURN false; END IF;
  IF v_actor_emp.company_id IS DISTINCT FROM v_req.company_id THEN RETURN false; END IF;
  IF NOT public.can_access_company(v_req.company_id) THEN RETURN false; END IF;

  IF v_actor_emp.id = p_assigned_manager_emp_id THEN RETURN true; END IF;

  SELECT * INTO v_mgr FROM public.employees WHERE id = p_assigned_manager_emp_id AND status = 'active';
  IF v_mgr.id IS NULL OR v_mgr.profile_id IS NULL OR v_mgr.company_id IS DISTINCT FROM v_req.company_id THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.permission_delegations pd
    WHERE pd.delegator_profile_id = v_mgr.profile_id
      AND pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND (pd.company_id IS NULL OR pd.company_id = v_req.company_id)
      AND trim(p_permission_code) = ANY(pd.delegated_permissions)
      AND (
        public.rbac_scope_covers(pd.scope_type, pd.scope_id, 'department', v_req.department_id)
        OR (v_req.home_branch_id IS NOT NULL AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, 'branch', v_req.home_branch_id))
      )
      AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, trim(p_permission_code), pd.scope_type, pd.scope_id)
  );
END;
$$;

-- Trigger preventing cross-company RBAC assignments & cross-company delegations
CREATE OR REPLACE FUNCTION public.enforce_same_company_rbac_records()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_scope_co uuid;
  v_active_co uuid := public.current_active_company_id();
BEGIN
  v_scope_co := public.resolve_scope_company_id(NEW.scope_type, NEW.scope_id);

  IF NEW.scope_type <> 'global' AND v_scope_co IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Scope RBAC tidak mengarah ke entitas perusahaan yang valid.';
  END IF;

  NEW.company_id := COALESCE(v_scope_co, NEW.company_id, v_active_co);

  IF NEW.scope_type = 'global' THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_explicit_global_super_admin(auth.uid()) THEN
      RAISE EXCEPTION 'FORBIDDEN: Scope global hanya dapat ditetapkan oleh Super Admin global.';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'user_role_assignments' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_company_memberships ucm
      WHERE ucm.profile_id = NEW.profile_id AND ucm.company_id = NEW.company_id
        AND ucm.is_active = true AND ucm.revoked_at IS NULL
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Pengguna target tidak memiliki keanggotaan aktif pada perusahaan scope tersebut.';
    END IF;
  ELSIF TG_TABLE_NAME = 'permission_delegations' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_company_memberships u1
      JOIN public.user_company_memberships u2 ON u2.company_id = u1.company_id
      WHERE u1.profile_id = NEW.delegator_profile_id AND u1.company_id = NEW.company_id AND u1.is_active = true AND u1.revoked_at IS NULL
        AND u2.profile_id = NEW.delegate_profile_id AND u2.is_active = true AND u2.revoked_at IS NULL
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Pemberi dan penerima delegasi harus anggota aktif perusahaan yang sama.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ura_same_company ON public.user_role_assignments;
CREATE TRIGGER trg_ura_same_company
  BEFORE INSERT OR UPDATE ON public.user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_rbac_records();

DROP TRIGGER IF EXISTS trg_pd_same_company ON public.permission_delegations;
CREATE TRIGGER trg_pd_same_company
  BEFORE INSERT OR UPDATE ON public.permission_delegations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_rbac_records();

-- Active-company-scoped RBAC overview
CREATE OR REPLACE FUNCTION public.admin_list_rbac_overview(
  p_limit_logs integer DEFAULT 100
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co uuid := public.current_active_company_id();
  v_is_super boolean := public.is_explicit_global_super_admin(v_uid);
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit_logs, 100), 10), 250);
  v_roles jsonb;
  v_perms jsonb;
  v_users jsonb;
  v_assigns jsonb;
  v_dels jsonb;
  v_logs jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (v_is_super OR (v_co IS NOT NULL AND public.has_operational_permission('access_control.view', 'company', v_co))) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', r.id, 'code', r.code, 'name', r.name, 'hierarchy_rank', r.hierarchy_rank,
    'is_system', r.is_system, 'description', r.description, 'is_active', r.is_active,
    'permission_codes', COALESCE((
      SELECT jsonb_agg(p.code ORDER BY p.code) FROM public.role_permissions rp
      JOIN public.permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id
    ), '[]'::jsonb)
  ) ORDER BY r.hierarchy_rank DESC), '[]'::jsonb) INTO v_roles FROM public.roles r;

  SELECT COALESCE(jsonb_agg(row_to_json(p) ORDER BY p.category, p.code), '[]'::jsonb) INTO v_perms FROM public.permissions p;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'profile_id', pr.id, 'base_role', pr.role, 'employee_code', e.employee_code,
    'display_name', COALESCE(e.full_name, 'Admin (' || left(pr.id::text, 8) || ')'),
    'employee_status', e.status
  ) ORDER BY COALESCE(e.full_name, pr.id::text)), '[]'::jsonb) INTO v_users
  FROM public.profiles pr
  JOIN public.user_company_memberships ucm ON ucm.profile_id = pr.id AND ucm.company_id = v_co AND ucm.is_active = true AND ucm.revoked_at IS NULL
  LEFT JOIN public.employees e ON e.profile_id = pr.id AND e.company_id = v_co;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ura.id, 'profile_id', ura.profile_id, 'base_role', pr.role, 'employee_code', e.employee_code,
    'display_name', COALESCE(e.full_name, 'Admin'), 'role_id', r.id, 'role_code', r.code, 'role_name', r.name,
    'hierarchy_rank', r.hierarchy_rank, 'scope_type', ura.scope_type, 'scope_id', ura.scope_id,
    'scope_label', ura.scope_type, 'effective_from', ura.effective_from, 'effective_to', ura.effective_to,
    'note', ura.note, 'is_active', ura.is_active, 'created_at', ura.created_at
  ) ORDER BY ura.created_at DESC), '[]'::jsonb) INTO v_assigns
  FROM public.user_role_assignments ura
  JOIN public.profiles pr ON pr.id = ura.profile_id
  JOIN public.roles r ON r.id = ura.role_id
  LEFT JOIN public.employees e ON e.profile_id = pr.id AND e.company_id = v_co
  WHERE ura.company_id = v_co OR (v_is_super AND ura.company_id IS NULL);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', pd.id, 'delegator_profile_id', pd.delegator_profile_id,
    'delegator_name', COALESCE(e1.full_name, left(pd.delegator_profile_id::text, 8)),
    'delegate_profile_id', pd.delegate_profile_id,
    'delegate_name', COALESCE(e2.full_name, left(pd.delegate_profile_id::text, 8)),
    'delegated_permissions', pd.delegated_permissions, 'scope_type', pd.scope_type, 'scope_id', pd.scope_id,
    'valid_from', pd.valid_from, 'valid_until', pd.valid_until, 'revoked_at', pd.revoked_at,
    'revoke_reason', pd.revoke_reason, 'reason', pd.reason, 'created_at', pd.created_at
  ) ORDER BY pd.created_at DESC), '[]'::jsonb) INTO v_dels
  FROM public.permission_delegations pd
  LEFT JOIN public.employees e1 ON e1.profile_id = pd.delegator_profile_id AND e1.company_id = v_co
  LEFT JOIN public.employees e2 ON e2.profile_id = pd.delegate_profile_id AND e2.company_id = v_co
  WHERE pd.company_id = v_co OR (v_is_super AND pd.company_id IS NULL);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', l.id, 'actor_profile_id', l.actor_profile_id,
    'actor_name', COALESCE(e.full_name, 'Admin'), 'action', l.action, 'target_type', l.target_type,
    'target_id', l.target_id, 'scope_type', l.scope_type, 'scope_id', l.scope_id,
    'details', l.details, 'created_at', l.created_at
  ) ORDER BY l.created_at DESC), '[]'::jsonb) INTO v_logs
  FROM (
    SELECT * FROM public.rbac_audit_logs
    WHERE company_id = v_co OR (v_is_super AND company_id IS NULL)
    ORDER BY created_at DESC LIMIT v_lim
  ) l
  LEFT JOIN public.employees e ON e.profile_id = l.actor_profile_id AND e.company_id = v_co;

  RETURN jsonb_build_object(
    'summary', jsonb_build_object(
      'total_roles', jsonb_array_length(v_roles),
      'total_permissions', jsonb_array_length(v_perms),
      'active_assignments', jsonb_array_length(v_assigns),
      'active_delegations', jsonb_array_length(v_dels)
    ),
    'roles', v_roles, 'permissions', v_perms, 'users', v_users,
    'assignments', v_assigns, 'delegations', v_dels, 'audit_logs', v_logs
  );
END;
$$;

-- ============================================================================
-- 7. COMPANY-SCOPED PAYROLL, ETL, ANALYTICS, REPORTS & ORG TREE (F03)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.generate_payroll(p_period_start date)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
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
  IF v_company_id IS NULL OR NOT public.has_operational_permission('payroll.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_period_start IS NULL OR EXTRACT(DAY FROM p_period_start) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Awal periode harus tanggal 1 bulan kalender.';
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::date + interval '1 month - 1 day')::date;
  IF v_period_end >= v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payroll hanya dapat di-generate untuk bulan kalender yang sudah selesai (WITA).';
  END IF;

  -- Company-scoped deterministic lock
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_company_id::text || ':' || p_period_start::text));

  SELECT * INTO v_period FROM public.payroll_periods pp
  WHERE pp.company_id = v_company_id AND pp.period_start = p_period_start FOR UPDATE;
  IF v_period.id IS NOT NULL AND v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  SELECT string_agg(e.employee_code || ' (' || e.full_name || ')', ', ' ORDER BY e.employee_code)
  INTO v_missing
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_company_id
    AND COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period_end
    AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.company_id = v_company_id AND sc.effective_from <= p_period_start
    );

  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'MISSING_SALARY: %', v_missing; END IF;

  IF v_period.id IS NULL THEN
    INSERT INTO public.payroll_periods (company_id, period_start, period_end, status)
    VALUES (v_company_id, p_period_start, v_period_end, 'draft')
    RETURNING * INTO v_period;
  ELSE
    UPDATE public.overtime_requests SET payroll_period_id = NULL
    WHERE company_id = v_company_id AND payroll_period_id = v_period.id AND is_locked_in_payroll = false;
    DELETE FROM public.payroll_records WHERE period_id = v_period.id AND company_id = v_company_id;
  END IF;

  FOR v_emp IN
    SELECT e.id, e.employee_code, e.full_name, e.department_id, d.name AS department_name
    FROM public.employees e
    JOIN public.departments d ON d.id = e.department_id
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id
      AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= v_period_end
      AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    ORDER BY e.id ASC
  LOOP
    SELECT * INTO v_comp FROM public.salary_components sc
    WHERE sc.employee_id = v_emp.id AND sc.company_id = v_company_id AND sc.effective_from <= p_period_start
    ORDER BY sc.effective_from DESC LIMIT 1;

    SELECT count(*)::integer INTO v_present FROM public.attendances a
    WHERE a.employee_id = v_emp.id AND a.company_id = v_company_id
      AND a.work_date BETWEEN p_period_start AND v_period_end
      AND (EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5 OR EXISTS (
        SELECT 1 FROM public.employee_schedules es WHERE es.employee_id = a.employee_id AND es.work_date = a.work_date AND es.is_day_off = false
      ));

    SELECT COALESCE(SUM(o.calculated_amount), 0)::bigint INTO v_ot_auto FROM public.overtime_requests o
    WHERE o.employee_id = v_emp.id AND o.company_id = v_company_id AND o.status = 'approved'
      AND o.work_date BETWEEN p_period_start AND v_period_end
      AND o.is_locked_in_payroll = false AND (o.payroll_period_id IS NULL OR o.payroll_period_id = v_period.id);

    UPDATE public.overtime_requests SET payroll_period_id = v_period.id
    WHERE employee_id = v_emp.id AND company_id = v_company_id AND status = 'approved'
      AND work_date BETWEEN p_period_start AND v_period_end AND is_locked_in_payroll = false AND payroll_period_id IS NULL;

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_gross := v_comp.base_salary + v_comp.fixed_allowance + v_meal + v_ot_auto;

    INSERT INTO public.payroll_records (
      company_id, period_id, employee_id, employee_code_snapshot, name_snapshot,
      department_id, department_name_snapshot,
      base_salary, fixed_allowance, meal_rate, present_days,
      meal_total, overtime_auto, overtime_manual_adjustment, overtime, bonus, deduction, gross, net, payment_status
    )
    VALUES (
      v_company_id, v_period.id, v_emp.id, v_emp.employee_code, v_emp.full_name,
      v_emp.department_id, v_emp.department_name,
      v_comp.base_salary, v_comp.fixed_allowance, v_comp.meal_rate, v_present,
      v_meal, v_ot_auto, 0, v_ot_auto, 0, 0, v_gross, v_gross, 'unpaid'
    );
  END LOOP;

  RETURN v_period;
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

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = p_period_id FOR UPDATE;
  IF v_period.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;

  IF NOT (
    public.can_access_company(v_period.company_id)
    AND v_period.company_id = public.current_active_company_id()
    AND public.has_operational_permission('payroll.approve', 'company', v_period.company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_period.company_id::text || ':' || v_period.period_start::text));

  SELECT string_agg(e.employee_code, ', ') INTO v_missing
  FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_period.company_id AND COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end AND (e.end_date IS NULL OR e.end_date >= v_period.period_start)
    AND NOT EXISTS (SELECT 1 FROM public.salary_components sc WHERE sc.employee_id = e.id AND sc.effective_from <= v_period.period_start);
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'MISSING_SALARY: %', v_missing; END IF;

  SELECT count(*)::integer INTO v_eligible_count
  FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_period.company_id AND COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end AND (e.end_date IS NULL OR e.end_date >= v_period.period_start);

  SELECT count(*)::integer INTO v_record_count FROM public.payroll_records pr WHERE pr.period_id = v_period.id;
  IF v_eligible_count = 0 OR v_record_count <> v_eligible_count THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Daftar record draft tidak cocok dengan jumlah karyawan eligible perusahaan.';
  END IF;

  FOR v_rec IN SELECT * FROM public.payroll_records pr WHERE pr.period_id = v_period.id ORDER BY pr.employee_id ASC FOR UPDATE LOOP
    SELECT count(*)::integer INTO v_present FROM public.attendances a
    WHERE a.employee_id = v_rec.employee_id AND a.company_id = v_period.company_id
      AND a.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND (EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5 OR EXISTS (
        SELECT 1 FROM public.employee_schedules es WHERE es.employee_id = a.employee_id AND es.work_date = a.work_date AND es.is_day_off = false
      ));

    SELECT COALESCE(SUM(o.calculated_amount), 0)::bigint INTO v_ot_auto FROM public.overtime_requests o
    WHERE o.employee_id = v_rec.employee_id AND o.company_id = v_period.company_id AND o.status = 'approved'
      AND o.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND o.is_locked_in_payroll = false AND (o.payroll_period_id IS NULL OR o.payroll_period_id = v_period.id);

    UPDATE public.overtime_requests SET payroll_period_id = v_period.id, is_locked_in_payroll = true
    WHERE employee_id = v_rec.employee_id AND company_id = v_period.company_id AND status = 'approved'
      AND work_date BETWEEN v_period.period_start AND v_period.period_end AND is_locked_in_payroll = false
      AND (payroll_period_id IS NULL OR payroll_period_id = v_period.id);

    v_meal := v_present::bigint * v_rec.meal_rate;
    v_total_ot := v_ot_auto + v_rec.overtime_manual_adjustment;
    v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_meal + v_total_ot + v_rec.bonus;
    v_net := v_gross - v_rec.deduction;
    IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih negatif pada %.', v_rec.employee_code_snapshot; END IF;

    UPDATE public.payroll_records
    SET present_days = v_present, meal_total = v_meal, overtime_auto = v_ot_auto, overtime = v_total_ot, gross = v_gross, net = v_net
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.payroll_periods SET status = 'finalized', finalized_by = v_uid, finalized_at = now()
  WHERE id = v_period.id RETURNING * INTO v_final;
  RETURN v_final;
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
  v_company_id uuid := public.current_active_company_id();
  v_today date := public.today_wita();
  v_now timestamptz := now();
  v_office_end time := '17:00:00'::time;
  v_rows_written integer := 0;
  v_run_id uuid;
  v_started_at timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date OR p_end_date > v_today OR (p_end_date - p_start_date + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal ETL tidak valid.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('etl:attendance_facts:' || v_company_id::text));

  SELECT COALESCE(o.work_end, '17:00:00'::time) INTO v_office_end
  FROM public.office_locations o WHERE o.company_id = v_company_id AND o.is_active = true LIMIT 1;

  DELETE FROM public.attendance_daily_facts
  WHERE company_id = v_company_id AND work_date BETWEEN p_start_date AND p_end_date;

  WITH all_dates AS (SELECT d::date AS work_date FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d),
  eligible_emp_days AS (
    SELECT e.id AS employee_id, e.department_id AS current_dept_id, ad.work_date, es.shift_id,
           (es.id IS NOT NULL) AS has_schedule, sh.expected_work_minutes AS shift_expected_minutes, es.scheduled_end_at AS sched_end_at
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN all_dates ad
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = ad.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    WHERE e.company_id = v_company_id AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= ad.work_date AND (e.end_date IS NULL OR e.end_date >= ad.work_date)
      AND ((es.id IS NOT NULL AND es.is_day_off = false) OR (es.id IS NULL AND EXTRACT(ISODOW FROM ad.work_date) BETWEEN 1 AND 5))
  )
  INSERT INTO public.attendance_daily_facts (
    company_id, employee_id, work_date, department_id, status, leave_type,
    is_late, late_minutes, is_incomplete, shift_id, is_scheduled_day, scheduled_minutes, actual_minutes, overtime_minutes, refreshed_at
  )
  SELECT
    v_company_id, eed.employee_id, eed.work_date, COALESCE(a.department_id, eed.current_dept_id),
    CASE WHEN a.id IS NOT NULL THEN 'present' WHEN lr.id IS NOT NULL THEN 'leave'
         WHEN eed.work_date = v_today AND COALESCE(eed.sched_end_at, (eed.work_date::text || ' ' || v_office_end::text)::timestamp AT TIME ZONE 'Asia/Makassar') >= v_now THEN 'pending'
         ELSE 'absent' END,
    CASE WHEN a.id IS NULL AND lr.id IS NOT NULL THEN lr.leave_type ELSE NULL END,
    (a.id IS NOT NULL AND a.late_minutes > 0), COALESCE(a.late_minutes, 0),
    (a.id IS NOT NULL AND a.check_out_at IS NULL AND v_now > COALESCE(a.scheduled_end_at, eed.sched_end_at, (eed.work_date::text || ' ' || a.scheduled_end::text)::timestamp AT TIME ZONE 'Asia/Makassar')),
    eed.shift_id, eed.has_schedule, CASE WHEN eed.has_schedule THEN eed.shift_expected_minutes ELSE NULL END,
    CASE WHEN a.id IS NULL THEN NULL WHEN a.worked_minutes IS NOT NULL THEN a.worked_minutes
         WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer) ELSE NULL END,
    COALESCE((SELECT SUM(o.approved_minutes)::integer FROM public.overtime_requests o WHERE o.employee_id = eed.employee_id AND o.work_date = eed.work_date AND o.status = 'approved'), 0),
    now()
  FROM eligible_emp_days eed
  LEFT JOIN public.attendances a ON a.employee_id = eed.employee_id AND a.work_date = eed.work_date
  LEFT JOIN LATERAL (
    SELECT l.id, l.leave_type FROM public.leave_requests l
    WHERE l.employee_id = eed.employee_id AND l.status = 'approved' AND eed.work_date BETWEEN l.start_date AND l.end_date
    ORDER BY l.created_at DESC LIMIT 1
  ) lr ON true;

  GET DIAGNOSTICS v_rows_written = ROW_COUNT;

  INSERT INTO public.etl_runs (
    company_id, run_type, range_start, range_end, started_by, started_at, finished_at, status, rows_read, rows_written, rows_rejected
  )
  VALUES (v_company_id, 'attendance_facts', p_start_date, p_end_date, v_uid, v_started_at, now(), 'success', v_rows_written, v_rows_written, 0)
  RETURNING id INTO v_run_id;

  RETURN jsonb_build_object('run_id', v_run_id, 'rows_written', v_rows_written, 'status', 'success');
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
  v_company_id uuid := public.current_active_company_id();
  v_type text := lower(trim(COALESCE(p_report_type, '')));
  v_scope_type text := CASE WHEN p_department_id IS NULL THEN 'company' ELSE 'department' END;
  v_scope_id uuid := COALESCE(p_department_id, v_company_id);
  v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
  END IF;

  IF NOT (
    public.has_operational_permission('reports.view', v_scope_type, v_scope_id)
    AND public.has_operational_permission('reports.export', v_scope_type, v_scope_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_type = 'employees' THEN
    IF NOT public.has_operational_permission('employee.view', v_scope_type, v_scope_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT e.employee_code, e.full_name, d.code AS department_code, d.name AS department_name,
             e.position, e.hire_date, e.end_date, e.employment_type, e.status
      FROM public.employees e JOIN public.departments d ON d.id = e.department_id
      WHERE e.company_id = v_company_id AND (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY e.employee_code
    ) t;
  ELSIF v_type = 'attendance_summary' THEN
    IF NOT public.has_operational_permission('attendance.view', v_scope_type, v_scope_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT e.employee_code, e.full_name, d.name AS department_name,
             count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
             count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days,
             COALESCE(sum(f.late_minutes), 0)::integer AS total_late_minutes,
             count(*) FILTER (WHERE f.status = 'leave')::integer AS leave_days,
             count(*) FILTER (WHERE f.status = 'absent')::integer AS absent_days,
             count(*) FILTER (WHERE f.status = 'present' AND f.is_incomplete)::integer AS incomplete_days
      FROM public.attendance_daily_facts f
      JOIN public.employees e ON e.id = f.employee_id JOIN public.departments d ON d.id = f.department_id
      WHERE f.company_id = v_company_id
        AND (p_start_date IS NULL OR f.work_date >= p_start_date)
        AND (p_end_date IS NULL OR f.work_date <= p_end_date)
        AND (p_department_id IS NULL OR f.department_id = p_department_id)
      GROUP BY e.employee_code, e.full_name, d.name ORDER BY e.employee_code
    ) t;
  ELSIF v_type = 'leave_summary' THEN
    IF NOT public.has_operational_permission('leave.view', v_scope_type, v_scope_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT e.employee_code, e.full_name, d.name AS department_name, lr.leave_type, lr.start_date, lr.end_date, lr.status
      FROM public.leave_requests lr JOIN public.employees e ON e.id = lr.employee_id JOIN public.departments d ON d.id = e.department_id
      WHERE lr.company_id = v_company_id
        AND (p_start_date IS NULL OR lr.end_date >= p_start_date)
        AND (p_end_date IS NULL OR lr.start_date <= p_end_date)
        AND (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY lr.created_at DESC
    ) t;
  ELSIF v_type = 'payroll_final' THEN
    IF NOT (public.has_operational_permission('payroll.view', v_scope_type, v_scope_id) OR public.has_operational_permission('payroll.approve', v_scope_type, v_scope_id)) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT to_char(pp.period_start, 'YYYY-MM') AS period, pr.employee_code_snapshot AS employee_code,
             pr.name_snapshot AS full_name, pr.department_name_snapshot AS department_name,
             pr.present_days, pr.base_salary, pr.fixed_allowance, pr.meal_total, pr.overtime,
             pr.bonus, pr.deduction, pr.gross, pr.net, pr.payment_status
      FROM public.payroll_records pr JOIN public.payroll_periods pp ON pp.id = pr.period_id
      WHERE pr.company_id = v_company_id AND pp.status = 'finalized'
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      ORDER BY pp.period_start DESC, pr.employee_code_snapshot
    ) t;
  ELSE
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis laporan tidak valid.';
  END IF;

  RETURN COALESCE(v_rows, '[]'::jsonb);
END;
$$;

-- Remaining F03 RPCs: Company-scoped ETL Import, HR Analytics, Workforce Analytics, Org Tree, and Leave Batch Engines
CREATE OR REPLACE FUNCTION public.import_employee_rows(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_total integer := 0;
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
  IF v_company_id IS NULL OR NOT (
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
    ELSIF EXISTS (SELECT 1 FROM public.employees e WHERE e.company_id = v_company_id AND upper(e.employee_code) = v_code) THEN
      v_reason := 'employee_code sudah terdaftar pada perusahaan aktif';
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
      WHERE d.company_id = v_company_id AND d.code = v_dept_code AND d.is_active = true
      LIMIT 1;

      IF v_dept_id IS NULL THEN
        v_reason := 'department_code tidak ditemukan pada perusahaan aktif atau nonaktif';
      ELSIF NOT (
        public.has_operational_permission('employee.create', 'department', v_dept_id)
        AND public.has_operational_permission('employee.manage', 'department', v_dept_id)
      ) THEN
        RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki otorisasi impor karyawan untuk departemen %.', v_dept_code;
      END IF;
    END IF;

    IF v_reason IS NOT NULL THEN
      v_rejected := v_rejected + 1;
      v_rejections := v_rejections || jsonb_build_object('row', v_idx, 'employee_code', v_code, 'reason', v_reason);
    ELSE
      INSERT INTO public.employees (
        company_id, employee_code, full_name, department_id, position, hire_date, employment_type, status
      )
      VALUES (
        v_company_id, v_code, v_name, v_dept_id, v_pos, v_hire_date, v_type, 'active'
      );
      v_written := v_written + 1;
    END IF;
  END LOOP;

  INSERT INTO public.etl_runs (
    company_id, run_type, started_by, finished_at, status, rows_read, rows_written, rows_rejected
  )
  VALUES (v_company_id, 'import_employees', v_uid, now(), 'success', v_total, v_written, v_rejected)
  RETURNING id INTO v_run_id;

  RETURN jsonb_build_object(
    'run_id', v_run_id, 'rows_read', v_total, 'rows_written', v_written,
    'rows_rejected', v_rejected, 'rejections', v_rejections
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
  v_company_id uuid := public.current_active_company_id();
  v_scope_type text := CASE WHEN p_department_id IS NULL THEN 'company' ELSE 'department' END;
  v_scope_id uuid := COALESCE(p_department_id, v_company_id);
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
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
  END IF;

  IF NOT public.has_operational_permission('reports.view', v_scope_type, v_scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  v_can_view_payroll := public.has_operational_permission('payroll.view', v_scope_type, v_scope_id)
                     OR public.has_operational_permission('payroll.approve', v_scope_type, v_scope_id);

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal analitik tidak valid.';
  END IF;

  SELECT COALESCE(o.work_end, '17:00:00'::time) INTO v_office_end
  FROM public.office_locations o WHERE o.company_id = v_company_id AND o.is_active = true LIMIT 1;

  SELECT max(f.refreshed_at), count(DISTINCT f.work_date)::integer
  INTO v_last_refreshed, v_covered_weekdays
  FROM public.attendance_daily_facts f
  WHERE f.company_id = v_company_id
    AND f.work_date BETWEEN p_start_date AND p_end_date
    AND (p_department_id IS NULL OR f.department_id = p_department_id);

  SELECT count(*)::integer INTO v_expected_weekdays
  FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5;

  SELECT GREATEST(
    COALESCE((SELECT max(updated_at) FROM public.employees WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.attendances WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.leave_requests WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.departments WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.office_locations WHERE company_id = v_company_id), '1970-01-01'::timestamptz)
  ) INTO v_latest_source_update;

  IF v_last_refreshed IS NULL THEN
    v_is_stale := true; v_stale_reason := 'Data fakta belum diproses untuk rentang ini.';
  ELSIF v_covered_weekdays < v_expected_weekdays THEN
    v_is_stale := true; v_stale_reason := 'Cakupan hari kerja belum lengkap. Klik Perbarui analitik.';
  ELSIF v_latest_source_update > v_last_refreshed THEN
    v_is_stale := true; v_stale_reason := 'Terdapat transaksi baru setelah refresh ETL terakhir.';
  ELSIF p_end_date >= v_today
        AND (v_last_refreshed AT TIME ZONE 'Asia/Makassar')::date = v_today
        AND (v_last_refreshed AT TIME ZONE 'Asia/Makassar')::time <= v_office_end
        AND v_now_time > v_office_end THEN
    v_is_stale := true; v_stale_reason := 'Jam pulang hari ini telah lewat sejak refresh terakhir.';
  END IF;

  SELECT count(*)::integer INTO v_headcount
  FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_company_id AND COALESCE(p.role, 'employee') = 'employee'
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
  ) INTO v_kpis
  FROM public.attendance_daily_facts f
  WHERE f.company_id = v_company_id AND f.work_date BETWEEN p_start_date AND p_end_date
    AND (p_department_id IS NULL OR f.department_id = p_department_id);

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_dept_headcount FROM (
    SELECT d.name AS departemen, count(e.id)::integer AS aktif
    FROM public.departments d
    LEFT JOIN public.employees e ON e.department_id = d.id AND e.company_id = v_company_id
     AND e.hire_date <= LEAST(p_end_date, v_today) AND (e.end_date IS NULL OR e.end_date >= LEAST(p_end_date, v_today))
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = e.profile_id AND p.role = 'admin')
    WHERE d.company_id = v_company_id AND d.is_active = true AND (p_department_id IS NULL OR d.id = p_department_id)
    GROUP BY d.id, d.name ORDER BY d.name
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_status_dist FROM (
    SELECT f.status, count(*)::integer AS total
    FROM public.attendance_daily_facts f
    WHERE f.company_id = v_company_id AND f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY f.status ORDER BY f.status
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_weekly_trend FROM (
    SELECT to_char(date_trunc('week', f.work_date)::date, 'YYYY-MM-DD') AS minggu,
           count(*)::integer AS expected_days,
           count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
           count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days
    FROM public.attendance_daily_facts f
    WHERE f.company_id = v_company_id AND f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY date_trunc('week', f.work_date)::date ORDER BY date_trunc('week', f.work_date)::date
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_late_by_dept FROM (
    SELECT d.name AS departemen,
           count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS telat,
           count(*) FILTER (WHERE f.status = 'present')::integer AS hadir
    FROM public.attendance_daily_facts f JOIN public.departments d ON d.id = f.department_id
    WHERE f.company_id = v_company_id AND f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY d.id, d.name ORDER BY d.name
  ) t;

  IF v_can_view_payroll THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_payroll_monthly FROM (
      SELECT to_char(pp.period_start, 'YYYY-MM') AS bulan,
             COALESCE(sum(pr.gross), 0)::bigint AS gross,
             COALESCE(sum(pr.net), 0)::bigint AS net
      FROM public.payroll_periods pp JOIN public.payroll_records pr ON pr.period_id = pp.id
      WHERE pp.company_id = v_company_id AND pp.status = 'finalized'
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      GROUP BY pp.period_start ORDER BY pp.period_start
    ) t;
  END IF;

  RETURN jsonb_build_object(
    'freshness', jsonb_build_object('last_refreshed_at', v_last_refreshed, 'is_stale', v_is_stale, 'stale_reason', v_stale_reason, 'has_facts', (v_last_refreshed IS NOT NULL)),
    'kpis', v_kpis, 'headcount_by_department', v_dept_headcount,
    'status_distribution', v_status_dist, 'weekly_trend', v_weekly_trend,
    'late_by_department', v_late_by_dept, 'monthly_payroll', v_payroll_monthly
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
  v_company_id uuid := public.current_active_company_id();
  v_scope_type text := CASE WHEN p_department_id IS NULL THEN 'company' ELSE 'department' END;
  v_scope_id uuid := COALESCE(p_department_id, v_company_id);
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
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
  END IF;

  IF NOT public.has_operational_permission('reports.view', v_scope_type, v_scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  v_can_view_attendance := public.has_operational_permission('attendance.view', v_scope_type, v_scope_id)
                        OR public.has_operational_permission('attendance.manage', v_scope_type, v_scope_id);

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal analitik tidak valid.';
  END IF;
  IF (p_end_date - p_start_date + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang analitik maksimal 366 hari.';
  END IF;

  SELECT COALESCE(o.work_end, '17:00:00'::time) INTO v_office_end
  FROM public.office_locations o WHERE o.company_id = v_company_id AND o.is_active = true LIMIT 1;

  WITH dates AS (SELECT d::date AS work_date FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d),
  emp_days AS (
    SELECT e.id AS employee_id, e.department_id, d.work_date, es.id AS schedule_id, es.is_day_off,
           es.scheduled_end_at, sh.expected_work_minutes, a.id AS attendance_id, a.check_in_at, a.check_out_at, a.late_minutes,
           COALESCE(a.worked_minutes, CASE WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer) ELSE NULL END) AS eff_worked_minutes,
           COALESCE(a.scheduled_end_at, es.scheduled_end_at, (d.work_date::text || ' ' || COALESCE(a.scheduled_end, v_office_end)::text)::timestamp AT TIME ZONE 'Asia/Makassar') AS eff_sched_end_at,
           EXISTS (SELECT 1 FROM public.leave_requests lr WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date) AS on_approved_leave
    FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    LEFT JOIN public.attendances a ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE e.company_id = v_company_id AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= d.work_date AND (e.end_date IS NULL OR e.end_date >= d.work_date)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  ),
  work_days AS (SELECT * FROM emp_days WHERE (schedule_id IS NOT NULL AND is_day_off = false) OR (schedule_id IS NULL AND EXTRACT(ISODOW FROM work_date) BETWEEN 1 AND 5)),
  ot_agg AS (
    SELECT COALESCE(SUM(o.approved_minutes), 0) AS total_ot_mins, COALESCE(SUM(o.calculated_amount), 0)::bigint AS total_ot_cost,
           COALESCE(SUM(o.approved_minutes) FILTER (WHERE NOT o.is_holiday_rate), 0) AS weekday_ot_mins,
           COALESCE(SUM(o.approved_minutes) FILTER (WHERE o.is_holiday_rate), 0) AS holiday_ot_mins
    FROM public.overtime_requests o JOIN public.employees e ON e.id = o.employee_id
    WHERE o.company_id = v_company_id AND o.status = 'approved' AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  ),
  corr_agg AS (
    SELECT count(*)::integer AS total_corr, count(*) FILTER (WHERE c.status = 'approved')::integer AS approved_corr,
           count(*) FILTER (WHERE c.status = 'rejected')::integer AS rejected_corr, count(*) FILTER (WHERE c.status = 'pending')::integer AS pending_corr,
           count(*) FILTER (WHERE c.correction_type = 'missing_checkin')::integer AS missing_in,
           count(*) FILTER (WHERE c.correction_type = 'missing_checkout')::integer AS missing_out
    FROM public.attendance_correction_requests c JOIN public.employees e ON e.id = c.employee_id
    WHERE c.company_id = v_company_id AND c.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  )
  SELECT jsonb_build_object(
    'scheduled_working_days', count(*) FILTER (WHERE NOT on_approved_leave)::integer,
    'present_count', count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer,
    'late_arrivals', count(*) FILTER (WHERE attendance_id IS NOT NULL AND late_minutes > 0)::integer,
    'early_departures', count(*) FILTER (WHERE attendance_id IS NOT NULL AND check_out_at IS NOT NULL AND check_out_at < eff_sched_end_at)::integer,
    'absences', count(*) FILTER (WHERE attendance_id IS NULL AND NOT on_approved_leave AND NOT (work_date = v_today AND eff_sched_end_at >= v_now))::integer,
    'approved_leave_days', count(*) FILTER (WHERE attendance_id IS NULL AND on_approved_leave)::integer,
    'scheduled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false)::integer,
    'filled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false AND attendance_id IS NOT NULL)::integer,
    'unfilled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false AND attendance_id IS NULL AND NOT on_approved_leave)::integer,
    'schedule_conflicts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false AND on_approved_leave)::integer,
    'scheduled_hours', CASE WHEN count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false) > 0 THEN ROUND(SUM(COALESCE(expected_work_minutes, 0)) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false) / 60.0, 2) ELSE NULL END,
    'actual_hours', CASE WHEN count(*) FILTER (WHERE eff_worked_minutes IS NOT NULL) > 0 THEN ROUND(SUM(eff_worked_minutes) / 60.0, 2) ELSE NULL END,
    'total_overtime_hours', ROUND((SELECT total_ot_mins FROM ot_agg) / 60.0, 2),
    'total_overtime_cost', (SELECT total_ot_cost FROM ot_agg),
    'weekday_overtime_hours', ROUND((SELECT weekday_ot_mins FROM ot_agg) / 60.0, 2),
    'holiday_overtime_hours', ROUND((SELECT holiday_ot_mins FROM ot_agg) / 60.0, 2),
    'total_corrections', (SELECT total_corr FROM corr_agg), 'approved_corrections', (SELECT approved_corr FROM corr_agg),
    'rejected_corrections', (SELECT rejected_corr FROM corr_agg), 'pending_corrections', (SELECT pending_corr FROM corr_agg),
    'missing_checkin_count', (SELECT missing_in FROM corr_agg), 'missing_checkout_count', (SELECT missing_out FROM corr_agg)
  ) INTO v_summary FROM work_days;

  WITH dates AS (SELECT d::date AS work_date FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d),
  work_days AS (
    SELECT date_trunc('week', d.work_date)::date AS week_start, d.work_date, a.id AS attendance_id, a.late_minutes, a.check_out_at,
           COALESCE(a.scheduled_end_at, es.scheduled_end_at, (d.work_date::text || ' ' || COALESCE(a.scheduled_end, v_office_end)::text)::timestamp AT TIME ZONE 'Asia/Makassar') AS eff_sched_end_at,
           EXISTS (SELECT 1 FROM public.leave_requests lr WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date) AS on_approved_leave
    FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.attendances a ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE e.company_id = v_company_id AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= d.work_date AND (e.end_date IS NULL OR e.end_date >= d.work_date)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
      AND ((es.id IS NOT NULL AND es.is_day_off = false) OR (es.id IS NULL AND EXTRACT(ISODOW FROM d.work_date) BETWEEN 1 AND 5))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'week', to_char(w.week_start, 'YYYY-MM-DD'), 'present', w.present_cnt, 'late', w.late_cnt,
    'early_departure', w.early_cnt, 'absent', w.absent_cnt, 'leave', w.leave_cnt
  ) ORDER BY w.week_start ASC), '[]'::jsonb) INTO v_att_trends
  FROM (
    SELECT week_start,
           count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer AS present_cnt,
           count(*) FILTER (WHERE attendance_id IS NOT NULL AND late_minutes > 0)::integer AS late_cnt,
           count(*) FILTER (WHERE attendance_id IS NOT NULL AND check_out_at IS NOT NULL AND check_out_at < eff_sched_end_at)::integer AS early_cnt,
           count(*) FILTER (WHERE attendance_id IS NULL AND NOT on_approved_leave AND NOT (work_date = v_today AND eff_sched_end_at >= v_now))::integer AS absent_cnt,
           count(*) FILTER (WHERE attendance_id IS NULL AND on_approved_leave)::integer AS leave_cnt
    FROM work_days GROUP BY week_start
  ) w;

  WITH dates AS (SELECT d::date AS work_date FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d),
  dept_days AS (
    SELECT dept.id AS dept_id, dept.name AS dept_name, e.id AS employee_id, d.work_date, es.id AS schedule_id, es.is_day_off,
           sh.expected_work_minutes, a.id AS attendance_id, a.late_minutes,
           COALESCE(a.worked_minutes, CASE WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer) ELSE NULL END) AS eff_worked_minutes,
           EXISTS (SELECT 1 FROM public.leave_requests lr WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date) AS on_approved_leave
    FROM public.departments dept
    LEFT JOIN public.employees e ON e.department_id = dept.id AND e.company_id = v_company_id
    LEFT JOIN public.profiles p ON p.id = e.profile_id CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    LEFT JOIN public.attendances a ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE dept.company_id = v_company_id AND dept.is_active = true
      AND (p_department_id IS NULL OR dept.id = p_department_id)
      AND (e.id IS NULL OR (COALESCE(p.role, 'employee') = 'employee' AND e.hire_date <= d.work_date AND (e.end_date IS NULL OR e.end_date >= d.work_date)
           AND ((es.id IS NOT NULL AND es.is_day_off = false) OR (es.id IS NULL AND EXTRACT(ISODOW FROM d.work_date) BETWEEN 1 AND 5))))
  ),
  dept_ot AS (
    SELECT e.department_id, COALESCE(SUM(o.approved_minutes), 0) AS ot_mins, COALESCE(SUM(o.calculated_amount), 0)::bigint AS ot_cost
    FROM public.overtime_requests o JOIN public.employees e ON e.id = o.employee_id
    WHERE o.company_id = v_company_id AND o.status = 'approved' AND o.work_date BETWEEN p_start_date AND p_end_date
    GROUP BY e.department_id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'department_id', dd.dept_id, 'department_name', dd.dept_name,
    'scheduled_days', count(*) FILTER (WHERE dd.employee_id IS NOT NULL AND NOT dd.on_approved_leave)::integer,
    'present_days', count(*) FILTER (WHERE dd.attendance_id IS NOT NULL)::integer,
    'late_days', count(*) FILTER (WHERE dd.attendance_id IS NOT NULL AND dd.late_minutes > 0)::integer,
    'absent_days', count(*) FILTER (WHERE dd.employee_id IS NOT NULL AND dd.attendance_id IS NULL AND NOT dd.on_approved_leave AND dd.work_date < v_today)::integer,
    'scheduled_shifts', count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false)::integer,
    'filled_shifts', count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false AND dd.attendance_id IS NOT NULL)::integer,
    'scheduled_hours', CASE WHEN count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false) > 0 THEN ROUND(SUM(COALESCE(dd.expected_work_minutes, 0)) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false) / 60.0, 2) ELSE NULL END,
    'actual_hours', CASE WHEN count(*) FILTER (WHERE dd.eff_worked_minutes IS NOT NULL) > 0 THEN ROUND(SUM(dd.eff_worked_minutes) / 60.0, 2) ELSE NULL END,
    'overtime_hours', ROUND(COALESCE(MAX(dot.ot_mins), 0) / 60.0, 2),
    'overtime_cost', COALESCE(MAX(dot.ot_cost), 0)
  ) ORDER BY dd.dept_name ASC), '[]'::jsonb) INTO v_dept_metrics
  FROM dept_days dd LEFT JOIN dept_ot dot ON dot.department_id = dd.dept_id GROUP BY dd.dept_id, dd.dept_name;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'month', m.m_key, 'weekday_hours', ROUND(m.wd_mins / 60.0, 2), 'holiday_hours', ROUND(m.hol_mins / 60.0, 2),
    'total_hours', ROUND(m.tot_mins / 60.0, 2), 'total_cost', m.tot_cost
  ) ORDER BY m.m_key ASC), '[]'::jsonb) INTO v_ot_trends
  FROM (
    SELECT to_char(date_trunc('month', o.work_date), 'YYYY-MM') AS m_key,
           COALESCE(SUM(o.approved_minutes) FILTER (WHERE NOT o.is_holiday_rate), 0) AS wd_mins,
           COALESCE(SUM(o.approved_minutes) FILTER (WHERE o.is_holiday_rate), 0) AS hol_mins,
           COALESCE(SUM(o.approved_minutes), 0) AS tot_mins, COALESCE(SUM(o.calculated_amount), 0)::bigint AS tot_cost
    FROM public.overtime_requests o JOIN public.employees e ON e.id = o.employee_id
    WHERE o.company_id = v_company_id AND o.status = 'approved' AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    GROUP BY to_char(date_trunc('month', o.work_date), 'YYYY-MM')
  ) m;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'employee_code', oe.employee_code, 'full_name', oe.full_name, 'department_name', oe.department_name,
    'approved_hours', ROUND(oe.mins / 60.0, 2), 'total_cost', oe.cost, 'request_count', oe.req_cnt
  ) ORDER BY oe.mins DESC, oe.employee_code ASC), '[]'::jsonb) INTO v_ot_by_emp
  FROM (
    SELECT e.employee_code, e.full_name, d.name AS department_name, SUM(o.approved_minutes) AS mins,
           SUM(o.calculated_amount)::bigint AS cost, count(*)::integer AS req_cnt
    FROM public.overtime_requests o JOIN public.employees e ON e.id = o.employee_id JOIN public.departments d ON d.id = e.department_id
    WHERE o.company_id = v_company_id AND o.status = 'approved' AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    GROUP BY e.id, e.employee_code, e.full_name, d.name LIMIT 20
  ) oe;

  IF v_can_view_attendance THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'employee_code', cp.employee_code, 'full_name', cp.full_name, 'total_requests', cp.total_req,
      'missing_checkin', cp.m_in, 'missing_checkout', cp.m_out, 'approved', cp.app_cnt, 'rejected', cp.rej_cnt, 'pending', cp.pend_cnt
    ) ORDER BY cp.total_req DESC, cp.employee_code ASC), '[]'::jsonb) INTO v_corr_patterns
    FROM (
      SELECT e.employee_code, e.full_name, count(*)::integer AS total_req,
             count(*) FILTER (WHERE c.correction_type = 'missing_checkin')::integer AS m_in,
             count(*) FILTER (WHERE c.correction_type = 'missing_checkout')::integer AS m_out,
             count(*) FILTER (WHERE c.status = 'approved')::integer AS app_cnt,
             count(*) FILTER (WHERE c.status = 'rejected')::integer AS rej_cnt,
             count(*) FILTER (WHERE c.status = 'pending')::integer AS pend_cnt
      FROM public.attendance_correction_requests c JOIN public.employees e ON e.id = c.employee_id
      WHERE c.company_id = v_company_id AND c.work_date BETWEEN p_start_date AND p_end_date
        AND c.status <> 'cancelled' AND (p_department_id IS NULL OR e.department_id = p_department_id)
      GROUP BY e.id, e.employee_code, e.full_name HAVING count(*) >= 2
    ) cp;
  END IF;

  RETURN jsonb_build_object(
    'summary', v_summary, 'attendance_trends', v_att_trends, 'department_metrics', v_dept_metrics,
    'overtime_trends', v_ot_trends, 'overtime_by_employee', v_ot_by_emp, 'correction_patterns', v_corr_patterns
  );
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
  v_company_id uuid := public.current_active_company_id();
  v_today date := public.today_wita();
  v_is_company_wide boolean := false;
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
  IF v_company_id IS NULL OR NOT (
    public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('organization.manage')
    OR public.has_any_operational_permission('access_control.view')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_is_company_wide := (
    public.has_operational_permission('organization.view', 'company', v_company_id)
    OR public.has_operational_permission('organization.manage', 'company', v_company_id)
    OR public.has_operational_permission('access_control.view', 'company', v_company_id)
  );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', bu.id, 'code', bu.code, 'name', bu.name, 'description', bu.description,
    'head_employee_id', bu.head_employee_id, 'head_name', he.full_name, 'is_active', bu.is_active
  ) ORDER BY bu.code ASC), '[]'::jsonb) INTO v_bus
  FROM public.business_units bu LEFT JOIN public.employees he ON he.id = bu.head_employee_id
  WHERE bu.company_id = v_company_id AND (p_include_inactive OR bu.is_active = true)
    AND (v_is_company_wide OR public.has_operational_permission('organization.view', 'business_unit', bu.id) OR public.has_operational_permission('organization.manage', 'business_unit', bu.id));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', b.id, 'code', b.code, 'name', b.name, 'city', b.city, 'address', b.address,
    'timezone', b.timezone, 'office_location_id', b.office_location_id, 'office_location_name', ol.name,
    'is_headquarters', b.is_headquarters, 'is_active', b.is_active
  ) ORDER BY b.is_headquarters DESC, b.code ASC), '[]'::jsonb) INTO v_branches
  FROM public.branches b LEFT JOIN public.office_locations ol ON ol.id = b.office_location_id
  WHERE b.company_id = v_company_id AND (p_include_inactive OR b.is_active = true)
    AND (v_is_company_wide OR public.has_operational_permission('organization.view', 'branch', b.id) OR public.has_operational_permission('organization.manage', 'branch', b.id));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', d.id, 'code', d.code, 'name', d.name, 'parent_department_id', d.parent_department_id,
    'business_unit_id', d.business_unit_id, 'branch_id', d.branch_id,
    'head_employee_id', d.head_employee_id, 'head_name', he.full_name, 'is_active', d.is_active,
    'active_assignment_count', (
      SELECT count(*)::integer FROM public.employee_assignments ea
      WHERE ea.department_id = d.id AND ea.company_id = v_company_id AND ea.is_active = true
        AND v_today BETWEEN ea.effective_from AND COALESCE(ea.effective_to, '9999-12-31'::date)
    )
  ) ORDER BY d.code ASC), '[]'::jsonb) INTO v_depts
  FROM public.departments d LEFT JOIN public.employees he ON he.id = d.head_employee_id
  WHERE d.company_id = v_company_id AND (p_include_inactive OR d.is_active = true)
    AND (v_is_company_wide OR public.has_operational_permission('organization.view', 'department', d.id) OR public.has_operational_permission('organization.manage', 'department', d.id));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', jg.id, 'code', jg.code, 'name', jg.name, 'grade_level', jg.grade_level, 'description', jg.description, 'is_active', jg.is_active
  ) ORDER BY jg.grade_level ASC, jg.code ASC), '[]'::jsonb) INTO v_grades
  FROM public.job_grades jg
  WHERE jg.company_id = v_company_id AND (p_include_inactive OR jg.is_active = true);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', jp.id, 'code', jp.code, 'title', jp.title, 'department_id', jp.department_id, 'department_name', d.name,
    'business_unit_id', jp.business_unit_id, 'job_grade_id', jp.job_grade_id, 'job_grade_code', jg.code,
    'employment_classification', jp.employment_classification, 'description', jp.description, 'is_active', jp.is_active
  ) ORDER BY jp.code ASC), '[]'::jsonb) INTO v_positions
  FROM public.job_positions jp LEFT JOIN public.departments d ON d.id = jp.department_id LEFT JOIN public.job_grades jg ON jg.id = jp.job_grade_id
  WHERE jp.company_id = v_company_id AND (p_include_inactive OR jp.is_active = true)
    AND (v_is_company_wide OR jp.department_id IS NULL OR public.has_operational_permission('organization.view', 'department', jp.department_id) OR public.has_operational_permission('organization.manage', 'department', jp.department_id));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ea.id, 'employee_id', ea.employee_id, 'employee_code', e.employee_code, 'full_name', e.full_name,
    'assignment_type', ea.assignment_type, 'department_id', ea.department_id, 'department_name', d.name,
    'branch_id', ea.branch_id, 'business_unit_id', ea.business_unit_id, 'job_position_id', ea.job_position_id,
    'job_grade_id', ea.job_grade_id, 'position_title_snapshot', ea.position_title_snapshot,
    'effective_from', ea.effective_from, 'effective_to', ea.effective_to, 'allocation_pct', ea.allocation_pct, 'is_active', ea.is_active
  ) ORDER BY e.employee_code ASC, ea.assignment_type ASC, ea.effective_from DESC), '[]'::jsonb) INTO v_assignments
  FROM public.employee_assignments ea JOIN public.employees e ON e.id = ea.employee_id JOIN public.departments d ON d.id = ea.department_id
  WHERE ea.company_id = v_company_id AND ea.is_active = true
    AND (p_include_inactive OR v_today BETWEEN ea.effective_from AND COALESCE(ea.effective_to, '9999-12-31'::date))
    AND (v_is_company_wide OR public.has_operational_permission('organization.view', 'department', ea.department_id) OR public.has_operational_permission('organization.manage', 'department', ea.department_id)
         OR (ea.branch_id IS NOT NULL AND (public.has_operational_permission('organization.view', 'branch', ea.branch_id) OR public.has_operational_permission('organization.manage', 'branch', ea.branch_id))));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', rl.id, 'employee_id', rl.employee_id, 'employee_code', e.employee_code, 'employee_name', e.full_name,
    'manager_employee_id', rl.manager_employee_id, 'manager_code', m.employee_code, 'manager_name', m.full_name,
    'line_type', rl.line_type, 'department_id', rl.department_id,
    'effective_from', rl.effective_from, 'effective_to', rl.effective_to, 'is_active', rl.is_active
  ) ORDER BY e.employee_code ASC, rl.line_type ASC), '[]'::jsonb) INTO v_reporting
  FROM public.reporting_lines rl JOIN public.employees e ON e.id = rl.employee_id JOIN public.employees m ON m.id = rl.manager_employee_id
  WHERE rl.company_id = v_company_id AND rl.is_active = true
    AND (p_include_inactive OR v_today BETWEEN rl.effective_from AND COALESCE(rl.effective_to, '9999-12-31'::date))
    AND (v_is_company_wide OR public.has_employee_permission('organization.view', rl.employee_id) OR public.has_employee_permission('organization.manage', rl.employee_id));

  v_summary := jsonb_build_object(
    'total_business_units', jsonb_array_length(v_bus),
    'total_branches', jsonb_array_length(v_branches),
    'total_departments', jsonb_array_length(v_depts),
    'total_positions', jsonb_array_length(v_positions),
    'total_active_assignments', jsonb_array_length(v_assignments)
  );

  RETURN jsonb_build_object(
    'summary', v_summary, 'business_units', v_bus, 'branches', v_branches, 'departments', v_depts,
    'job_grades', v_grades, 'job_positions', v_positions, 'active_assignments', v_assignments, 'reporting_lines', v_reporting
  );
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
  v_company_id uuid := public.current_active_company_id();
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
  IF v_company_id IS NULL OR NOT public.has_operational_permission('leave.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF p_period_month IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode bulan wajib diisi.'; END IF;
  IF p_policy_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.leave_policies lp WHERE lp.id = p_policy_id AND lp.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti berada di luar perusahaan aktif Anda.';
  END IF;

  FOR v_emp IN SELECT * FROM public.employees WHERE company_id = v_company_id ORDER BY id ASC LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

    FOR v_lt_rec IN
      SELECT DISTINCT a.leave_type_id
      FROM public.employee_leave_policies a JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id AND a.company_id = v_company_id
        AND (p_policy_id IS NULL OR p.id = p_policy_id)
        AND p.accrual_method IN ('upfront_annual', 'monthly_pro_rata')
        AND a.effective_from <= v_month_end AND (a.effective_to IS NULL OR a.effective_to >= v_month_start)
      ORDER BY a.leave_type_id ASC
    LOOP
      SELECT a.* INTO v_assign
      FROM public.employee_leave_policies a JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id AND a.company_id = v_company_id AND a.leave_type_id = v_lt_rec.leave_type_id
        AND (p_policy_id IS NULL OR p.id = p_policy_id) AND p.accrual_method IN ('upfront_annual', 'monthly_pro_rata')
        AND a.effective_from <= v_month_end AND (a.effective_to IS NULL OR a.effective_to >= v_month_start)
      ORDER BY (a.effective_to IS NULL OR a.effective_to >= v_month_end) DESC, a.effective_from DESC LIMIT 1;

      v_processed := v_processed + 1;
      SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_assign.policy_id;

      SELECT COALESCE(MIN(el.min_tenure_months), 0) INTO v_min_tenure
      FROM public.leave_policy_eligibilities el
      WHERE el.policy_id = v_pol.id AND v_emp.employment_type = ANY(el.employment_types)
        AND (el.department_id IS NULL OR el.department_id = v_emp.department_id);

      v_elig_start := GREATEST((v_emp.hire_date + make_interval(months => COALESCE(v_min_tenure, 0)))::date, v_assign.effective_from, v_pol.effective_from);
      v_elig_end := LEAST(COALESCE(v_emp.end_date, '9999-12-31'::date), COALESCE(v_assign.effective_to, '9999-12-31'::date), COALESCE(v_pol.effective_to, '9999-12-31'::date));

      v_credit := 0;
      IF v_pol.accrual_method = 'monthly_pro_rata' THEN
        IF public.is_employee_eligible_for_policy(v_emp, v_pol.id, v_month_end)
           AND v_elig_start <= (v_month_start + (v_pol.proration_cutoff_day - 1))
           AND (NOT v_pol.require_full_month_end OR v_elig_end >= v_month_end) THEN
          v_credit := public.round_leave_days(v_pol.annual_entitlement_days / 12.0, v_pol.rounding_mode);
        END IF;
        v_entry_type := 'periodic_accrual'; v_period_key := to_char(v_month_start, 'YYYY-MM');
        v_idem := 'accrual:' || v_emp.id::text || ':' || v_pol.leave_type_id::text || ':' || v_assign.id::text || ':' || v_pol.id::text || ':' || v_period_key;
      ELSE
        v_k := 0;
        FOR v_m IN 1..12 LOOP
          v_ms := make_date(v_year, v_m, 1); v_me := (v_ms + interval '1 month - 1 day')::date;
          IF public.is_employee_eligible_for_policy(v_emp, v_pol.id, v_me)
             AND v_elig_start <= (v_ms + (v_pol.proration_cutoff_day - 1))
             AND (NOT v_pol.require_full_month_end OR v_elig_end >= v_me) THEN
            v_k := v_k + 1;
          END IF;
        END LOOP;
        IF v_k > 0 THEN v_credit := public.round_leave_days((v_pol.annual_entitlement_days * v_k) / 12.0, v_pol.rounding_mode); END IF;
        v_entry_type := 'entitlement_grant'; v_period_key := v_year::text;
        v_idem := 'grant:' || v_emp.id::text || ':' || v_pol.leave_type_id::text || ':' || v_assign.id::text || ':' || v_pol.id::text || ':' || v_period_key;
      END IF;

      IF v_credit <= 0 THEN v_skipped := v_skipped + 1; CONTINUE; END IF;

      v_hash := md5(v_emp.id::text || '|' || v_pol.leave_type_id::text || '|' || v_assign.id::text || '|' || v_pol.id::text || '|' || v_entry_type || '|' || v_credit::text || '|' || v_period_key);

      SELECT * INTO v_existing FROM public.leave_balance_ledger l
      WHERE l.employee_id = v_emp.id AND l.leave_type_id = v_pol.leave_type_id AND l.entry_type = v_entry_type AND l.period_key = v_period_key LIMIT 1;

      IF v_existing.id IS NOT NULL THEN
        IF v_existing.idempotency_key = v_idem AND v_existing.payload_hash = v_hash THEN v_skipped := v_skipped + 1; CONTINUE; END IF;
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
      END IF;

      INSERT INTO public.leave_balance_ledger (
        company_id, employee_id, leave_type_id, policy_id, entry_type, delta_days,
        effective_date, expires_at, period_key, idempotency_key, payload_hash, note, created_by
      )
      VALUES (
        v_company_id, v_emp.id, v_pol.leave_type_id, v_pol.id, v_entry_type, v_credit,
        CASE WHEN v_entry_type = 'periodic_accrual' THEN v_month_start ELSE GREATEST(v_year_start, v_elig_start) END,
        v_year_end, v_period_key, v_idem, v_hash,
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
  v_company_id uuid := public.current_active_company_id();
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
  IF v_company_id IS NULL OR NOT public.has_operational_permission('leave.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF p_from_year IS NULL OR p_to_year IS NULL OR p_to_year <> (p_from_year + 1) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: p_to_year harus p_from_year + 1.';
  END IF;
  IF p_leave_type_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.leave_types lt WHERE lt.id = p_leave_type_id AND lt.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jenis cuti berada di luar perusahaan aktif Anda.';
  END IF;

  v_cutoff := make_date(p_from_year, 12, 31);
  v_dest_date := make_date(p_to_year, 1, 1);
  v_period_key := p_from_year::text || '->' || p_to_year::text;

  FOR v_emp IN SELECT * FROM public.employees WHERE company_id = v_company_id ORDER BY id ASC LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

    FOR v_lt IN
      SELECT DISTINCT l.leave_type_id FROM public.leave_balance_ledger l
      WHERE l.employee_id = v_emp.id AND l.company_id = v_company_id
        AND (p_leave_type_id IS NULL OR l.leave_type_id = p_leave_type_id) AND l.effective_date <= v_cutoff
      ORDER BY l.leave_type_id ASC
    LOOP
      SELECT p.* INTO v_pol FROM public.employee_leave_policies a JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id AND a.company_id = v_company_id AND a.leave_type_id = v_lt.leave_type_id
        AND a.effective_from <= v_cutoff AND (a.effective_to IS NULL OR a.effective_to >= v_cutoff)
      ORDER BY a.effective_from DESC LIMIT 1;

      v_idem_out := 'cf_out:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;
      v_idem_in := 'cf_in:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;
      v_idem_exp := 'cf_exp:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;

      SELECT * INTO v_existing_out FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_out;
      SELECT * INTO v_existing_in FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_in;
      SELECT * INTO v_existing_exp FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_exp;

      IF v_existing_out.id IS NOT NULL OR v_existing_in.id IS NOT NULL OR v_existing_exp.id IS NOT NULL THEN
        IF (v_existing_out.id IS NOT NULL) <> (v_existing_in.id IS NOT NULL) THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
        IF v_existing_out.id IS NOT NULL AND v_existing_in.delta_days <> ABS(v_existing_out.delta_days) THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
        IF COALESCE(v_existing_out.policy_id, v_existing_exp.policy_id) IS DISTINCT FROM v_pol.id THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
        v_skipped := v_skipped + 1; CONTINUE;
      END IF;

      SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id, v_cutoff)), 0) INTO v_total_rem
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp.id AND c.company_id = v_company_id AND c.leave_type_id = v_lt.leave_type_id
        AND c.delta_days > 0 AND c.entry_type <> 'reversal' AND c.effective_date <= v_cutoff
        AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff);

      IF v_total_rem <= 0 THEN CONTINUE; END IF;

      IF v_pol.id IS NOT NULL AND v_pol.allow_carry_forward THEN v_transfer := LEAST(v_total_rem, v_pol.max_carry_forward_days);
      ELSE v_transfer := 0; END IF;
      v_excess := v_total_rem - v_transfer;

      v_hash := md5(v_emp.id::text || '|' || v_lt.leave_type_id::text || '|' || COALESCE(v_pol.id::text, '') || '|' || v_total_rem::text || '|' || v_transfer::text || '|' || v_excess::text);

      IF v_transfer > 0 THEN
        INSERT INTO public.leave_balance_ledger (
          company_id, employee_id, leave_type_id, policy_id, entry_type, delta_days, effective_date,
          period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (v_company_id, v_emp.id, v_lt.leave_type_id, v_pol.id, 'carry_forward_out', -v_transfer, v_cutoff, v_period_key, v_idem_out, v_hash, 'Transfer carry-forward keluar ' || p_from_year::text, v_uid)
        RETURNING * INTO v_out_row;

        v_need := v_transfer;
        FOR v_lot IN
          SELECT c.id, public.get_lot_remaining_days(c.id, v_cutoff) AS rem FROM public.leave_balance_ledger c
          WHERE c.employee_id = v_emp.id AND c.company_id = v_company_id AND c.leave_type_id = v_lt.leave_type_id
            AND c.delta_days > 0 AND c.entry_type <> 'reversal' AND c.effective_date <= v_cutoff AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff)
          ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
        LOOP
          EXIT WHEN v_need <= 0;
          IF v_lot.rem > 0 THEN
            v_take := LEAST(v_need, v_lot.rem);
            INSERT INTO public.leave_balance_allocations (employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days)
            VALUES (v_emp.id, v_lt.leave_type_id, v_out_row.id, v_lot.id, v_cutoff, v_take);
            v_need := v_need - v_take;
          END IF;
        END LOOP;

        v_dest_exp := CASE WHEN v_pol.carry_forward_expiry_months IS NOT NULL THEN (v_dest_date + make_interval(months => v_pol.carry_forward_expiry_months) - interval '1 day')::date ELSE make_date(p_to_year, 12, 31) END;

        INSERT INTO public.leave_balance_ledger (
          company_id, employee_id, leave_type_id, policy_id, source_ledger_id, entry_type, delta_days,
          effective_date, expires_at, period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (v_company_id, v_emp.id, v_lt.leave_type_id, v_pol.id, v_out_row.id, 'carry_forward', v_transfer, v_dest_date, v_dest_exp, v_period_key, v_idem_in, v_hash, 'Saldo carry-forward dari ' || p_from_year::text, v_uid);
        v_transferred := v_transferred + 1;
      END IF;

      IF v_excess > 0 THEN
        INSERT INTO public.leave_balance_ledger (
          company_id, employee_id, leave_type_id, policy_id, entry_type, delta_days, effective_date,
          period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (v_company_id, v_emp.id, v_lt.leave_type_id, v_pol.id, 'expiry', -v_excess, v_cutoff, v_period_key, v_idem_exp, v_hash, 'Kelebihan kuota akhir tahun hangus', v_uid)
        RETURNING * INTO v_exp_row;

        v_need := v_excess;
        FOR v_lot IN
          SELECT c.id, public.get_lot_remaining_days(c.id, v_cutoff) AS rem FROM public.leave_balance_ledger c
          WHERE c.employee_id = v_emp.id AND c.company_id = v_company_id AND c.leave_type_id = v_lt.leave_type_id
            AND c.delta_days > 0 AND c.entry_type <> 'reversal' AND c.effective_date <= v_cutoff AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff)
          ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
        LOOP
          EXIT WHEN v_need <= 0;
          IF v_lot.rem > 0 THEN
            v_take := LEAST(v_need, v_lot.rem);
            INSERT INTO public.leave_balance_allocations (employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days)
            VALUES (v_emp.id, v_lt.leave_type_id, v_exp_row.id, v_lot.id, v_cutoff, v_take);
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
  v_company_id uuid := public.current_active_company_id();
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
  IF v_company_id IS NULL OR NOT public.has_operational_permission('leave.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  FOR v_lot IN
    SELECT c.* FROM public.leave_balance_ledger c
    WHERE c.company_id = v_company_id AND c.delta_days > 0 AND c.entry_type <> 'reversal'
      AND c.expires_at IS NOT NULL AND c.expires_at < v_as_of
    ORDER BY c.employee_id ASC, c.expires_at ASC, c.id ASC
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_lot.employee_id::text));

    v_idem := 'expiry:' || v_lot.id::text;
    SELECT * INTO v_existing FROM public.leave_balance_ledger WHERE idempotency_key = v_idem;
    IF v_existing.id IS NOT NULL THEN v_skipped := v_skipped + 1; CONTINUE; END IF;

    v_rem := public.get_lot_remaining_days(v_lot.id, v_lot.expires_at);
    IF v_rem <= 0 THEN CONTINUE; END IF;

    v_hash := md5(v_lot.id::text || '|' || v_rem::text || '|' || v_lot.expires_at::text);

    INSERT INTO public.leave_balance_ledger (
      company_id, employee_id, leave_type_id, policy_id, source_ledger_id, entry_type, delta_days,
      effective_date, idempotency_key, payload_hash, note, created_by
    )
    VALUES (v_company_id, v_lot.employee_id, v_lot.leave_type_id, v_lot.policy_id, v_lot.id, 'expiry', -v_rem, v_lot.expires_at, v_idem, v_hash, 'Saldo lot kedaluwarsa per ' || v_lot.expires_at::text, v_uid)
    RETURNING * INTO v_exp_row;

    INSERT INTO public.leave_balance_allocations (employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days)
    VALUES (v_lot.employee_id, v_lot.leave_type_id, v_exp_row.id, v_lot.id, v_lot.expires_at, v_rem);

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN jsonb_build_object('expired_lots', v_expired_count, 'skipped', v_skipped);
END;
$$;

-- ============================================================================
-- 8. G13D APPROVAL ENGINE TENANT ISOLATION & ANTI-DUAL-EXECUTION (F05)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.can_profile_act_on_approval_step(
  p_actor_uid uuid,
  p_instance public.approval_instances,
  p_step jsonb
)
RETURNS TABLE (
  is_allowed boolean,
  via_delegation_id uuid,
  on_behalf_of_profile_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_emp public.employees;
  v_actor_role text;
  v_approver_type text := p_step->>'approver_type';
  v_allow_delegation boolean := COALESCE((p_step->>'allow_delegation')::boolean, true);
  v_target_role text := NULLIF(p_step->>'target_role_code', '');
  v_target_emp_id uuid := NULLIF(p_step->>'target_employee_id', '')::uuid;
  v_req_emp public.employees;
  v_dept public.departments;
  v_designated_emp_id uuid;
  v_designated_profile_id uuid;
  v_perm_code text;
  v_del_id uuid;
  v_today date := public.today_wita();
BEGIN
  is_allowed := false;
  via_delegation_id := NULL;
  on_behalf_of_profile_id := NULL;

  IF p_actor_uid IS NULL OR p_instance.id IS NULL OR p_step IS NULL THEN RETURN NEXT; RETURN; END IF;

  -- Mandatory Tenant Isolation + Anti-Self-Approval
  IF NOT public.can_access_company(p_instance.company_id) THEN RETURN NEXT; RETURN; END IF;
  IF p_actor_uid = p_instance.requester_profile_id THEN RETURN NEXT; RETURN; END IF;

  SELECT pr.role INTO v_actor_role FROM public.profiles pr WHERE pr.id = p_actor_uid;
  IF v_actor_role IS NULL THEN RETURN NEXT; RETURN; END IF;

  SELECT * INTO v_actor_emp FROM public.employees e
  WHERE e.profile_id = p_actor_uid AND e.company_id = p_instance.company_id AND e.status = 'active' LIMIT 1;

  IF p_instance.requester_employee_id IS NOT NULL AND v_actor_emp.id = p_instance.requester_employee_id THEN
    RETURN NEXT; RETURN;
  END IF;

  IF p_instance.requester_employee_id IS NOT NULL THEN
    SELECT * INTO v_req_emp FROM public.employees WHERE id = p_instance.requester_employee_id;
    SELECT * INTO v_dept FROM public.departments WHERE id = v_req_emp.department_id;
  END IF;

  IF v_approver_type IN ('solid_manager', 'department_head', 'specific_employee') THEN
    IF v_approver_type = 'solid_manager' THEN
      v_designated_emp_id := COALESCE(NULLIF(p_step->>'resolved_manager_employee_id', '')::uuid, v_req_emp.manager_id);
    ELSIF v_approver_type = 'department_head' THEN
      v_designated_emp_id := v_dept.head_employee_id;
    ELSE
      v_designated_emp_id := v_target_emp_id;
    END IF;

    IF v_designated_emp_id IS NULL THEN RETURN NEXT; RETURN; END IF;
    IF v_actor_emp.id IS NOT NULL AND v_actor_emp.id = v_designated_emp_id THEN
      is_allowed := true; RETURN NEXT; RETURN;
    END IF;

    IF v_allow_delegation THEN
      SELECT e.profile_id INTO v_designated_profile_id
      FROM public.employees e
      WHERE e.id = v_designated_emp_id AND e.company_id = p_instance.company_id AND e.status = 'active';
      v_perm_code := public.approval_module_permission_code(p_instance.module_type, 'manager');

      IF v_designated_profile_id IS NOT NULL THEN
        SELECT pd.id INTO v_del_id
        FROM public.permission_delegations pd
        WHERE pd.delegator_profile_id = v_designated_profile_id
          AND pd.delegate_profile_id = p_actor_uid
          AND pd.company_id = p_instance.company_id
          AND pd.revoked_at IS NULL
          AND now() BETWEEN pd.valid_from AND pd.valid_until
          AND v_perm_code = ANY(pd.delegated_permissions)
          AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm_code, pd.scope_type, pd.scope_id)
        ORDER BY pd.valid_until DESC LIMIT 1;

        IF v_del_id IS NOT NULL THEN
          is_allowed := true; via_delegation_id := v_del_id; on_behalf_of_profile_id := v_designated_profile_id;
          RETURN NEXT; RETURN;
        END IF;
      END IF;
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  IF v_approver_type = 'hr' THEN
    v_perm_code := public.approval_module_permission_code(p_instance.module_type, 'hr');
    IF public.profile_has_operational_direct_permission(p_actor_uid, v_perm_code, 'company', p_instance.company_id)
       OR (p_instance.department_id IS NOT NULL AND public.profile_has_operational_direct_permission(p_actor_uid, v_perm_code, 'department', p_instance.department_id)) THEN
      is_allowed := true; RETURN NEXT; RETURN;
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  IF v_approver_type = 'finance' THEN
    IF public.profile_has_operational_direct_permission(p_actor_uid, 'payroll.approve', 'company', p_instance.company_id) THEN
      is_allowed := true; RETURN NEXT; RETURN;
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  IF v_approver_type = 'specific_role' AND v_target_role IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.user_role_assignments ura
      JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code = v_target_role AND r.code <> 'employee_self'
      WHERE ura.profile_id = p_actor_uid AND ura.is_active = true
        AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
        AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, 'company', p_instance.company_id)
    ) THEN
      is_allowed := true; RETURN NEXT; RETURN;
    END IF;
  END IF;

  RETURN NEXT;
END;
$$;

-- Stamp company_id on approval_instances & prioritize company-specific workflows
CREATE OR REPLACE FUNCTION public.sync_approval_instance_company_id()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF NEW.module_type = 'leave' THEN SELECT company_id INTO v_co FROM public.leave_requests WHERE id = NEW.entity_id;
  ELSIF NEW.module_type = 'overtime' THEN SELECT company_id INTO v_co FROM public.overtime_requests WHERE id = NEW.entity_id;
  ELSIF NEW.module_type = 'attendance_correction' THEN SELECT company_id INTO v_co FROM public.attendance_correction_requests WHERE id = NEW.entity_id;
  ELSIF NEW.module_type = 'payroll' THEN SELECT company_id INTO v_co FROM public.payroll_periods WHERE id = NEW.entity_id;
  END IF;
  IF v_co IS NOT NULL THEN NEW.company_id := v_co; END IF;
  IF NOT public.can_access_company(NEW.company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Pengajuan persetujuan lintas perusahaan ditolak.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_approval_instances_sync_co ON public.approval_instances;
CREATE TRIGGER trg_approval_instances_sync_co
  BEFORE INSERT ON public.approval_instances
  FOR EACH ROW EXECUTE FUNCTION public.sync_approval_instance_company_id();

CREATE OR REPLACE FUNCTION public.sync_approval_decision_company_id()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  SELECT company_id INTO v_co FROM public.approval_instances WHERE id = NEW.instance_id;
  IF v_co IS NOT NULL THEN NEW.company_id := v_co; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_approval_decisions_sync_co ON public.approval_step_decisions;
CREATE TRIGGER trg_approval_decisions_sync_co
  BEFORE INSERT ON public.approval_step_decisions
  FOR EACH ROW EXECUTE FUNCTION public.sync_approval_decision_company_id();

-- Scope G13D monitoring, inbox, history & SLA escalation to current_active_company_id()
CREATE OR REPLACE FUNCTION public.admin_escalate_overdue_approvals(
  p_instance_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_note text := COALESCE(NULLIF(trim(COALESCE(p_note, '')), ''), 'Eskalasi SLA terkontrol');
  v_inst public.approval_instances;
  v_new_steps jsonb;
  v_esc_target text;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT (
    public.has_operational_permission('access_control.manage', 'company', v_company_id)
    OR public.has_operational_permission('leave.manage', 'company', v_company_id)
    OR public.has_operational_permission('attendance.manage', 'company', v_company_id)
    OR public.has_operational_permission('payroll.approve', 'company', v_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  FOR v_inst IN
    SELECT * FROM public.approval_instances
    WHERE company_id = v_company_id
      AND overall_status = 'pending'
      AND ((p_instance_id IS NOT NULL AND id = p_instance_id) OR (p_instance_id IS NULL AND current_step_due_at IS NOT NULL AND current_step_due_at < now()))
    ORDER BY created_at ASC FOR UPDATE
  LOOP
    SELECT COALESCE(s->>'escalation_target', 'hr') INTO v_esc_target
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_inst.current_step_order LIMIT 1;

    SELECT jsonb_agg(
      CASE WHEN (s->>'step_order')::integer = v_inst.current_step_order THEN
        jsonb_set(jsonb_set(s, '{approver_type}', to_jsonb(CASE WHEN v_esc_target IN ('hr', 'finance') THEN v_esc_target ELSE 'specific_role' END)),
          '{target_role_code}', CASE WHEN v_esc_target IN ('company_admin', 'super_admin') THEN to_jsonb(v_esc_target) ELSE 'null'::jsonb END)
      ELSE s END
    ) INTO v_new_steps FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s;

    UPDATE public.approval_instances
    SET workflow_snapshot = jsonb_set(workflow_snapshot, '{steps}', v_new_steps),
        escalated_count = escalated_count + 1, last_escalated_at = now(), current_step_due_at = now() + interval '24 hours'
    WHERE id = v_inst.id;

    INSERT INTO public.approval_step_decisions (company_id, instance_id, step_order, step_name, approver_type, actor_profile_id, action, note)
    VALUES (v_company_id, v_inst.id, v_inst.current_step_order, 'Eskalasi SLA -> ' || v_esc_target, v_esc_target, v_uid, 'escalated', v_note);

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('escalated_count', v_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_approval_monitoring(
  p_module_type text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_only_overdue boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_is_finance_only boolean;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT (
    public.has_operational_permission('access_control.view', 'company', v_company_id)
    OR public.has_operational_permission('leave.manage', 'company', v_company_id)
    OR public.has_operational_permission('attendance.manage', 'company', v_company_id)
    OR public.has_operational_permission('payroll.approve', 'company', v_company_id)
    OR public.has_operational_permission('reports.view', 'company', v_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_is_finance_only :=
    public.has_operational_permission('payroll.approve', 'company', v_company_id)
    AND NOT public.has_operational_permission('employee.view', 'company', v_company_id)
    AND NOT public.has_operational_permission('leave.manage', 'company', v_company_id)
    AND NOT public.has_operational_permission('attendance.manage', 'company', v_company_id);

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
    SELECT ai.id AS instance_id, ai.module_type, ai.entity_id,
           ai.workflow_snapshot->>'workflow_code' AS workflow_code, ai.workflow_snapshot->>'workflow_name' AS workflow_name,
           ai.workflow_version, ai.overall_status, ai.current_step_order, ai.current_step_started_at, ai.current_step_due_at,
           (ai.overall_status = 'pending' AND ai.current_step_due_at IS NOT NULL AND ai.current_step_due_at < now()) AS is_overdue,
           ai.escalated_count, ai.last_escalated_at, ai.completed_at, ai.created_at,
           CASE WHEN v_is_finance_only AND ai.module_type = 'payroll' THEN 'Periode Payroll' ELSE COALESCE(e.full_name, 'Admin') END AS requester_name,
           CASE WHEN v_is_finance_only AND ai.module_type = 'payroll' THEN 'PAYROLL' ELSE COALESCE(e.employee_code, '-') END AS requester_code
    FROM public.approval_instances ai
    LEFT JOIN public.employees e ON e.id = ai.requester_employee_id
    WHERE ai.company_id = v_company_id
      AND (p_module_type IS NULL OR ai.module_type = lower(trim(p_module_type)))
      AND (p_status IS NULL OR ai.overall_status = lower(trim(p_status)))
      AND (NOT COALESCE(p_only_overdue, false) OR (ai.overall_status = 'pending' AND ai.current_step_due_at < now()))
      AND (NOT v_is_finance_only OR ai.module_type IN ('payroll', 'overtime'))
    ORDER BY (ai.overall_status = 'pending' AND ai.current_step_due_at < now()) DESC, ai.created_at DESC LIMIT 200
  ) t;

  RETURN v_rows;
END;
$$;

-- F05: Prevent dual-path execution (legacy RPC cannot overwrite entity already managed by G13D approval_instances)
CREATE OR REPLACE FUNCTION public.prevent_legacy_dual_approval_execution()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- If an approval_instance_id is attached and the update did NOT originate from process_approval_action, block status/stage transition
  IF OLD.approval_instance_id IS NOT NULL
     AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.approval_stage IS DISTINCT FROM OLD.approval_stage)
     AND COALESCE(current_setting('peopleinsight.approval_engine_ctx', true), '') <> 'active' THEN
    RAISE EXCEPTION 'USE_APPROVAL_ENGINE: Pengajuan ini dikelola oleh Enterprise Approval Engine dan tidak boleh diproses lewat jalur legacy.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_no_dual_approval ON public.leave_requests;
CREATE TRIGGER trg_leave_no_dual_approval
  BEFORE UPDATE OF status, approval_stage ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.prevent_legacy_dual_approval_execution();

DROP TRIGGER IF EXISTS trg_overtime_no_dual_approval ON public.overtime_requests;
CREATE TRIGGER trg_overtime_no_dual_approval
  BEFORE UPDATE OF status, approval_stage ON public.overtime_requests
  FOR EACH ROW EXECUTE FUNCTION public.prevent_legacy_dual_approval_execution();

DROP TRIGGER IF EXISTS trg_att_corr_no_dual_approval ON public.attendance_correction_requests;
CREATE TRIGGER trg_att_corr_no_dual_approval
  BEFORE UPDATE OF status, approval_stage ON public.attendance_correction_requests
  FOR EACH ROW EXECUTE FUNCTION public.prevent_legacy_dual_approval_execution();

-- Allow 'company' scope_type on approval_workflows for company-specific workflows (F05)
ALTER TABLE public.approval_workflows DROP CONSTRAINT IF EXISTS approval_workflows_scope_type_check;
ALTER TABLE public.approval_workflows
  ADD CONSTRAINT approval_workflows_scope_type_check
  CHECK (scope_type IN ('global', 'company', 'business_unit', 'department', 'branch'));

-- Company-scoped G13D workflow configuration, listing, submission, inbox, and history
CREATE OR REPLACE FUNCTION public.admin_upsert_approval_workflow(
  p_workflow_code text,
  p_module_type text,
  p_name text,
  p_description text DEFAULT NULL,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL,
  p_effective_from date DEFAULT NULL,
  p_effective_to date DEFAULT NULL,
  p_is_active boolean DEFAULT true,
  p_steps jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_code text := lower(trim(COALESCE(p_workflow_code, '')));
  v_mod text := lower(trim(COALESCE(p_module_type, '')));
  v_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_scope_id uuid := p_scope_id;
  v_wf_company_id uuid;
  v_eff_from date := COALESCE(p_effective_from, public.today_wita());
  v_latest public.approval_workflows;
  v_wf public.approval_workflows;
  v_next_version integer := 1;
  v_step jsonb;
  v_step_count integer := 0;
  v_target_emp uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Scope workflow tidak valid.';
  END IF;

  -- Non-global super_admin cannot create cross-company global templates; scope auto-binds to active company
  IF v_scope = 'global' AND NOT public.is_explicit_global_super_admin(v_uid) THEN
    v_scope := 'company';
    v_scope_id := v_company_id;
  END IF;

  PERFORM public.validate_rbac_scope(v_scope, v_scope_id);

  IF v_scope = 'global' THEN
    v_wf_company_id := NULL;
  ELSE
    v_wf_company_id := public.resolve_scope_company_id(v_scope, v_scope_id);
    IF v_wf_company_id IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Scope workflow berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF NOT (
    public.has_operational_permission('access_control.manage', v_scope, v_scope_id)
    OR public.has_operational_permission('organization.manage', v_scope, v_scope_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hak akses access_control.manage atau organization.manage diperlukan.';
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,59}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode workflow tidak valid.'; END IF;
  IF v_mod NOT IN ('leave', 'overtime', 'attendance_correction', 'payroll') THEN RAISE EXCEPTION 'VALIDATION_FAILED: Modul workflow tidak valid.'; END IF;
  IF p_steps IS NULL OR jsonb_typeof(p_steps) <> 'array' OR jsonb_array_length(p_steps) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Workflow wajib memiliki minimal 1 langkah persetujuan.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_wf:' || v_code));

  SELECT * INTO v_latest FROM public.approval_workflows WHERE workflow_code = v_code ORDER BY version DESC LIMIT 1 FOR UPDATE;
  IF v_latest.id IS NOT NULL THEN
    IF v_latest.company_id IS DISTINCT FROM v_wf_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kode workflow % dimiliki oleh perusahaan lain.', v_code;
    END IF;
    IF v_latest.module_type <> v_mod THEN RAISE EXCEPTION 'VALIDATION_FAILED: Modul workflow tidak dapat diubah untuk kode yang sama.'; END IF;
    v_next_version := v_latest.version + 1;
    IF COALESCE(p_is_active, true) THEN
      UPDATE public.approval_workflows SET is_active = false WHERE workflow_code = v_code AND is_active = true;
    END IF;
  END IF;

  INSERT INTO public.approval_workflows (
    company_id, workflow_code, version, module_type, name, description,
    scope_type, scope_id, effective_from, effective_to, is_active, is_locked, created_by
  )
  VALUES (
    v_wf_company_id, v_code, v_next_version, v_mod, trim(p_name), NULLIF(trim(COALESCE(p_description, '')), ''),
    v_scope, v_scope_id, v_eff_from, p_effective_to, COALESCE(p_is_active, true), false, v_uid
  )
  RETURNING * INTO v_wf;

  FOR v_step IN SELECT * FROM jsonb_array_elements(p_steps) LOOP
    v_step_count := v_step_count + 1;
    v_target_emp := NULLIF(trim(COALESCE(v_step->>'target_employee_id', '')), '')::uuid;
    IF v_target_emp IS NOT NULL AND v_wf_company_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.employees e WHERE e.id = v_target_emp AND e.company_id = v_wf_company_id
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Approver karyawan spesifik berada di luar perusahaan workflow.';
    END IF;

    INSERT INTO public.approval_workflow_steps (
      workflow_id, step_order, parallel_group_key, approval_mode, step_name, approver_type,
      target_role_code, target_employee_id, allow_delegation, skip_if_unassigned, sla_hours, escalation_target
    )
    VALUES (
      v_wf.id, COALESCE((v_step->>'step_order')::integer, v_step_count),
      COALESCE(NULLIF(trim(v_step->>'parallel_group_key'), ''), 'seq_' || v_step_count::text),
      COALESCE(NULLIF(trim(v_step->>'approval_mode'), ''), 'all'),
      trim(COALESCE(v_step->>'step_name', 'Langkah ' || v_step_count::text)),
      lower(trim(v_step->>'approver_type')),
      NULLIF(trim(COALESCE(v_step->>'target_role_code', '')), ''),
      v_target_emp,
      COALESCE((v_step->>'allow_delegation')::boolean, true),
      COALESCE((v_step->>'skip_if_unassigned')::boolean, false),
      COALESCE((v_step->>'sla_hours')::integer, 24),
      COALESCE(NULLIF(lower(trim(v_step->>'escalation_target')), ''), 'hr')
    );
  END LOOP;

  RETURN jsonb_build_object('workflow_id', v_wf.id, 'workflow_code', v_wf.workflow_code, 'version', v_wf.version, 'step_count', v_step_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_approval_workflows(
  p_module_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT (
    public.has_any_operational_permission('access_control.view')
    OR public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('leave.manage')
    OR public.has_any_operational_permission('attendance.manage')
    OR public.has_any_operational_permission('payroll.approve')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
    SELECT w.id, w.workflow_code, w.version, w.module_type, w.name, w.description,
           w.scope_type, w.scope_id, w.effective_from, w.effective_to, w.is_active, w.is_locked, w.created_at,
           (
             SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', s.id, 'step_order', s.step_order, 'parallel_group_key', s.parallel_group_key,
               'approval_mode', s.approval_mode, 'step_name', s.step_name, 'approver_type', s.approver_type,
               'target_role_code', s.target_role_code, 'target_employee_id', s.target_employee_id,
               'allow_delegation', s.allow_delegation, 'skip_if_unassigned', s.skip_if_unassigned,
               'sla_hours', s.sla_hours, 'escalation_target', s.escalation_target
             ) ORDER BY s.step_order ASC, s.created_at ASC), '[]'::jsonb)
             FROM public.approval_workflow_steps s WHERE s.workflow_id = w.id
           ) AS steps
    FROM public.approval_workflows w
    WHERE (w.company_id IS NULL OR w.company_id = v_company_id)
      AND (p_module_type IS NULL OR w.module_type = lower(trim(p_module_type)))
    ORDER BY w.module_type ASC, w.workflow_code ASC, w.version DESC
  ) t;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_approval_instance(
  p_module_type text,
  p_entity_id uuid,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.approval_instances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mod text := lower(trim(COALESCE(p_module_type, '')));
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing public.approval_instances;
  v_emp public.employees;
  v_entity_company_id uuid := NULL;
  v_dept_id uuid := NULL;
  v_branch_id uuid := NULL;
  v_bu_id uuid := NULL;
  v_manager_emp_id uuid := NULL;
  v_wf public.approval_workflows;
  v_steps_json jsonb := '[]'::jsonb;
  v_step record;
  v_first_order integer := NULL;
  v_first_sla integer := 24;
  v_period public.payroll_periods;
  v_inst public.approval_instances;
  v_today date := public.today_wita();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_mod NOT IN ('leave', 'overtime', 'attendance_correction', 'payroll') THEN RAISE EXCEPTION 'VALIDATION_FAILED: Modul persetujuan tidak valid.'; END IF;
  IF p_entity_id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: ID entitas wajib diisi.'; END IF;

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.approval_instances WHERE idempotency_key = v_idem;
    IF v_existing.id IS NOT NULL THEN
      IF v_existing.module_type <> v_mod OR v_existing.entity_id <> p_entity_id THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
      RETURN v_existing;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:' || v_mod || ':' || p_entity_id::text));

  IF EXISTS (SELECT 1 FROM public.approval_instances WHERE module_type = v_mod AND entity_id = p_entity_id AND overall_status IN ('pending', 'returned')) THEN
    RAISE EXCEPTION 'DUPLICATE_APPROVAL_INSTANCE';
  END IF;

  IF v_mod = 'leave' THEN
    SELECT e.* INTO v_emp FROM public.leave_requests lr JOIN public.employees e ON e.id = lr.employee_id WHERE lr.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.'; END IF;
    SELECT lr.company_id, lr.assigned_manager_id INTO v_entity_company_id, v_manager_emp_id FROM public.leave_requests lr WHERE lr.id = p_entity_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('leave.manage', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSIF v_mod = 'overtime' THEN
    SELECT e.* INTO v_emp FROM public.overtime_requests o JOIN public.employees e ON e.id = o.employee_id WHERE o.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.'; END IF;
    v_entity_company_id := v_emp.company_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('overtime.approve', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT o.assigned_manager_id INTO v_manager_emp_id FROM public.overtime_requests o WHERE o.id = p_entity_id;
  ELSIF v_mod = 'attendance_correction' THEN
    SELECT e.* INTO v_emp FROM public.attendance_correction_requests c JOIN public.employees e ON e.id = c.employee_id WHERE c.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.'; END IF;
    v_entity_company_id := v_emp.company_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('attendance.manage', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT c.assigned_manager_id INTO v_manager_emp_id FROM public.attendance_correction_requests c WHERE c.id = p_entity_id;
  ELSIF v_mod = 'payroll' THEN
    SELECT * INTO v_period FROM public.payroll_periods WHERE id = p_entity_id FOR UPDATE;
    IF v_period.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;
    v_entity_company_id := v_period.company_id;
    IF NOT (public.can_access_company(v_entity_company_id) AND public.has_operational_permission('payroll.manage', 'company', v_entity_company_id)) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;
    SELECT e.* INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid AND e.company_id = v_entity_company_id LIMIT 1;
  END IF;

  IF v_emp.id IS NOT NULL THEN
    v_dept_id := v_emp.department_id; v_branch_id := v_emp.home_branch_id;
    SELECT d.business_unit_id INTO v_bu_id FROM public.departments d WHERE d.id = v_dept_id;
    v_manager_emp_id := COALESCE(v_manager_emp_id, v_emp.manager_id);
  END IF;

  -- Strictly select from company-specific workflows OR global templates (company_id IS NULL); NEVER another company!
  SELECT w.* INTO v_wf
  FROM public.approval_workflows w
  WHERE w.module_type = v_mod AND w.is_active = true
    AND (w.company_id = v_entity_company_id OR w.company_id IS NULL)
    AND v_today BETWEEN w.effective_from AND COALESCE(w.effective_to, '9999-12-31'::date)
    AND (
      w.scope_type = 'global'
      OR (w.scope_type = 'company' AND w.scope_id = v_entity_company_id)
      OR (w.scope_type = 'department' AND v_dept_id IS NOT NULL AND public.rbac_scope_covers('department', w.scope_id, 'department', v_dept_id))
      OR (w.scope_type = 'branch' AND v_branch_id IS NOT NULL AND w.scope_id = v_branch_id)
      OR (w.scope_type = 'business_unit' AND v_bu_id IS NOT NULL AND w.scope_id = v_bu_id)
    )
  ORDER BY
    (w.company_id = v_entity_company_id) DESC,
    CASE w.scope_type WHEN 'department' THEN 1 WHEN 'branch' THEN 2 WHEN 'business_unit' THEN 3 WHEN 'company' THEN 4 ELSE 5 END ASC,
    w.version DESC
  LIMIT 1;

  IF v_wf.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Tidak ada workflow persetujuan aktif untuk modul %.', v_mod; END IF;

  UPDATE public.approval_workflows SET is_locked = true WHERE id = v_wf.id AND is_locked = false;

  FOR v_step IN SELECT * FROM public.approval_workflow_steps WHERE workflow_id = v_wf.id ORDER BY step_order ASC, created_at ASC LOOP
    IF v_step.approver_type = 'solid_manager' AND v_manager_emp_id IS NULL AND v_step.skip_if_unassigned THEN CONTINUE; END IF;

    v_steps_json := v_steps_json || jsonb_build_array(jsonb_build_object(
      'id', v_step.id, 'step_order', v_step.step_order, 'parallel_group_key', v_step.parallel_group_key,
      'approval_mode', v_step.approval_mode, 'step_name', v_step.step_name, 'approver_type', v_step.approver_type,
      'target_role_code', v_step.target_role_code, 'target_employee_id', v_step.target_employee_id,
      'resolved_manager_employee_id', CASE WHEN v_step.approver_type = 'solid_manager' THEN v_manager_emp_id ELSE NULL END,
      'allow_delegation', v_step.allow_delegation, 'skip_if_unassigned', v_step.skip_if_unassigned,
      'sla_hours', v_step.sla_hours, 'escalation_target', v_step.escalation_target
    ));

    IF v_first_order IS NULL THEN v_first_order := v_step.step_order; v_first_sla := v_step.sla_hours; END IF;
  END LOOP;

  IF v_first_order IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Workflow tidak menghasilkan langkah persetujuan yang valid.'; END IF;

  INSERT INTO public.approval_instances (
    company_id, module_type, entity_id, requester_employee_id, requester_profile_id, department_id,
    workflow_id, workflow_version, workflow_snapshot, overall_status, current_step_order,
    current_step_started_at, current_step_due_at, idempotency_key
  )
  VALUES (
    v_entity_company_id, v_mod, p_entity_id, v_emp.id, v_uid, v_dept_id,
    v_wf.id, v_wf.version,
    jsonb_build_object('workflow_code', v_wf.workflow_code, 'workflow_name', v_wf.name, 'version', v_wf.version, 'steps', v_steps_json),
    'pending', v_first_order, now(), now() + make_interval(hours => v_first_sla), v_idem
  )
  RETURNING * INTO v_inst;

  IF v_mod = 'leave' THEN UPDATE public.leave_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'overtime' THEN UPDATE public.overtime_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'payroll' THEN UPDATE public.payroll_periods SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  END IF;

  INSERT INTO public.approval_step_decisions (
    company_id, instance_id, step_order, step_name, approver_type, actor_profile_id, actor_employee_id, action, note
  )
  VALUES (
    v_entity_company_id, v_inst.id, v_first_order, 'Pengajuan Awal', 'requester',
    v_uid, v_emp.id, 'submitted', 'Workflow ' || v_wf.workflow_code || ' v' || v_wf.version::text
  );

  RETURN v_inst;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_approval_inbox()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_inst public.approval_instances;
  v_step jsonb;
  v_check record;
  v_req_name text;
  v_req_code text;
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RETURN '[]'::jsonb; END IF;

  FOR v_inst IN
    SELECT * FROM public.approval_instances
    WHERE company_id = v_company_id
      AND public.can_access_company(company_id)
      AND overall_status = 'pending'
      AND requester_profile_id <> v_uid
    ORDER BY current_step_due_at ASC NULLS LAST, created_at ASC
  LOOP
    FOR v_step IN
      SELECT s FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
      WHERE (s->>'step_order')::integer = v_inst.current_step_order
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.approval_step_decisions d
        WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order
          AND d.step_id = (v_step->>'id')::uuid AND d.action = 'approved'
          AND d.created_at >= v_inst.current_step_started_at
      ) THEN CONTINUE; END IF;

      SELECT * INTO v_check FROM public.can_profile_act_on_approval_step(v_uid, v_inst, v_step);
      IF v_check.is_allowed THEN
        IF v_inst.requester_employee_id IS NOT NULL THEN
          SELECT e.full_name, e.employee_code INTO v_req_name, v_req_code FROM public.employees e WHERE e.id = v_inst.requester_employee_id;
        ELSE
          v_req_name := 'Periode Payroll'; v_req_code := 'PAYROLL';
        END IF;

        v_items := v_items || jsonb_build_array(jsonb_build_object(
          'instance_id', v_inst.id, 'module_type', v_inst.module_type, 'entity_id', v_inst.entity_id,
          'workflow_code', v_inst.workflow_snapshot->>'workflow_code', 'workflow_name', v_inst.workflow_snapshot->>'workflow_name',
          'workflow_version', v_inst.workflow_version, 'step_id', v_step->>'id', 'step_order', v_inst.current_step_order,
          'step_name', v_step->>'step_name', 'approver_type', v_step->>'approver_type', 'approval_mode', v_step->>'approval_mode',
          'requester_name', COALESCE(v_req_name, 'Pemohon'), 'requester_code', COALESCE(v_req_code, '-'),
          'overall_status', v_inst.overall_status, 'current_step_due_at', v_inst.current_step_due_at,
          'is_overdue', (v_inst.current_step_due_at IS NOT NULL AND v_inst.current_step_due_at < now()),
          'escalated_count', v_inst.escalated_count, 'via_delegation_id', v_check.via_delegation_id, 'created_at', v_inst.created_at
        ));
        EXIT;
      END IF;
    END LOOP;
  END LOOP;

  RETURN v_items;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_approval_instance_history(p_instance_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inst public.approval_instances;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_inst FROM public.approval_instances WHERE id = p_instance_id;
  IF v_inst.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Instance persetujuan tidak ditemukan.'; END IF;
  IF NOT public.can_access_company(v_inst.company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;

  IF NOT (
    v_inst.requester_profile_id = v_uid
    OR EXISTS (SELECT 1 FROM public.approval_step_decisions d WHERE d.instance_id = p_instance_id AND d.actor_profile_id = v_uid)
    OR public.has_operational_permission('access_control.view', 'company', v_inst.company_id)
    OR public.has_operational_permission('leave.manage', 'company', v_inst.company_id)
    OR public.has_operational_permission('attendance.manage', 'company', v_inst.company_id)
    OR public.has_operational_permission('payroll.approve', 'company', v_inst.company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', d.id, 'step_order', d.step_order, 'step_name', d.step_name, 'approver_type', d.approver_type,
    'actor_profile_id', d.actor_profile_id, 'acted_via_delegation_id', d.acted_via_delegation_id,
    'action', d.action, 'note', d.note, 'created_at', d.created_at
  ) ORDER BY d.created_at ASC), '[]'::jsonb) INTO v_rows
  FROM public.approval_step_decisions d WHERE d.instance_id = p_instance_id;

  RETURN v_rows;
END;
$$;

-- Wrap process_approval_action with transaction-local flag so G13D engine updates are explicitly authorized
CREATE OR REPLACE FUNCTION public.process_approval_action(
  p_instance_id uuid,
  p_action text,
  p_note text DEFAULT NULL,
  p_step_id uuid DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.approval_instances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_action text := lower(trim(COALESCE(p_action, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_inst public.approval_instances;
  v_actor_emp_id uuid;
  v_existing_dec public.approval_step_decisions;
  v_step jsonb;
  v_matched_step jsonb := NULL;
  v_via_del_id uuid := NULL;
  v_on_behalf uuid := NULL;
  v_check record;
  v_group_mode text := 'all';
  v_group_total integer := 0;
  v_group_approved integer := 0;
  v_next_order integer := NULL;
  v_next_sla integer := 24;
  v_first_order integer := 1;
  v_first_sla integer := 24;
  v_period_status text;
  v_updated public.approval_instances;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_action NOT IN ('approved', 'rejected', 'returned', 'resubmitted', 'cancelled') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Aksi tidak valid.';
  END IF;

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_dec FROM public.approval_step_decisions WHERE idempotency_key = v_idem;
    IF v_existing_dec.id IS NOT NULL THEN
      IF v_existing_dec.instance_id <> p_instance_id OR v_existing_dec.action <> v_action THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
      END IF;
      SELECT * INTO v_updated FROM public.approval_instances WHERE id = p_instance_id;
      RETURN v_updated;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_instance:' || p_instance_id::text));
  SELECT * INTO v_inst FROM public.approval_instances WHERE id = p_instance_id FOR UPDATE;
  IF v_inst.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Instance persetujuan tidak ditemukan.'; END IF;

  -- Mandatory Tenant Isolation Gate
  IF NOT public.can_access_company(v_inst.company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Instance persetujuan berada di luar otorisasi perusahaan Anda.';
  END IF;

  IF v_inst.requester_employee_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_inst.requester_employee_id::text));
  END IF;

  IF v_inst.module_type = 'payroll' THEN
    SELECT status INTO v_period_status FROM public.payroll_periods WHERE id = v_inst.entity_id FOR UPDATE;
    IF v_period_status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;
  END IF;

  -- Mark transaction context as authorized Enterprise Approval Engine transition
  PERFORM set_config('peopleinsight.approval_engine_ctx', 'active', true);

  SELECT e.id INTO v_actor_emp_id FROM public.employees e
  WHERE e.profile_id = v_uid AND e.company_id = v_inst.company_id AND e.status = 'active' LIMIT 1;

  IF v_action = 'cancelled' THEN
    IF v_inst.requester_profile_id <> v_uid THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF v_inst.overall_status NOT IN ('pending', 'returned') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
    UPDATE public.approval_instances SET overall_status = 'cancelled', completed_at = now() WHERE id = v_inst.id RETURNING * INTO v_updated;
    INSERT INTO public.approval_step_decisions (company_id, instance_id, step_order, step_name, approver_type, actor_profile_id, actor_employee_id, action, note, idempotency_key)
    VALUES (v_inst.company_id, v_inst.id, v_inst.current_step_order, 'Pembatalan Pemohon', 'requester', v_uid, v_actor_emp_id, 'cancelled', v_note, v_idem);
    IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;
    RETURN v_updated;
  END IF;

  IF v_action = 'resubmitted' THEN
    IF v_inst.requester_profile_id <> v_uid THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF v_inst.overall_status <> 'returned' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
    SELECT MIN((s->>'step_order')::integer) INTO v_first_order FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s;
    SELECT COALESCE((s->>'sla_hours')::integer, 24) INTO v_first_sla FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s WHERE (s->>'step_order')::integer = v_first_order LIMIT 1;
    UPDATE public.approval_instances SET overall_status = 'pending', current_step_order = v_first_order, current_step_started_at = now(), current_step_due_at = now() + make_interval(hours => v_first_sla)
    WHERE id = v_inst.id RETURNING * INTO v_updated;
    INSERT INTO public.approval_step_decisions (company_id, instance_id, step_order, step_name, approver_type, actor_profile_id, actor_employee_id, action, note, idempotency_key)
    VALUES (v_inst.company_id, v_inst.id, v_first_order, 'Pengiriman Ulang Revisi', 'requester', v_uid, v_actor_emp_id, 'resubmitted', v_note, v_idem);
    RETURN v_updated;
  END IF;

  IF v_inst.overall_status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  IF v_action IN ('rejected', 'returned') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan wajib minimal 3 karakter.';
  END IF;
  IF v_uid = v_inst.requester_profile_id OR (v_inst.requester_employee_id IS NOT NULL AND v_actor_emp_id = v_inst.requester_employee_id) THEN
    RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN';
  END IF;

  FOR v_step IN
    SELECT s FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_inst.current_step_order AND (p_step_id IS NULL OR (s->>'id')::uuid = p_step_id)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.approval_step_decisions d
      WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order AND d.step_id = (v_step->>'id')::uuid
        AND d.action = 'approved' AND d.created_at >= v_inst.current_step_started_at
    ) THEN CONTINUE; END IF;

    SELECT * INTO v_check FROM public.can_profile_act_on_approval_step(v_uid, v_inst, v_step);
    IF v_check.is_allowed THEN
      v_matched_step := v_step; v_via_del_id := v_check.via_delegation_id; v_on_behalf := v_check.on_behalf_of_profile_id; EXIT;
    END IF;
  END LOOP;

  IF v_matched_step IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  INSERT INTO public.approval_step_decisions (
    company_id, instance_id, step_order, step_id, step_name, approver_type,
    actor_profile_id, actor_employee_id, acted_via_delegation_id, on_behalf_of_profile_id, action, note, idempotency_key
  )
  VALUES (
    v_inst.company_id, v_inst.id, v_inst.current_step_order, (v_matched_step->>'id')::uuid,
    v_matched_step->>'step_name', v_matched_step->>'approver_type', v_uid, v_actor_emp_id, v_via_del_id, v_on_behalf, v_action,
    CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END, v_idem
  );

  IF v_action = 'rejected' THEN
    UPDATE public.approval_instances SET overall_status = 'rejected', completed_at = now() WHERE id = v_inst.id RETURNING * INTO v_updated;
    IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET status = 'rejected', approval_stage = 'completed', review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET status = 'rejected', approval_stage = 'completed', hr_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET status = 'rejected', approval_stage = 'completed', hr_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;
    RETURN v_updated;
  END IF;

  IF v_action = 'returned' THEN
    UPDATE public.approval_instances SET overall_status = 'returned' WHERE id = v_inst.id RETURNING * INTO v_updated;
    IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;
    RETURN v_updated;
  END IF;

  v_group_mode := COALESCE(v_matched_step->>'approval_mode', 'all');
  SELECT count(*)::integer INTO v_group_total FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s WHERE (s->>'step_order')::integer = v_inst.current_step_order;
  SELECT count(DISTINCT d.step_id)::integer INTO v_group_approved FROM public.approval_step_decisions d
  WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order AND d.action = 'approved' AND d.created_at >= v_inst.current_step_started_at;

  IF v_group_mode = 'all' AND v_group_approved < v_group_total THEN RETURN v_inst; END IF;

  SELECT MIN((s->>'step_order')::integer) INTO v_next_order FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s WHERE (s->>'step_order')::integer > v_inst.current_step_order;
  IF v_next_order IS NOT NULL THEN
    SELECT COALESCE((s->>'sla_hours')::integer, 24) INTO v_next_sla FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s WHERE (s->>'step_order')::integer = v_next_order LIMIT 1;
    UPDATE public.approval_instances SET current_step_order = v_next_order, current_step_started_at = now(), current_step_due_at = now() + make_interval(hours => v_next_sla)
    WHERE id = v_inst.id RETURNING * INTO v_updated;

    IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;
    RETURN v_updated;
  END IF;

  UPDATE public.approval_instances SET overall_status = 'approved', completed_at = now() WHERE id = v_inst.id RETURNING * INTO v_updated;
  IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET status = 'approved', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = now(), review_note = COALESCE(v_note, review_note) WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET status = 'approved', approval_stage = 'completed', hr_reviewed_by = v_uid, hr_reviewed_at = now(), hr_note = COALESCE(v_note, hr_note) WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET status = 'approved', approval_stage = 'completed', hr_reviewed_by = v_uid, hr_reviewed_at = now(), hr_note = COALESCE(v_note, hr_note) WHERE id = v_inst.entity_id AND status = 'pending';
  END IF;
  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 9. LEAST-PRIVILEGE FUNCTION GRANTS
-- ============================================================================

REVOKE ALL ON FUNCTION
  public.is_explicit_global_super_admin(uuid),
  public.resolve_scope_company_id(text, uuid),
  public.profile_has_direct_permission(uuid, text, text, uuid),
  public.profile_has_operational_direct_permission(uuid, text, text, uuid),
  public.sync_company_id_from_employee(),
  public.sync_company_id_from_active_context(),
  public.sync_leave_log_company_id(),
  public.sync_employee_company_on_insert(),
  public.enforce_same_company_department_links(),
  public.enforce_same_company_org_master_links(),
  public.enforce_same_company_operational_links(),
  public.enforce_same_company_rbac_records(),
  public.sync_approval_instance_company_id(),
  public.sync_approval_decision_company_id(),
  public.prevent_legacy_dual_approval_execution(),
  public.can_profile_act_on_approval_step(uuid, public.approval_instances, jsonb)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.current_active_company_id(),
  public.get_my_permissions(),
  public.has_any_operational_permission(text),
  public.can_act_as_assigned_manager(text, uuid, uuid),
  public.record_check_in(double precision, double precision, double precision, text),
  public.record_check_out(double precision, double precision, double precision, text),
  public.admin_set_office(text, double precision, double precision, integer, time, time, integer),
  public.admin_upsert_company_group(uuid, text, text, text, boolean),
  public.admin_upsert_company(uuid, uuid, text, text, text, text, text, text, text, text, text, text, boolean),
  public.get_group_dashboard(uuid, uuid),
  public.admin_list_rbac_overview(integer),
  public.generate_payroll(date),
  public.finalize_payroll(uuid),
  public.refresh_attendance_facts(date, date),
  public.get_hr_report(text, date, date, uuid),
  public.import_employee_rows(jsonb),
  public.get_hr_analytics(date, date, uuid),
  public.get_workforce_analytics(date, date, uuid),
  public.admin_get_organization_tree(boolean),
  public.admin_run_leave_accrual(date, uuid),
  public.admin_run_leave_carry_forward(integer, integer, uuid),
  public.admin_expire_leave_balances(date),
  public.admin_upsert_approval_workflow(text, text, text, text, text, uuid, date, date, boolean, jsonb),
  public.admin_list_approval_workflows(text),
  public.submit_approval_instance(text, uuid, text),
  public.get_my_approval_inbox(),
  public.get_approval_instance_history(uuid),
  public.admin_escalate_overdue_approvals(uuid, text),
  public.get_approval_monitoring(text, text, boolean),
  public.process_approval_action(uuid, text, text, uuid, text)
TO authenticated;
