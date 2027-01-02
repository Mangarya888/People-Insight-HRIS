-- ============================================================================
-- Migration 0048: v4.0.0 Batch 1 — Effective-Dated Assignment History (as_of)
--                 & Cost Center Foundation
-- ============================================================================
-- Additive, idempotent migration extending public.employee_assignments with
-- effective-dated Cost Center, office location, job title, employment status,
-- base salary, currency, and change audit metadata, plus:
--   1. DB-level anti-overlap protection (existing EXCLUDE USING gist via
--      btree_gist on primary active assignments + explicit RPC guard).
--   2. Hardened RLS policy aligned 100% with public.employees (tenant + RBAC).
--   3. Idempotent initial backfill for all existing employees.
--   4. 3 SECURITY DEFINER RPCs (SET search_path = ''):
--      - public.admin_record_employee_assignment(...)
--      - public.get_employee_assignment_history(p_employee_id uuid)
--      - public.get_employee_assignment_as_of(p_company_id uuid, p_as_of date)
-- ============================================================================

-- Ensure btree_gist is available for EXCLUDE USING gist date-range constraints
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ----------------------------------------------------------------------------
-- 1. Extend public.employee_assignments additively (preserves existing org
--    structure columns, foreign keys, triggers, and EXCLUDE USING gist)
-- ----------------------------------------------------------------------------
ALTER TABLE public.employee_assignments
  ADD COLUMN IF NOT EXISTS office_location_id uuid REFERENCES public.office_locations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cost_center_code text NOT NULL DEFAULT 'GEN-000',
  ADD COLUMN IF NOT EXISTS job_title text,
  ADD COLUMN IF NOT EXISTS employment_status text,
  ADD COLUMN IF NOT EXISTS base_salary numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'IDR',
  ADD COLUMN IF NOT EXISTS change_reason text,
  ADD COLUMN IF NOT EXISTS created_by uuid;

-- Add non-negative base_salary check constraint idempotently
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.employee_assignments'::regclass
      AND conname = 'employee_assignments_base_salary_non_negative'
  ) THEN
    ALTER TABLE public.employee_assignments
      ADD CONSTRAINT employee_assignments_base_salary_non_negative
      CHECK (base_salary >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.employee_assignments'::regclass
      AND conname = 'employee_assignments_cost_center_not_blank'
  ) THEN
    ALTER TABLE public.employee_assignments
      ADD CONSTRAINT employee_assignments_cost_center_not_blank
      CHECK (char_length(btrim(cost_center_code)) >= 2 AND char_length(btrim(cost_center_code)) <= 40);
  END IF;

  -- Ensure anti-overlap EXCLUDE USING gist exists on primary active assignments
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.employee_assignments'::regclass
      AND conname = 'emp_assign_single_active_primary'
  ) THEN
    ALTER TABLE public.employee_assignments
      ADD CONSTRAINT emp_assign_single_active_primary
      EXCLUDE USING gist (
        employee_id WITH =,
        daterange(effective_from, COALESCE(effective_to, '9999-12-31'::date), '[]') WITH &&
      )
      WHERE (assignment_type = 'primary' AND is_active = true);
  END IF;
END $$;

-- Supporting index for fast as_of & timeline queries per company
CREATE INDEX IF NOT EXISTS idx_employee_assignments_company_as_of
  ON public.employee_assignments (company_id, assignment_type, effective_from DESC, effective_to)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_employee_assignments_emp_timeline
  ON public.employee_assignments (employee_id, effective_from DESC, created_at DESC);

-- Extend same-company trigger to also enforce office_location_id belongs to company_id
CREATE OR REPLACE FUNCTION public.enforce_same_company_employee_assignments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_co uuid;
BEGIN
  IF NEW.department_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.department_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan departemen lintas perusahaan.';
    END IF;
  END IF;

  IF NEW.office_location_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.office_locations WHERE id = NEW.office_location_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Lokasi kantor lintas perusahaan.';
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

  IF NEW.job_position_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.job_positions WHERE id = NEW.job_position_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan jabatan lintas perusahaan.';
    END IF;
  END IF;

  IF NEW.job_grade_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.job_grades WHERE id = NEW.job_grade_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan golongan jabatan lintas perusahaan.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_same_company_employee_assignments() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ea_same_company ON public.employee_assignments;
