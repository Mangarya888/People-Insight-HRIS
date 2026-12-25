-- =============================================================================
-- Migration 0030: G15-B.4 Core HR & Lifecycle Hardening (M01-M04 + EXP-1..3)
-- =============================================================================
-- Scope:
--   - Same-company relational hardening on employees & employee_assignments
--     (home_branch_id, job_position_id, job_grade_id) [DEF-G15B4-02, DEF-G15B4-03]
--   - EXP-1: Effective-dated Person -> Employee -> Contract -> Assignment graph
--     with non-overlap exclusion constraint & rehire preservation [DEF-G15B4-04]
--   - EXP-2: 2-phase atomic bulk employee transfer RPCs (preview/commit) with
--     recursive CTE manager cycle detection & idempotency_key [DEF-G15B4-05]
--   - EXP-3: Explicit invitation state machine & effective-dated offboarding RPC
--     preserving attendance/payroll/approval/document history [DEF-G15B4-06]
--   - M04: Private document path/extension/ownership hardening [DEF-G15B4-07]
--
-- Backward compatibility:
--   - Strictly additive; does not alter or drop existing columns/constraints
--     from migrations 0001-0029.
--   - All new SECURITY DEFINER functions use SET search_path = ''.
--   - All new tables enable RLS and include company_id + composite FKs.
--
-- Rollback notes (manual, non-destructive order if ever needed):
--   1. DROP FUNCTION: offboard_employee_effective, manage_employee_invitation,
--      commit_bulk_employee_transfer, preview_bulk_employee_transfer,
--      detect_manager_hierarchy_cycle, get_group_workforce_headcount,
--      enforce_employee_document_integrity, sync_employee_contract_links.
--   2. DROP TRIGGER: trg_employee_documents_integrity ON public.employee_documents;
--      DROP TRIGGER: trg_employee_contracts_sync_links ON public.employee_contracts.
--   3. DROP TABLE: employee_offboardings, employee_invitations,
--      employee_transfer_batch_items, employee_transfer_batches,
--      employee_contracts; then DROP COLUMN employees.person_id; DROP TABLE persons.
--   4. Restore prior bodies of enforce_same_company_employee_links and
--      enforce_same_company_employee_assignments from migration 0024/0019.
--   5. DROP CONSTRAINT uq_employees_id_company ON public.employees.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Composite unique key on public.employees for downstream composite FKs
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_employees_id_company'
      AND connamespace = 'public'::regnamespace
  ) THEN
    ALTER TABLE public.employees
      ADD CONSTRAINT uq_employees_id_company UNIQUE (id, company_id);
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. DEF-G15B4-02 & DEF-G15B4-03: Complete cross-company link guards
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_same_company_employee_links()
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
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen harus berada pada perusahaan yang sama dengan karyawan.';
    END IF;
  END IF;

  IF NEW.manager_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.employees WHERE id = NEW.manager_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Atasan langsung harus berada pada perusahaan yang sama.';
    END IF;
  END IF;

  IF NEW.home_branch_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.branches WHERE id = NEW.home_branch_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Cabang asal harus berada pada perusahaan yang sama dengan karyawan.';
    END IF;
  END IF;

  IF NEW.job_position_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.job_positions WHERE id = NEW.job_position_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jabatan harus berada pada perusahaan yang sama dengan karyawan.';
    END IF;
  END IF;

  IF NEW.job_grade_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.job_grades WHERE id = NEW.job_grade_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Golongan jabatan harus berada pada perusahaan yang sama dengan karyawan.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employees_same_company ON public.employees;
CREATE TRIGGER trg_employees_same_company
  BEFORE INSERT OR UPDATE OF company_id, department_id, manager_id, home_branch_id, job_position_id, job_grade_id
  ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_employee_links();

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

-- -----------------------------------------------------------------------------
-- 3. EXP-1: Effective-dated Person -> Employee -> Contract graph
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  group_id uuid NOT NULL REFERENCES public.company_groups(id) ON DELETE RESTRICT,
  person_code text NOT NULL CHECK (char_length(btrim(person_code)) BETWEEN 2 AND 40),
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 120),
  profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_persons_id_company UNIQUE (id, company_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_persons_company_code
  ON public.persons (company_id, upper(person_code));
CREATE INDEX IF NOT EXISTS idx_persons_group_id ON public.persons (group_id);
CREATE INDEX IF NOT EXISTS idx_persons_company_id ON public.persons (company_id);

DROP TRIGGER IF EXISTS trg_persons_updated_at ON public.persons;
CREATE TRIGGER trg_persons_updated_at
  BEFORE UPDATE ON public.persons
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.persons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS persons_select_scoped ON public.persons;
CREATE POLICY persons_select_scoped ON public.persons
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      profile_id = auth.uid()
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.is_current_user_super_admin()
          OR public.has_operational_permission('employee.manage', 'company', company_id)
          OR public.has_operational_permission('organization.view', 'company', company_id)
        )
      )
    )
  );

-- Add nullable person_id to employees (additive, supports rehire: multiple employees per person)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'employees' AND column_name = 'person_id'
  ) THEN
    ALTER TABLE public.employees
      ADD COLUMN person_id uuid REFERENCES public.persons(id) ON DELETE RESTRICT;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_employees_person_id ON public.employees (person_id);

