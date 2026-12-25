-- PeopleInsight HRIS 2.0 — Migration 0012: G13B Organization Structure & Cross-Department Assignments
-- Additive migration built strictly on G1-G6 baseline objects (0001-0006).
-- Does NOT assume 0007-0011 are applied; safe and idempotent alongside 0001-0011.
-- Preserves employees.department_id, employees.position, employees.manager_id, and office_locations singleton.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================================
-- 1. MASTER ORGANIZATION TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.business_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) BETWEEN 1 AND 24),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  description text,
  head_employee_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  office_location_id uuid REFERENCES public.office_locations(id) ON DELETE RESTRICT,
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) BETWEEN 1 AND 24),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  city text,
  address text,
  timezone text NOT NULL DEFAULT 'Asia/Makassar' CHECK (char_length(trim(timezone)) BETWEEN 2 AND 60),
  is_headquarters boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.job_grades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) BETWEEN 1 AND 24),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  grade_level integer NOT NULL CHECK (grade_level BETWEEN 1 AND 99),
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.job_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) BETWEEN 1 AND 24),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  department_id uuid REFERENCES public.departments(id) ON DELETE RESTRICT,
  business_unit_id uuid REFERENCES public.business_units(id) ON DELETE RESTRICT,
  job_grade_id uuid REFERENCES public.job_grades(id) ON DELETE RESTRICT,
  employment_classification text NOT NULL DEFAULT 'staff' CHECK (
    employment_classification IN ('executive', 'managerial', 'specialist', 'staff', 'operational', 'intern')
  ),
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Extend existing departments & employees additively
ALTER TABLE public.departments
  ADD COLUMN IF NOT EXISTS parent_department_id uuid REFERENCES public.departments(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS business_unit_id uuid REFERENCES public.business_units(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS head_employee_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT;

ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS departments_no_self_parent;
ALTER TABLE public.departments
  ADD CONSTRAINT departments_no_self_parent
  CHECK (parent_department_id IS NULL OR parent_department_id <> id);

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS job_grade_id uuid REFERENCES public.job_grades(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS job_position_id uuid REFERENCES public.job_positions(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS home_branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT;

-- ============================================================================
-- 2. EMPLOYEE ASSIGNMENTS & REPORTING LINES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.employee_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  assignment_type text NOT NULL CHECK (assignment_type IN ('primary', 'secondary', 'acting')),
  business_unit_id uuid REFERENCES public.business_units(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  job_position_id uuid REFERENCES public.job_positions(id) ON DELETE RESTRICT,
  job_grade_id uuid REFERENCES public.job_grades(id) ON DELETE RESTRICT,
  position_title_snapshot text NOT NULL CHECK (char_length(trim(position_title_snapshot)) BETWEEN 2 AND 120),
  effective_from date NOT NULL,
  effective_to date,
  allocation_pct integer NOT NULL DEFAULT 100 CHECK (allocation_pct BETWEEN 1 AND 100),
  note text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT emp_assign_valid_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT emp_assign_acting_bounded CHECK (assignment_type <> 'acting' OR effective_to IS NOT NULL)
);

ALTER TABLE public.employee_assignments
  DROP CONSTRAINT IF EXISTS emp_assign_single_active_primary;
ALTER TABLE public.employee_assignments
  ADD CONSTRAINT emp_assign_single_active_primary
  EXCLUDE USING gist (
    employee_id WITH =,
    daterange(effective_from, COALESCE(effective_to, '9999-12-31'::date), '[]') WITH &&
  )
  WHERE (assignment_type = 'primary' AND is_active = true);

CREATE TABLE IF NOT EXISTS public.reporting_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  manager_employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  line_type text NOT NULL DEFAULT 'solid' CHECK (line_type IN ('solid', 'dotted')),
  department_id uuid REFERENCES public.departments(id) ON DELETE RESTRICT,
  effective_from date NOT NULL,
  effective_to date,
  note text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reporting_no_self_manager CHECK (employee_id <> manager_employee_id),
  CONSTRAINT reporting_valid_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

ALTER TABLE public.reporting_lines
  DROP CONSTRAINT IF EXISTS reporting_single_active_solid;
ALTER TABLE public.reporting_lines
  ADD CONSTRAINT reporting_single_active_solid
  EXCLUDE USING gist (
    employee_id WITH =,
    daterange(effective_from, COALESCE(effective_to, '9999-12-31'::date), '[]') WITH &&
  )
  WHERE (line_type = 'solid' AND is_active = true);

ALTER TABLE public.reporting_lines
  DROP CONSTRAINT IF EXISTS reporting_no_duplicate_edge;
ALTER TABLE public.reporting_lines
  ADD CONSTRAINT reporting_no_duplicate_edge
  EXCLUDE USING gist (
    employee_id WITH =,
    manager_employee_id WITH =,
    line_type WITH =,
    daterange(effective_from, COALESCE(effective_to, '9999-12-31'::date), '[]') WITH &&
  )
  WHERE (is_active = true);

-- Indexes & updated_at triggers
CREATE INDEX IF NOT EXISTS idx_departments_parent ON public.departments(parent_department_id);
CREATE INDEX IF NOT EXISTS idx_departments_bu ON public.departments(business_unit_id);
CREATE INDEX IF NOT EXISTS idx_job_positions_dept ON public.job_positions(department_id);
CREATE INDEX IF NOT EXISTS idx_job_positions_grade ON public.job_positions(job_grade_id);
CREATE INDEX IF NOT EXISTS idx_emp_assign_emp_type ON public.employee_assignments(employee_id, assignment_type, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_emp_assign_dept ON public.employee_assignments(department_id, is_active);
CREATE INDEX IF NOT EXISTS idx_reporting_emp ON public.reporting_lines(employee_id, line_type, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_reporting_mgr ON public.reporting_lines(manager_employee_id, line_type, is_active);

DROP TRIGGER IF EXISTS trg_business_units_updated_at ON public.business_units;
CREATE TRIGGER trg_business_units_updated_at
  BEFORE UPDATE ON public.business_units
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_branches_updated_at ON public.branches;
CREATE TRIGGER trg_branches_updated_at
  BEFORE UPDATE ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_job_grades_updated_at ON public.job_grades;
CREATE TRIGGER trg_job_grades_updated_at
  BEFORE UPDATE ON public.job_grades
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_job_positions_updated_at ON public.job_positions;
CREATE TRIGGER trg_job_positions_updated_at
  BEFORE UPDATE ON public.job_positions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_employee_assignments_updated_at ON public.employee_assignments;
CREATE TRIGGER trg_employee_assignments_updated_at
  BEFORE UPDATE ON public.employee_assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reporting_lines_updated_at ON public.reporting_lines;
CREATE TRIGGER trg_reporting_lines_updated_at
  BEFORE UPDATE ON public.reporting_lines
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. SAFE BACKWARD-COMPATIBLE BACKFILL
-- ============================================================================

INSERT INTO public.employee_assignments (
  employee_id, assignment_type, department_id, position_title_snapshot,
  effective_from, effective_to, allocation_pct, note, is_active
)
SELECT
  e.id,
  'primary',
  e.department_id,
  e.position,
  e.hire_date,
  e.end_date,
  100,
  'Backfill awal dari master karyawan',
  true
FROM public.employees e
WHERE NOT EXISTS (
  SELECT 1
  FROM public.employee_assignments ea
  WHERE ea.employee_id = e.id
    AND ea.assignment_type = 'primary'
    AND ea.is_active = true
);

INSERT INTO public.reporting_lines (
  employee_id, manager_employee_id, line_type, department_id,
  effective_from, effective_to, note, is_active
)
SELECT
  e.id,
  e.manager_id,
  'solid',
  e.department_id,
  e.hire_date,
  e.end_date,
  'Backfill awal dari hierarki manajer G6',
  true
FROM public.employees e
WHERE e.manager_id IS NOT NULL
  AND e.manager_id <> e.id
  AND NOT EXISTS (
    SELECT 1
    FROM public.reporting_lines rl
    WHERE rl.employee_id = e.id
      AND rl.line_type = 'solid'
      AND rl.is_active = true
  );

-- ============================================================================
-- 4. PRIVILEGES & RLS POLICIES
-- ============================================================================

REVOKE ALL ON TABLE
  public.business_units,
  public.branches,
  public.job_grades,
  public.job_positions,
  public.employee_assignments,
  public.reporting_lines
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.business_units,
  public.branches,
  public.job_grades,
  public.job_positions,
  public.employee_assignments,
  public.reporting_lines
TO authenticated;

ALTER TABLE public.business_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reporting_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS business_units_select_auth ON public.business_units;
CREATE POLICY business_units_select_auth ON public.business_units
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND is_active = true));

DROP POLICY IF EXISTS branches_select_auth ON public.branches;
CREATE POLICY branches_select_auth ON public.branches
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND is_active = true));

DROP POLICY IF EXISTS job_grades_select_auth ON public.job_grades;
CREATE POLICY job_grades_select_auth ON public.job_grades
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND is_active = true));