CREATE TRIGGER trg_ea_same_company
  BEFORE INSERT OR UPDATE OF company_id, department_id, office_location_id, branch_id, business_unit_id, job_position_id, job_grade_id
  ON public.employee_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_same_company_employee_assignments();

-- ----------------------------------------------------------------------------
-- 2. Harden RLS on public.employee_assignments aligned with public.employees
-- ----------------------------------------------------------------------------
ALTER TABLE public.employee_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS employee_assignments_select_own_or_admin ON public.employee_assignments;
CREATE POLICY employee_assignments_select_own_or_admin
  ON public.employee_assignments
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (
        NOT public.is_current_user_suspended()
        AND public.is_active_employee()
        AND employee_id = public.current_employee_id()
      )
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('employee.view', employee_id)
          OR public.has_employee_permission('employee.update', employee_id)
          OR public.has_employee_permission('employee.manage', employee_id)
          OR public.has_employee_permission('organization.view', employee_id)
          OR public.has_employee_permission('organization.manage', employee_id)
        )
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Idempotent Initial Backfill for all existing public.employees
-- ----------------------------------------------------------------------------
INSERT INTO public.employee_assignments (
  company_id,
  employee_id,
  assignment_type,
  department_id,
  office_location_id,
  branch_id,
  job_position_id,
  job_grade_id,
  position_title_snapshot,
  cost_center_code,
  job_title,
  employment_status,
  base_salary,
  currency,
  effective_from,
  effective_to,
  allocation_pct,
  change_reason,
  note,
  is_active
)
SELECT
  e.company_id,
  e.id,
  'primary',
  e.department_id,
  (
    SELECT ol.id
    FROM public.office_locations ol
    WHERE ol.company_id = e.company_id
      AND ol.is_active = true
    ORDER BY ol.created_at ASC
    LIMIT 1
  ) AS office_location_id,
  e.home_branch_id,
  e.job_position_id,
  e.job_grade_id,
  CASE
    WHEN char_length(btrim(COALESCE(e.position, ''))) >= 2
      THEN left(btrim(e.position), 120)
    ELSE 'Staff'
  END AS position_title_snapshot,
  CASE
    WHEN d.code IS NOT NULL AND char_length(btrim(d.code)) >= 1
      THEN 'CC-' || left(upper(regexp_replace(btrim(d.code), '[^A-Za-z0-9-]+', '-', 'g')), 30)
    ELSE 'GEN-000'
  END AS cost_center_code,
  CASE
    WHEN char_length(btrim(COALESCE(e.position, ''))) >= 2
      THEN left(btrim(e.position), 120)
    ELSE 'Staff'
  END AS job_title,
  COALESCE(NULLIF(btrim(e.employment_type), ''), e.status, 'permanent') AS employment_status,
  COALESCE(
    (
      SELECT sc.base_salary::numeric(14,2)
      FROM public.salary_components sc
      WHERE sc.employee_id = e.id
      ORDER BY sc.effective_from DESC
      LIMIT 1
    ),
    0::numeric(14,2)
  ) AS base_salary,
  COALESCE(NULLIF(btrim(c.currency), ''), 'IDR') AS currency,
  COALESCE(e.hire_date, e.created_at::date) AS effective_from,
  NULL::date AS effective_to,
  100 AS allocation_pct,
  'Penugasan awal (backfill)' AS change_reason,
  'Penugasan awal (backfill)' AS note,
  true AS is_active
FROM public.employees e
JOIN public.companies c ON c.id = e.company_id
LEFT JOIN public.departments d ON d.id = e.department_id
WHERE NOT EXISTS (
  SELECT 1
  FROM public.employee_assignments ea
  WHERE ea.employee_id = e.id
    AND ea.assignment_type = 'primary'
);