-- Backfill persons from existing employees (idempotent)
INSERT INTO public.persons (company_id, group_id, person_code, full_name, profile_id, is_active)
SELECT
  e.company_id,
  c.group_id,
  'PER-' || e.employee_code,
  e.full_name,
  e.profile_id,
  (e.status = 'active')
FROM public.employees e
JOIN public.companies c ON c.id = e.company_id
WHERE e.person_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.persons p
    WHERE p.company_id = e.company_id
      AND upper(p.person_code) = upper('PER-' || e.employee_code)
  )
ON CONFLICT DO NOTHING;

UPDATE public.employees e
SET person_id = p.id
FROM public.persons p
WHERE e.person_id IS NULL
  AND p.company_id = e.company_id
  AND (
    (e.profile_id IS NOT NULL AND p.profile_id = e.profile_id)
    OR upper(p.person_code) = upper('PER-' || e.employee_code)
  );

CREATE TABLE IF NOT EXISTS public.employee_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  person_id uuid NOT NULL REFERENCES public.persons(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  contract_number text NOT NULL CHECK (char_length(btrim(contract_number)) BETWEEN 2 AND 60),
  contract_type text NOT NULL CHECK (contract_type IN ('permanent', 'contract', 'intern', 'probation')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('scheduled', 'active', 'expired', 'terminated')),
  valid_from date NOT NULL,
  valid_to date,
  is_rehire boolean NOT NULL DEFAULT false,
  replaces_contract_id uuid REFERENCES public.employee_contracts(id) ON DELETE RESTRICT,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_emp_contracts_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT chk_emp_contracts_half_open_range
    CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT ex_emp_contracts_no_overlap
    EXCLUDE USING gist (
      company_id WITH =,
      employee_id WITH =,
      daterange(valid_from, COALESCE(valid_to, '9999-12-31'::date), '[)') WITH &&
    ) WHERE (status IN ('scheduled', 'active'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_emp_contracts_company_number
  ON public.employee_contracts (company_id, upper(contract_number));
CREATE INDEX IF NOT EXISTS idx_emp_contracts_person_id ON public.employee_contracts (person_id);
CREATE INDEX IF NOT EXISTS idx_emp_contracts_employee_id ON public.employee_contracts (employee_id, valid_from DESC);
CREATE INDEX IF NOT EXISTS idx_emp_contracts_company_status ON public.employee_contracts (company_id, status);

CREATE OR REPLACE FUNCTION public.sync_employee_contract_links()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp_co uuid;
  v_emp_person uuid;
BEGIN
  SELECT company_id, person_id INTO v_emp_co, v_emp_person
  FROM public.employees
  WHERE id = NEW.employee_id;

  IF v_emp_co IS NULL THEN
    RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND: Karyawan tidak ditemukan.';
  END IF;

  IF v_emp_co IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kontrak lintas perusahaan tidak diizinkan.';
  END IF;

  IF v_emp_person IS NOT NULL AND NEW.person_id IS DISTINCT FROM v_emp_person THEN
    RAISE EXCEPTION 'PERSON_MISMATCH: person_id kontrak tidak sesuai dengan person_id karyawan.';
  END IF;

  IF NEW.replaces_contract_id IS NOT NULL THEN
    PERFORM 1 FROM public.employee_contracts rc
    WHERE rc.id = NEW.replaces_contract_id
      AND rc.company_id = NEW.company_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kontrak pengganti berada di perusahaan berbeda.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employee_contracts_sync_links ON public.employee_contracts;
CREATE TRIGGER trg_employee_contracts_sync_links
  BEFORE INSERT OR UPDATE ON public.employee_contracts
  FOR EACH ROW EXECUTE FUNCTION public.sync_employee_contract_links();

DROP TRIGGER IF EXISTS trg_employee_contracts_updated_at ON public.employee_contracts;
CREATE TRIGGER trg_employee_contracts_updated_at
  BEFORE UPDATE ON public.employee_contracts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.employee_contracts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS emp_contracts_select_own_or_hr ON public.employee_contracts;
CREATE POLICY emp_contracts_select_own_or_hr ON public.employee_contracts
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('employee.manage', employee_id)
          OR public.has_employee_permission('organization.view', employee_id)
          OR public.has_employee_permission('organization.manage', employee_id)
        )
      )
    )
  );

-- Backfill one initial contract per existing employee (idempotent)
INSERT INTO public.employee_contracts (
  company_id, person_id, employee_id, contract_number, contract_type, status, valid_from, valid_to, is_rehire, note
)
SELECT
  e.company_id,
  e.person_id,
  e.id,
  'CTR-' || e.employee_code || '-01',
  CASE
    WHEN e.employment_type IN ('permanent', 'contract', 'intern', 'probation') THEN e.employment_type
    ELSE 'contract'
  END,
  CASE WHEN e.status = 'active' THEN 'active' ELSE 'terminated' END,
  e.hire_date,
  CASE WHEN e.end_date IS NOT NULL AND e.end_date > e.hire_date THEN e.end_date ELSE NULL END,
  false,
  'Initial backfill from employees (migration 0030)'
FROM public.employees e
WHERE e.person_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.employee_contracts ec WHERE ec.employee_id = e.id
  )
ON CONFLICT DO NOTHING;

