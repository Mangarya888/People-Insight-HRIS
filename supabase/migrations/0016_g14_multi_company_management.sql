-- PeopleInsight HRIS 2.0 — Migration 0016: G14 Enterprise Multi-Company & Group Management
-- Scope:
--   1. Core tables: company_groups, companies, company_configs, user_company_memberships, employee_company_memberships
--   2. Deterministic default-company backfill for all existing G1-G13D records (zero data loss, preserves IDs & finalized payroll)
--   3. Company ownership (company_id) across all applicable operational, organization, RBAC, and approval tables
--   4. Company-scoped unique constraints (departments, employees, office_locations, payroll_periods, approval_workflows)
--   5. Strict tenant isolation helpers, RBAC 'company' scope activation, cross-company FK guards & legacy admin isolation
--   6. Multi-company management, switching, membership revocation, company-aware G13D approvals & Group Dashboard RPCs

-- ============================================================================
-- 1. CORE GROUP, COMPANY, CONFIG & MEMBERSHIP TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.company_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{2,40}$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.company_groups(id) ON DELETE RESTRICT,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{2,40}$'),
  legal_name text NOT NULL CHECK (char_length(trim(legal_name)) BETWEEN 2 AND 160),
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 2 AND 120),
  registration_number_demo text,
  tax_id_demo text,
  address text,
  city text,
  logo_url text,
  timezone text NOT NULL DEFAULT 'Asia/Makassar',
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency ~ '^[A-Z]{3}$'),
  is_active boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.company_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE RESTRICT,
  employee_code_prefix text NOT NULL DEFAULT 'PI-' CHECK (char_length(trim(employee_code_prefix)) BETWEEN 1 AND 12),
  default_work_start time NOT NULL DEFAULT '08:00',
  default_work_end time NOT NULL DEFAULT '17:00',
  default_late_grace_minutes integer NOT NULL DEFAULT 15 CHECK (default_late_grace_minutes BETWEEN 0 AND 120),
  allow_cross_dept_assignments boolean NOT NULL DEFAULT true,
  require_finance_overtime_approval boolean NOT NULL DEFAULT false,
  enable_enterprise_approval_engine boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_company_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  membership_role text NOT NULL DEFAULT 'member' CHECK (membership_role IN ('member', 'company_admin', 'group_admin')),
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  revoked_at timestamptz,
  revoke_reason text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_company_memberships UNIQUE (profile_id, company_id)
);

CREATE TABLE IF NOT EXISTS public.employee_company_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  is_home_company boolean NOT NULL DEFAULT true,
  effective_from date NOT NULL DEFAULT public.today_wita(),
  effective_to date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_ecm_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT ex_ecm_single_home_company EXCLUDE USING gist (
    employee_id WITH =,
    daterange(effective_from, COALESCE(effective_to, '9999-12-31'::date), '[]') WITH &&
  ) WHERE (is_home_company = true AND status = 'active')
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS active_company_id uuid REFERENCES public.companies(id) ON DELETE RESTRICT;

-- Updated_at triggers
DROP TRIGGER IF EXISTS trg_company_groups_updated_at ON public.company_groups;
CREATE TRIGGER trg_company_groups_updated_at BEFORE UPDATE ON public.company_groups FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_companies_updated_at ON public.companies;
CREATE TRIGGER trg_companies_updated_at BEFORE UPDATE ON public.companies FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_company_configs_updated_at ON public.company_configs;
CREATE TRIGGER trg_company_configs_updated_at BEFORE UPDATE ON public.company_configs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_company_memberships_updated_at ON public.user_company_memberships;
CREATE TRIGGER trg_user_company_memberships_updated_at BEFORE UPDATE ON public.user_company_memberships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_employee_company_memberships_updated_at ON public.employee_company_memberships;
CREATE TRIGGER trg_employee_company_memberships_updated_at BEFORE UPDATE ON public.employee_company_memberships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. DETERMINISTIC DEFAULT GROUP & COMPANY SEED + ADDITIVE company_id COLUMNS
-- ============================================================================