DROP POLICY IF EXISTS job_positions_select_auth ON public.job_positions;
CREATE POLICY job_positions_select_auth ON public.job_positions
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND is_active = true));

DROP POLICY IF EXISTS employee_assignments_select_own_or_admin ON public.employee_assignments;
CREATE POLICY employee_assignments_select_own_or_admin ON public.employee_assignments
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_employee() AND employee_id = public.current_employee_id())
  );

DROP POLICY IF EXISTS reporting_lines_select_own_mgr_or_admin ON public.reporting_lines;
CREATE POLICY reporting_lines_select_own_mgr_or_admin ON public.reporting_lines
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_employee()
      AND (
        employee_id = public.current_employee_id()
        OR manager_employee_id = public.current_employee_id()
      )
    )
  );

-- ============================================================================
-- 5. SECURITY DEFINER ADMINISTRATIVE RPCs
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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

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
  v_row public.job_positions;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_employee_id IS NULL OR p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan dan departemen wajib dipilih.';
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
    -- Protect finalized payroll periods from retroactive primary department changes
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
    -- Prevent duplicate identical active secondary/acting assignment overlapping in same dept/position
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

  -- Synchronize legacy employee master columns when primary assignment is effective today WITA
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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_assignment_id IS NULL OR p_effective_to IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID penugasan dan tanggal berakhir wajib diisi.';
  END IF;

  SELECT * INTO v_curr FROM public.employee_assignments WHERE id = p_assignment_id;
  IF v_curr.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan tidak ditemukan.';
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

  -- Re-synchronize legacy employee columns if ending a primary assignment changes today's active primary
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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_employee_id IS NULL OR p_manager_employee_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan dan atasan wajib dipilih.';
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

  -- Serialize with 0006 employee_hierarchy lock to prevent concurrent cycle creation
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
    -- Recursive cycle detection across active overlapping reporting lines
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

  -- Keep legacy employees.manager_id synchronized with currently effective solid line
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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT jsonb_build_object(
    'total_business_units', (SELECT count(*)::integer FROM public.business_units WHERE is_active = true),
    'total_branches', (SELECT count(*)::integer FROM public.branches WHERE is_active = true),
    'total_departments', (SELECT count(*)::integer FROM public.departments WHERE is_active = true),
    'total_positions', (SELECT count(*)::integer FROM public.job_positions WHERE is_active = true),
    'total_active_assignments', (
      SELECT count(*)::integer
      FROM public.employee_assignments ea
      WHERE ea.is_active = true
        AND v_today BETWEEN ea.effective_from AND COALESCE(ea.effective_to, '9999-12-31'::date)
    )
  ) INTO v_summary;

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
  WHERE p_include_inactive OR bu.is_active = true;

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
  WHERE p_include_inactive OR b.is_active = true;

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
  WHERE p_include_inactive OR d.is_active = true;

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
  WHERE p_include_inactive OR jp.is_active = true;

  -- Structural non-PII active assignments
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
    AND (p_include_inactive OR v_today BETWEEN ea.effective_from AND COALESCE(ea.effective_to, '9999-12-31'::date));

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
    AND (p_include_inactive OR v_today BETWEEN rl.effective_from AND COALESCE(rl.effective_to, '9999-12-31'::date));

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
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_employee_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID karyawan wajib diisi.';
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