-- Safe Group Dashboard headcount RPC separating Unique Active Individuals vs Total Active Contracts
CREATE OR REPLACE FUNCTION public.get_group_workforce_headcount(p_as_of_date date DEFAULT NULL)
RETURNS TABLE (
  company_id uuid,
  company_code text,
  company_name text,
  unique_active_individuals bigint,
  total_active_contracts bigint,
  active_employee_records bigint,
  rehire_contract_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_as_of date := COALESCE(p_as_of_date, (now() AT TIME ZONE 'Asia/Makassar')::date);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  RETURN QUERY
  SELECT
    c.id AS company_id,
    c.code AS company_code,
    c.display_name AS company_name,
    COUNT(DISTINCT ec.person_id) FILTER (
      WHERE ec.status = 'active'
        AND ec.valid_from <= v_as_of
        AND (ec.valid_to IS NULL OR v_as_of < ec.valid_to)
    ) AS unique_active_individuals,
    COUNT(ec.id) FILTER (
      WHERE ec.status = 'active'
        AND ec.valid_from <= v_as_of
        AND (ec.valid_to IS NULL OR v_as_of < ec.valid_to)
    ) AS total_active_contracts,
    COUNT(DISTINCT ec.employee_id) FILTER (
      WHERE ec.status = 'active'
        AND ec.valid_from <= v_as_of
        AND (ec.valid_to IS NULL OR v_as_of < ec.valid_to)
    ) AS active_employee_records,
    COUNT(ec.id) FILTER (
      WHERE ec.is_rehire = true
        AND ec.valid_from <= v_as_of
        AND (ec.valid_to IS NULL OR v_as_of < ec.valid_to)
    ) AS rehire_contract_count
  FROM public.companies c
  LEFT JOIN public.employee_contracts ec ON ec.company_id = c.id
  WHERE c.is_active = true
    AND public.can_access_company(c.id)
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('employee.manage', 'company', c.id)
      OR public.has_operational_permission('organization.view', 'company', c.id)
    )
  GROUP BY c.id, c.code, c.display_name
  ORDER BY c.code;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. EXP-2: Atomic Bulk Transfer (2-phase preview/commit) & Anti-Cycle CTE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_transfer_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (char_length(btrim(idempotency_key)) BETWEEN 4 AND 120),
  status text NOT NULL DEFAULT 'committed' CHECK (status IN ('preview', 'committed', 'failed')),
  effective_date date NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  preview_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  committed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_transfer_batches_id_company UNIQUE (id, company_id),
  CONSTRAINT uq_transfer_batches_company_idem UNIQUE (company_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_transfer_batches_company ON public.employee_transfer_batches (company_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_transfer_batches_updated_at ON public.employee_transfer_batches;
CREATE TRIGGER trg_transfer_batches_updated_at
  BEFORE UPDATE ON public.employee_transfer_batches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.employee_transfer_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS transfer_batches_select_hr ON public.employee_transfer_batches;
CREATE POLICY transfer_batches_select_hr ON public.employee_transfer_batches
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('employee.manage', 'company', company_id)
    )
  );

CREATE TABLE IF NOT EXISTS public.employee_transfer_batch_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  target_department_id uuid REFERENCES public.departments(id) ON DELETE RESTRICT,
  target_branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  target_job_position_id uuid REFERENCES public.job_positions(id) ON DELETE RESTRICT,
  target_job_grade_id uuid REFERENCES public.job_grades(id) ON DELETE RESTRICT,
  target_manager_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  validation_status text NOT NULL CHECK (validation_status IN ('valid', 'error', 'skipped')),
  error_code text,
  error_message text,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_transfer_items_batch_company
    FOREIGN KEY (batch_id, company_id) REFERENCES public.employee_transfer_batches(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_transfer_items_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_transfer_items_batch ON public.employee_transfer_batch_items (batch_id);
CREATE INDEX IF NOT EXISTS idx_transfer_items_emp ON public.employee_transfer_batch_items (employee_id);

ALTER TABLE public.employee_transfer_batch_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS transfer_batch_items_select_hr ON public.employee_transfer_batch_items;
CREATE POLICY transfer_batch_items_select_hr ON public.employee_transfer_batch_items
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('employee.manage', 'company', company_id)
    )
  );

CREATE OR REPLACE FUNCTION public.detect_manager_hierarchy_cycle(
  p_company_id uuid,
  p_overrides jsonb
)
RETURNS TABLE (cycle_employee_id uuid, cycle_path uuid[])
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH RECURSIVE overrides AS (
    SELECT
      (elem->>'employee_id')::uuid AS emp_id,
      NULLIF(elem->>'target_manager_id', '')::uuid AS mgr_id,
      (elem ? 'target_manager_id') AS has_mgr_override
    FROM jsonb_array_elements(COALESCE(p_overrides, '[]'::jsonb)) elem
    WHERE elem ? 'employee_id' AND NULLIF(elem->>'employee_id', '') IS NOT NULL
  ),
  effective_edges AS (
    SELECT
      e.id AS emp_id,
      CASE
        WHEN o.has_mgr_override THEN o.mgr_id
        ELSE e.manager_id
      END AS mgr_id
    FROM public.employees e
    LEFT JOIN overrides o ON o.emp_id = e.id
    WHERE e.company_id = p_company_id
  ),
  walk AS (
    SELECT
      ee.emp_id AS start_emp_id,
      ee.mgr_id AS current_mgr_id,
      ARRAY[ee.emp_id] AS path,
      (ee.mgr_id = ee.emp_id) AS is_cycle
    FROM effective_edges ee
    WHERE ee.mgr_id IS NOT NULL
      AND ee.emp_id IN (SELECT emp_id FROM overrides WHERE has_mgr_override)
    UNION ALL
    SELECT
      w.start_emp_id,
      ee.mgr_id AS current_mgr_id,
      w.path || w.current_mgr_id,
      (ee.mgr_id = ANY(w.path || w.current_mgr_id)) AS is_cycle
    FROM walk w
    JOIN effective_edges ee ON ee.emp_id = w.current_mgr_id
    WHERE NOT w.is_cycle
      AND ee.mgr_id IS NOT NULL
      AND array_length(w.path, 1) < 50
  )
  SELECT DISTINCT w.start_emp_id, w.path || w.current_mgr_id
  FROM walk w
  WHERE w.is_cycle;
