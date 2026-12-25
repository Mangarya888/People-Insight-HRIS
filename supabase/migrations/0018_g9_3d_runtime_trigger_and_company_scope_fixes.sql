-- PeopleInsight HRIS 2.0 — Migration 0018: G9.3D Runtime Defect Remediation
-- Additive remediation only (migrations 0001-0017 remain completely untouched).
-- Resolves Verified G9.3C Live PostgreSQL Runtime Defects:
--   DEF-G9.3-05 : Replace shared multi-table trigger functions (enforce_same_company_org_master_links,
--                 enforce_same_company_operational_links, enforce_same_company_rbac_records) with
--                 dedicated per-table trigger functions to prevent PL/pgSQL SQLSTATE 42703 record binding errors.
--   DEF-G9.3-06 : Update 13 master-data RPCs from 0014 to authorize against ('company', current_active_company_id())
--                 instead of ('global', NULL), while enforcing company_id ownership on UPDATE (closes RR-03).
--   DEF-G9.3-07 : Update handle_new_user() to set default active_company_id = PI-HQ and seed default
--                 user_company_memberships (member) on PI-HQ for newly provisioned auth.users.

-- ============================================================================
-- 1. DEF-G9.3-05: DEDICATED PER-TABLE CROSS-COMPANY FK & RBAC TRIGGERS
-- ============================================================================

-- 1a. business_units
CREATE OR REPLACE FUNCTION public.enforce_same_company_business_units()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF NEW.head_employee_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.employees WHERE id = NEW.head_employee_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Pimpinan BU lintas perusahaan.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bu_same_company ON public.business_units;
CREATE TRIGGER trg_bu_same_company
  BEFORE INSERT OR UPDATE OF company_id, head_employee_id ON public.business_units
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_business_units();

-- 1b. branches
CREATE OR REPLACE FUNCTION public.enforce_same_company_branches()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF NEW.office_location_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.office_locations WHERE id = NEW.office_location_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Lokasi kantor cabang lintas perusahaan.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_branches_same_company ON public.branches;
CREATE TRIGGER trg_branches_same_company
  BEFORE INSERT OR UPDATE OF company_id, office_location_id ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_branches();

-- 1c. job_positions
CREATE OR REPLACE FUNCTION public.enforce_same_company_job_positions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF NEW.department_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.department_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen jabatan lintas perusahaan.';
    END IF;
  END IF;
  IF NEW.business_unit_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.business_units WHERE id = NEW.business_unit_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Unit bisnis jabatan lintas perusahaan.';
    END IF;
  END IF;
  IF NEW.job_grade_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.job_grades WHERE id = NEW.job_grade_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Job grade lintas perusahaan.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_job_positions_same_company ON public.job_positions;
CREATE TRIGGER trg_job_positions_same_company
  BEFORE INSERT OR UPDATE OF company_id, department_id, business_unit_id, job_grade_id ON public.job_positions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_job_positions();

-- 1d. employee_assignments
CREATE OR REPLACE FUNCTION public.enforce_same_company_employee_assignments()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF NEW.department_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.department_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan departemen lintas perusahaan.';
    END IF;
  END IF;
  IF NEW.branch_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.branches WHERE id = NEW.branch_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan cabang lintas perusahaan.';
    END IF;
  END IF;
  IF NEW.business_unit_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.business_units WHERE id = NEW.business_unit_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan BU lintas perusahaan.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ea_same_company ON public.employee_assignments;
CREATE TRIGGER trg_ea_same_company
  BEFORE INSERT OR UPDATE OF company_id, department_id, branch_id, business_unit_id ON public.employee_assignments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_employee_assignments();

-- 1e. reporting_lines
CREATE OR REPLACE FUNCTION public.enforce_same_company_reporting_lines()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  SELECT company_id INTO v_co FROM public.employees WHERE id = NEW.manager_employee_id;
  IF v_co IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Garis pelaporan lintas perusahaan.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rl_same_company ON public.reporting_lines;
CREATE TRIGGER trg_rl_same_company
  BEFORE INSERT OR UPDATE OF company_id, manager_employee_id ON public.reporting_lines
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_reporting_lines();