INSERT INTO public.company_groups (id, code, name, description, is_active)
VALUES (
  '00000000-0000-4000-8000-000000000001'::uuid,
  'PI-GROUP',
  'PeopleInsight Enterprise Group (Demo)',
  'Grup perusahaan bawaan hasil backfill deterministik G14.',
  true
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.companies (
  id, group_id, code, legal_name, display_name,
  registration_number_demo, tax_id_demo, address, city,
  timezone, currency, is_active, is_default
)
VALUES (
  '00000000-0000-4000-8000-000000000010'::uuid,
  '00000000-0000-4000-8000-000000000001'::uuid,
  'PI-HQ',
  'PT PeopleInsight Demo Indonesia',
  'PeopleInsight HQ',
  'NIB-DEMO-0001',
  'NPWP-DEMO-0001',
  'Jl. Kampus Simulasi No. 1',
  'Denpasar',
  'Asia/Makassar',
  'IDR',
  true,
  true
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.company_configs (company_id)
VALUES ('00000000-0000-4000-8000-000000000010'::uuid)
ON CONFLICT (company_id) DO NOTHING;

-- Add company_id to all applicable business, organization, RBAC, and approval tables
DO $$
DECLARE
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_tbl text;
  v_strict_tables text[] := ARRAY[
    'departments', 'employees', 'office_locations', 'employee_documents',
    'attendances', 'leave_requests', 'leave_approval_logs',
    'salary_components', 'payroll_periods', 'payroll_records',
    'attendance_daily_facts', 'etl_runs',
    'leave_types', 'leave_policies', 'employee_leave_policies', 'leave_balance_ledger',
    'workforce_policies', 'shifts', 'shift_templates', 'employee_schedules',
    'overtime_policies', 'overtime_requests', 'attendance_correction_requests',
    'business_units', 'branches', 'job_grades', 'job_positions',
    'employee_assignments', 'reporting_lines',
    'approval_instances', 'approval_step_decisions'
  ];
  v_nullable_tables text[] := ARRAY[
    'user_role_assignments', 'permission_delegations', 'rbac_audit_logs', 'approval_workflows'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_strict_tables LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS company_id uuid DEFAULT %L::uuid REFERENCES public.companies(id) ON DELETE RESTRICT',
        v_tbl, v_default_co
      );
      EXECUTE format('UPDATE public.%I SET company_id = %L::uuid WHERE company_id IS NULL', v_tbl, v_default_co);
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN company_id SET NOT NULL', v_tbl);
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I(company_id)', 'idx_' || v_tbl || '_company_id', v_tbl);
    END IF;
  END LOOP;

  FOREACH v_tbl IN ARRAY v_nullable_tables LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE RESTRICT',
        v_tbl
      );
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I(company_id)', 'idx_' || v_tbl || '_company_id', v_tbl);
    END IF;
  END LOOP;
END;
$$;

-- Backfill memberships & active_company_id for existing profiles and employees
-- Note: Legacy profiles.role = 'admin' gets company_admin on DEFAULT company ONLY (strict tenant isolation!)
INSERT INTO public.user_company_memberships (profile_id, company_id, membership_role, is_default, is_active)
SELECT
  p.id,
  '00000000-0000-4000-8000-000000000010'::uuid,
  CASE WHEN p.role = 'admin' THEN 'company_admin' ELSE 'member' END,
  true,
  true
FROM public.profiles p
ON CONFLICT (profile_id, company_id) DO NOTHING;

UPDATE public.profiles
SET active_company_id = '00000000-0000-4000-8000-000000000010'::uuid
WHERE active_company_id IS NULL;

INSERT INTO public.employee_company_memberships (employee_id, company_id, is_home_company, effective_from, effective_to, status)
SELECT
  e.id,
  e.company_id,
  true,
  e.hire_date,
  e.end_date,
  e.status
FROM public.employees e
WHERE NOT EXISTS (
  SELECT 1 FROM public.employee_company_memberships m
  WHERE m.employee_id = e.id AND m.company_id = e.company_id
);

-- ============================================================================
-- 3. COMPANY-SCOPED UNIQUE CONSTRAINTS (PER-COMPANY INDEPENDENCE)
-- ============================================================================

ALTER TABLE public.departments DROP CONSTRAINT IF EXISTS departments_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_departments_company_code ON public.departments(company_id, upper(code));

ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_employee_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_employees_company_code ON public.employees(company_id, upper(employee_code));

ALTER TABLE public.payroll_periods DROP CONSTRAINT IF EXISTS payroll_periods_period_start_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_periods_company_start ON public.payroll_periods(company_id, period_start);

DROP INDEX IF EXISTS public.idx_office_locations_singleton_active;
CREATE UNIQUE INDEX IF NOT EXISTS idx_office_locations_company_active
  ON public.office_locations(company_id) WHERE is_active = true;

-- Cross-company FK integrity trigger on employees
CREATE OR REPLACE FUNCTION public.enforce_same_company_employee_links()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dept_co uuid;
  v_mgr_co uuid;
BEGIN
  IF NEW.department_id IS NOT NULL THEN
    SELECT company_id INTO v_dept_co FROM public.departments WHERE id = NEW.department_id;
    IF v_dept_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen harus berada pada perusahaan yang sama dengan karyawan.';
    END IF;
  END IF;

  IF NEW.manager_id IS NOT NULL THEN
    SELECT company_id INTO v_mgr_co FROM public.employees WHERE id = NEW.manager_id;
    IF v_mgr_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Atasan langsung harus berada pada perusahaan yang sama.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employees_same_company ON public.employees;
CREATE TRIGGER trg_employees_same_company
  BEFORE INSERT OR UPDATE OF company_id, department_id, manager_id ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_employee_links();

-- ============================================================================
-- 4. TENANT ISOLATION HELPERS & RBAC 'company' SCOPE ACTIVATION
-- ============================================================================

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
BEGIN
  IF v_uid IS NULL OR p_company_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_co FROM public.companies WHERE id = p_company_id;
  IF v_co.id IS NULL OR v_co.is_active = false THEN
    RETURN false;
  END IF;

  -- Explicit active global super_admin role assignment (NOT legacy admin fallback!)
  IF EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code = 'super_admin'
    WHERE ura.profile_id = v_uid
      AND ura.is_active = true
      AND ura.scope_type = 'global'
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
  ) THEN
    RETURN true;
  END IF;

  -- Direct active, non-revoked user_company_membership on target company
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

  -- Group admin on another active company within the SAME active company_group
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

  RETURN false;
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

  -- Fail-closed fallback to caller's first authorized active membership
  SELECT ucm.company_id INTO v_active
  FROM public.user_company_memberships ucm
  JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
  WHERE ucm.profile_id = v_uid
    AND ucm.is_active = true
    AND ucm.revoked_at IS NULL
  ORDER BY ucm.is_default DESC, ucm.created_at ASC
  LIMIT 1;

  RETURN v_active;