$$;

CREATE OR REPLACE FUNCTION public.preview_bulk_employee_transfer(
  p_company_id uuid,
  p_effective_date date,
  p_items jsonb,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item jsonb;
  v_emp_id uuid;
  v_dept_id uuid;
  v_branch_id uuid;
  v_pos_id uuid;
  v_grade_id uuid;
  v_mgr_id uuid;
  v_co uuid;
  v_status text;
  v_err_code text;
  v_err_msg text;
  v_results jsonb := '[]'::jsonb;
  v_valid_count integer := 0;
  v_error_count integer := 0;
  v_cycle_ids uuid[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('employee.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mutasi karyawan pada perusahaan ini.';
  END IF;

  IF p_effective_date IS NULL THEN
    RAISE EXCEPTION 'INVALID_EFFECTIVE_DATE: Tanggal efektif wajib diisi.';
  END IF;

  IF jsonb_typeof(COALESCE(p_items, '[]'::jsonb)) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_ITEMS: Daftar karyawan untuk mutasi tidak boleh kosong.';
  END IF;

  SELECT COALESCE(array_agg(cycle_employee_id), ARRAY[]::uuid[])
  INTO v_cycle_ids
  FROM public.detect_manager_hierarchy_cycle(p_company_id, p_items);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_err_code := NULL;
    v_err_msg := NULL;
    v_emp_id := NULLIF(v_item->>'employee_id', '')::uuid;
    v_dept_id := NULLIF(v_item->>'target_department_id', '')::uuid;
    v_branch_id := NULLIF(v_item->>'target_branch_id', '')::uuid;
    v_pos_id := NULLIF(v_item->>'target_job_position_id', '')::uuid;
    v_grade_id := NULLIF(v_item->>'target_job_grade_id', '')::uuid;
    v_mgr_id := NULLIF(v_item->>'target_manager_id', '')::uuid;

    SELECT company_id, status INTO v_co, v_status
    FROM public.employees WHERE id = v_emp_id;

    IF v_co IS NULL THEN
      v_err_code := 'EMPLOYEE_NOT_FOUND';
      v_err_msg := 'Karyawan tidak ditemukan.';
    ELSIF v_co IS DISTINCT FROM p_company_id THEN
      v_err_code := 'CROSS_COMPANY_FORBIDDEN';
      v_err_msg := 'Karyawan berada di perusahaan berbeda.';
    ELSIF v_status <> 'active' THEN
      v_err_code := 'EMPLOYEE_INACTIVE';
      v_err_msg := 'Karyawan sudah tidak aktif.';
    END IF;

    IF v_err_code IS NULL AND v_dept_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.departments WHERE id = v_dept_id AND is_active = true;
      IF v_co IS DISTINCT FROM p_company_id THEN
        v_err_code := 'CROSS_COMPANY_DEPT';
        v_err_msg := 'Departemen tujuan tidak valid atau lintas perusahaan.';
      END IF;
    END IF;

    IF v_err_code IS NULL AND v_branch_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.branches WHERE id = v_branch_id AND is_active = true;
      IF v_co IS DISTINCT FROM p_company_id THEN
        v_err_code := 'CROSS_COMPANY_BRANCH';
        v_err_msg := 'Cabang tujuan tidak valid atau lintas perusahaan.';
      END IF;
    END IF;

    IF v_err_code IS NULL AND v_pos_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.job_positions WHERE id = v_pos_id AND is_active = true;
      IF v_co IS DISTINCT FROM p_company_id THEN
        v_err_code := 'CROSS_COMPANY_POSITION';
        v_err_msg := 'Jabatan tujuan tidak valid atau lintas perusahaan.';
      END IF;
    END IF;

    IF v_err_code IS NULL AND v_grade_id IS NOT NULL THEN
      SELECT company_id INTO v_co FROM public.job_grades WHERE id = v_grade_id AND is_active = true;
      IF v_co IS DISTINCT FROM p_company_id THEN
        v_err_code := 'CROSS_COMPANY_GRADE';
        v_err_msg := 'Golongan tujuan tidak valid atau lintas perusahaan.';
      END IF;
    END IF;

    IF v_err_code IS NULL AND v_mgr_id IS NOT NULL THEN
      IF v_mgr_id = v_emp_id THEN
        v_err_code := 'MANAGER_SELF_CYCLE';
        v_err_msg := 'Karyawan tidak dapat menjadi atasan bagi dirinya sendiri.';
      ELSE
        SELECT company_id INTO v_co FROM public.employees WHERE id = v_mgr_id AND status = 'active';
        IF v_co IS DISTINCT FROM p_company_id THEN
          v_err_code := 'CROSS_COMPANY_MANAGER';
          v_err_msg := 'Atasan tujuan tidak aktif atau lintas perusahaan.';
        END IF;
      END IF;
    END IF;

    IF v_err_code IS NULL AND v_emp_id = ANY(v_cycle_ids) THEN
      v_err_code := 'MANAGER_HIERARCHY_CYCLE';
      v_err_msg := 'Perubahan atasan menimbulkan siklus hierarki melingkar.';
    END IF;

    IF v_err_code IS NULL THEN
      v_valid_count := v_valid_count + 1;
    ELSE
      v_error_count := v_error_count + 1;
    END IF;

    v_results := v_results || jsonb_build_object(
      'employee_id', v_emp_id,
      'validation_status', CASE WHEN v_err_code IS NULL THEN 'valid' ELSE 'error' END,
      'error_code', v_err_code,
      'error_message', v_err_msg
    );
  END LOOP;

  RETURN jsonb_build_object(
    'company_id', p_company_id,
    'effective_date', p_effective_date,
    'note', p_note,
    'valid_count', v_valid_count,
    'error_count', v_error_count,
    'has_errors', (v_error_count > 0),
    'items', v_results
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_bulk_employee_transfer(
  p_company_id uuid,
  p_idempotency_key text,
  p_effective_date date,
  p_items jsonb,
  p_selected_employee_ids uuid[] DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.employee_transfer_batches%ROWTYPE;
  v_filtered_items jsonb;
  v_preview jsonb;
  v_batch_id uuid;
  v_item jsonb;
  v_emp_id uuid;
  v_applied integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('employee.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mutasi karyawan pada perusahaan ini.';
  END IF;

  IF char_length(btrim(COALESCE(p_idempotency_key, ''))) < 4 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: idempotency_key minimal 4 karakter.';
  END IF;

  -- Idempotent replay check
  SELECT * INTO v_existing
  FROM public.employee_transfer_batches
  WHERE company_id = p_company_id
    AND idempotency_key = btrim(p_idempotency_key);

  IF FOUND THEN
    RETURN jsonb_build_object(
      'replayed', true,
      'batch_id', v_existing.id,
      'status', v_existing.status,
      'effective_date', v_existing.effective_date,
      'summary', v_existing.preview_summary
    );
  END IF;

  IF p_selected_employee_ids IS NULL THEN
    v_filtered_items := p_items;
  ELSE
    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
    INTO v_filtered_items
    FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) elem
    WHERE NULLIF(elem->>'employee_id', '')::uuid = ANY(p_selected_employee_ids);
  END IF;

  v_preview := public.preview_bulk_employee_transfer(p_company_id, p_effective_date, v_filtered_items, p_note);

  IF COALESCE((v_preview->>'has_errors')::boolean, false) THEN
    RAISE EXCEPTION 'TRANSFER_VALIDATION_FAILED: %', v_preview::text;
  END IF;

  INSERT INTO public.employee_transfer_batches (
    company_id, idempotency_key, status, effective_date, requested_by, note, preview_summary, committed_at
  ) VALUES (
    p_company_id, btrim(p_idempotency_key), 'committed', p_effective_date, auth.uid(), p_note, v_preview, now()
  )
  RETURNING id INTO v_batch_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_filtered_items)
  LOOP
    v_emp_id := (v_item->>'employee_id')::uuid;

    UPDATE public.employees
    SET
      department_id = COALESCE(NULLIF(v_item->>'target_department_id', '')::uuid, department_id),
      home_branch_id = CASE WHEN v_item ? 'target_branch_id' THEN NULLIF(v_item->>'target_branch_id', '')::uuid ELSE home_branch_id END,
      job_position_id = CASE WHEN v_item ? 'target_job_position_id' THEN NULLIF(v_item->>'target_job_position_id', '')::uuid ELSE job_position_id END,
      job_grade_id = CASE WHEN v_item ? 'target_job_grade_id' THEN NULLIF(v_item->>'target_job_grade_id', '')::uuid ELSE job_grade_id END,
      manager_id = CASE WHEN v_item ? 'target_manager_id' THEN NULLIF(v_item->>'target_manager_id', '')::uuid ELSE manager_id END
    WHERE id = v_emp_id
      AND company_id = p_company_id;

    INSERT INTO public.employee_transfer_batch_items (
      company_id, batch_id, employee_id,
      target_department_id, target_branch_id, target_job_position_id, target_job_grade_id, target_manager_id,
      validation_status, applied_at
    ) VALUES (
      p_company_id, v_batch_id, v_emp_id,
      NULLIF(v_item->>'target_department_id', '')::uuid,
      NULLIF(v_item->>'target_branch_id', '')::uuid,
      NULLIF(v_item->>'target_job_position_id', '')::uuid,
      NULLIF(v_item->>'target_job_grade_id', '')::uuid,
      NULLIF(v_item->>'target_manager_id', '')::uuid,
      'valid', now()
    );

    v_applied := v_applied + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'replayed', false,
    'batch_id', v_batch_id,
    'status', 'committed',
    'effective_date', p_effective_date,
    'applied_count', v_applied,
    'summary', v_preview
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. EXP-3: Invitation State Machine & Effective-Dated Offboarding RPC
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  email text NOT NULL CHECK (position('@' IN btrim(email)) > 1 AND char_length(btrim(email)) <= 254),
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'sent', 'failed', 'expired', 'linked', 'superseded')),
  token_hash text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  expires_at timestamptz NOT NULL,
  sent_at timestamptz,
  failed_reason text,
  linked_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  linked_at timestamptz,
  superseded_by_id uuid REFERENCES public.employee_invitations(id) ON DELETE RESTRICT,
  invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_invitations_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invitations_one_active_per_emp
  ON public.employee_invitations (company_id, employee_id)
  WHERE status IN ('created', 'sent');

CREATE UNIQUE INDEX IF NOT EXISTS uq_invitations_linked_profile
  ON public.employee_invitations (linked_profile_id)
  WHERE linked_profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invitations_company_status ON public.employee_invitations (company_id, status);

DROP TRIGGER IF EXISTS trg_employee_invitations_updated_at ON public.employee_invitations;
CREATE TRIGGER trg_employee_invitations_updated_at
  BEFORE UPDATE ON public.employee_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.employee_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS invitations_select_hr ON public.employee_invitations;
CREATE POLICY invitations_select_hr ON public.employee_invitations
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('employee.manage', 'company', company_id)
    )
  );