-- ----------------------------------------------------------------------------
-- 4. RPC #1: public.admin_record_employee_assignment(...)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_record_employee_assignment(
  p_employee_id uuid,
  p_effective_from date,
  p_department_id uuid DEFAULT NULL,
  p_office_location_id uuid DEFAULT NULL,
  p_cost_center_code text DEFAULT 'GEN-000',
  p_job_title text DEFAULT NULL,
  p_employment_status text DEFAULT NULL,
  p_base_salary numeric DEFAULT NULL,
  p_currency text DEFAULT NULL,
  p_change_reason text DEFAULT NULL
)
RETURNS public.employee_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_company public.companies;
  v_latest public.employee_assignments;
  v_dept public.departments;
  v_dept_id uuid;
  v_office_id uuid;
  v_cost_center text;
  v_job_title text;
  v_emp_status text;
  v_base_salary numeric(14,2);
  v_currency text;
  v_reason text;
  v_row public.employee_assignments;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF public.is_current_user_suspended() THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED';
  END IF;

  IF p_employee_id IS NULL OR p_effective_from IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan dan tanggal efektif wajib diisi.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('employee_org:' || p_employee_id::text));

  SELECT * INTO v_emp
  FROM public.employees
  WHERE id = p_employee_id
  FOR UPDATE;

  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Karyawan tidak ditemukan.';
  END IF;

  IF NOT (
    public.can_access_company(v_emp.company_id)
    AND v_emp.company_id = public.current_active_company_id()
    AND (
      public.has_employee_permission('employee.manage', p_employee_id)
      OR public.has_employee_permission('employee.update', p_employee_id)
      OR public.has_employee_permission('organization.manage', p_employee_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak memiliki izin untuk mencatat riwayat penugasan karyawan ini.';
  END IF;

  SELECT * INTO v_company
  FROM public.companies
  WHERE id = v_emp.company_id;

  -- Lock & inspect latest active primary assignment
  SELECT * INTO v_latest
  FROM public.employee_assignments ea
  WHERE ea.employee_id = p_employee_id
    AND ea.assignment_type = 'primary'
    AND ea.is_active = true
  ORDER BY ea.effective_from DESC, ea.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_latest.id IS NOT NULL AND p_effective_from <= v_latest.effective_from THEN
    RAISE EXCEPTION 'OVERLAP_ASSIGNMENT_DATE: Tanggal efektif (%) harus lebih baru dari penugasan aktif terakhir (%).',
      p_effective_from, v_latest.effective_from;
  END IF;

  v_dept_id := COALESCE(p_department_id, v_latest.department_id, v_emp.department_id);
  IF v_dept_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen wajib dipilih.';
  END IF;

  SELECT * INTO v_dept
  FROM public.departments
  WHERE id = v_dept_id
    AND company_id = v_emp.company_id;

  IF v_dept.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak valid untuk perusahaan aktif.';
  END IF;

  v_office_id := COALESCE(p_office_location_id, v_latest.office_location_id);
  IF v_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.office_locations ol
    WHERE ol.id = v_office_id
      AND ol.company_id = v_emp.company_id
  ) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor tidak valid untuk perusahaan aktif.';
  END IF;

  v_cost_center := upper(btrim(COALESCE(NULLIF(btrim(COALESCE(p_cost_center_code, '')), ''), v_latest.cost_center_code, 'GEN-000')));
  IF char_length(v_cost_center) < 2 OR char_length(v_cost_center) > 40 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode Cost Center harus terdiri dari 2–40 karakter.';
  END IF;

  v_job_title := btrim(COALESCE(NULLIF(btrim(COALESCE(p_job_title, '')), ''), v_latest.job_title, v_emp.position, 'Staff'));
  IF char_length(v_job_title) < 2 OR char_length(v_job_title) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jabatan harus terdiri dari 2–120 karakter.';
  END IF;

  v_emp_status := lower(btrim(COALESCE(NULLIF(btrim(COALESCE(p_employment_status, '')), ''), v_latest.employment_status, v_emp.employment_type, 'permanent')));
  IF v_emp_status NOT IN ('permanent', 'contract', 'intern', 'probation', 'active', 'inactive') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Status kepegawaian tidak valid.';
  END IF;

  IF p_base_salary IS NOT NULL THEN
    IF p_base_salary < 0 OR p_base_salary > 10000000000 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Gaji pokok harus bernilai antara 0 dan 10.000.000.000.';
    END IF;
    v_base_salary := round(p_base_salary, 2)::numeric(14,2);
  ELSE
    v_base_salary := COALESCE(v_latest.base_salary, 0::numeric(14,2));
  END IF;

  v_currency := upper(btrim(COALESCE(NULLIF(btrim(COALESCE(p_currency, '')), ''), v_latest.currency, v_company.currency, 'IDR')));
  IF v_currency NOT IN ('IDR', 'SGD', 'USD') THEN
    v_currency := COALESCE(v_company.currency, 'IDR');
  END IF;

  v_reason := NULLIF(btrim(COALESCE(p_change_reason, '')), '');

  -- Atomically close previous active primary assignment
  IF v_latest.id IS NOT NULL THEN
    UPDATE public.employee_assignments
    SET
      effective_to = (p_effective_from - 1),
      updated_at = now()
    WHERE id = v_latest.id;
  END IF;

  -- Insert new active primary assignment
  INSERT INTO public.employee_assignments (
    company_id,
    employee_id,
    assignment_type,
    department_id,
    office_location_id,
    branch_id,
    job_position_id,
    job_grade_id,
    position_title_snapshot,
    cost_center_code,
    job_title,
    employment_status,
    base_salary,
    currency,
    effective_from,
    effective_to,
    allocation_pct,
    change_reason,
    note,
    is_active,
    created_by
  )
  VALUES (
    v_emp.company_id,
    p_employee_id,
    'primary',
    v_dept_id,
    v_office_id,
    v_dept.branch_id,
    v_emp.job_position_id,
    v_emp.job_grade_id,
    v_job_title,
    v_cost_center,
    v_job_title,
    v_emp_status,
    v_base_salary,
    v_currency,
    p_effective_from,
    NULL,
    100,
    v_reason,
    v_reason,
    true,
    v_uid
  )
  RETURNING * INTO v_row;

  -- Sync public.employees snapshot when effective immediately (p_effective_from <= CURRENT_DATE)
  IF p_effective_from <= CURRENT_DATE THEN
    UPDATE public.employees
    SET
      department_id = v_dept_id,
      position = v_job_title,
      employment_type = CASE
        WHEN v_emp_status IN ('permanent', 'contract', 'intern') THEN v_emp_status
        ELSE employment_type
      END,
      status = CASE
        WHEN v_emp_status IN ('active', 'inactive') THEN v_emp_status
        ELSE status
      END,
      updated_at = now()
    WHERE id = p_employee_id;
  END IF;

  -- Mark overlapping draft payroll periods as STALE
  UPDATE public.payroll_periods
  SET
    is_stale = true,
    stale_reason = 'Riwayat penugasan atau gaji karyawan diperbarui',
    stale_at = now(),
    updated_at = now()
  WHERE company_id = v_emp.company_id
    AND status = 'draft'
    AND period_end >= p_effective_from;

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'OVERLAP_ASSIGNMENT_DATE: Rentang tanggal penugasan bertumpang tindih dengan riwayat aktif karyawan.';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_employee_assignment(uuid, date, uuid, uuid, text, text, text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_employee_assignment(uuid, date, uuid, uuid, text, text, text, numeric, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. RPC #2: public.get_employee_assignment_history(p_employee_id uuid)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_employee_assignment_history(
  p_employee_id uuid
)
RETURNS TABLE (
  id uuid,
  company_id uuid,
  employee_id uuid,
  department_id uuid,
  department_code text,
  department_name text,
  office_location_id uuid,
  office_location_name text,
  cost_center_code text,
  job_title text,
  employment_status text,
  base_salary numeric(14,2),
  currency text,
  effective_from date,
  effective_to date,
  change_reason text,
  assignment_type text,
  is_active boolean,
  created_by uuid,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF public.is_current_user_suspended() THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED';
  END IF;

  IF p_employee_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID karyawan wajib diisi.';
  END IF;

  SELECT * INTO v_emp
  FROM public.employees
  WHERE public.employees.id = p_employee_id;

  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Karyawan tidak ditemukan.';
  END IF;

  IF NOT (
    public.can_access_company(v_emp.company_id)
    AND (
      (v_emp.profile_id = v_uid AND public.is_active_employee())
      OR (
        v_emp.company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('employee.view', p_employee_id)
          OR public.has_employee_permission('employee.update', p_employee_id)
          OR public.has_employee_permission('employee.manage', p_employee_id)
          OR public.has_employee_permission('organization.view', p_employee_id)
          OR public.has_employee_permission('organization.manage', p_employee_id)
        )
      )
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak memiliki izin untuk melihat riwayat penugasan karyawan ini.';
  END IF;

  RETURN QUERY
  SELECT
    ea.id,
    ea.company_id,
    ea.employee_id,
    ea.department_id,
    d.code AS department_code,
    d.name AS department_name,
    ea.office_location_id,
    ol.name AS office_location_name,
    ea.cost_center_code,
    COALESCE(ea.job_title, ea.position_title_snapshot) AS job_title,
    COALESCE(ea.employment_status, v_emp.employment_type) AS employment_status,
    ea.base_salary,
    ea.currency,
    ea.effective_from,
    ea.effective_to,
    COALESCE(ea.change_reason, ea.note) AS change_reason,
    ea.assignment_type,
    ea.is_active,
    ea.created_by,
    ea.created_at,
    ea.updated_at
  FROM public.employee_assignments ea
  LEFT JOIN public.departments d ON d.id = ea.department_id
  LEFT JOIN public.office_locations ol ON ol.id = ea.office_location_id
  WHERE ea.employee_id = p_employee_id
    AND ea.company_id = v_emp.company_id
    AND ea.assignment_type = 'primary'
    AND ea.is_active = true
  ORDER BY ea.effective_from DESC, ea.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_employee_assignment_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_employee_assignment_history(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. RPC #3: public.get_employee_assignment_as_of(p_company_id, p_as_of)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_employee_assignment_as_of(
  p_company_id uuid,
  p_as_of date DEFAULT CURRENT_DATE
)
RETURNS TABLE (
  assignment_id uuid,
  company_id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  employee_status text,
  hire_date date,
  department_id uuid,
  department_code text,
  department_name text,
  office_location_id uuid,
  office_location_name text,
  cost_center_code text,
  job_title text,
  employment_status text,
  base_salary numeric(14,2),
  currency text,
  effective_from date,
  effective_to date,
  change_reason text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := COALESCE(p_company_id, public.current_active_company_id());
  v_as_of date := COALESCE(p_as_of, CURRENT_DATE);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF public.is_current_user_suspended() THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED';
  END IF;

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan aktif tidak ditemukan.';
  END IF;

  IF NOT (
    public.can_access_company(v_company_id)
    AND v_company_id = public.current_active_company_id()
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak memiliki izin untuk membaca snapshot penugasan perusahaan ini.';
  END IF;

  RETURN QUERY
  SELECT *
  FROM (
    SELECT DISTINCT ON (e.id)
      ea.id AS assignment_id,
      ea.company_id,
      e.id AS employee_id,
      e.employee_code,
      e.full_name,
      e.status AS employee_status,
      e.hire_date,
      ea.department_id,
      d.code AS department_code,
      d.name AS department_name,
      ea.office_location_id,
      ol.name AS office_location_name,
      ea.cost_center_code,
      COALESCE(ea.job_title, ea.position_title_snapshot) AS job_title,
      COALESCE(ea.employment_status, e.employment_type) AS employment_status,
      ea.base_salary,
      ea.currency,
      ea.effective_from,
      ea.effective_to,
      COALESCE(ea.change_reason, ea.note) AS change_reason
    FROM public.employee_assignments ea
    JOIN public.employees e ON e.id = ea.employee_id
    LEFT JOIN public.departments d ON d.id = ea.department_id
    LEFT JOIN public.office_locations ol ON ol.id = ea.office_location_id
    WHERE ea.company_id = v_company_id
      AND ea.assignment_type = 'primary'
      AND ea.is_active = true
      AND ea.effective_from <= v_as_of
      AND (ea.effective_to IS NULL OR ea.effective_to >= v_as_of)
      AND (
        public.has_employee_permission('employee.view', e.id)
        OR public.has_employee_permission('employee.update', e.id)
        OR public.has_employee_permission('employee.manage', e.id)
        OR public.has_employee_permission('organization.view', e.id)
        OR public.has_operational_permission('reports.view', 'company', v_company_id)
        OR public.has_operational_permission('payroll.view', 'company', v_company_id)
      )
    ORDER BY e.id, ea.effective_from DESC, ea.created_at DESC
  ) snap
  ORDER BY snap.employee_code ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_employee_assignment_as_of(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_employee_assignment_as_of(uuid, date) TO authenticated;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