-- 1f. employee_schedules
CREATE OR REPLACE FUNCTION public.enforce_same_company_employee_schedules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  IF NEW.shift_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.shifts WHERE id = NEW.shift_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Shift jadwal lintas perusahaan.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_es_same_company ON public.employee_schedules;
CREATE TRIGGER trg_es_same_company
  BEFORE INSERT OR UPDATE OF company_id, shift_id ON public.employee_schedules
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_employee_schedules();

-- 1g. employee_leave_policies
CREATE OR REPLACE FUNCTION public.enforce_same_company_employee_leave_policies()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  SELECT company_id INTO v_co FROM public.leave_policies WHERE id = NEW.policy_id;
  IF v_co IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti lintas perusahaan.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_elp_same_company ON public.employee_leave_policies;
CREATE TRIGGER trg_elp_same_company
  BEFORE INSERT OR UPDATE OF company_id, policy_id ON public.employee_leave_policies
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_employee_leave_policies();

-- 1h. payroll_records
CREATE OR REPLACE FUNCTION public.enforce_same_company_payroll_records()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_co uuid;
BEGIN
  SELECT company_id INTO v_co FROM public.payroll_periods WHERE id = NEW.period_id;
  IF v_co IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Periode payroll lintas perusahaan.';
  END IF;
  SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.department_id;
  IF v_co IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen payroll lintas perusahaan.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pr_same_company ON public.payroll_records;
CREATE TRIGGER trg_pr_same_company
  BEFORE INSERT OR UPDATE OF company_id, period_id, department_id ON public.payroll_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_payroll_records();

-- 1i. Dedicated RBAC triggers (user_role_assignments & permission_delegations)
CREATE OR REPLACE FUNCTION public.enforce_same_company_ura()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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

  IF NOT EXISTS (
    SELECT 1 FROM public.user_company_memberships ucm
    WHERE ucm.profile_id = NEW.profile_id AND ucm.company_id = NEW.company_id
      AND ucm.is_active = true AND ucm.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Pengguna target tidak memiliki keanggotaan aktif pada perusahaan scope tersebut.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ura_same_company ON public.user_role_assignments;
CREATE TRIGGER trg_ura_same_company
  BEFORE INSERT OR UPDATE ON public.user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_ura();

CREATE OR REPLACE FUNCTION public.enforce_same_company_pd()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_scope_co uuid;
  v_active_co uuid := public.current_active_company_id();
BEGIN
  v_scope_co := public.resolve_scope_company_id(NEW.scope_type, NEW.scope_id);
  IF NEW.scope_type <> 'global' AND v_scope_co IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Scope delegasi tidak mengarah ke entitas perusahaan yang valid.';
  END IF;
  NEW.company_id := COALESCE(v_scope_co, NEW.company_id, v_active_co);

  IF NEW.scope_type = 'global' THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_explicit_global_super_admin(auth.uid()) THEN
      RAISE EXCEPTION 'FORBIDDEN: Delegasi scope global hanya dapat dibuat oleh Super Admin global.';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_company_memberships u1
    JOIN public.user_company_memberships u2 ON u2.company_id = u1.company_id
    WHERE u1.profile_id = NEW.delegator_profile_id AND u1.company_id = NEW.company_id AND u1.is_active = true AND u1.revoked_at IS NULL
      AND u2.profile_id = NEW.delegate_profile_id AND u2.is_active = true AND u2.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Pemberi dan penerima delegasi harus anggota aktif perusahaan yang sama.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pd_same_company ON public.permission_delegations;
CREATE TRIGGER trg_pd_same_company
  BEFORE INSERT OR UPDATE ON public.permission_delegations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_pd();

-- ============================================================================
-- 2. DEF-G9.3-07: NEW-USER DEFAULT PI-HQ MEMBERSHIP PROVISIONING
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_has_default boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.companies WHERE id = v_default_co) INTO v_has_default;

  INSERT INTO public.profiles (id, role, active_company_id)
  VALUES (NEW.id, 'employee', CASE WHEN v_has_default THEN v_default_co ELSE NULL END)
  ON CONFLICT (id) DO NOTHING;

  IF v_has_default THEN
    INSERT INTO public.user_company_memberships (
      profile_id, company_id, membership_role, is_default, is_active
    )
    VALUES (NEW.id, v_default_co, 'member', true, true)
    ON CONFLICT (profile_id, company_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. DEF-G9.3-06: COMPANY-SCOPED AUTHORIZATION FOR 13 MASTER-DATA RPCs (+ RR-03)
-- ============================================================================

-- 3.1 admin_list_provisioned_profiles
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
DECLARE
  v_company_id uuid := public.current_active_company_id();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('employee.manage', 'company', v_company_id) THEN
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
  JOIN public.user_company_memberships ucm
    ON ucm.profile_id = p.id
   AND ucm.company_id = v_company_id
   AND ucm.is_active = true
   AND ucm.revoked_at IS NULL
  LEFT JOIN public.employees e ON e.profile_id = p.id AND e.company_id = v_company_id
  ORDER BY p.created_at ASC;
END;
$$;

-- 3.2 admin_upsert_department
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_co uuid;
  v_row public.departments;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_id IS NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'company', v_company_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    SELECT company_id INTO v_existing_co FROM public.departments WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
    END IF;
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
    INSERT INTO public.departments (company_id, code, name, is_active)
    VALUES (v_company_id, v_code, v_name, COALESCE(p_is_active, true))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.departments
    SET code = v_code, name = v_name, is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id AND company_id = v_company_id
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

-- 3.3 admin_upsert_business_unit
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_desc text := NULLIF(trim(COALESCE(p_description, '')), '');
  v_existing_co uuid;
  v_row public.business_units;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_id IS NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'company', v_company_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    SELECT company_id INTO v_existing_co FROM public.business_units WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Unit bisnis berada di luar perusahaan aktif Anda.';
    END IF;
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
    IF NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_head_employee_id AND e.company_id = v_company_id AND e.status = 'active') THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kepala unit bisnis harus karyawan aktif pada perusahaan yang sama.';
    END IF;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.business_units (company_id, code, name, description, head_employee_id, is_active)
    VALUES (v_company_id, v_code, v_name, v_desc, p_head_employee_id, COALESCE(p_is_active, true))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.business_units
    SET code = v_code, name = v_name, description = v_desc, head_employee_id = p_head_employee_id, is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id AND company_id = v_company_id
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

