-- =============================================================================
-- Migration 0037: v2.3 Enterprise UX Workflows & Custom Payroll Engine
-- =============================================================================
-- Scope (100% Additive & Backward-Compatible with v2.2.1-stable / 0001-0036):
--   1. Custom Payroll Components (Anti-Overwrite & Idempotent Gross-Up):
--      - New tables:
--          * public.payroll_component_definitions
--          * public.employee_custom_payroll_components
--          * public.payroll_record_line_items (immutable on finalized periods)
--      - Additive tracking columns on public.payroll_records (NOT NULL DEFAULT 0):
--          * custom_earning_total, custom_deduction_total,
--            statutory_deduction_total, tax_allowance_total,
--            manual_bonus, manual_deduction
--        Preserves existing CHECK constraints:
--          * gross = base_salary + fixed_allowance + meal_total + overtime + bonus
--          * net = gross - deduction AND net >= 0
--        and leaves all 60 finalized historical periods (2025-01..2026-08) untouched.
--      - Updated payroll engine RPCs:
--          * generate_payroll(date)
--          * update_payroll_draft(uuid, bigint, bigint, bigint)
--          * compute_payroll_period_statutory(uuid)
--          * finalize_payroll(uuid)
--      - New custom payroll CRUD & bulk-assignment RPCs:
--          * admin_upsert_payroll_component_definition(...)
--          * admin_toggle_payroll_component_definition(uuid, boolean)
--          * admin_bulk_assign_custom_payroll_component(...)
--          * admin_delete_employee_custom_payroll_component(uuid)
--          * get_payroll_record_line_items(uuid)
--   2. Batch Shift Assignment, Schedule Copy & 2 Latent Bug Fixes:
--      - Fix Latent Bug 1: internal_upsert_employee_schedule uses company
--        timezone via compute_shift_window_tz (instead of hardcoded WITA).
--      - Fix Latent Bug 2: admin_generate_schedules_from_template scopes
--        strictly to current_active_company_id() and skips per-day conflicts
--        instead of aborting the whole transaction.
--      - New batch RPCs:
--          * admin_bulk_assign_schedules(...)
--          * admin_copy_schedules(...)
--   3. Realtime Publication:
--      - Idempotently adds public.overtime_requests to supabase_realtime.
--
-- Rollback notes (manual, non-destructive order if ever needed):
--   1. ALTER PUBLICATION supabase_realtime DROP TABLE public.overtime_requests;
--   2. DROP FUNCTION: admin_copy_schedules, admin_bulk_assign_schedules,
--      get_payroll_record_line_items,
--      admin_delete_employee_custom_payroll_component,
--      admin_bulk_assign_custom_payroll_component,
--      admin_toggle_payroll_component_definition,
--      admin_upsert_payroll_component_definition,
--      internal_sync_payroll_record_custom_components.
--   3. Restore prior bodies of generate_payroll, update_payroll_draft,
--      compute_payroll_period_statutory, finalize_payroll,
--      prevent_finalized_payroll_record_mutation,
--      internal_upsert_employee_schedule,
--      admin_generate_schedules_from_template from 0027/0032/0023/0014.
--   4. DROP TABLE: payroll_record_line_items,
--      employee_custom_payroll_components, payroll_component_definitions.
--   5. ALTER TABLE public.payroll_records DROP COLUMN custom_earning_total,
--      custom_deduction_total, statutory_deduction_total, tax_allowance_total,
--      manual_bonus, manual_deduction.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. CUSTOM PAYROLL COMPONENT TABLES, TRIGGERS & RLS
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.payroll_component_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (btrim(code) ~ '^[A-Z0-9_-]{2,40}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  category text NOT NULL CHECK (category IN ('earning', 'deduction')),
  calc_mode text NOT NULL CHECK (calc_mode IN ('fixed', 'per_attendance', 'one_time')),
  is_taxable boolean NOT NULL DEFAULT true,
  is_bpjs_basis boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_payroll_comp_def_company_code UNIQUE (company_id, code),
  CONSTRAINT uq_payroll_comp_def_id_company UNIQUE (id, company_id)
);

CREATE INDEX IF NOT EXISTS idx_payroll_comp_def_company_active
  ON public.payroll_component_definitions (company_id, is_active, category, code);

DROP TRIGGER IF EXISTS trg_payroll_comp_def_updated_at ON public.payroll_component_definitions;
CREATE TRIGGER trg_payroll_comp_def_updated_at
  BEFORE UPDATE ON public.payroll_component_definitions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.employee_custom_payroll_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  component_definition_id uuid NOT NULL,
  amount bigint NOT NULL CHECK (amount >= 0 AND amount <= 1000000000),
  effective_from date,
  effective_to date,
  target_period_start date,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_emp_custom_payroll_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_emp_custom_payroll_def_company
    FOREIGN KEY (component_definition_id, company_id) REFERENCES public.payroll_component_definitions(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT chk_emp_custom_payroll_dates CHECK (
    (
      target_period_start IS NOT NULL
      AND EXTRACT(DAY FROM target_period_start) = 1
      AND effective_from IS NULL
      AND effective_to IS NULL
    )
    OR (
      target_period_start IS NULL
      AND effective_from IS NOT NULL
      AND (effective_to IS NULL OR effective_to >= effective_from)
    )
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_emp_custom_payroll_onetime
  ON public.employee_custom_payroll_components (company_id, employee_id, component_definition_id, target_period_start)
  WHERE target_period_start IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_emp_custom_payroll_recurring
  ON public.employee_custom_payroll_components (company_id, employee_id, component_definition_id, effective_from)
  WHERE effective_from IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_emp_custom_payroll_emp_lookup
  ON public.employee_custom_payroll_components (company_id, employee_id, component_definition_id);

DROP TRIGGER IF EXISTS trg_emp_custom_payroll_updated_at ON public.employee_custom_payroll_components;
CREATE TRIGGER trg_emp_custom_payroll_updated_at
  BEFORE UPDATE ON public.employee_custom_payroll_components
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_emp_custom_payroll_comp_mode()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_calc_mode text;
BEGIN
  SELECT pcd.calc_mode INTO v_calc_mode
  FROM public.payroll_component_definitions pcd
  WHERE pcd.id = NEW.component_definition_id
    AND pcd.company_id = NEW.company_id;

  IF v_calc_mode IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Definisi komponen payroll tidak ditemukan pada perusahaan ini.';
  END IF;

  IF v_calc_mode = 'one_time' THEN
    IF NEW.target_period_start IS NULL
       OR EXTRACT(DAY FROM NEW.target_period_start) <> 1
       OR NEW.effective_from IS NOT NULL
       OR NEW.effective_to IS NOT NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Komponen one_time wajib memiliki target_period_start tanggal 1 awal bulan tanpa effective_from/effective_to.';
    END IF;
  ELSE
    IF NEW.effective_from IS NULL
       OR NEW.target_period_start IS NOT NULL
       OR (NEW.effective_to IS NOT NULL AND NEW.effective_to < NEW.effective_from) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Komponen recurring wajib memiliki effective_from valid tanpa target_period_start.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_emp_custom_payroll_comp_mode() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_emp_custom_payroll_mode_guard ON public.employee_custom_payroll_components;
CREATE TRIGGER trg_emp_custom_payroll_mode_guard
  BEFORE INSERT OR UPDATE ON public.employee_custom_payroll_components
  FOR EACH ROW EXECUTE FUNCTION public.enforce_emp_custom_payroll_comp_mode();

CREATE TABLE IF NOT EXISTS public.payroll_record_line_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  payroll_record_id uuid NOT NULL,
  component_definition_id uuid REFERENCES public.payroll_component_definitions(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('earning', 'deduction')),
  calc_mode text NOT NULL CHECK (calc_mode IN ('fixed', 'per_attendance', 'one_time')),
  is_taxable boolean NOT NULL DEFAULT true,
  is_bpjs_basis boolean NOT NULL DEFAULT false,
  quantity numeric(10,2) NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit_amount bigint NOT NULL DEFAULT 0 CHECK (unit_amount >= 0),
  total_amount bigint NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_payroll_line_items_record_company
    FOREIGN KEY (payroll_record_id, company_id) REFERENCES public.payroll_records(id, company_id) ON DELETE CASCADE,
  CONSTRAINT uq_payroll_line_items_record_code UNIQUE (payroll_record_id, code)
);

CREATE INDEX IF NOT EXISTS idx_payroll_line_items_record
  ON public.payroll_record_line_items (company_id, payroll_record_id, category, code);

CREATE OR REPLACE FUNCTION public.prevent_finalized_payroll_line_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rec_id uuid := COALESCE(OLD.payroll_record_id, NEW.payroll_record_id);
  v_period_status text;
BEGIN
  SELECT pp.status INTO v_period_status
  FROM public.payroll_records pr
  JOIN public.payroll_periods pp ON pp.id = pr.period_id
  WHERE pr.id = v_rec_id;

  IF v_period_status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED: Rincian komponen payroll pada periode final bersifat immutable.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_finalized_payroll_line_item_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_payroll_line_items_immutable_final ON public.payroll_record_line_items;
CREATE TRIGGER trg_payroll_line_items_immutable_final
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_record_line_items
  FOR EACH ROW EXECUTE FUNCTION public.prevent_finalized_payroll_line_item_mutation();

-- Privileges & RLS on the 3 new tables
REVOKE ALL ON TABLE
  public.payroll_component_definitions,
  public.employee_custom_payroll_components,
  public.payroll_record_line_items
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.payroll_component_definitions,
  public.employee_custom_payroll_components,
  public.payroll_record_line_items
TO authenticated;

ALTER TABLE public.payroll_component_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_custom_payroll_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_record_line_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payroll_comp_def_select_scoped ON public.payroll_component_definitions;
CREATE POLICY payroll_comp_def_select_scoped ON public.payroll_component_definitions
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('payroll.view', 'company', company_id)
      OR public.has_operational_permission('payroll.manage', 'company', company_id)
      OR public.has_operational_permission('payroll.approve', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS emp_custom_payroll_select_scoped ON public.employee_custom_payroll_components;
CREATE POLICY emp_custom_payroll_select_scoped ON public.employee_custom_payroll_components
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_employee_permission('payroll.view', employee_id)
      OR public.has_employee_permission('payroll.manage', employee_id)
      OR public.has_employee_permission('payroll.approve', employee_id)
    )
  );