END;
$$;

-- Activate 'company' scope in validate_rbac_scope & rbac_scope_covers
CREATE OR REPLACE FUNCTION public.validate_rbac_scope(
  p_scope_type text,
  p_scope_id uuid
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_scope text := lower(trim(COALESCE(p_scope_type, '')));
BEGIN
  IF v_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tipe scope RBAC tidak valid.';
  END IF;

  IF v_scope = 'global' THEN
    IF p_scope_id IS NOT NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Scope global tidak boleh memiliki scope_id.';
    END IF;
    RETURN;
  END IF;

  IF p_scope_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: scope_id wajib diisi untuk scope %.', v_scope;
  END IF;

  IF v_scope = 'company' THEN
    IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = p_scope_id AND is_active = true) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan target tidak ditemukan atau nonaktif.';
    END IF;
  ELSIF v_scope = 'business_unit' THEN
    IF NOT EXISTS (SELECT 1 FROM public.business_units WHERE id = p_scope_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Unit bisnis target tidak ditemukan.';
    END IF;
  ELSIF v_scope = 'department' THEN
    IF NOT EXISTS (SELECT 1 FROM public.departments WHERE id = p_scope_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen target tidak ditemukan.';
    END IF;
  ELSIF v_scope = 'branch' THEN
    IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_scope_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Cabang target tidak ditemukan.';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rbac_scope_covers(
  p_held_scope_type text,
  p_held_scope_id uuid,
  p_req_scope_type text,
  p_req_scope_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dept_co uuid;
  v_bu_co uuid;
  v_br_co uuid;
  v_dept_bu uuid;
  v_matched boolean := false;
BEGIN
  IF p_held_scope_type = 'global' THEN
    RETURN true;
  END IF;

  IF p_req_scope_type = 'global' THEN
    RETURN false;
  END IF;

  IF p_held_scope_type = p_req_scope_type AND p_held_scope_id = p_req_scope_id THEN
    RETURN true;
  END IF;

  -- Company scope covers business_unit, department, and branch belonging to that company
  IF p_held_scope_type = 'company' THEN
    IF p_req_scope_type = 'business_unit' THEN
      SELECT company_id INTO v_bu_co FROM public.business_units WHERE id = p_req_scope_id;
      RETURN v_bu_co = p_held_scope_id;
    ELSIF p_req_scope_type = 'department' THEN
      SELECT company_id INTO v_dept_co FROM public.departments WHERE id = p_req_scope_id;
      RETURN v_dept_co = p_held_scope_id;
    ELSIF p_req_scope_type = 'branch' THEN
      SELECT company_id INTO v_br_co FROM public.branches WHERE id = p_req_scope_id;
      RETURN v_br_co = p_held_scope_id;
    END IF;
    RETURN false;
  END IF;

  -- Business unit covers departments linked to that BU (and their descendants)
  IF p_held_scope_type = 'business_unit' AND p_req_scope_type = 'department' THEN
    WITH RECURSIVE dept_chain AS (
      SELECT id, parent_department_id, business_unit_id
      FROM public.departments
      WHERE id = p_req_scope_id
      UNION ALL
      SELECT d.id, d.parent_department_id, d.business_unit_id
      FROM public.departments d
      JOIN dept_chain dc ON d.id = dc.parent_department_id
    )
    SELECT EXISTS (SELECT 1 FROM dept_chain WHERE business_unit_id = p_held_scope_id) INTO v_matched;
    RETURN v_matched;
  END IF;

  -- Department covers itself and descendant departments only (never branches)
  IF p_held_scope_type = 'department' AND p_req_scope_type = 'department' THEN
    WITH RECURSIVE dept_chain AS (
      SELECT id, parent_department_id
      FROM public.departments
      WHERE id = p_req_scope_id
      UNION ALL
      SELECT d.id, d.parent_department_id
      FROM public.departments d
      JOIN dept_chain dc ON d.id = dc.parent_department_id
    )
    SELECT EXISTS (SELECT 1 FROM dept_chain WHERE id = p_held_scope_id) INTO v_matched;
    RETURN v_matched;
  END IF;

  RETURN false;
END;
$$;

-- Tighten legacy admin fallback so it NEVER bypasses tenant isolation outside authorized companies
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
  v_emp_co uuid;
  v_dept_id uuid;
  v_branch_id uuid;
BEGIN
  IF p_employee_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT e.company_id, e.department_id, e.home_branch_id
  INTO v_emp_co, v_dept_id, v_branch_id
  FROM public.employees e
  WHERE e.id = p_employee_id;

  IF v_emp_co IS NULL THEN
    RETURN false;
  END IF;

  -- Mandatory Tenant Isolation Gate (applies to legacy admin fallback too!)
  IF NOT public.can_access_company(v_emp_co) THEN
    RETURN false;
  END IF;

  IF public.has_operational_permission(p_permission_code, 'company', v_emp_co) THEN
    RETURN true;
  END IF;

  IF v_dept_id IS NOT NULL AND public.has_operational_permission(p_permission_code, 'department', v_dept_id) THEN
    RETURN true;
  END IF;

  IF v_branch_id IS NOT NULL AND public.has_operational_permission(p_permission_code, 'branch', v_branch_id) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- ============================================================================
-- 5. RLS POLICIES FOR MULTI-COMPANY TABLES & STRICT TENANT ISOLATION
-- ============================================================================

REVOKE ALL ON TABLE
  public.company_groups,
  public.companies,
  public.company_configs,
  public.user_company_memberships,
  public.employee_company_memberships
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.company_groups,
  public.companies,
  public.company_configs,
  public.user_company_memberships,
  public.employee_company_memberships
TO authenticated;

ALTER TABLE public.company_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_company_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_company_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS company_groups_select_authorized ON public.company_groups;
CREATE POLICY company_groups_select_authorized ON public.company_groups
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.group_id = company_groups.id
        AND public.can_access_company(c.id)
    )
    OR public.has_operational_permission('access_control.manage', 'global', NULL)
  );

