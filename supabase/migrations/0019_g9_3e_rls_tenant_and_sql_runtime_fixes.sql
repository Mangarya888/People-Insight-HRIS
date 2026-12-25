-- PeopleInsight HRIS 2.0 — Migration 0019 (G9.3E / G9.3D Follow-Up)
-- Additive runtime & security remediation for verified live PostgreSQL 17 defects:
--   DEF-G9.3-08 (P0): Zero-oracle self-only RLS helper is_current_user_super_admin() for 6 RLS policies
--                     (fixes SQLSTATE 42501 permission denied for is_explicit_global_super_admin).
--   DEF-G9.3-09 (P0): Remove silent PI-HQ auto-membership from handle_new_user() to prevent cross-company
--                     membership leakage (F07), while preserving legacy single-company admin fallback
--                     and syncing employee-specific company membership on employees insert/update.
--   DEF-G9.3-10 (P1): Fix SQLSTATE 42803 ungrouped column "d.id" in get_my_leave_balances(date) and
--                     scope leave types to the employee's company.
--   DEF-G9.3-11 (P1): Fix SQLSTATE 55000 unassigned record "v_win" on day-off schedules in
--                     internal_upsert_employee_schedule(...) and stamp company_id consistently.
--   DEF-G9.3-12 (P1): Fix SQLSTATE 42803 nested aggregate in get_workforce_analytics(...) by moving
--                     per-department aggregations into a CTE before jsonb_agg().
--
-- Strictly additive: migrations 0001-0018 remain untouched. Zero RLS/RBAC weakening.

BEGIN;

-- ============================================================================
-- 1. DEF-G9.3-08: ZERO-ORACLE SELF-ONLY SUPER ADMIN RLS HELPER & 6 RLS POLICIES
-- ============================================================================
-- Keep public.is_explicit_global_super_admin(uuid) REVOKED from authenticated/anon
-- so callers can never probe arbitrary UUIDs. Expose ONLY a 0-arg self check for RLS.

CREATE OR REPLACE FUNCTION public.is_current_user_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_explicit_global_super_admin(auth.uid());
$$;

REVOKE ALL ON FUNCTION public.is_current_user_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_current_user_super_admin() TO authenticated;

-- Update ONLY the 6 RLS SELECT policies that previously called is_explicit_global_super_admin(auth.uid())
DROP POLICY IF EXISTS companies_select_authorized ON public.companies;
CREATE POLICY companies_select_authorized ON public.companies
  FOR SELECT TO authenticated
  USING (public.is_current_user_super_admin() OR public.can_access_company(id));

DROP POLICY IF EXISTS company_groups_select_authorized ON public.company_groups;
CREATE POLICY company_groups_select_authorized ON public.company_groups
  FOR SELECT TO authenticated
  USING (
    public.is_current_user_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.group_id = company_groups.id
        AND public.can_access_company(c.id)
    )
  );

DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_current_user_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.user_company_memberships ucm
      WHERE ucm.profile_id = profiles.id
        AND ucm.company_id = public.current_active_company_id()
        AND public.can_access_company(ucm.company_id)
        AND (
          public.has_operational_permission('access_control.view', 'company', ucm.company_id)
          OR public.has_operational_permission('employee.manage', 'company', ucm.company_id)
        )
    )
  );

DROP POLICY IF EXISTS ura_select_own_or_admin ON public.user_role_assignments;
CREATE POLICY ura_select_own_or_admin ON public.user_role_assignments
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.is_current_user_super_admin()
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
    OR public.is_current_user_super_admin()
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
    public.is_current_user_super_admin()
    OR (
      company_id = public.current_active_company_id()
      AND public.can_access_company(company_id)
      AND public.has_operational_permission('access_control.view', 'company', company_id)
    )
  );

-- ============================================================================
-- 2. DEF-G9.3-09: FAIL-CLOSED MULTI-TENANT USER & EMPLOYEE MEMBERSHIP PROVISIONING
-- ============================================================================
-- 2a. handle_new_user() must NOT silently grant PI-HQ membership to every new auth.users row.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, role, active_company_id)
  VALUES (NEW.id, 'employee', NULL)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, authenticated, anon;