CREATE OR REPLACE FUNCTION public.manage_employee_invitation(
  p_action text,
  p_company_id uuid,
  p_employee_id uuid,
  p_email text DEFAULT NULL,
  p_invitation_id uuid DEFAULT NULL,
  p_profile_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_expires_in_hours integer DEFAULT 72
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_inv public.employee_invitations%ROWTYPE;
  v_new_id uuid;
  v_new_token text;
  v_next_version integer := 1;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('employee.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mengelola undangan pada perusahaan ini.';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND company_id = p_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Karyawan tidak ditemukan pada perusahaan ini.';
  END IF;

  v_new_token := encode(extensions.gen_random_bytes(32), 'hex');

  IF p_action = 'create' THEN
    IF v_emp.profile_id IS NOT NULL THEN
      RAISE EXCEPTION 'DUPLICATE_PROFILE_LINK: Karyawan sudah terhubung ke profil akun.';
    END IF;
    SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_version
    FROM public.employee_invitations WHERE company_id = p_company_id AND employee_id = p_employee_id;

    INSERT INTO public.employee_invitations (
      company_id, employee_id, email, status, token_hash, version, expires_at, invited_by
    ) VALUES (
      p_company_id, p_employee_id, lower(btrim(p_email)), 'created',
      encode(extensions.digest(v_new_token, 'sha256'), 'hex'),
      v_next_version, now() + make_interval(hours => GREATEST(1, LEAST(p_expires_in_hours, 720))),
      auth.uid()
    )
    RETURNING * INTO v_inv;

    RETURN jsonb_build_object('invitation_id', v_inv.id, 'status', v_inv.status, 'version', v_inv.version, 'expires_at', v_inv.expires_at);

  ELSIF p_action = 'send' THEN
    SELECT * INTO v_inv FROM public.employee_invitations
    WHERE id = p_invitation_id AND company_id = p_company_id AND employee_id = p_employee_id FOR UPDATE;
    IF NOT FOUND OR v_inv.status <> 'created' THEN
      RAISE EXCEPTION 'INVALID_INVITATION_TRANSITION: Hanya undangan berstatus created yang dapat dikirim.';
    END IF;
    UPDATE public.employee_invitations SET status = 'sent', sent_at = now() WHERE id = v_inv.id RETURNING * INTO v_inv;
    RETURN jsonb_build_object('invitation_id', v_inv.id, 'status', v_inv.status, 'sent_at', v_inv.sent_at);

  ELSIF p_action = 'resend' THEN
    IF v_emp.profile_id IS NOT NULL THEN
      RAISE EXCEPTION 'DUPLICATE_PROFILE_LINK: Karyawan sudah terhubung ke profil akun.';
    END IF;
    SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_version
    FROM public.employee_invitations WHERE company_id = p_company_id AND employee_id = p_employee_id;

    -- Atomically supersede previous active invitation
    UPDATE public.employee_invitations
    SET status = 'superseded'
    WHERE company_id = p_company_id AND employee_id = p_employee_id AND status IN ('created', 'sent')
    RETURNING id INTO v_inv.id;

    INSERT INTO public.employee_invitations (
      company_id, employee_id, email, status, token_hash, version, expires_at, sent_at, invited_by
    ) VALUES (
      p_company_id, p_employee_id,
      COALESCE(lower(btrim(p_email)), (SELECT email FROM public.employee_invitations WHERE id = v_inv.id)),
      'sent',
      encode(extensions.digest(v_new_token, 'sha256'), 'hex'),
      v_next_version, now() + make_interval(hours => GREATEST(1, LEAST(p_expires_in_hours, 720))), now(),
      auth.uid()
    )
    RETURNING id INTO v_new_id;

    UPDATE public.employee_invitations
    SET superseded_by_id = v_new_id
    WHERE id = v_inv.id;

    RETURN jsonb_build_object('invitation_id', v_new_id, 'superseded_invitation_id', v_inv.id, 'status', 'sent', 'version', v_next_version);

  ELSIF p_action = 'fail' THEN
    SELECT * INTO v_inv FROM public.employee_invitations
    WHERE id = p_invitation_id AND company_id = p_company_id AND employee_id = p_employee_id FOR UPDATE;
    IF NOT FOUND OR v_inv.status NOT IN ('created', 'sent') THEN
      RAISE EXCEPTION 'INVALID_INVITATION_TRANSITION: Tidak dapat menandai gagal pada status saat ini.';
    END IF;
    UPDATE public.employee_invitations SET status = 'failed', failed_reason = p_reason WHERE id = v_inv.id RETURNING * INTO v_inv;
    RETURN jsonb_build_object('invitation_id', v_inv.id, 'status', v_inv.status);

  ELSIF p_action = 'expire' THEN
    SELECT * INTO v_inv FROM public.employee_invitations
    WHERE id = p_invitation_id AND company_id = p_company_id AND employee_id = p_employee_id FOR UPDATE;
    IF NOT FOUND OR v_inv.status NOT IN ('created', 'sent') THEN
      RAISE EXCEPTION 'INVALID_INVITATION_TRANSITION: Tidak dapat kedaluwarsakan pada status saat ini.';
    END IF;
    UPDATE public.employee_invitations SET status = 'expired' WHERE id = v_inv.id RETURNING * INTO v_inv;
    RETURN jsonb_build_object('invitation_id', v_inv.id, 'status', v_inv.status);

  ELSIF p_action = 'link' THEN
    SELECT * INTO v_inv FROM public.employee_invitations
    WHERE id = p_invitation_id AND company_id = p_company_id AND employee_id = p_employee_id FOR UPDATE;
    IF NOT FOUND OR v_inv.status <> 'sent' THEN
      RAISE EXCEPTION 'INVALID_INVITATION_TRANSITION: Hanya undangan berstatus sent yang dapat ditautkan.';
    END IF;
    IF v_inv.expires_at < now() THEN
      UPDATE public.employee_invitations SET status = 'expired' WHERE id = v_inv.id;
      RAISE EXCEPTION 'INVITATION_EXPIRED: Token undangan telah kedaluwarsa.';
    END IF;
    IF p_profile_id IS NULL THEN
      RAISE EXCEPTION 'PROFILE_REQUIRED: profile_id wajib diisi.';
    END IF;
    IF v_emp.profile_id IS NOT NULL THEN
      RAISE EXCEPTION 'DUPLICATE_PROFILE_LINK: Karyawan sudah memiliki profil tertaut.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.employees WHERE profile_id = p_profile_id AND id <> p_employee_id) THEN
      RAISE EXCEPTION 'DUPLICATE_PROFILE_LINK: Profil sudah tertaut ke karyawan lain.';
    END IF;

    UPDATE public.employees SET profile_id = p_profile_id WHERE id = p_employee_id AND company_id = p_company_id;
    UPDATE public.employee_invitations
    SET status = 'linked', linked_profile_id = p_profile_id, linked_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;

    RETURN jsonb_build_object('invitation_id', v_inv.id, 'status', v_inv.status, 'linked_profile_id', v_inv.linked_profile_id);

  ELSE
    RAISE EXCEPTION 'INVALID_ACTION: Aksi undangan tidak dikenal: %', p_action;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.employee_offboardings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  effective_date date NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  status text NOT NULL DEFAULT 'executed' CHECK (status IN ('executed')),
  revoked_memberships_count integer NOT NULL DEFAULT 0,
  revoked_roles_count integer NOT NULL DEFAULT 0,
  closed_contracts_count integer NOT NULL DEFAULT 0,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  executed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_offboardings_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_offboardings_company_emp ON public.employee_offboardings (company_id, employee_id, effective_date DESC);

ALTER TABLE public.employee_offboardings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS offboardings_select_hr ON public.employee_offboardings;
CREATE POLICY offboardings_select_hr ON public.employee_offboardings
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('employee.manage', 'company', company_id)
    )
  );