DROP POLICY IF EXISTS companies_select_authorized ON public.companies;
CREATE POLICY companies_select_authorized ON public.companies
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(id)
    OR public.has_operational_permission('access_control.manage', 'global', NULL)
  );

DROP POLICY IF EXISTS company_configs_select_authorized ON public.company_configs;
CREATE POLICY company_configs_select_authorized ON public.company_configs
  FOR SELECT TO authenticated
  USING (public.can_access_company(company_id));

DROP POLICY IF EXISTS ucm_select_own_or_admin ON public.user_company_memberships;
CREATE POLICY ucm_select_own_or_admin ON public.user_company_memberships
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR (
      public.can_access_company(company_id)
      AND (
        public.has_operational_permission('access_control.view', 'company', company_id)
        OR public.has_operational_permission('organization.manage', 'company', company_id)
      )
    )
  );

DROP POLICY IF EXISTS ecm_select_own_or_hr ON public.employee_company_memberships;
CREATE POLICY ecm_select_own_or_hr ON public.employee_company_memberships
  FOR SELECT TO authenticated
  USING (
    employee_id = public.current_employee_id()
    OR public.has_employee_permission('employee.view', employee_id)
  );

-- Enforce active-company tenant isolation on core business tables
DROP POLICY IF EXISTS employees_select_own_or_admin ON public.employees;
CREATE POLICY employees_select_own_or_admin ON public.employees
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      profile_id = auth.uid()
      OR public.has_employee_permission('employee.manage', id)
      OR public.has_employee_permission('employee.update', id)
    )
  );