-- 2b. Preserve legacy single-company admin fallback ONLY for default PI-HQ when the admin
--     has zero explicit RBAC rows AND zero user_company_memberships rows (so explicit
--     revocations are ALWAYS honored and Company B is NEVER accessible).
CREATE OR REPLACE FUNCTION public.can_access_company(p_company_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co public.companies;
  v_today date := public.today_wita();
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
BEGIN
  IF v_uid IS NULL OR p_company_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_co FROM public.companies WHERE id = p_company_id;
  IF v_co.id IS NULL OR v_co.is_active = false THEN
    RETURN false;
  END IF;

  -- 1. Explicit active global super_admin role assignment
  IF public.is_explicit_global_super_admin(v_uid) THEN
    RETURN true;
  END IF;

  -- 2. Direct active, non-revoked user_company_membership on target company
  IF EXISTS (
    SELECT 1
    FROM public.user_company_memberships ucm
    WHERE ucm.profile_id = v_uid
      AND ucm.company_id = p_company_id
      AND ucm.is_active = true
      AND ucm.revoked_at IS NULL
  ) THEN
    RETURN true;
  END IF;

  -- 3. Group admin on another active company within the SAME active company_group
  IF EXISTS (
    SELECT 1
    FROM public.user_company_memberships ucm
    JOIN public.companies c2 ON c2.id = ucm.company_id AND c2.is_active = true
    JOIN public.company_groups cg ON cg.id = c2.group_id AND cg.is_active = true
    WHERE ucm.profile_id = v_uid
      AND ucm.membership_role = 'group_admin'
      AND ucm.is_active = true
      AND ucm.revoked_at IS NULL
      AND c2.group_id = v_co.group_id
  ) THEN
    RETURN true;
  END IF;

  -- 4. Legacy single-company admin fallback strictly capped to default PI-HQ
  --    (only if no explicit role assignments and no managed company memberships exist yet)
  IF p_company_id = v_default_co
     AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = v_uid AND pr.role = 'admin')
     AND NOT EXISTS (
       SELECT 1 FROM public.user_role_assignments ura
       WHERE ura.profile_id = v_uid
         AND ura.is_active = true
         AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.user_company_memberships ucm
       WHERE ucm.profile_id = v_uid
     ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_company(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_company(uuid) TO authenticated;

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
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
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

  IF v_active IS NULL AND public.can_access_company(v_default_co) THEN
    v_active := v_default_co;
  END IF;

  RETURN v_active;
END;
$$;

REVOKE ALL ON FUNCTION public.current_active_company_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_active_company_id() TO authenticated;

-- 2c. Synchronize exact-company membership ONLY when an employee row is linked to a profile.
--     ON CONFLICT DO NOTHING guarantees a revoked membership is NEVER silently reactivated,
--     and Company B employees NEVER receive PI-HQ membership.
CREATE OR REPLACE FUNCTION public.sync_employee_company_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_default boolean;
BEGIN
  IF NEW.profile_id IS NULL OR NEW.company_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.companies c WHERE c.id = NEW.company_id AND c.is_active = true) THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_company_memberships ucm
      WHERE ucm.profile_id = NEW.profile_id
        AND ucm.is_default = true
    ) INTO v_has_default;

    INSERT INTO public.user_company_memberships (
      profile_id, company_id, membership_role, is_default, is_active
    )
    VALUES (
      NEW.profile_id, NEW.company_id, 'member', NOT v_has_default, true
    )
    ON CONFLICT (profile_id, company_id) DO NOTHING;

    UPDATE public.profiles
    SET active_company_id = NEW.company_id
    WHERE id = NEW.profile_id
      AND active_company_id IS NULL;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_employee_company_membership() FROM PUBLIC, authenticated, anon;

DROP TRIGGER IF EXISTS trg_employees_sync_company_membership ON public.employees;
CREATE TRIGGER trg_employees_sync_company_membership
  AFTER INSERT OR UPDATE OF profile_id, company_id ON public.employees
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_employee_company_membership();