-- 3.4 admin_upsert_branch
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_tz text := COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), 'Asia/Makassar');
  v_existing_co uuid;
  v_row public.branches;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_id IS NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'company', v_company_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    SELECT company_id INTO v_existing_co FROM public.branches WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Cabang berada di luar perusahaan aktif Anda.';
    END IF;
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
    IF NOT EXISTS (SELECT 1 FROM public.office_locations o WHERE o.id = p_office_location_id AND o.company_id = v_company_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor geofence tidak ditemukan pada perusahaan aktif.';
    END IF;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.branches (
      company_id, office_location_id, code, name, city, address, timezone, is_headquarters, is_active
    )
    VALUES (
      v_company_id, p_office_location_id, v_code, v_name,
      NULLIF(trim(COALESCE(p_city, '')), ''), NULLIF(trim(COALESCE(p_address, '')), ''),
      v_tz, COALESCE(p_is_headquarters, false), COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.branches
    SET
      office_location_id = p_office_location_id, code = v_code, name = v_name,
      city = NULLIF(trim(COALESCE(p_city, '')), ''), address = NULLIF(trim(COALESCE(p_address, '')), ''),
      timezone = v_tz, is_headquarters = COALESCE(p_is_headquarters, is_headquarters),
      is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id AND company_id = v_company_id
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

-- 3.5 admin_upsert_department_hierarchy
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_co uuid;
  v_cycle boolean := false;
  v_depth_exceeded boolean := false;
  v_row public.departments;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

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
      IF NOT public.has_operational_permission('organization.manage', 'company', v_company_id) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      END IF;
    END IF;
  ELSE
    SELECT company_id INTO v_existing_co FROM public.departments WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
    END IF;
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

  PERFORM pg_advisory_xact_lock(hashtext('department_hierarchy:' || v_company_id::text));

  IF p_parent_department_id IS NOT NULL THEN
    IF p_id IS NOT NULL AND p_parent_department_id = p_id THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak dapat menjadi induk bagi dirinya sendiri.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.departments d WHERE d.id = p_parent_department_id AND d.company_id = v_company_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen induk tidak ditemukan pada perusahaan aktif.';
    END IF;

    IF p_id IS NOT NULL THEN
      WITH RECURSIVE dept_ancestors(id, parent_id, depth) AS (
        SELECT d.id, d.parent_department_id, 1 FROM public.departments d WHERE d.id = p_parent_department_id
        UNION ALL
        SELECT p.id, p.parent_department_id, a.depth + 1
        FROM public.departments p JOIN dept_ancestors a ON a.parent_id = p.id WHERE a.depth < 30
      )
      SELECT EXISTS (SELECT 1 FROM dept_ancestors WHERE id = p_id),
             EXISTS (SELECT 1 FROM dept_ancestors WHERE depth >= 30)
      INTO v_cycle, v_depth_exceeded;

      IF v_cycle IS DISTINCT FROM false OR v_depth_exceeded IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Hierarki departemen membentuk siklus atau melebihi batas kedalaman.';
      END IF;
    END IF;
  END IF;

  IF p_business_unit_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.business_units WHERE id = p_business_unit_id AND company_id = v_company_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Unit bisnis tidak ditemukan pada perusahaan aktif.';
  END IF;
  IF p_branch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch_id AND company_id = v_company_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Cabang tidak ditemukan pada perusahaan aktif.';
  END IF;
  IF p_head_employee_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.employees e WHERE e.id = p_head_employee_id AND e.company_id = v_company_id AND e.status = 'active'
  ) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kepala departemen harus karyawan aktif pada perusahaan aktif.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.departments (
      company_id, code, name, parent_department_id, business_unit_id, branch_id, head_employee_id, is_active
    )
    VALUES (
      v_company_id, v_code, v_name, p_parent_department_id, p_business_unit_id, p_branch_id, p_head_employee_id, COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.departments
    SET
      code = v_code, name = v_name, parent_department_id = p_parent_department_id,
      business_unit_id = p_business_unit_id, branch_id = p_branch_id,
      head_employee_id = p_head_employee_id, is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id AND company_id = v_company_id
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

-- 3.6 admin_upsert_job_grade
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_co uuid;
  v_row public.job_grades;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('organization.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT company_id INTO v_existing_co FROM public.job_grades WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Grade berada di luar perusahaan aktif Anda.';
    END IF;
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
    INSERT INTO public.job_grades (company_id, code, name, grade_level, description, is_active)
    VALUES (v_company_id, v_code, v_name, p_grade_level, NULLIF(trim(COALESCE(p_description, '')), ''), COALESCE(p_is_active, true))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.job_grades
    SET code = v_code, name = v_name, grade_level = p_grade_level,
        description = NULLIF(trim(COALESCE(p_description, '')), ''), is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id AND company_id = v_company_id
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

-- 3.7 admin_upsert_job_position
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_title text := trim(COALESCE(p_title, ''));
  v_class text := lower(trim(COALESCE(p_employment_classification, 'staff')));
  v_existing public.job_positions;
  v_row public.job_positions;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_department_id IS NOT NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'department', p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSIF p_business_unit_id IS NOT NULL THEN
    IF NOT public.has_operational_permission('organization.manage', 'business_unit', p_business_unit_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    IF NOT public.has_operational_permission('organization.manage', 'company', v_company_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.job_positions WHERE id = p_id;
    IF v_existing.id IS NOT NULL THEN
      IF v_existing.company_id IS DISTINCT FROM v_company_id THEN
        RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Posisi jabatan berada di luar perusahaan aktif Anda.';
      END IF;
      IF v_existing.department_id IS NOT NULL AND NOT public.has_operational_permission('organization.manage', 'department', v_existing.department_id) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      ELSIF v_existing.department_id IS NULL AND v_existing.business_unit_id IS NOT NULL AND NOT public.has_operational_permission('organization.manage', 'business_unit', v_existing.business_unit_id) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      ELSIF v_existing.department_id IS NULL AND v_existing.business_unit_id IS NULL AND NOT public.has_operational_permission('organization.manage', 'company', v_company_id) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      END IF;
    END IF;
  END IF;

  IF char_length(v_code) < 1 OR char_length(v_code) > 24 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode posisi harus 1-24 karakter.'; END IF;
  IF char_length(v_title) < 2 OR char_length(v_title) > 120 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama posisi harus 2-120 karakter.'; END IF;
  IF v_class NOT IN ('executive', 'managerial', 'specialist', 'staff', 'operational', 'intern') THEN RAISE EXCEPTION 'VALIDATION_FAILED: Klasifikasi posisi tidak valid.'; END IF;
  IF p_department_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.departments WHERE id = p_department_id AND company_id = v_company_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak ditemukan pada perusahaan aktif.';
  END IF;
  IF p_business_unit_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.business_units WHERE id = p_business_unit_id AND company_id = v_company_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Unit bisnis tidak ditemukan pada perusahaan aktif.';
  END IF;
  IF p_job_grade_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.job_grades WHERE id = p_job_grade_id AND company_id = v_company_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Grade tidak ditemukan pada perusahaan aktif.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.job_positions (
      company_id, code, title, department_id, business_unit_id, job_grade_id,
      employment_classification, description, is_active
    )
    VALUES (
      v_company_id, v_code, v_title, p_department_id, p_business_unit_id, p_job_grade_id,
      v_class, NULLIF(trim(COALESCE(p_description, '')), ''), COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.job_positions
    SET
      code = v_code, title = v_title, department_id = p_department_id, business_unit_id = p_business_unit_id,
      job_grade_id = p_job_grade_id, employment_classification = v_class,
      description = NULLIF(trim(COALESCE(p_description, '')), ''), is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id AND company_id = v_company_id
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

-- 3.8 admin_upsert_workforce_policy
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_co uuid;
  v_row public.workforce_policies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT company_id INTO v_existing_co FROM public.workforce_policies WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan tenaga kerja berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan harus huruf kecil/angka/underscore.'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan harus 2-100 karakter.'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.workforce_policies (
      company_id, code, name, default_grace_minutes, default_break_minutes, default_break_is_paid,
      allow_flexible_shifts, default_flex_window_minutes, max_daily_overtime_minutes,
      max_weekly_overtime_minutes, allow_self_correction, correction_window_days, is_active, created_by
    )
    VALUES (
      v_company_id, v_code, v_name, COALESCE(p_default_grace_minutes, 0), COALESCE(p_default_break_minutes, 60),
      COALESCE(p_default_break_is_paid, false), COALESCE(p_allow_flexible_shifts, true),
      COALESCE(p_default_flex_window_minutes, 60), COALESCE(p_max_daily_overtime_minutes, 240),
      COALESCE(p_max_weekly_overtime_minutes, 1080), COALESCE(p_allow_self_correction, true),
      COALESCE(p_correction_window_days, 7), COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.workforce_policies
    SET
      name = v_name, default_grace_minutes = COALESCE(p_default_grace_minutes, 0),
      default_break_minutes = COALESCE(p_default_break_minutes, 60),
      default_break_is_paid = COALESCE(p_default_break_is_paid, false),
      allow_flexible_shifts = COALESCE(p_allow_flexible_shifts, true),
      default_flex_window_minutes = COALESCE(p_default_flex_window_minutes, 60),
      max_daily_overtime_minutes = COALESCE(p_max_daily_overtime_minutes, 240),
      max_weekly_overtime_minutes = COALESCE(p_max_weekly_overtime_minutes, 1080),
      allow_self_correction = COALESCE(p_allow_self_correction, true),
      correction_window_days = COALESCE(p_correction_window_days, 7),
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id AND company_id = v_company_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan tenaga kerja tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- 3.9 admin_upsert_shift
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := trim(COALESCE(p_code, ''));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_co uuid;
  v_overnight boolean;
  v_flex_win integer;
  v_gross_mins integer;
  v_expected_mins integer;
  v_row public.shifts;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT company_id INTO v_existing_co FROM public.shifts WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Shift berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF v_code !~ '^[a-zA-Z0-9_-]{2,30}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode shift harus 2-30 karakter alfanumerik/dash/underscore.'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama shift harus 2-100 karakter.'; END IF;
  IF p_start_time IS NULL OR p_end_time IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Jam mulai dan selesai shift wajib diisi.'; END IF;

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
      company_id, code, name, start_time, end_time, is_overnight, is_flexible,
      flex_window_minutes, break_minutes, break_is_paid, grace_minutes,
      expected_work_minutes, is_active, created_by
    )
    VALUES (
      v_company_id, v_code, v_name, p_start_time, p_end_time, v_overnight, COALESCE(p_is_flexible, false),
      v_flex_win, COALESCE(p_break_minutes, 0), COALESCE(p_break_is_paid, false),
      COALESCE(p_grace_minutes, 0), v_expected_mins, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.shifts
    SET
      code = v_code, name = v_name, start_time = p_start_time, end_time = p_end_time,
      is_overnight = v_overnight, is_flexible = COALESCE(p_is_flexible, false),
      flex_window_minutes = v_flex_win, break_minutes = COALESCE(p_break_minutes, 0),
      break_is_paid = COALESCE(p_break_is_paid, false), grace_minutes = COALESCE(p_grace_minutes, 0),
      expected_work_minutes = v_expected_mins, is_active = COALESCE(p_is_active, true)
    WHERE id = p_id AND company_id = v_company_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Shift tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- 3.10 admin_upsert_shift_template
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := trim(COALESCE(p_code, ''));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_co uuid;
  v_row public.shift_templates;
  v_item jsonb;
  v_offset integer;
  v_shift_id uuid;
  v_off boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT company_id INTO v_existing_co FROM public.shift_templates WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Template shift berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF v_code !~ '^[a-zA-Z0-9_-]{2,40}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode template tidak valid.'; END IF;
  IF p_cycle_days NOT IN (7, 14, 28) THEN RAISE EXCEPTION 'VALIDATION_FAILED: Siklus template harus 7, 14, atau 28 hari.'; END IF;
  IF p_slots IS NULL OR jsonb_typeof(p_slots) <> 'array' OR jsonb_array_length(p_slots) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Slot jadwal template wajib diisi.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.shift_templates (company_id, code, name, cycle_days, description, is_active, created_by)
    VALUES (v_company_id, v_code, v_name, p_cycle_days, NULLIF(trim(COALESCE(p_description, '')), ''), COALESCE(p_is_active, true), v_uid)
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.shift_templates
    SET code = v_code, name = v_name, cycle_days = p_cycle_days,
        description = NULLIF(trim(COALESCE(p_description, '')), ''), is_active = COALESCE(p_is_active, true)
    WHERE id = p_id AND company_id = v_company_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Template shift tidak ditemukan.'; END IF;
    DELETE FROM public.shift_template_slots WHERE template_id = v_row.id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_slots) LOOP
    v_offset := (v_item->>'day_offset')::integer;
    v_off := COALESCE((v_item->>'is_day_off')::boolean, false);
    v_shift_id := NULLIF(trim(COALESCE(v_item->>'shift_id', '')), '')::uuid;

    IF v_offset < 0 OR v_offset >= p_cycle_days THEN RAISE EXCEPTION 'VALIDATION_FAILED: day_offset di luar siklus template.'; END IF;
    IF NOT v_off AND v_shift_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.shifts s WHERE s.id = v_shift_id AND s.company_id = v_company_id) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Shift pada slot berada di luar perusahaan aktif Anda.';
    END IF;

    INSERT INTO public.shift_template_slots (template_id, day_offset, shift_id, is_day_off)
    VALUES (v_row.id, v_offset, CASE WHEN v_off THEN NULL ELSE v_shift_id END, v_off);
  END LOOP;

  RETURN v_row;
END;
$$;

-- 3.11 admin_upsert_leave_type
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_co uuid;
  v_row public.leave_types;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('leave.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT company_id INTO v_existing_co FROM public.leave_types WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jenis izin berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode jenis izin harus huruf kecil/angka/underscore (2-50 karakter).'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 80 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama jenis izin harus 2-80 karakter.'; END IF;
  IF p_max_days_per_request IS NULL OR p_max_days_per_request NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Maksimal hari per pengajuan harus antara 1 dan 30.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.leave_types (
      company_id, code, name, description, is_paid, deducts_balance, requires_evidence,
      evidence_required_after_days, max_days_per_request, is_system, is_active
    )
    VALUES (
      v_company_id, v_code, v_name, NULLIF(trim(COALESCE(p_description, '')), ''),
      COALESCE(p_is_paid, true), COALESCE(p_deducts_balance, false),
      COALESCE(p_requires_evidence, false), p_evidence_required_after_days,
      p_max_days_per_request, false, COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.leave_types
    SET
      code = v_code, name = v_name, description = NULLIF(trim(COALESCE(p_description, '')), ''),
      is_paid = COALESCE(p_is_paid, true), deducts_balance = COALESCE(p_deducts_balance, false),
      requires_evidence = COALESCE(p_requires_evidence, false),
      evidence_required_after_days = p_evidence_required_after_days,
      max_days_per_request = p_max_days_per_request, is_active = COALESCE(p_is_active, true)
    WHERE id = p_id AND company_id = v_company_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- 3.12 admin_upsert_leave_policy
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
  v_company_id uuid := public.current_active_company_id();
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
  IF v_company_id IS NULL OR NOT public.has_operational_permission('leave.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF COALESCE(p_allow_negative_balance, false) = true THEN RAISE EXCEPTION 'VALIDATION_FAILED: Saldo negatif belum didukung pada rilis ini.'; END IF;
  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan tidak valid.'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan harus 2-100 karakter.'; END IF;
  IF p_effective_from IS NULL OR (p_effective_to IS NOT NULL AND p_effective_to < p_effective_from) THEN RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif kebijakan tidak valid.'; END IF;
  IF p_annual_entitlement_days IS NULL OR p_annual_entitlement_days < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kuota tahunan tidak valid.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.leave_types lt WHERE lt.id = p_leave_type_id AND lt.company_id = v_company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jenis izin tidak ditemukan pada perusahaan aktif.';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.leave_policies WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan.'; END IF;
    IF v_existing.company_id IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF p_id IS NOT NULL AND NOT public.policy_is_used(p_id) THEN
    UPDATE public.leave_policies
    SET
      policy_code = v_code, leave_type_id = p_leave_type_id, name = v_name,
      effective_from = p_effective_from, effective_to = p_effective_to,
      annual_entitlement_days = p_annual_entitlement_days, accrual_method = p_accrual_method,
      proration_cutoff_day = COALESCE(p_proration_cutoff_day, 15),
      require_full_month_end = COALESCE(p_require_full_month_end, true),
      rounding_mode = COALESCE(p_rounding_mode, 'half_up_2dp'),
      allow_carry_forward = COALESCE(p_allow_carry_forward, false),
      max_carry_forward_days = CASE WHEN COALESCE(p_allow_carry_forward, false) THEN COALESCE(p_max_carry_forward_days, 0) ELSE 0 END,
      carry_forward_expiry_months = CASE WHEN COALESCE(p_allow_carry_forward, false) THEN p_carry_forward_expiry_months ELSE NULL END,
      allow_negative_balance = false, is_active = COALESCE(p_is_active, true)
    WHERE id = p_id AND company_id = v_company_id
    RETURNING * INTO v_row;

    DELETE FROM public.leave_policy_eligibilities WHERE policy_id = v_row.id;
  ELSE
    SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_ver
    FROM public.leave_policies WHERE policy_code = v_code;

    INSERT INTO public.leave_policies (
      company_id, policy_code, version, leave_type_id, name, effective_from, effective_to,
      annual_entitlement_days, accrual_method, proration_cutoff_day, require_full_month_end,
      rounding_mode, allow_carry_forward, max_carry_forward_days, carry_forward_expiry_months,
      allow_negative_balance, is_active, created_by
    )
    VALUES (
      v_company_id, v_code, v_next_ver, p_leave_type_id, v_name, p_effective_from, p_effective_to,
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
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_eligibilities) LOOP
      SELECT array_agg(val) INTO v_emp_types
      FROM jsonb_array_elements_text(COALESCE(v_item->'employment_types', '["permanent"]'::jsonb)) AS val;

      v_min_tenure := COALESCE((v_item->>'min_tenure_months')::integer, 0);
      v_dept_id := NULLIF(trim(COALESCE(v_item->>'department_id', '')), '')::uuid;

      IF v_dept_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.departments d WHERE d.id = v_dept_id AND d.company_id = v_company_id) THEN
        RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen elibilitas berada di luar perusahaan aktif Anda.';
      END IF;

      INSERT INTO public.leave_policy_eligibilities (policy_id, employment_types, min_tenure_months, department_id)
      VALUES (v_row.id, v_emp_types, v_min_tenure, v_dept_id);
    END LOOP;
  END IF;

  RETURN v_row;
END;
$$;

-- 3.13 admin_upsert_overtime_policy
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
  v_company_id uuid := public.current_active_company_id();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_co uuid;
  v_row public.overtime_policies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('payroll.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT company_id INTO v_existing_co FROM public.overtime_policies WHERE id = p_id;
    IF v_existing_co IS NOT NULL AND v_existing_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan lembur berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan lembur tidak valid.'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan lembur harus 2-100 karakter.'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.overtime_policies (
      company_id, code, name, rounding_minutes, rounding_mode, min_overtime_minutes, salary_basis_divisor,
      weekday_first_hour_multiplier, weekday_subsequent_multiplier,
      holiday_first_hour_multiplier, holiday_subsequent_multiplier,
      max_daily_minutes, max_weekly_minutes, is_active, created_by
    )
    VALUES (
      v_company_id, v_code, v_name, p_rounding_minutes, p_rounding_mode, p_min_overtime_minutes, p_salary_basis_divisor,
      p_weekday_first_hour_multiplier, p_weekday_subsequent_multiplier,
      p_holiday_first_hour_multiplier, p_holiday_subsequent_multiplier,
      p_max_daily_minutes, p_max_weekly_minutes, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.overtime_policies
    SET
      name = v_name, rounding_minutes = p_rounding_minutes, rounding_mode = p_rounding_mode,
      min_overtime_minutes = p_min_overtime_minutes, salary_basis_divisor = p_salary_basis_divisor,
      weekday_first_hour_multiplier = p_weekday_first_hour_multiplier,
      weekday_subsequent_multiplier = p_weekday_subsequent_multiplier,
      holiday_first_hour_multiplier = p_holiday_first_hour_multiplier,
      holiday_subsequent_multiplier = p_holiday_subsequent_multiplier,
      max_daily_minutes = p_max_daily_minutes, max_weekly_minutes = p_max_weekly_minutes,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id AND company_id = v_company_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan lembur tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 4. LEAST-PRIVILEGE GRANTS
-- ============================================================================

REVOKE ALL ON FUNCTION
  public.enforce_same_company_business_units(),
  public.enforce_same_company_branches(),
  public.enforce_same_company_job_positions(),
  public.enforce_same_company_employee_assignments(),
  public.enforce_same_company_reporting_lines(),
  public.enforce_same_company_employee_schedules(),
  public.enforce_same_company_employee_leave_policies(),
  public.enforce_same_company_payroll_records(),
  public.enforce_same_company_ura(),
  public.enforce_same_company_pd(),
  public.handle_new_user()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.admin_list_provisioned_profiles(),
  public.admin_upsert_department(uuid, text, text, boolean),
  public.admin_upsert_business_unit(uuid, text, text, text, uuid, boolean),
  public.admin_upsert_branch(uuid, text, text, uuid, text, text, text, boolean, boolean),
  public.admin_upsert_department_hierarchy(uuid, text, text, uuid, uuid, uuid, uuid, boolean),
  public.admin_upsert_job_grade(uuid, text, text, integer, text, boolean),
  public.admin_upsert_job_position(uuid, text, text, uuid, uuid, uuid, text, text, boolean),
  public.admin_upsert_workforce_policy(uuid, text, text, integer, integer, boolean, boolean, integer, integer, integer, boolean, integer, boolean),
  public.admin_upsert_shift(uuid, text, text, time, time, boolean, boolean, integer, integer, boolean, integer, boolean),
  public.admin_upsert_shift_template(uuid, text, text, integer, text, boolean, jsonb),
  public.admin_upsert_leave_type(uuid, text, text, text, boolean, boolean, boolean, integer, integer, boolean),
  public.admin_upsert_leave_policy(uuid, text, uuid, text, date, date, numeric, text, integer, boolean, text, boolean, numeric, integer, boolean, boolean, jsonb),
  public.admin_upsert_overtime_policy(uuid, text, text, integer, text, integer, integer, numeric, numeric, numeric, numeric, integer, integer, boolean)
TO authenticated;