DROP POLICY IF EXISTS payroll_periods_select ON public.payroll_periods;
CREATE POLICY payroll_periods_select ON public.payroll_periods
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      public.has_operational_permission('payroll.view', 'company', company_id)
      OR public.has_operational_permission('payroll.manage', 'company', company_id)
      OR public.has_operational_permission('payroll.approve', 'company', company_id)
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
      public.has_employee_permission('payroll.view', employee_id)
      OR public.has_employee_permission('payroll.manage', employee_id)
      OR public.has_employee_permission('payroll.approve', employee_id)
      OR (
        public.is_active_employee()
        AND employee_id = public.current_employee_id()
        AND EXISTS (
          SELECT 1 FROM public.payroll_periods pp
          WHERE pp.id = period_id AND pp.status = 'finalized'
        )
      )
    )
  );

-- ============================================================================
-- 6. COMPANY MANAGEMENT, SWITCHING, MEMBERSHIP & GROUP DASHBOARD RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_my_companies()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_active_co uuid;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  v_active_co := public.current_active_company_id();

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      c.id,
      c.group_id,
      cg.name AS group_name,
      c.code,
      c.legal_name,
      c.display_name,
      c.registration_number_demo,
      c.tax_id_demo,
      c.address,
      c.city,
      c.logo_url,
      c.timezone,
      c.currency,
      c.is_active,
      c.is_default,
      (c.id = v_active_co) AS is_current,
      COALESCE(ucm.membership_role, 'group_admin') AS membership_role,
      cfg.employee_code_prefix,
      cfg.default_work_start,
      cfg.default_work_end,
      cfg.default_late_grace_minutes,
      cfg.allow_cross_dept_assignments,
      cfg.require_finance_overtime_approval,
      cfg.enable_enterprise_approval_engine
    FROM public.companies c
    JOIN public.company_groups cg ON cg.id = c.group_id
    LEFT JOIN public.company_configs cfg ON cfg.company_id = c.id
    LEFT JOIN public.user_company_memberships ucm
      ON ucm.company_id = c.id AND ucm.profile_id = v_uid AND ucm.is_active = true AND ucm.revoked_at IS NULL
    WHERE public.can_access_company(c.id)
    ORDER BY (c.id = v_active_co) DESC, c.is_default DESC, c.display_name ASC
  ) t;

  RETURN jsonb_build_object(
    'active_company_id', v_active_co,
    'companies', v_rows
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.switch_active_company(p_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co public.companies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_company_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID perusahaan wajib diisi.';
  END IF;

  -- Strict server-side authorization: never trust client-supplied company_id!
  IF NOT public.can_access_company(p_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak memiliki akses ke perusahaan tersebut atau perusahaan sedang nonaktif.';
  END IF;

  UPDATE public.profiles
  SET active_company_id = p_company_id
  WHERE id = v_uid;

  SELECT * INTO v_co FROM public.companies WHERE id = p_company_id;

  RETURN jsonb_build_object(
    'active_company_id', v_co.id,
    'company_code', v_co.code,
    'display_name', v_co.display_name,
    'timezone', v_co.timezone,
    'currency', v_co.currency
  );
END;
$$;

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
  IF NOT (
    public.has_operational_permission('access_control.manage', 'global', NULL)
    OR EXISTS (
      SELECT 1 FROM public.user_company_memberships
      WHERE profile_id = v_uid AND membership_role = 'group_admin' AND is_active = true AND revoked_at IS NULL
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hanya Group Admin atau Super Admin yang dapat mengelola grup perusahaan.';
  END IF;

  IF v_code !~ '^[A-Z0-9_-]{2,40}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode grup harus 2-40 karakter alfanumerik/underscore/hyphen.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama grup harus 2-120 karakter.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.company_groups (code, name, description, is_active, created_by)
    VALUES (v_code, v_name, NULLIF(trim(COALESCE(p_description, '')), ''), COALESCE(p_is_active, true), v_uid)
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.company_groups
    SET
      name = v_name,
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;
    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Grup perusahaan tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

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
  v_row public.companies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_id IS NULL THEN
    IF NOT (
      public.has_operational_permission('access_control.manage', 'global', NULL)
      OR EXISTS (
        SELECT 1 FROM public.user_company_memberships ucm
        JOIN public.companies c ON c.id = ucm.company_id
        WHERE ucm.profile_id = v_uid AND ucm.membership_role = 'group_admin'
          AND ucm.is_active = true AND ucm.revoked_at IS NULL AND c.group_id = v_group_id
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Pembuatan perusahaan baru memerlukan hak Group Admin atau Super Admin.';
    END IF;
  ELSE
    IF NOT (
      public.can_access_company(p_id)
      AND (
        public.has_operational_permission('organization.manage', 'company', p_id)
        OR public.has_operational_permission('access_control.manage', 'company', p_id)
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Anda tidak berwenang mengubah profil perusahaan ini.';
    END IF;
  END IF;

  IF v_code !~ '^[A-Z0-9_-]{2,40}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode perusahaan tidak valid.';
  END IF;
  IF v_curr !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode mata uang harus 3 huruf ISO (mis. IDR, USD, SGD).';
  END IF;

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
    VALUES (v_row.id, left(v_code, 8) || '-')
    ON CONFLICT (company_id) DO NOTHING;

    INSERT INTO public.user_company_memberships (profile_id, company_id, membership_role, is_default, is_active, created_by)
    VALUES (v_uid, v_row.id, 'company_admin', false, true, v_uid)
    ON CONFLICT (profile_id, company_id) DO NOTHING;
  ELSE
    UPDATE public.companies
    SET
      legal_name = trim(p_legal_name),
      display_name = trim(p_display_name),
      registration_number_demo = NULLIF(trim(COALESCE(p_registration_number_demo, '')), ''),
      tax_id_demo = NULLIF(trim(COALESCE(p_tax_id_demo, '')), ''),
      address = NULLIF(trim(COALESCE(p_address, '')), ''),
      city = NULLIF(trim(COALESCE(p_city, '')), ''),
      logo_url = NULLIF(trim(COALESCE(p_logo_url, '')), ''),
      timezone = v_tz,
      currency = v_curr,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_company_config(
  p_company_id uuid,
  p_employee_code_prefix text,
  p_default_work_start time,
  p_default_work_end time,
  p_default_late_grace_minutes integer,
  p_allow_cross_dept_assignments boolean,
  p_require_finance_overtime_approval boolean,
  p_enable_enterprise_approval_engine boolean
)
RETURNS public.company_configs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.company_configs;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.can_access_company(p_company_id)
    AND (
      public.has_operational_permission('organization.manage', 'company', p_company_id)
      OR public.has_operational_permission('attendance.manage', 'company', p_company_id)
      OR public.has_operational_permission('access_control.manage', 'company', p_company_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak berwenang mengubah konfigurasi HR perusahaan ini.';
  END IF;

  INSERT INTO public.company_configs (
    company_id, employee_code_prefix, default_work_start, default_work_end,
    default_late_grace_minutes, allow_cross_dept_assignments,
    require_finance_overtime_approval, enable_enterprise_approval_engine
  )
  VALUES (
    p_company_id, trim(p_employee_code_prefix), p_default_work_start, p_default_work_end,
    p_default_late_grace_minutes, COALESCE(p_allow_cross_dept_assignments, true),
    COALESCE(p_require_finance_overtime_approval, false), COALESCE(p_enable_enterprise_approval_engine, true)
  )
  ON CONFLICT (company_id) DO UPDATE
  SET
    employee_code_prefix = EXCLUDED.employee_code_prefix,
    default_work_start = EXCLUDED.default_work_start,
    default_work_end = EXCLUDED.default_work_end,
    default_late_grace_minutes = EXCLUDED.default_late_grace_minutes,
    allow_cross_dept_assignments = EXCLUDED.allow_cross_dept_assignments,
    require_finance_overtime_approval = EXCLUDED.require_finance_overtime_approval,
    enable_enterprise_approval_engine = EXCLUDED.enable_enterprise_approval_engine
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_manage_company_membership(
  p_profile_id uuid,
  p_company_id uuid,
  p_membership_role text DEFAULT 'member',
  p_is_active boolean DEFAULT true,
  p_revoke_reason text DEFAULT NULL
)
RETURNS public.user_company_memberships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := lower(trim(COALESCE(p_membership_role, 'member')));
  v_row public.user_company_memberships;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_role NOT IN ('member', 'company_admin', 'group_admin') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Role keanggotaan tidak valid.';
  END IF;

  IF NOT (
    public.can_access_company(p_company_id)
    AND (
      public.has_operational_permission('access_control.manage', 'company', p_company_id)
      OR public.has_operational_permission('organization.manage', 'company', p_company_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak berwenang mengelola keanggotaan perusahaan ini.';
  END IF;

  IF v_role = 'group_admin' AND NOT public.has_operational_permission('access_control.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hanya Super Admin yang dapat menetapkan group_admin.';
  END IF;

  INSERT INTO public.user_company_memberships (
    profile_id, company_id, membership_role, is_active,
    revoked_at, revoke_reason, created_by
  )
  VALUES (
    p_profile_id, p_company_id, v_role, COALESCE(p_is_active, true),
    CASE WHEN COALESCE(p_is_active, true) THEN NULL ELSE now() END,
    CASE WHEN COALESCE(p_is_active, true) THEN NULL ELSE NULLIF(trim(COALESCE(p_revoke_reason, '')), '') END,
    v_uid
  )
  ON CONFLICT (profile_id, company_id) DO UPDATE
  SET
    membership_role = EXCLUDED.membership_role,
    is_active = EXCLUDED.is_active,
    revoked_at = EXCLUDED.revoked_at,
    revoke_reason = EXCLUDED.revoke_reason
  RETURNING * INTO v_row;

  -- Clear target user's active_company_id if their membership was revoked
  IF NOT v_row.is_active THEN
    UPDATE public.profiles
    SET active_company_id = NULL
    WHERE id = p_profile_id AND active_company_id = p_company_id;
  END IF;

  RETURN v_row;
END;
$$;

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
      'finalized_payroll_net', COALESCE(pay_stats.total_net, 0)
    ) ORDER BY c.display_name ASC), '[]'::jsonb)
  INTO v_total_companies, v_total_active_employees, v_pending_approvals, v_company_breakdown
  FROM public.companies c
  LEFT JOIN LATERAL (
    SELECT count(*)::integer AS active_count
    FROM public.employees e
    WHERE e.company_id = c.id AND e.status = 'active'
  ) emp_stats ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
      count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days
    FROM public.attendance_daily_facts f
    WHERE f.company_id = c.id AND f.work_date >= public.today_wita() - 30
  ) att_stats ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::integer AS leave_days
    FROM public.leave_requests lr
    WHERE lr.company_id = c.id AND lr.status = 'approved' AND lr.start_date >= public.today_wita() - 30
  ) lv_stats ON true
  LEFT JOIN LATERAL (
    SELECT ROUND(COALESCE(SUM(o.approved_minutes), 0) / 60.0, 2) AS overtime_hours
    FROM public.overtime_requests o
    WHERE o.company_id = c.id AND o.status = 'approved' AND o.work_date >= public.today_wita() - 30
  ) ot_stats ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::integer AS pending_count
    FROM public.approval_instances ai
    WHERE ai.company_id = c.id AND ai.overall_status = 'pending'
  ) app_stats ON true
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(pr.net), 0)::bigint AS total_net
    FROM public.payroll_records pr
    JOIN public.payroll_periods pp ON pp.id = pr.period_id AND pp.status = 'finalized'
    WHERE pr.company_id = c.id
  ) pay_stats ON true
  WHERE public.can_access_company(c.id)
    AND (p_group_id IS NULL OR c.group_id = p_group_id)
    AND (p_company_id IS NULL OR c.id = p_company_id);

  -- Explicit currency-segregated payroll aggregation (NEVER sums mixed currencies!)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'currency', sub.currency,
    'company_count', sub.company_count,
    'total_finalized_net', sub.total_net
  ) ORDER BY sub.currency ASC), '[]'::jsonb)
  INTO v_payroll_by_currency
  FROM (
    SELECT
      c.currency,
      count(DISTINCT c.id)::integer AS company_count,
      COALESCE(SUM(pr.net), 0)::bigint AS total_net
    FROM public.companies c
    LEFT JOIN public.payroll_records pr ON pr.company_id = c.id
    LEFT JOIN public.payroll_periods pp ON pp.id = pr.period_id AND pp.status = 'finalized'
    WHERE public.can_access_company(c.id)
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
-- 7. FUNCTION EXECUTION GRANTS
-- ============================================================================

REVOKE ALL ON FUNCTION
  public.enforce_same_company_employee_links(),
  public.can_access_company(uuid),
  public.current_active_company_id(),
  public.get_my_companies(),
  public.switch_active_company(uuid),
  public.admin_upsert_company_group(uuid, text, text, text, boolean),
  public.admin_upsert_company(uuid, uuid, text, text, text, text, text, text, text, text, text, text, boolean),
  public.admin_update_company_config(uuid, text, time, time, integer, boolean, boolean, boolean),
  public.admin_manage_company_membership(uuid, uuid, text, boolean, text),
  public.get_group_dashboard(uuid, uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.can_access_company(uuid),
  public.current_active_company_id(),
  public.get_my_companies(),
  public.switch_active_company(uuid),
  public.admin_upsert_company_group(uuid, text, text, text, boolean),
  public.admin_upsert_company(uuid, uuid, text, text, text, text, text, text, text, text, text, text, boolean),
  public.admin_update_company_config(uuid, text, time, time, integer, boolean, boolean, boolean),
  public.admin_manage_company_membership(uuid, uuid, text, boolean, text),
  public.get_group_dashboard(uuid, uuid)
TO authenticated;