-- 2d. Ensure admin_upsert_employee explicitly stamps company_id from target department (never default PI-HQ)
--     and enforces same-company manager integrity.
CREATE OR REPLACE FUNCTION public.admin_upsert_employee(
  p_id uuid DEFAULT NULL::uuid,
  p_profile_id uuid DEFAULT NULL::uuid,
  p_employee_code text DEFAULT NULL::text,
  p_full_name text DEFAULT NULL::text,
  p_department_id uuid DEFAULT NULL::uuid,
  p_position text DEFAULT NULL::text,
  p_hire_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date,
  p_employment_type text DEFAULT 'permanent'::text,
  p_manager_id uuid DEFAULT NULL::uuid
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
  v_dept_company_id uuid;
  v_existing public.employees;
  v_row public.employees;
  v_has_tx boolean := false;
  v_mgr_status text;
  v_mgr_profile_id uuid;
  v_mgr_company_id uuid;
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

  SELECT d.is_active, d.company_id INTO v_dept_active, v_dept_company_id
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

    SELECT e.status, e.profile_id, e.company_id
    INTO v_mgr_status, v_mgr_profile_id, v_mgr_company_id
    FROM public.employees e
    WHERE e.id = p_manager_id;

    IF v_mgr_status IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Atasan langsung tidak ditemukan.';
    END IF;
    IF v_mgr_company_id <> v_dept_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Atasan langsung harus berada pada perusahaan yang sama.';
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
      company_id, profile_id, employee_code, full_name, department_id, position,
      hire_date, end_date, employment_type, status, manager_id
    )
    VALUES (
      v_dept_company_id, p_profile_id, v_code, v_name, p_department_id, v_pos,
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

    IF v_existing.company_id <> v_dept_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen tujuan berada di luar perusahaan karyawan.';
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
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode karyawan atau tautan akun sudah digunakan.';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text, uuid) TO authenticated;

-- ============================================================================
-- 3. DEF-G9.3-10: FIX SQLSTATE 42803 IN get_my_leave_balances(date)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_my_leave_balances(p_as_of_date date DEFAULT NULL::date)
RETURNS TABLE(
  leave_type_id uuid,
  leave_type_code text,
  leave_type_name text,
  deducts_balance boolean,
  gross_credited numeric,
  carry_forward_credited numeric,
  total_credited numeric,
  total_deducted numeric,
  total_expired numeric,
  available_balance numeric,
  next_expiry_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_emp_company_id uuid;
  v_as_of date := COALESCE(p_as_of_date, public.today_wita());
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT e.company_id INTO v_emp_company_id FROM public.employees e WHERE e.id = v_emp_id;

  RETURN QUERY
  SELECT
    lt.id AS leave_type_id,
    lt.code AS leave_type_code,
    lt.name AS leave_type_name,
    lt.deducts_balance,
    COALESCE((
      SELECT SUM(c.delta_days)
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.entry_type IN ('opening_balance', 'entitlement_grant', 'periodic_accrual', 'hr_adjustment')
        AND c.delta_days > 0
        AND c.effective_date <= v_as_of
    ), 0)::numeric AS gross_credited,
    COALESCE((
      SELECT SUM(c.delta_days)
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.entry_type = 'carry_forward'
        AND c.effective_date <= v_as_of
    ), 0)::numeric AS carry_forward_credited,
    COALESCE((
      SELECT SUM(c.delta_days)
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= v_as_of
    ), 0)::numeric AS total_credited,
    COALESCE((
      SELECT SUM(
        a.allocated_days - COALESCE((
          SELECT SUM(r.reversed_days)
          FROM public.leave_balance_allocation_reversals r
          JOIN public.leave_balance_ledger rl ON rl.id = r.reversal_ledger_id
          WHERE r.original_allocation_id = a.id
            AND rl.effective_date <= v_as_of
        ), 0)
      )
      FROM public.leave_balance_ledger d
      JOIN public.leave_balance_allocations a ON a.debit_ledger_id = d.id
      WHERE d.employee_id = v_emp_id
        AND d.leave_type_id = lt.id
        AND d.entry_type IN ('approved_deduction', 'hr_adjustment')
        AND d.delta_days < 0
        AND a.allocation_effective_date <= v_as_of
    ), 0)::numeric AS total_deducted,
    COALESCE((
      SELECT ABS(SUM(e.delta_days))
      FROM public.leave_balance_ledger e
      WHERE e.employee_id = v_emp_id
        AND e.leave_type_id = lt.id
        AND e.entry_type = 'expiry'
        AND e.effective_date <= v_as_of
    ), 0)::numeric AS total_expired,
    COALESCE((
      SELECT SUM(public.get_lot_remaining_days(c.id, v_as_of))
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= v_as_of
        AND (c.expires_at IS NULL OR c.expires_at >= v_as_of)
    ), 0)::numeric AS available_balance,
    (
      SELECT MIN(c.expires_at)
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= v_as_of
        AND c.expires_at IS NOT NULL
        AND c.expires_at >= v_as_of
        AND public.get_lot_remaining_days(c.id, v_as_of) > 0
    ) AS next_expiry_date
  FROM public.leave_types lt
  WHERE lt.is_active = true
    AND lt.company_id = v_emp_company_id
  ORDER BY lt.deducts_balance DESC, lt.name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_leave_balances(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_leave_balances(date) TO authenticated;

-- ============================================================================
-- 4. DEF-G9.3-11: FIX SQLSTATE 55000 UNASSIGNED RECORD v_win IN SCHEDULING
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
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || date_trunc('month', p_work_date)::date::text));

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
    company_id, schedule_id, employee_id, work_date, old_shift_id, new_shift_id,
    old_is_day_off, new_is_day_off, version, reason, changed_by
  )
  VALUES (
    v_emp.company_id, v_row.id, p_employee_id, p_work_date, v_existing.shift_id, v_row.shift_id,
    v_existing.is_day_off, v_row.is_day_off, v_row.version,
    NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_uid
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.internal_upsert_employee_schedule(uuid, uuid, date, uuid, uuid, boolean, text, text, boolean) FROM PUBLIC, authenticated, anon;

-- ============================================================================
-- 5. DEF-G9.3-12: FIX SQLSTATE 42803 NESTED AGGREGATE IN get_workforce_analytics
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_workforce_analytics(
  p_start_date date,
  p_end_date date,
  p_department_id uuid DEFAULT NULL::uuid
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
  ),
  dept_summary AS (
    SELECT
      dd.dept_id,
      dd.dept_name,
      count(*) FILTER (WHERE dd.employee_id IS NOT NULL AND NOT dd.on_approved_leave)::integer AS scheduled_days,
      count(*) FILTER (WHERE dd.attendance_id IS NOT NULL)::integer AS present_days,
      count(*) FILTER (WHERE dd.attendance_id IS NOT NULL AND dd.late_minutes > 0)::integer AS late_days,
      count(*) FILTER (WHERE dd.employee_id IS NOT NULL AND dd.attendance_id IS NULL AND NOT dd.on_approved_leave AND dd.work_date < v_today)::integer AS absent_days,
      count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false)::integer AS scheduled_shifts,
      count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false AND dd.attendance_id IS NOT NULL)::integer AS filled_shifts,
      CASE
        WHEN count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false) > 0
          THEN ROUND(SUM(COALESCE(dd.expected_work_minutes, 0)) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false) / 60.0, 2)
        ELSE NULL
      END AS scheduled_hours,
      CASE
        WHEN count(*) FILTER (WHERE dd.eff_worked_minutes IS NOT NULL) > 0
          THEN ROUND(SUM(dd.eff_worked_minutes) / 60.0, 2)
        ELSE NULL
      END AS actual_hours,
      ROUND(COALESCE(MAX(dot.ot_mins), 0) / 60.0, 2) AS overtime_hours,
      COALESCE(MAX(dot.ot_cost), 0) AS overtime_cost
    FROM dept_days dd
    LEFT JOIN dept_ot dot ON dot.department_id = dd.dept_id
    GROUP BY dd.dept_id, dd.dept_name
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'department_id', ds.dept_id,
    'department_name', ds.dept_name,
    'scheduled_days', ds.scheduled_days,
    'present_days', ds.present_days,
    'late_days', ds.late_days,
    'absent_days', ds.absent_days,
    'scheduled_shifts', ds.scheduled_shifts,
    'filled_shifts', ds.filled_shifts,
    'scheduled_hours', ds.scheduled_hours,
    'actual_hours', ds.actual_hours,
    'overtime_hours', ds.overtime_hours,
    'overtime_cost', ds.overtime_cost
  ) ORDER BY ds.dept_name ASC), '[]'::jsonb) INTO v_dept_metrics
  FROM dept_summary ds;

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

REVOKE ALL ON FUNCTION public.get_workforce_analytics(date, date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_workforce_analytics(date, date, uuid) TO authenticated;

COMMIT;