DROP POLICY IF EXISTS payroll_line_items_select_scoped ON public.payroll_record_line_items;
CREATE POLICY payroll_line_items_select_scoped ON public.payroll_record_line_items
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (
        company_id = public.current_active_company_id()
        AND (
          public.is_current_user_super_admin()
          OR public.has_operational_permission('payroll.view', 'company', company_id)
          OR public.has_operational_permission('payroll.manage', 'company', company_id)
          OR public.has_operational_permission('payroll.approve', 'company', company_id)
        )
      )
      OR (
        public.is_active_employee()
        AND EXISTS (
          SELECT 1
          FROM public.payroll_records pr
          JOIN public.payroll_periods pp ON pp.id = pr.period_id
          WHERE pr.id = payroll_record_line_items.payroll_record_id
            AND pr.company_id = payroll_record_line_items.company_id
            AND pr.employee_id = public.current_employee_id()
            AND pp.status = 'finalized'
        )
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 2. ADDITIVE TRACKING COLUMNS ON public.payroll_records & IMMUTABILITY GUARD
-- -----------------------------------------------------------------------------

ALTER TABLE public.payroll_records
  ADD COLUMN IF NOT EXISTS custom_earning_total bigint NOT NULL DEFAULT 0 CHECK (custom_earning_total >= 0),
  ADD COLUMN IF NOT EXISTS custom_deduction_total bigint NOT NULL DEFAULT 0 CHECK (custom_deduction_total >= 0),
  ADD COLUMN IF NOT EXISTS statutory_deduction_total bigint NOT NULL DEFAULT 0 CHECK (statutory_deduction_total >= 0),
  ADD COLUMN IF NOT EXISTS tax_allowance_total bigint NOT NULL DEFAULT 0 CHECK (tax_allowance_total >= 0),
  ADD COLUMN IF NOT EXISTS manual_bonus bigint NOT NULL DEFAULT 0 CHECK (manual_bonus >= 0),
  ADD COLUMN IF NOT EXISTS manual_deduction bigint NOT NULL DEFAULT 0 CHECK (manual_deduction >= 0);

CREATE OR REPLACE FUNCTION public.prevent_finalized_payroll_record_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period_status text;
BEGIN
  SELECT pp.status INTO v_period_status
  FROM public.payroll_periods pp
  WHERE pp.id = OLD.period_id;

  IF v_period_status = 'finalized' THEN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.period_id IS DISTINCT FROM OLD.period_id
       OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.employee_code_snapshot IS DISTINCT FROM OLD.employee_code_snapshot
       OR NEW.name_snapshot IS DISTINCT FROM OLD.name_snapshot
       OR NEW.department_id IS DISTINCT FROM OLD.department_id
       OR NEW.department_name_snapshot IS DISTINCT FROM OLD.department_name_snapshot
       OR NEW.base_salary IS DISTINCT FROM OLD.base_salary
       OR NEW.fixed_allowance IS DISTINCT FROM OLD.fixed_allowance
       OR NEW.meal_rate IS DISTINCT FROM OLD.meal_rate
       OR NEW.present_days IS DISTINCT FROM OLD.present_days
       OR NEW.meal_total IS DISTINCT FROM OLD.meal_total
       OR NEW.overtime_auto IS DISTINCT FROM OLD.overtime_auto
       OR NEW.overtime_manual_adjustment IS DISTINCT FROM OLD.overtime_manual_adjustment
       OR NEW.overtime IS DISTINCT FROM OLD.overtime
       OR NEW.custom_earning_total IS DISTINCT FROM OLD.custom_earning_total
       OR NEW.custom_deduction_total IS DISTINCT FROM OLD.custom_deduction_total
       OR NEW.statutory_deduction_total IS DISTINCT FROM OLD.statutory_deduction_total
       OR NEW.tax_allowance_total IS DISTINCT FROM OLD.tax_allowance_total
       OR NEW.manual_bonus IS DISTINCT FROM OLD.manual_bonus
       OR NEW.manual_deduction IS DISTINCT FROM OLD.manual_deduction
       OR NEW.bonus IS DISTINCT FROM OLD.bonus
       OR NEW.deduction IS DISTINCT FROM OLD.deduction
       OR NEW.gross IS DISTINCT FROM OLD.gross
       OR NEW.net IS DISTINCT FROM OLD.net THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED: Snapshot record payroll final bersifat immutable.';
    END IF;

    IF OLD.payment_status = 'paid' AND NEW.payment_status <> 'paid' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Status pembayaran paid tidak dapat dikembalikan ke unpaid.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_finalized_payroll_record_mutation() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. INTERNAL HELPER: EVALUATE & SNAPSHOT CUSTOM PAYROLL LINE ITEMS
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.internal_sync_payroll_record_custom_components(
  p_company_id uuid,
  p_period_start date,
  p_period_end date,
  p_payroll_record_id uuid,
  p_employee_id uuid,
  p_present_days integer
)
RETURNS TABLE (
  custom_earning_total bigint,
  custom_deduction_total bigint,
  taxable_custom_earning_total bigint,
  non_taxable_custom_earning_total bigint,
  bpjs_custom_earning_total bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_earn bigint := 0;
  v_ded bigint := 0;
  v_earn_tax bigint := 0;
  v_earn_nontax bigint := 0;
  v_earn_bpjs bigint := 0;
BEGIN
  DELETE FROM public.payroll_record_line_items
  WHERE payroll_record_id = p_payroll_record_id
    AND company_id = p_company_id;

  WITH eligible AS (
    SELECT DISTINCT ON (pcd.id)
      pcd.id AS def_id,
      pcd.code,
      pcd.name,
      pcd.category,
      pcd.calc_mode,
      CASE WHEN pcd.category = 'earning' THEN pcd.is_taxable ELSE false END AS is_taxable,
      CASE WHEN pcd.category = 'earning' THEN pcd.is_bpjs_basis ELSE false END AS is_bpjs_basis,
      CASE
        WHEN pcd.calc_mode = 'per_attendance' THEN GREATEST(0, COALESCE(p_present_days, 0))::numeric(10,2)
        ELSE 1::numeric(10,2)
      END AS qty,
      ecpc.amount AS unit_amt,
      CASE
        WHEN pcd.calc_mode = 'per_attendance' THEN (GREATEST(0, COALESCE(p_present_days, 0))::bigint * ecpc.amount)
        ELSE ecpc.amount
      END AS total_amt
    FROM public.employee_custom_payroll_components ecpc
    JOIN public.payroll_component_definitions pcd
      ON pcd.id = ecpc.component_definition_id
     AND pcd.company_id = ecpc.company_id
    WHERE ecpc.company_id = p_company_id
      AND ecpc.employee_id = p_employee_id
      AND pcd.is_active = true
      AND (
        (pcd.calc_mode = 'one_time' AND ecpc.target_period_start = p_period_start)
        OR (
          pcd.calc_mode IN ('fixed', 'per_attendance')
          AND ecpc.effective_from <= p_period_end
          AND (ecpc.effective_to IS NULL OR ecpc.effective_to >= p_period_start)
        )
      )
    ORDER BY pcd.id, ecpc.effective_from DESC NULLS LAST, ecpc.created_at DESC
  ),
  inserted AS (
    INSERT INTO public.payroll_record_line_items (
      company_id, payroll_record_id, component_definition_id,
      code, name, category, calc_mode, is_taxable, is_bpjs_basis,
      quantity, unit_amount, total_amount
    )
    SELECT
      p_company_id, p_payroll_record_id, e.def_id,
      e.code, e.name, e.category, e.calc_mode, e.is_taxable, e.is_bpjs_basis,
      e.qty, e.unit_amt, e.total_amt
    FROM eligible e
    ORDER BY e.category ASC, e.code ASC
    RETURNING category, is_taxable, is_bpjs_basis, total_amount
  )
  SELECT
    COALESCE(SUM(total_amount) FILTER (WHERE category = 'earning'), 0)::bigint,
    COALESCE(SUM(total_amount) FILTER (WHERE category = 'deduction'), 0)::bigint,
    COALESCE(SUM(total_amount) FILTER (WHERE category = 'earning' AND is_taxable = true), 0)::bigint,
    COALESCE(SUM(total_amount) FILTER (WHERE category = 'earning' AND is_taxable = false), 0)::bigint,
    COALESCE(SUM(total_amount) FILTER (WHERE category = 'earning' AND is_bpjs_basis = true), 0)::bigint
  INTO v_earn, v_ded, v_earn_tax, v_earn_nontax, v_earn_bpjs
  FROM inserted;

  RETURN QUERY SELECT v_earn, v_ded, v_earn_tax, v_earn_nontax, v_earn_bpjs;
END;
$$;

REVOKE ALL ON FUNCTION public.internal_sync_payroll_record_custom_components(uuid, date, date, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. UPDATED PAYROLL ENGINE RPCs (generate_payroll, update_payroll_draft,
--    compute_payroll_period_statutory, finalize_payroll)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.generate_payroll(p_period_start date)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_today date := public.today_wita();
  v_period_end date;
  v_period public.payroll_periods;
  v_inst_status text;
  v_missing text;
  v_emp record;
  v_comp public.salary_components;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_gross bigint;
  v_ded bigint;
  v_rec_id uuid;
  v_sync record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', v_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_period_start IS NULL OR EXTRACT(DAY FROM p_period_start) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Awal periode harus tanggal 1 bulan kalender.';
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::date + interval '1 month - 1 day')::date;
  IF v_period_end >= v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payroll hanya dapat di-generate untuk bulan kalender yang sudah selesai (WITA).';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_company_id::text || ':' || p_period_start::text));

  SELECT * INTO v_period FROM public.payroll_periods pp
  WHERE pp.company_id = v_company_id AND pp.period_start = p_period_start FOR UPDATE;
  IF v_period.id IS NOT NULL AND v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  IF v_period.id IS NOT NULL AND v_period.approval_instance_id IS NOT NULL THEN
    SELECT ai.overall_status INTO v_inst_status
    FROM public.approval_instances ai
    WHERE ai.id = v_period.approval_instance_id;
    IF v_inst_status = 'pending' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Periode payroll sedang dalam antrean persetujuan Enterprise.';
    END IF;
  END IF;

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

    DELETE FROM public.payroll_record_line_items li
    USING public.payroll_records pr
    WHERE li.payroll_record_id = pr.id
      AND pr.period_id = v_period.id
      AND pr.company_id = v_company_id;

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
      meal_total, overtime_auto, overtime_manual_adjustment, overtime,
      custom_earning_total, custom_deduction_total, statutory_deduction_total, tax_allowance_total,
      manual_bonus, manual_deduction,
      bonus, deduction, gross, net, payment_status
    )
    VALUES (
      v_company_id, v_period.id, v_emp.id, v_emp.employee_code, v_emp.full_name,
      v_emp.department_id, v_emp.department_name,
      v_comp.base_salary, v_comp.fixed_allowance, v_comp.meal_rate, v_present,
      v_meal, v_ot_auto, 0, v_ot_auto,
      0, 0, 0, 0,
      0, 0,
      0, 0, v_gross, v_gross, 'unpaid'
    )
    RETURNING id INTO v_rec_id;

    SELECT * INTO v_sync
    FROM public.internal_sync_payroll_record_custom_components(
      v_company_id, p_period_start, v_period_end, v_rec_id, v_emp.id, v_present
    );

    IF COALESCE(v_sync.custom_earning_total, 0) > 0 OR COALESCE(v_sync.custom_deduction_total, 0) > 0 THEN
      v_gross := v_comp.base_salary + v_comp.fixed_allowance + v_meal + v_ot_auto + v_sync.custom_earning_total;
      v_ded := LEAST(v_gross, v_sync.custom_deduction_total);

      UPDATE public.payroll_records
      SET
        custom_earning_total = v_sync.custom_earning_total,
        custom_deduction_total = v_sync.custom_deduction_total,
        bonus = v_sync.custom_earning_total,
        deduction = v_ded,
        gross = v_gross,
        net = v_gross - v_ded
      WHERE id = v_rec_id;
    END IF;
  END LOOP;

  RETURN v_period;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_payroll(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_payroll(date) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_payroll_draft(
  p_record_id uuid,
  p_overtime bigint,
  p_bonus bigint,
  p_deduction bigint
)
RETURNS public.payroll_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lock_period_id uuid;
  v_lock_co uuid;
  v_lock_start date;
  v_rec public.payroll_records;
  v_period public.payroll_periods;
  v_inst_status text;
  v_manual_ot bigint;
  v_min_auto_bonus bigint;
  v_min_auto_ded bigint;
  v_manual_bonus bigint;
  v_manual_ded bigint;
  v_gross bigint;
  v_net bigint;
  v_updated public.payroll_records;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT pr.period_id, pp.company_id, pp.period_start
  INTO v_lock_period_id, v_lock_co, v_lock_start
  FROM public.payroll_records pr
  JOIN public.payroll_periods pp ON pp.id = pr.period_id
  WHERE pr.id = p_record_id;

  IF v_lock_period_id IS NULL THEN
    IF NOT public.has_any_operational_permission('payroll.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_lock_co::text || ':' || v_lock_start::text));

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = v_lock_period_id FOR UPDATE;
  SELECT * INTO v_rec FROM public.payroll_records pr WHERE pr.id = p_record_id FOR UPDATE;

  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_rec.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengubah draft payroll milik sendiri.';
  END IF;
  IF NOT (
    public.can_access_company(v_rec.company_id)
    AND v_rec.company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_employee_permission('payroll.manage', v_rec.employee_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  IF v_period.approval_instance_id IS NOT NULL THEN
    SELECT ai.overall_status INTO v_inst_status
    FROM public.approval_instances ai
    WHERE ai.id = v_period.approval_instance_id;
    IF v_inst_status = 'pending' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Draft sedang menunggu persetujuan Enterprise; tarik/kembalikan terlebih dahulu.';
    END IF;
  END IF;

  IF p_overtime IS NULL OR p_overtime < 0 OR p_overtime > 1000000000
     OR p_bonus IS NULL OR p_bonus < 0 OR p_bonus > 1000000000
     OR p_deduction IS NULL OR p_deduction < 0 OR p_deduction > 1000000000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nilai lembur, bonus, dan potongan harus 0 s.d. 1.000.000.000.';
  END IF;

  IF p_overtime < v_rec.overtime_auto THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Total lembur tidak boleh lebih kecil dari lembur otomatis terverifikasi (%).', v_rec.overtime_auto;
  END IF;

  v_min_auto_bonus := COALESCE(v_rec.custom_earning_total, 0) + COALESCE(v_rec.tax_allowance_total, 0);
  IF p_bonus < v_min_auto_bonus THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Total bonus tidak boleh lebih kecil dari komponen pendapatan kustom & tunjangan pajak (%).', v_min_auto_bonus;
  END IF;

  v_manual_ot := p_overtime - v_rec.overtime_auto;
  v_manual_bonus := p_bonus - v_min_auto_bonus;
  v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_rec.meal_total + p_overtime + p_bonus;

  v_min_auto_ded := LEAST(v_gross, COALESCE(v_rec.statutory_deduction_total, 0) + COALESCE(v_rec.custom_deduction_total, 0));
  IF p_deduction < v_min_auto_ded THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Total potongan tidak boleh lebih kecil dari potongan statutory & komponen potongan kustom (%).', v_min_auto_ded;
  END IF;

  v_manual_ded := p_deduction - v_min_auto_ded;
  v_net := v_gross - p_deduction;

  IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih (net) tidak boleh negatif.'; END IF;

  UPDATE public.payroll_records
  SET
    overtime_manual_adjustment = v_manual_ot,
    overtime = p_overtime,
    manual_bonus = v_manual_bonus,
    manual_deduction = v_manual_ded,
    bonus = p_bonus,
    deduction = p_deduction,
    gross = v_gross,
    net = v_net
  WHERE id = p_record_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_payroll_draft(uuid, bigint, bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_payroll_draft(uuid, bigint, bigint, bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.compute_payroll_period_statutory(p_period_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period public.payroll_periods;
  v_locked_period_id uuid;
  v_rec public.payroll_records;
  v_comp public.salary_components;
  v_sync record;
  v_prorata jsonb;
  v_factor numeric(8,6);
  v_active_days integer;
  v_total_days integer;
  v_prorated_base bigint;
  v_prorated_fixed bigint;
  v_adj_count integer;
  v_taxable_gross bigint;
  v_bpjs_basis bigint;
  v_stat jsonb;
  v_tax_allowance bigint;
  v_stat_emp_ded bigint;
  v_new_bonus bigint;
  v_new_gross bigint;
  v_new_deduction bigint;
  v_new_net bigint;
  v_records_computed integer := 0;
  v_total_adj integer := 0;
  v_sum_emp_stat bigint := 0;
  v_sum_comp_stat bigint := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_period FROM public.payroll_periods WHERE id = p_period_id;
  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_period.company_id)
     OR v_period.company_id IS DISTINCT FROM public.current_active_company_id()
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', v_period.company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin menghitung statutory payroll perusahaan ini.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_period.company_id::text || ':' || v_period.period_start::text));

  SELECT * INTO v_period FROM public.payroll_periods WHERE id = p_period_id FOR UPDATE;
  IF v_period.status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED: Periode payroll sudah final dan immutable.';
  END IF;

  SELECT lp.id INTO v_locked_period_id
  FROM public.attendance_locked_periods lp
  WHERE lp.company_id = v_period.company_id
    AND lp.period_start <= v_period.period_end
    AND lp.period_end >= v_period.period_start
  ORDER BY lp.locked_at DESC
  LIMIT 1;

  FOR v_rec IN
    SELECT * FROM public.payroll_records
    WHERE period_id = v_period.id AND company_id = v_period.company_id
    ORDER BY employee_id ASC
    FOR UPDATE
  LOOP
    SELECT * INTO v_comp
    FROM public.salary_components sc
    WHERE sc.employee_id = v_rec.employee_id
      AND sc.company_id = v_period.company_id
      AND sc.effective_from <= v_period.period_start
    ORDER BY sc.effective_from DESC
    LIMIT 1;

    v_prorata := public.calculate_employee_prorata(
      v_period.company_id, v_rec.employee_id, v_period.period_start, v_period.period_end
    );
    v_factor := (v_prorata->>'prorata_factor')::numeric(8,6);
    v_active_days := (v_prorata->>'active_days')::integer;
    v_total_days := (v_prorata->>'total_days')::integer;

    v_prorated_base := ROUND(COALESCE(v_comp.base_salary, v_rec.base_salary)::numeric * v_factor)::bigint;
    v_prorated_fixed := ROUND(COALESCE(v_comp.fixed_allowance, v_rec.fixed_allowance)::numeric * v_factor)::bigint;

    -- Refresh custom payroll component line items & totals on draft
    SELECT * INTO v_sync
    FROM public.internal_sync_payroll_record_custom_components(
      v_period.company_id,
      v_period.period_start,
      v_period.period_end,
      v_rec.id,
      v_rec.employee_id,
      v_rec.present_days
    );

    WITH consumed AS (
      UPDATE public.post_lock_adjustment_queue q
      SET status = 'applied_next_period',
          applied_payroll_period_id = v_period.id,
          applied_at = now()
      WHERE q.company_id = v_period.company_id
        AND q.employee_id = v_rec.employee_id
        AND q.status IN ('queued', 'approved')
        AND q.applied_payroll_period_id IS NULL
        AND q.work_date <= v_period.period_end
      RETURNING q.id
    )
    SELECT COUNT(*)::integer INTO v_adj_count FROM consumed;

    IF v_adj_count = 0 THEN
      SELECT COUNT(*)::integer INTO v_adj_count
      FROM public.post_lock_adjustment_queue q
      WHERE q.company_id = v_period.company_id
        AND q.employee_id = v_rec.employee_id
        AND q.applied_payroll_period_id = v_period.id;
    END IF;

    -- Idempotent taxable gross & BPJS basis:
    --   * Uses manual_bonus (NOT bonus) so re-running gross_up never double-adds tax_allowance_total!
    --   * Excludes non-taxable custom earnings (is_taxable = false) from PPh 21 TER basis!
    --   * Includes custom earnings with is_bpjs_basis = true in BPJS basis!
    v_taxable_gross :=
      v_prorated_base
      + v_prorated_fixed
      + v_rec.meal_total
      + v_rec.overtime
      + COALESCE(v_rec.manual_bonus, 0)
      + COALESCE(v_sync.taxable_custom_earning_total, 0);

    v_bpjs_basis :=
      v_prorated_base
      + v_prorated_fixed
      + COALESCE(v_sync.bpjs_custom_earning_total, 0);

    v_stat := public.calculate_statutory_deductions(
      v_period.company_id,
      v_rec.employee_id,
      v_taxable_gross,
      v_bpjs_basis,
      v_period.period_start
    );

    v_tax_allowance := COALESCE((v_stat->>'tax_allowance_amount')::bigint, 0);
    v_stat_emp_ded := COALESCE((v_stat->>'total_employee_statutory')::bigint, 0);

    v_new_bonus :=
      COALESCE(v_rec.manual_bonus, 0)
      + COALESCE(v_sync.custom_earning_total, 0)
      + v_tax_allowance;

    v_new_gross :=
      v_prorated_base
      + v_prorated_fixed
      + v_rec.meal_total
      + v_rec.overtime
      + v_new_bonus;

    -- Preserve custom deductions (e.g. Kasbon) AND manual_deduction!
    v_new_deduction := LEAST(
      v_new_gross,
      v_stat_emp_ded + COALESCE(v_sync.custom_deduction_total, 0) + COALESCE(v_rec.manual_deduction, 0)
    );
    v_new_net := v_new_gross - v_new_deduction;

    UPDATE public.payroll_records
    SET
      base_salary = v_prorated_base,
      fixed_allowance = v_prorated_fixed,
      custom_earning_total = COALESCE(v_sync.custom_earning_total, 0),
      custom_deduction_total = COALESCE(v_sync.custom_deduction_total, 0),
      statutory_deduction_total = v_stat_emp_ded,
      tax_allowance_total = v_tax_allowance,
      bonus = v_new_bonus,
      deduction = v_new_deduction,
      gross = v_new_gross,
      net = v_new_net
    WHERE id = v_rec.id;

    INSERT INTO public.payroll_statutory_breakdowns (
      company_id, period_id, payroll_record_id, employee_id,
      prorata_factor, active_contract_days, total_period_days,
      prorated_base_salary, prorated_fixed_allowance,
      attendance_locked_period_id, post_lock_adjustments_applied,
      country_code, ter_category, tax_rate_pct, pph21_amount,
      bpjs_kes_employee, bpjs_kes_employer,
      bpjs_tk_jht_employee, bpjs_tk_jht_employer,
      bpjs_tk_jp_employee, bpjs_tk_jp_employer,
      bpjs_tk_jkk_employer, bpjs_tk_jkm_employer,
      sg_cpf_employee, sg_cpf_employer,
      total_employee_statutory, total_employer_statutory,
      calculation_snapshot
    ) VALUES (
      v_period.company_id, v_period.id, v_rec.id, v_rec.employee_id,
      v_factor, v_active_days, v_total_days,
      v_prorated_base, v_prorated_fixed,
      v_locked_period_id, v_adj_count,
      v_stat->>'country_code', NULLIF(v_stat->>'ter_category', ''), (v_stat->>'tax_rate_pct')::numeric, (v_stat->>'pph21_amount')::bigint,
      (v_stat->>'bpjs_kes_employee')::bigint, (v_stat->>'bpjs_kes_employer')::bigint,
      (v_stat->>'bpjs_tk_jht_employee')::bigint, (v_stat->>'bpjs_tk_jht_employer')::bigint,
      (v_stat->>'bpjs_tk_jp_employee')::bigint, (v_stat->>'bpjs_tk_jp_employer')::bigint,
      (v_stat->>'bpjs_tk_jkk_employer')::bigint, (v_stat->>'bpjs_tk_jkm_employer')::bigint,
      (v_stat->>'sg_cpf_employee')::bigint, (v_stat->>'sg_cpf_employer')::bigint,
      v_stat_emp_ded, (v_stat->>'total_employer_statutory')::bigint,
      jsonb_build_object(
        'prorata', v_prorata,
        'statutory', v_stat,
        'custom_components', jsonb_build_object(
          'custom_earning_total', COALESCE(v_sync.custom_earning_total, 0),
          'taxable_custom_earning_total', COALESCE(v_sync.taxable_custom_earning_total, 0),
          'non_taxable_custom_earning_total', COALESCE(v_sync.non_taxable_custom_earning_total, 0),
          'bpjs_custom_earning_total', COALESCE(v_sync.bpjs_custom_earning_total, 0),
          'custom_deduction_total', COALESCE(v_sync.custom_deduction_total, 0),
          'taxable_gross_basis', v_taxable_gross,
          'bpjs_basis', v_bpjs_basis
        )
      )
    )
    ON CONFLICT (payroll_record_id) DO UPDATE SET
      prorata_factor = EXCLUDED.prorata_factor,
      active_contract_days = EXCLUDED.active_contract_days,
      total_period_days = EXCLUDED.total_period_days,
      prorated_base_salary = EXCLUDED.prorated_base_salary,
      prorated_fixed_allowance = EXCLUDED.prorated_fixed_allowance,
      attendance_locked_period_id = EXCLUDED.attendance_locked_period_id,
      post_lock_adjustments_applied = EXCLUDED.post_lock_adjustments_applied,
      country_code = EXCLUDED.country_code,
      ter_category = EXCLUDED.ter_category,
      tax_rate_pct = EXCLUDED.tax_rate_pct,
      pph21_amount = EXCLUDED.pph21_amount,
      bpjs_kes_employee = EXCLUDED.bpjs_kes_employee,
      bpjs_kes_employer = EXCLUDED.bpjs_kes_employer,
      bpjs_tk_jht_employee = EXCLUDED.bpjs_tk_jht_employee,
      bpjs_tk_jht_employer = EXCLUDED.bpjs_tk_jht_employer,
      bpjs_tk_jp_employee = EXCLUDED.bpjs_tk_jp_employee,
      bpjs_tk_jp_employer = EXCLUDED.bpjs_tk_jp_employer,
      bpjs_tk_jkk_employer = EXCLUDED.bpjs_tk_jkk_employer,
      bpjs_tk_jkm_employer = EXCLUDED.bpjs_tk_jkm_employer,
      sg_cpf_employee = EXCLUDED.sg_cpf_employee,
      sg_cpf_employer = EXCLUDED.sg_cpf_employer,
      total_employee_statutory = EXCLUDED.total_employee_statutory,
      total_employer_statutory = EXCLUDED.total_employer_statutory,
      calculation_snapshot = EXCLUDED.calculation_snapshot;

    v_records_computed := v_records_computed + 1;
    v_total_adj := v_total_adj + v_adj_count;
    v_sum_emp_stat := v_sum_emp_stat + v_stat_emp_ded;
    v_sum_comp_stat := v_sum_comp_stat + (v_stat->>'total_employer_statutory')::bigint;
  END LOOP;

  RETURN jsonb_build_object(
    'period_id', v_period.id,
    'company_id', v_period.company_id,
    'records_computed', v_records_computed,
    'attendance_locked_period_id', v_locked_period_id,
    'total_post_lock_adjustments_applied', v_total_adj,
    'total_employee_statutory', v_sum_emp_stat,
    'total_employer_statutory', v_sum_comp_stat
  );
END;
$$;

REVOKE ALL ON FUNCTION public.compute_payroll_period_statutory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_payroll_period_statutory(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.finalize_payroll(p_period_id uuid)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_engine_active boolean := (COALESCE(current_setting('peopleinsight.approval_engine_ctx', true), '') = 'active');
  v_lock_co uuid;
  v_lock_start date;
  v_period public.payroll_periods;
  v_inst_status text;
  v_eligible_count integer;
  v_record_count integer;
  v_missing text;
  v_rec public.payroll_records;
  v_comp public.salary_components;
  v_psb public.payroll_statutory_breakdowns;
  v_sync record;
  v_stat jsonb;
  v_eff_base bigint;
  v_eff_fixed bigint;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_total_ot bigint;
  v_taxable_gross bigint;
  v_bpjs_basis bigint;
  v_tax_allowance bigint;
  v_stat_emp_ded bigint;
  v_bonus bigint;
  v_deduction bigint;
  v_gross bigint;
  v_net bigint;
  v_final public.payroll_periods;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT pp.company_id, pp.period_start
  INTO v_lock_co, v_lock_start
  FROM public.payroll_periods pp
  WHERE pp.id = p_period_id;

  IF v_lock_co IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_lock_co::text || ':' || v_lock_start::text));

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = p_period_id FOR UPDATE;
  IF v_period.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;

  IF NOT (
    public.can_access_company(v_period.company_id)
    AND (v_engine_active OR v_period.company_id = public.current_active_company_id())
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('payroll.approve', 'company', v_period.company_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  IF v_period.approval_instance_id IS NOT NULL AND NOT v_engine_active THEN
    SELECT ai.overall_status INTO v_inst_status
    FROM public.approval_instances ai
    WHERE ai.id = v_period.approval_instance_id;
    IF v_inst_status IN ('pending', 'returned', 'rejected') THEN
      RAISE EXCEPTION 'APPROVAL_REQUIRED: Periode payroll memiliki proses persetujuan Enterprise yang belum disetujui (status: %).', v_inst_status;
    END IF;
  END IF;

  SELECT string_agg(e.employee_code, ', ') INTO v_missing
  FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_period.company_id AND COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end AND (e.end_date IS NULL OR e.end_date >= v_period.period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.company_id = v_period.company_id AND sc.effective_from <= v_period.period_start
    );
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
    SELECT * INTO v_comp FROM public.salary_components sc
    WHERE sc.employee_id = v_rec.employee_id
      AND sc.company_id = v_period.company_id
      AND sc.effective_from <= v_period.period_start
    ORDER BY sc.effective_from DESC
    LIMIT 1;

    IF v_comp.id IS NULL THEN
      RAISE EXCEPTION 'MISSING_SALARY: %', v_rec.employee_code_snapshot;
    END IF;

    SELECT * INTO v_psb FROM public.payroll_statutory_breakdowns psb
    WHERE psb.payroll_record_id = v_rec.id;

    v_eff_base := COALESCE(v_psb.prorated_base_salary, v_comp.base_salary);
    v_eff_fixed := COALESCE(v_psb.prorated_fixed_allowance, v_comp.fixed_allowance);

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

    -- Final snapshot of custom component line items BEFORE flipping period to finalized
    SELECT * INTO v_sync
    FROM public.internal_sync_payroll_record_custom_components(
      v_period.company_id,
      v_period.period_start,
      v_period.period_end,
      v_rec.id,
      v_rec.employee_id,
      v_present
    );

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_total_ot := v_ot_auto + v_rec.overtime_manual_adjustment;

    IF v_psb.id IS NOT NULL THEN
      v_taxable_gross :=
        v_eff_base + v_eff_fixed + v_meal + v_total_ot
        + COALESCE(v_rec.manual_bonus, 0)
        + COALESCE(v_sync.taxable_custom_earning_total, 0);
      v_bpjs_basis :=
        v_eff_base + v_eff_fixed + COALESCE(v_sync.bpjs_custom_earning_total, 0);

      v_stat := public.calculate_statutory_deductions(
        v_period.company_id,
        v_rec.employee_id,
        v_taxable_gross,
        v_bpjs_basis,
        v_period.period_start
      );
      v_tax_allowance := COALESCE((v_stat->>'tax_allowance_amount')::bigint, 0);
      v_stat_emp_ded := COALESCE((v_stat->>'total_employee_statutory')::bigint, 0);

      UPDATE public.payroll_statutory_breakdowns
      SET
        ter_category = NULLIF(v_stat->>'ter_category', ''),
        tax_rate_pct = (v_stat->>'tax_rate_pct')::numeric,
        pph21_amount = (v_stat->>'pph21_amount')::bigint,
        bpjs_kes_employee = (v_stat->>'bpjs_kes_employee')::bigint,
        bpjs_kes_employer = (v_stat->>'bpjs_kes_employer')::bigint,
        bpjs_tk_jht_employee = (v_stat->>'bpjs_tk_jht_employee')::bigint,
        bpjs_tk_jht_employer = (v_stat->>'bpjs_tk_jht_employer')::bigint,
        bpjs_tk_jp_employee = (v_stat->>'bpjs_tk_jp_employee')::bigint,
        bpjs_tk_jp_employer = (v_stat->>'bpjs_tk_jp_employer')::bigint,
        bpjs_tk_jkk_employer = (v_stat->>'bpjs_tk_jkk_employer')::bigint,
        bpjs_tk_jkm_employer = (v_stat->>'bpjs_tk_jkm_employer')::bigint,
        sg_cpf_employee = (v_stat->>'sg_cpf_employee')::bigint,
        sg_cpf_employer = (v_stat->>'sg_cpf_employer')::bigint,
        total_employee_statutory = v_stat_emp_ded,
        total_employer_statutory = (v_stat->>'total_employer_statutory')::bigint
      WHERE id = v_psb.id;
    ELSE
      v_tax_allowance := COALESCE(v_rec.tax_allowance_total, 0);
      v_stat_emp_ded := COALESCE(v_rec.statutory_deduction_total, 0);
    END IF;

    v_bonus := COALESCE(v_rec.manual_bonus, 0) + COALESCE(v_sync.custom_earning_total, 0) + v_tax_allowance;
    v_gross := v_eff_base + v_eff_fixed + v_meal + v_total_ot + v_bonus;
    v_deduction := LEAST(
      v_gross,
      v_stat_emp_ded + COALESCE(v_sync.custom_deduction_total, 0) + COALESCE(v_rec.manual_deduction, 0)
    );
    v_net := v_gross - v_deduction;

    IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih negatif pada %.', v_rec.employee_code_snapshot; END IF;

    UPDATE public.payroll_records
    SET
      base_salary = v_eff_base,
      fixed_allowance = v_eff_fixed,
      meal_rate = v_comp.meal_rate,
      present_days = v_present,
      meal_total = v_meal,
      overtime_auto = v_ot_auto,
      overtime = v_total_ot,
      custom_earning_total = COALESCE(v_sync.custom_earning_total, 0),
      custom_deduction_total = COALESCE(v_sync.custom_deduction_total, 0),
      statutory_deduction_total = v_stat_emp_ded,
      tax_allowance_total = v_tax_allowance,
      bonus = v_bonus,
      deduction = v_deduction,
      gross = v_gross,
      net = v_net
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.payroll_periods SET status = 'finalized', finalized_by = v_uid, finalized_at = now()
  WHERE id = v_period.id RETURNING * INTO v_final;
  RETURN v_final;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_payroll(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_payroll(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. NEW CUSTOM PAYROLL COMPONENT CRUD, BULK ASSIGN & LINE ITEM RPCs
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_upsert_payroll_component_definition(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_category text DEFAULT 'earning',
  p_calc_mode text DEFAULT 'fixed',
  p_is_taxable boolean DEFAULT true,
  p_is_bpjs_basis boolean DEFAULT false,
  p_is_active boolean DEFAULT true
)
RETURNS public.payroll_component_definitions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_code text := upper(btrim(COALESCE(p_code, '')));
  v_name text := btrim(COALESCE(p_name, ''));
  v_cat text := lower(btrim(COALESCE(p_category, '')));
  v_mode text := lower(btrim(COALESCE(p_calc_mode, '')));
  v_taxable boolean;
  v_bpjs boolean;
  v_existing public.payroll_component_definitions;
  v_row public.payroll_component_definitions;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', v_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mengelola katalog komponen payroll.';
  END IF;

  IF v_code !~ '^[A-Z0-9_-]{2,40}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode komponen harus 2-40 karakter huruf/angka/underscore/dash.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama komponen harus 2-120 karakter.';
  END IF;
  IF v_cat NOT IN ('earning', 'deduction') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kategori komponen harus earning atau deduction.';
  END IF;
  IF v_mode NOT IN ('fixed', 'per_attendance', 'one_time') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Mode hitung harus fixed, per_attendance, atau one_time.';
  END IF;

  v_taxable := CASE WHEN v_cat = 'earning' THEN COALESCE(p_is_taxable, true) ELSE false END;
  v_bpjs := CASE WHEN v_cat = 'earning' THEN COALESCE(p_is_bpjs_basis, false) ELSE false END;

  IF p_id IS NULL THEN
    INSERT INTO public.payroll_component_definitions (
      company_id, code, name, category, calc_mode, is_taxable, is_bpjs_basis, is_active
    ) VALUES (
      v_company_id, v_code, v_name, v_cat, v_mode, v_taxable, v_bpjs, COALESCE(p_is_active, true)
    )
    ON CONFLICT (company_id, code) DO UPDATE SET
      name = EXCLUDED.name,
      category = EXCLUDED.category,
      calc_mode = EXCLUDED.calc_mode,
      is_taxable = EXCLUDED.is_taxable,
      is_bpjs_basis = EXCLUDED.is_bpjs_basis,
      is_active = EXCLUDED.is_active
    RETURNING * INTO v_row;
  ELSE
    SELECT * INTO v_existing FROM public.payroll_component_definitions WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Definisi komponen tidak ditemukan.';
    END IF;
    IF v_existing.company_id IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Definisi komponen berada di perusahaan berbeda.';
    END IF;

    UPDATE public.payroll_component_definitions
    SET
      code = v_code,
      name = v_name,
      category = v_cat,
      calc_mode = v_mode,
      is_taxable = v_taxable,
      is_bpjs_basis = v_bpjs,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id AND company_id = v_company_id
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_toggle_payroll_component_definition(
  p_id uuid,
  p_is_active boolean
)
RETURNS public.payroll_component_definitions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_existing public.payroll_component_definitions;
  v_row public.payroll_component_definitions;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', v_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_existing FROM public.payroll_component_definitions WHERE id = p_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Definisi komponen tidak ditemukan.';
  END IF;
  IF v_existing.company_id IS DISTINCT FROM v_company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Definisi komponen berada di perusahaan berbeda.';
  END IF;

  UPDATE public.payroll_component_definitions
  SET is_active = COALESCE(p_is_active, false)
  WHERE id = p_id AND company_id = v_company_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_bulk_assign_custom_payroll_component(
  p_component_definition_id uuid,
  p_employee_ids uuid[],
  p_department_id uuid,
  p_amount bigint,
  p_effective_from date,
  p_effective_to date,
  p_target_period_start date,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_caller_emp_id uuid := public.current_employee_id();
  v_def public.payroll_component_definitions;
  v_emp record;
  v_existing_id uuid;
  v_assigned integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_clean_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', v_company_id)
       OR public.has_any_operational_permission('payroll.manage')
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_amount IS NULL OR p_amount < 0 OR p_amount > 1000000000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nominal komponen harus integer 0 s.d. 1.000.000.000.';
  END IF;

  IF (p_employee_ids IS NULL OR cardinality(p_employee_ids) = 0) AND p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih daftar karyawan atau departemen target.';
  END IF;

  SELECT * INTO v_def
  FROM public.payroll_component_definitions
  WHERE id = p_component_definition_id;

  IF v_def.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Definisi komponen tidak ditemukan.';
  END IF;
  IF v_def.company_id IS DISTINCT FROM v_company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Definisi komponen berada di perusahaan berbeda.';
  END IF;
  IF NOT v_def.is_active THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Definisi komponen tidak aktif.';
  END IF;

  IF p_department_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen tidak ditemukan pada perusahaan aktif.';
    END IF;
  END IF;

  IF v_def.calc_mode = 'one_time' THEN
    IF p_target_period_start IS NULL OR EXTRACT(DAY FROM p_target_period_start) <> 1 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Komponen one_time wajib memiliki target_period_start tanggal 1 awal bulan.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.company_id = v_company_id
        AND pp.period_start = p_target_period_start
        AND pp.status = 'finalized'
    ) THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED: Periode target sudah final; gunakan Revisi Terkontrol untuk koreksi pasca-finalisasi.';
    END IF;
  ELSE
    IF p_effective_from IS NULL OR (p_effective_to IS NOT NULL AND p_effective_to < p_effective_from) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Komponen recurring wajib memiliki rentang effective_from/effective_to yang valid.';
    END IF;
  END IF;

  FOR v_emp IN
    SELECT e.id
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id
      AND e.status = 'active'
      AND COALESCE(p.role, 'employee') = 'employee'
      AND (p_employee_ids IS NULL OR cardinality(p_employee_ids) = 0 OR e.id = ANY(p_employee_ids))
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    ORDER BY e.id ASC
  LOOP
    IF v_caller_emp_id IS NOT NULL AND v_emp.id = v_caller_emp_id THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    IF NOT (
      public.is_current_user_super_admin()
      OR public.has_employee_permission('payroll.manage', v_emp.id)
    ) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    IF v_def.calc_mode = 'one_time' THEN
      SELECT ecpc.id INTO v_existing_id
      FROM public.employee_custom_payroll_components ecpc
      WHERE ecpc.company_id = v_company_id
        AND ecpc.employee_id = v_emp.id
        AND ecpc.component_definition_id = v_def.id
        AND ecpc.target_period_start = p_target_period_start
      FOR UPDATE;

      IF v_existing_id IS NULL THEN
        INSERT INTO public.employee_custom_payroll_components (
          company_id, employee_id, component_definition_id, amount,
          effective_from, effective_to, target_period_start, note
        ) VALUES (
          v_company_id, v_emp.id, v_def.id, p_amount,
          NULL, NULL, p_target_period_start, v_clean_note
        );
        v_assigned := v_assigned + 1;
      ELSE
        UPDATE public.employee_custom_payroll_components
        SET amount = p_amount, note = COALESCE(v_clean_note, note)
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    ELSE
      SELECT ecpc.id INTO v_existing_id
      FROM public.employee_custom_payroll_components ecpc
      WHERE ecpc.company_id = v_company_id
        AND ecpc.employee_id = v_emp.id
        AND ecpc.component_definition_id = v_def.id
        AND ecpc.effective_from = p_effective_from
      FOR UPDATE;

      -- Auto-close previous open recurring entry starting strictly before p_effective_from
      UPDATE public.employee_custom_payroll_components
      SET effective_to = (p_effective_from - 1)
      WHERE company_id = v_company_id
        AND employee_id = v_emp.id
        AND component_definition_id = v_def.id
        AND effective_from < p_effective_from
        AND (effective_to IS NULL OR effective_to >= p_effective_from);

      IF v_existing_id IS NULL THEN
        INSERT INTO public.employee_custom_payroll_components (
          company_id, employee_id, component_definition_id, amount,
          effective_from, effective_to, target_period_start, note
        ) VALUES (
          v_company_id, v_emp.id, v_def.id, p_amount,
          p_effective_from, p_effective_to, NULL, v_clean_note
        );
        v_assigned := v_assigned + 1;
      ELSE
        UPDATE public.employee_custom_payroll_components
        SET amount = p_amount,
            effective_to = p_effective_to,
            note = COALESCE(v_clean_note, note)
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'assigned', v_assigned,
    'updated', v_updated,
    'skipped', v_skipped
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_employee_custom_payroll_component(
  p_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_row public.employee_custom_payroll_components;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.can_access_company(v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_row
  FROM public.employee_custom_payroll_components
  WHERE id = p_id
  FOR UPDATE;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan komponen payroll tidak ditemukan.';
  END IF;
  IF v_row.company_id IS DISTINCT FROM v_company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan berada di perusahaan berbeda.';
  END IF;
  IF public.current_employee_id() IS NOT NULL AND v_row.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menghapus komponen gaji milik sendiri.';
  END IF;
  IF NOT (
    public.is_current_user_super_admin()
    OR public.has_employee_permission('payroll.manage', v_row.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_row.target_period_start IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.payroll_periods pp
    WHERE pp.company_id = v_company_id
      AND pp.period_start = v_row.target_period_start
      AND pp.status = 'finalized'
  ) THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED: Tidak dapat menghapus komponen one_time pada periode yang sudah final.';
  END IF;

  DELETE FROM public.employee_custom_payroll_components WHERE id = p_id AND company_id = v_company_id;

  RETURN jsonb_build_object('deleted', true, 'id', p_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_payroll_record_line_items(
  p_payroll_record_id uuid
)
RETURNS SETOF public.payroll_record_line_items
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rec public.payroll_records;
  v_period_status text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT pr.* INTO v_rec
  FROM public.payroll_records pr
  WHERE pr.id = p_payroll_record_id;

  IF v_rec.id IS NULL THEN
    RETURN;
  END IF;

  IF NOT public.can_access_company(v_rec.company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT pp.status INTO v_period_status
  FROM public.payroll_periods pp
  WHERE pp.id = v_rec.period_id;

  IF NOT (
    (
      v_rec.company_id = public.current_active_company_id()
      AND (
        public.is_current_user_super_admin()
        OR public.has_employee_permission('payroll.view', v_rec.employee_id)
        OR public.has_employee_permission('payroll.manage', v_rec.employee_id)
        OR public.has_employee_permission('payroll.approve', v_rec.employee_id)
      )
    )
    OR (
      public.is_active_employee()
      AND v_rec.employee_id = public.current_employee_id()
      AND v_period_status = 'finalized'
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT li.*
  FROM public.payroll_record_line_items li
  WHERE li.payroll_record_id = p_payroll_record_id
    AND li.company_id = v_rec.company_id
  ORDER BY li.category ASC, li.code ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_payroll_component_definition(uuid, text, text, text, text, boolean, boolean, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_toggle_payroll_component_definition(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_bulk_assign_custom_payroll_component(uuid, uuid[], uuid, bigint, date, date, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_delete_employee_custom_payroll_component(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_payroll_record_line_items(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_upsert_payroll_component_definition(uuid, text, text, text, text, boolean, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_toggle_payroll_component_definition(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_bulk_assign_custom_payroll_component(uuid, uuid[], uuid, bigint, date, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_employee_custom_payroll_component(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_payroll_record_line_items(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. BATCH SHIFT & SCHEDULE COPY RPCs + FIX 2 LATENT BUGS
-- -----------------------------------------------------------------------------

-- Fix Latent Bug 1: Use company timezone (compute_shift_window_tz) instead of hardcoded WITA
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
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_emp public.employees;
  v_shift public.shifts;
  v_existing public.employee_schedules;
  v_tz text;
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
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp.company_id::text || ':' || date_trunc('month', p_work_date)::date::text));

  IF to_regclass('public.payroll_periods') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE company_id = $1 AND status = ''finalized'' AND period_start <= $2 AND period_end >= $2)'
    INTO v_period_finalized
    USING v_emp.company_id, p_work_date;
    IF v_period_finalized THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED: Periode payroll untuk tanggal % sudah final.', p_work_date;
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
    v_tz := public.get_company_timezone(v_emp.company_id);
    SELECT w.start_at, w.end_at INTO v_start_at, v_end_at
    FROM public.compute_shift_window_tz(
      p_work_date, v_shift.start_time, v_shift.end_time, v_shift.is_overnight, v_tz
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
    schedule_id, employee_id, work_date, old_shift_id, new_shift_id,
    old_is_day_off, new_is_day_off, version, reason, changed_by
  )
  VALUES (
    v_row.id, p_employee_id, p_work_date, v_existing.shift_id, v_row.shift_id,
    v_existing.is_day_off, v_row.is_day_off, v_row.version,
    NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_uid
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.internal_upsert_employee_schedule(uuid, uuid, date, uuid, uuid, boolean, text, text, boolean) FROM PUBLIC, authenticated, anon;

-- Fix Latent Bug 2: Strict active company scoping + non-aborting per-day conflict skips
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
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
  IF v_company_id IS NULL OR NOT public.can_access_company(v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_employee_id IS NULL AND p_department_id IS NULL THEN
    IF NOT (
      public.is_current_user_super_admin()
      OR public.has_any_operational_permission('attendance.manage')
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih karyawan atau departemen target.';
  END IF;

  IF p_employee_id IS NOT NULL THEN
    IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF NOT (
      public.is_current_user_super_admin()
      OR public.has_employee_permission('attendance.manage', p_employee_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF p_department_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen tidak ditemukan pada perusahaan aktif.';
    END IF;
    IF NOT (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('attendance.manage', 'department', p_department_id)
      OR public.has_operational_permission('attendance.manage', 'company', v_company_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date OR (p_end_date - p_start_date + 1) > 93 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang generate jadwal tidak valid (maks 93 hari).';
  END IF;

  SELECT * INTO v_tpl
  FROM public.shift_templates
  WHERE id = p_template_id
    AND company_id = v_company_id
    AND is_active = true;
  IF v_tpl.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Template shift tidak ditemukan atau tidak aktif pada perusahaan ini.';
  END IF;

  v_source := CASE WHEN p_employee_id IS NULL THEN 'department' ELSE 'template_rotation' END;

  FOR v_emp IN
    SELECT e.id
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id
      AND e.status = 'active'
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

      IF NOT COALESCE(p_overwrite, false) AND EXISTS (
        SELECT 1 FROM public.employee_schedules es WHERE es.employee_id = v_emp.id AND es.work_date = v_d
      ) THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      BEGIN
        PERFORM public.internal_upsert_employee_schedule(
          v_uid, v_emp.id, v_d, v_slot.shift_id, v_tpl.id,
          v_slot.is_day_off, v_source, COALESCE(p_note, 'Generate template ' || v_tpl.code), true
        );
        v_created_or_updated := v_created_or_updated + 1;
      EXCEPTION
        WHEN OTHERS THEN
          IF SQLERRM LIKE 'SCHEDULE_CONFLICT%' OR SQLERRM LIKE 'PERIOD_FINALIZED%' THEN
            v_skipped := v_skipped + 1;
          ELSE
            RAISE;
          END IF;
      END;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('applied', v_created_or_updated, 'skipped', v_skipped);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_generate_schedules_from_template(uuid, date, date, uuid, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_generate_schedules_from_template(uuid, date, date, uuid, uuid, boolean, text) TO authenticated;

-- Batch Bulk Shift Assignment RPC (100 employees x 30 days in 1 atomic RPC)
CREATE OR REPLACE FUNCTION public.admin_bulk_assign_schedules(
  p_employee_ids uuid[],
  p_department_id uuid,
  p_start_date date,
  p_end_date date,
  p_shift_id uuid,
  p_is_day_off boolean,
  p_weekdays int[] DEFAULT NULL,
  p_allow_overwrite boolean DEFAULT false,
  p_skip_leave_conflicts boolean DEFAULT true,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_caller_emp_id uuid := public.current_employee_id();
  v_is_off boolean := COALESCE(p_is_day_off, false);
  v_overwrite boolean := COALESCE(p_allow_overwrite, false);
  v_skip_leave boolean := COALESCE(p_skip_leave_conflicts, true);
  v_source_type text;
  v_shift public.shifts;
  v_emp record;
  v_d date;
  v_leave_status text;
  v_saved public.employee_schedules;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_leave_conflicts integer := 0;
  v_conflicts jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_any_operational_permission('attendance.manage')
       OR public.has_any_operational_permission('schedule.manage')
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date OR (p_end_date - p_start_date + 1) > 93 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal jadwal tidak valid (maks 93 hari).';
  END IF;

  IF (p_employee_ids IS NULL OR cardinality(p_employee_ids) = 0) AND p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih daftar karyawan atau departemen target.';
  END IF;

  IF p_department_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen tidak ditemukan pada perusahaan aktif.';
    END IF;
  END IF;

  IF p_weekdays IS NOT NULL AND cardinality(p_weekdays) > 0 THEN
    IF EXISTS (SELECT 1 FROM unnest(p_weekdays) w WHERE w < 1 OR w > 7) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Filter hari kerja (weekdays) harus bernilai ISO 1 (Senin) s.d. 7 (Minggu).';
    END IF;
  END IF;

  IF NOT v_is_off THEN
    IF p_shift_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Shift wajib dipilih bila bukan hari libur.';
    END IF;
    SELECT * INTO v_shift
    FROM public.shifts
    WHERE id = p_shift_id
      AND company_id = v_company_id
      AND is_active = true;
    IF v_shift.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Shift tidak ditemukan atau tidak aktif pada perusahaan ini.';
    END IF;
  END IF;

  v_source_type := CASE
    WHEN p_department_id IS NOT NULL AND (p_employee_ids IS NULL OR cardinality(p_employee_ids) = 0) THEN 'department'
    ELSE 'manual'
  END;

  FOR v_emp IN
    SELECT e.id, e.employee_code, e.full_name
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id
      AND e.status = 'active'
      AND COALESCE(p.role, 'employee') = 'employee'
      AND (p_employee_ids IS NULL OR cardinality(p_employee_ids) = 0 OR e.id = ANY(p_employee_ids))
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    ORDER BY e.id ASC
  LOOP
    -- Self-assign guard: record in conflicts instead of crashing batch
    IF v_caller_emp_id IS NOT NULL AND v_emp.id = v_caller_emp_id THEN
      v_skipped := v_skipped + 1;
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object(
          'employee_id', v_emp.id,
          'employee_code', v_emp.employee_code,
          'work_date', NULL,
          'reason', 'SELF_ASSIGN_FORBIDDEN'
        )
      );
      CONTINUE;
    END IF;

    IF NOT (
      public.is_current_user_super_admin()
      OR public.has_employee_permission('attendance.manage', v_emp.id)
      OR public.has_operational_permission('schedule.manage', 'company', v_company_id)
    ) THEN
      v_skipped := v_skipped + 1;
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object(
          'employee_id', v_emp.id,
          'employee_code', v_emp.employee_code,
          'work_date', NULL,
          'reason', 'FORBIDDEN_SCOPE'
        )
      );
      CONTINUE;
    END IF;

    FOR v_d IN
      SELECT d::date
      FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
      WHERE p_weekdays IS NULL
         OR cardinality(p_weekdays) = 0
         OR EXTRACT(ISODOW FROM d)::integer = ANY(p_weekdays)
    LOOP
      -- Check approved / pending leave overlap
      SELECT lr.status INTO v_leave_status
      FROM public.leave_requests lr
      WHERE lr.employee_id = v_emp.id
        AND lr.company_id = v_company_id
        AND lr.status IN ('approved', 'pending')
        AND v_d BETWEEN lr.start_date AND lr.end_date
      ORDER BY (lr.status = 'approved') DESC
      LIMIT 1;

      IF v_leave_status IS NOT NULL THEN
        v_leave_conflicts := v_leave_conflicts + 1;
        v_conflicts := v_conflicts || jsonb_build_array(
          jsonb_build_object(
            'employee_id', v_emp.id,
            'employee_code', v_emp.employee_code,
            'work_date', v_d,
            'reason', 'LEAVE_CONFLICT',
            'leave_status', v_leave_status
          )
        );
        IF v_skip_leave THEN
          v_skipped := v_skipped + 1;
          CONTINUE;
        END IF;
      END IF;

      BEGIN
        v_saved := public.internal_upsert_employee_schedule(
          v_uid,
          v_emp.id,
          v_d,
          CASE WHEN v_is_off THEN NULL ELSE p_shift_id END,
          NULL,
          v_is_off,
          v_source_type,
          p_note,
          v_overwrite
        );

        IF v_saved.version = 1 THEN
          v_inserted := v_inserted + 1;
        ELSE
          v_updated := v_updated + 1;
        END IF;
      EXCEPTION
        WHEN OTHERS THEN
          IF SQLERRM LIKE 'SCHEDULE_CONFLICT%' OR SQLERRM LIKE 'PERIOD_FINALIZED%' THEN
            v_skipped := v_skipped + 1;
            v_conflicts := v_conflicts || jsonb_build_array(
              jsonb_build_object(
                'employee_id', v_emp.id,
                'employee_code', v_emp.employee_code,
                'work_date', v_d,
                'reason', split_part(SQLERRM, ':', 1),
                'detail', SQLERRM
              )
            );
          ELSE
            RAISE;
          END IF;
      END;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'updated', v_updated,
    'skipped', v_skipped,
    'leave_conflicts', v_leave_conflicts,
    'conflicts', v_conflicts
  );
END;
$$;

-- Copy Schedules Across Periods RPC (shifts by p_target_start - p_source_start days)
CREATE OR REPLACE FUNCTION public.admin_copy_schedules(
  p_source_start date,
  p_source_end date,
  p_target_start date,
  p_employee_ids uuid[] DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_allow_overwrite boolean DEFAULT false,
  p_skip_leave_conflicts boolean DEFAULT true,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_caller_emp_id uuid := public.current_employee_id();
  v_overwrite boolean := COALESCE(p_allow_overwrite, false);
  v_skip_leave boolean := COALESCE(p_skip_leave_conflicts, true);
  v_day_delta integer;
  v_src record;
  v_target_date date;
  v_leave_status text;
  v_saved public.employee_schedules;
  v_copy_note text;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_leave_conflicts integer := 0;
  v_conflicts jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_any_operational_permission('attendance.manage')
       OR public.has_any_operational_permission('schedule.manage')
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_source_start IS NULL OR p_source_end IS NULL OR p_target_start IS NULL
     OR p_source_end < p_source_start
     OR (p_source_end - p_source_start + 1) > 93 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang sumber salin jadwal tidak valid (maks 93 hari).';
  END IF;

  v_day_delta := (p_target_start - p_source_start);
  IF v_day_delta = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal mulai target tidak boleh sama dengan tanggal mulai sumber.';
  END IF;

  IF p_department_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen tidak ditemukan pada perusahaan aktif.';
    END IF;
  END IF;

  v_copy_note := COALESCE(
    NULLIF(btrim(COALESCE(p_note, '')), ''),
    format('Salin jadwal dari %s..%s', p_source_start, p_source_end)
  );

  FOR v_src IN
    SELECT
      es.employee_id,
      e.employee_code,
      es.work_date AS source_date,
      es.shift_id,
      es.is_day_off,
      s.is_active AS shift_is_active
    FROM public.employee_schedules es
    JOIN public.employees e
      ON e.id = es.employee_id
     AND e.company_id = es.company_id
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    LEFT JOIN public.shifts s ON s.id = es.shift_id
    WHERE es.company_id = v_company_id
      AND e.status = 'active'
      AND COALESCE(p.role, 'employee') = 'employee'
      AND es.work_date BETWEEN p_source_start AND p_source_end
      AND (p_employee_ids IS NULL OR cardinality(p_employee_ids) = 0 OR es.employee_id = ANY(p_employee_ids))
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    ORDER BY es.employee_id ASC, es.work_date ASC
  LOOP
    v_target_date := v_src.source_date + v_day_delta;

    IF v_caller_emp_id IS NOT NULL AND v_src.employee_id = v_caller_emp_id THEN
      v_skipped := v_skipped + 1;
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object(
          'employee_id', v_src.employee_id,
          'employee_code', v_src.employee_code,
          'work_date', v_target_date,
          'reason', 'SELF_ASSIGN_FORBIDDEN'
        )
      );
      CONTINUE;
    END IF;

    IF NOT (
      public.is_current_user_super_admin()
      OR public.has_employee_permission('attendance.manage', v_src.employee_id)
      OR public.has_operational_permission('schedule.manage', 'company', v_company_id)
    ) THEN
      v_skipped := v_skipped + 1;
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object(
          'employee_id', v_src.employee_id,
          'employee_code', v_src.employee_code,
          'work_date', v_target_date,
          'reason', 'FORBIDDEN_SCOPE'
        )
      );
      CONTINUE;
    END IF;

    IF NOT v_src.is_day_off AND NOT COALESCE(v_src.shift_is_active, false) THEN
      v_skipped := v_skipped + 1;
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object(
          'employee_id', v_src.employee_id,
          'employee_code', v_src.employee_code,
          'work_date', v_target_date,
          'reason', 'SHIFT_INACTIVE'
        )
      );
      CONTINUE;
    END IF;

    SELECT lr.status INTO v_leave_status
    FROM public.leave_requests lr
    WHERE lr.employee_id = v_src.employee_id
      AND lr.company_id = v_company_id
      AND lr.status IN ('approved', 'pending')
      AND v_target_date BETWEEN lr.start_date AND lr.end_date
    ORDER BY (lr.status = 'approved') DESC
    LIMIT 1;

    IF v_leave_status IS NOT NULL THEN
      v_leave_conflicts := v_leave_conflicts + 1;
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object(
          'employee_id', v_src.employee_id,
          'employee_code', v_src.employee_code,
          'work_date', v_target_date,
          'reason', 'LEAVE_CONFLICT',
          'leave_status', v_leave_status
        )
      );
      IF v_skip_leave THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;
    END IF;

    BEGIN
      v_saved := public.internal_upsert_employee_schedule(
        v_uid,
        v_src.employee_id,
        v_target_date,
        CASE WHEN v_src.is_day_off THEN NULL ELSE v_src.shift_id END,
        NULL,
        v_src.is_day_off,
        'manual',
        v_copy_note,
        v_overwrite
      );

      IF v_saved.version = 1 THEN
        v_inserted := v_inserted + 1;
      ELSE
        v_updated := v_updated + 1;
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        IF SQLERRM LIKE 'SCHEDULE_CONFLICT%' OR SQLERRM LIKE 'PERIOD_FINALIZED%' THEN
          v_skipped := v_skipped + 1;
          v_conflicts := v_conflicts || jsonb_build_array(
            jsonb_build_object(
              'employee_id', v_src.employee_id,
              'employee_code', v_src.employee_code,
              'work_date', v_target_date,
              'reason', split_part(SQLERRM, ':', 1),
              'detail', SQLERRM
            )
          );
        ELSE
          RAISE;
        END IF;
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'updated', v_updated,
    'skipped', v_skipped,
    'leave_conflicts', v_leave_conflicts,
    'conflicts', v_conflicts
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_bulk_assign_schedules(uuid[], uuid, date, date, uuid, boolean, int[], boolean, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_copy_schedules(date, date, date, uuid[], uuid, boolean, boolean, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_bulk_assign_schedules(uuid[], uuid, date, date, uuid, boolean, int[], boolean, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_copy_schedules(date, date, date, uuid[], uuid, boolean, boolean, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. REALTIME PUBLICATION: IDEMPOTENT ADDITION OF public.overtime_requests
-- -----------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'overtime_requests'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.overtime_requests;
    END IF;
  END IF;
END;
$$;