-- Restrictive RPC grants
REVOKE ALL ON FUNCTION
  public.admin_upsert_business_unit(uuid, text, text, text, uuid, boolean),
  public.admin_upsert_branch(uuid, text, text, uuid, text, text, text, boolean, boolean),
  public.admin_upsert_department_hierarchy(uuid, text, text, uuid, uuid, uuid, uuid, boolean),
  public.admin_upsert_job_grade(uuid, text, text, integer, text, boolean),
  public.admin_upsert_job_position(uuid, text, text, uuid, uuid, uuid, text, text, boolean),
  public.admin_assign_employee(uuid, text, uuid, uuid, uuid, uuid, uuid, date, date, integer, text, boolean),
  public.admin_end_employee_assignment(uuid, date, text),
  public.admin_upsert_reporting_line(uuid, uuid, uuid, text, uuid, date, date, text, boolean, boolean),
  public.admin_get_organization_tree(boolean),
  public.admin_get_employee_assignment_history(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.admin_upsert_business_unit(uuid, text, text, text, uuid, boolean),
  public.admin_upsert_branch(uuid, text, text, uuid, text, text, text, boolean, boolean),
  public.admin_upsert_department_hierarchy(uuid, text, text, uuid, uuid, uuid, uuid, boolean),
  public.admin_upsert_job_grade(uuid, text, text, integer, text, boolean),
  public.admin_upsert_job_position(uuid, text, text, uuid, uuid, uuid, text, text, boolean),
  public.admin_assign_employee(uuid, text, uuid, uuid, uuid, uuid, uuid, date, date, integer, text, boolean),
  public.admin_end_employee_assignment(uuid, date, text),
  public.admin_upsert_reporting_line(uuid, uuid, uuid, text, uuid, date, date, text, boolean, boolean),
  public.admin_get_organization_tree(boolean),
  public.admin_get_employee_assignment_history(uuid)
TO authenticated;