CREATE OR REPLACE FUNCTION public.offboard_employee_effective(
  p_company_id uuid,
  p_employee_id uuid,
  p_effective_date date,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_revoked_memberships integer := 0;
  v_revoked_roles integer := 0;
  v_closed_contracts integer := 0;
  v_offboarding_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('employee.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin offboarding pada perusahaan ini.';
  END IF;

  IF p_effective_date IS NULL THEN
    RAISE EXCEPTION 'INVALID_EFFECTIVE_DATE: Tanggal efektif offboarding wajib diisi.';
  END IF;

  IF char_length(btrim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'INVALID_REASON: Alasan offboarding minimal 3 karakter.';
  END IF;

  SELECT * INTO v_emp
  FROM public.employees
  WHERE id = p_employee_id AND company_id = p_company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Karyawan tidak ditemukan pada perusahaan ini.';
  END IF;

  IF v_emp.status = 'inactive' THEN
    RAISE EXCEPTION 'ALREADY_OFFBOARDED: Karyawan sudah berstatus tidak aktif.';
  END IF;

  -- Mark employee inactive (preserves attendance, payroll, approval, and document rows)
  UPDATE public.employees
  SET status = 'inactive',
      end_date = p_effective_date
  WHERE id = p_employee_id AND company_id = p_company_id;

  -- Close active/scheduled contracts preserving history
  UPDATE public.employee_contracts
  SET status = 'terminated',
      valid_to = GREATEST(p_effective_date, valid_from + 1)
  WHERE employee_id = p_employee_id
    AND company_id = p_company_id
    AND status IN ('scheduled', 'active');
  GET DIAGNOSTICS v_closed_contracts = ROW_COUNT;

  -- Close active assignments & reporting lines without deleting
  UPDATE public.employee_assignments
  SET is_active = false,
      effective_to = LEAST(COALESCE(effective_to, p_effective_date), GREATEST(p_effective_date, effective_from))
  WHERE employee_id = p_employee_id
    AND company_id = p_company_id
    AND is_active = true;

  UPDATE public.reporting_lines
  SET is_active = false,
      effective_to = LEAST(COALESCE(effective_to, p_effective_date), GREATEST(p_effective_date, effective_from))
  WHERE (employee_id = p_employee_id OR manager_employee_id = p_employee_id)
    AND company_id = p_company_id
    AND is_active = true;

  -- Revoke operational access in this company only
  IF v_emp.profile_id IS NOT NULL THEN
    UPDATE public.user_company_memberships
    SET is_active = false,
        revoked_at = now(),
        revoke_reason = btrim(p_reason)
    WHERE profile_id = v_emp.profile_id
      AND company_id = p_company_id
      AND is_active = true;
    GET DIAGNOSTICS v_revoked_memberships = ROW_COUNT;

    UPDATE public.user_role_assignments
    SET is_active = false,
        effective_to = GREATEST(p_effective_date, effective_from)
    WHERE profile_id = v_emp.profile_id
      AND company_id = p_company_id
      AND is_active = true;
    GET DIAGNOSTICS v_revoked_roles = ROW_COUNT;
  END IF;

  -- Expire any pending invitations
  UPDATE public.employee_invitations
  SET status = 'expired'
  WHERE employee_id = p_employee_id
    AND company_id = p_company_id
    AND status IN ('created', 'sent');

  INSERT INTO public.employee_offboardings (
    company_id, employee_id, effective_date, reason,
    revoked_memberships_count, revoked_roles_count, closed_contracts_count, requested_by
  ) VALUES (
    p_company_id, p_employee_id, p_effective_date, btrim(p_reason),
    v_revoked_memberships, v_revoked_roles, v_closed_contracts, auth.uid()
  )
  RETURNING id INTO v_offboarding_id;

  RETURN jsonb_build_object(
    'offboarding_id', v_offboarding_id,
    'employee_id', p_employee_id,
    'status', 'inactive',
    'effective_date', p_effective_date,
    'revoked_memberships_count', v_revoked_memberships,
    'revoked_roles_count', v_revoked_roles,
    'closed_contracts_count', v_closed_contracts
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. M04: Hardening employee_documents path/extension/ownership
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_employee_document_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp_co uuid;
  v_emp_profile uuid;
  v_ext text;
  v_folder text;
BEGIN
  IF NEW.storage_path IS NULL
     OR NEW.storage_path LIKE '%..%'
     OR NEW.storage_path LIKE '/%'
     OR NEW.storage_path LIKE '%\%' THEN
    RAISE EXCEPTION 'INVALID_DOCUMENT_PATH: Path dokumen tidak aman atau mengandung traversal.';
  END IF;

  SELECT company_id, profile_id INTO v_emp_co, v_emp_profile
  FROM public.employees
  WHERE id = NEW.employee_id;

  IF v_emp_co IS NULL THEN
    RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND: Pemilik dokumen tidak ditemukan.';
  END IF;

  IF v_emp_co IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Dokumen lintas perusahaan tidak diizinkan.';
  END IF;

  IF v_emp_profile IS NOT NULL THEN
    v_folder := split_part(NEW.storage_path, '/', 1);
    IF v_folder IS DISTINCT FROM v_emp_profile::text THEN
      RAISE EXCEPTION 'DOCUMENT_OWNER_MISMATCH: Prefix path dokumen harus sesuai dengan profile_id pemilik.';
    END IF;
  END IF;

  v_ext := lower(substring(NEW.storage_path FROM '\.([^./]+)$'));
  IF (NEW.mime_type = 'image/jpeg' AND v_ext NOT IN ('jpg', 'jpeg'))
     OR (NEW.mime_type = 'image/png' AND v_ext <> 'png')
     OR (NEW.mime_type = 'application/pdf' AND v_ext <> 'pdf')
     OR v_ext IS NULL THEN
    RAISE EXCEPTION 'MIME_EXTENSION_MISMATCH: Ekstensi file (%) tidak sesuai dengan MIME type (%).', v_ext, NEW.mime_type;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employee_documents_integrity ON public.employee_documents;
CREATE TRIGGER trg_employee_documents_integrity
  BEFORE INSERT OR UPDATE ON public.employee_documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_employee_document_integrity();

-- -----------------------------------------------------------------------------
-- 7. Explicit execute grants (least privilege)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.get_group_workforce_headcount(date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.detect_manager_hierarchy_cycle(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.preview_bulk_employee_transfer(uuid, date, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.commit_bulk_employee_transfer(uuid, text, date, jsonb, uuid[], text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.manage_employee_invitation(text, uuid, uuid, text, uuid, uuid, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.offboard_employee_effective(uuid, uuid, date, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_group_workforce_headcount(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.preview_bulk_employee_transfer(uuid, date, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.commit_bulk_employee_transfer(uuid, text, date, jsonb, uuid[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manage_employee_invitation(text, uuid, uuid, text, uuid, uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.offboard_employee_effective(uuid, uuid, date, text) TO authenticated;
