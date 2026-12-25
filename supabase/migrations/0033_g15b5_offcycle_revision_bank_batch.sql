-- =============================================================================
-- Migration 0033: G15-B.5 Phase A — Off-Cycle Payroll (THR / Bonus / Final
--                 Settlement), Controlled Revision Runs (Append-Only + SoD) &
--                 Synthetic Bank Transfer Batch CSV
-- =============================================================================
-- Scope:
--   - Pillar 3: payroll_offcycle_runs, payroll_offcycle_items,
--     generate_thr_offcycle_run, generate_final_settlement_run,
--     finalize_offcycle_run (immutable once finalized).
--   - Pillar 4: payroll_revision_runs (append-only lineage from finalized
--     payroll_periods, SoD approved_by <> requested_by enforced at CHECK + RPC),
--     payroll_revision_items, create_payroll_revision_run,
--     approve_and_finalize_revision_run.
--   - Synthetic Bank Batch: payroll_bank_batches (simulation_only = true,
--     SHA-256 checksum, append-only) & generate_synthetic_bank_batch.
--
-- Backward compatibility:
--   - Strictly additive; does not alter 0001-0032 or mutate finalized Nov 2026.
--   - All SECURITY DEFINER functions set search_path = ''.
--   - All new tables enable RLS + company_id + composite FKs.
--
-- Rollback notes (manual, non-destructive order if ever needed):
--   1. DROP FUNCTION: generate_synthetic_bank_batch,
--      approve_and_finalize_revision_run, create_payroll_revision_run,
--      finalize_offcycle_run, generate_final_settlement_run,
--      generate_thr_offcycle_run, prevent_bank_batch_mutation,
--      prevent_finalized_revision_item_mutation,
--      prevent_finalized_revision_run_mutation,
--      prevent_finalized_offcycle_item_mutation,
--      prevent_finalized_offcycle_run_mutation.
--   2. DROP TABLE: payroll_bank_batches, payroll_revision_items,
--      payroll_revision_runs, payroll_offcycle_items, payroll_offcycle_runs.
--   3. DROP CONSTRAINT uq_offboardings_id_company ON public.employee_offboardings.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Composite unique key on employee_offboardings for composite FK
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_offboardings_id_company'
      AND connamespace = 'public'::regnamespace
  ) THEN
    ALTER TABLE public.employee_offboardings
      ADD CONSTRAINT uq_offboardings_id_company UNIQUE (id, company_id);
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. Pillar 3: Off-Cycle Payroll Runs & Items (THR, Bonus, Final Settlement)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_offcycle_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  run_type text NOT NULL CHECK (run_type IN ('thr', 'bonus', 'final_settlement')),
  effective_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
  idempotency_key text NOT NULL CHECK (char_length(btrim(idempotency_key)) BETWEEN 4 AND 120),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  total_gross bigint NOT NULL DEFAULT 0 CHECK (total_gross >= 0),
  total_tax bigint NOT NULL DEFAULT 0 CHECK (total_tax >= 0),
  total_net bigint NOT NULL DEFAULT 0 CHECK (total_net >= 0),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  finalized_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_offcycle_runs_id_company UNIQUE (id, company_id),
  CONSTRAINT uq_offcycle_runs_company_idem UNIQUE (company_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_offcycle_runs_company_date
  ON public.payroll_offcycle_runs (company_id, effective_date DESC, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_finalized_offcycle_run_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'finalized' THEN
    RAISE EXCEPTION 'RUN_FINALIZED: Off-cycle payroll run final bersifat immutable.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_offcycle_runs_immutable_final ON public.payroll_offcycle_runs;
CREATE TRIGGER trg_offcycle_runs_immutable_final
  BEFORE UPDATE OR DELETE ON public.payroll_offcycle_runs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_finalized_offcycle_run_mutation();

DROP TRIGGER IF EXISTS trg_offcycle_runs_updated_at ON public.payroll_offcycle_runs;
CREATE TRIGGER trg_offcycle_runs_updated_at
  BEFORE UPDATE ON public.payroll_offcycle_runs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payroll_offcycle_runs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.payroll_offcycle_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  run_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  offboarding_id uuid,
  employee_code_snapshot text NOT NULL,
  name_snapshot text NOT NULL,
  service_months integer NOT NULL DEFAULT 0 CHECK (service_months >= 0),
  prorata_ratio numeric(8,6) NOT NULL DEFAULT 0 CHECK (prorata_ratio >= 0 AND prorata_ratio <= 1),
  base_salary_basis bigint NOT NULL DEFAULT 0 CHECK (base_salary_basis >= 0),
  severance_amount bigint NOT NULL DEFAULT 0 CHECK (severance_amount >= 0),
  service_pay_amount bigint NOT NULL DEFAULT 0 CHECK (service_pay_amount >= 0),
  unused_leave_payout bigint NOT NULL DEFAULT 0 CHECK (unused_leave_payout >= 0),
  gross_amount bigint NOT NULL DEFAULT 0 CHECK (gross_amount >= 0),
  tax_amount bigint NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  net_amount bigint NOT NULL DEFAULT 0 CHECK (net_amount >= 0 AND net_amount = gross_amount - tax_amount),
  calculation_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_offcycle_items_run_emp UNIQUE (run_id, employee_id),
  CONSTRAINT fk_offcycle_items_run_company
    FOREIGN KEY (run_id, company_id) REFERENCES public.payroll_offcycle_runs(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_offcycle_items_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_offcycle_items_offboarding_company
    FOREIGN KEY (offboarding_id, company_id) REFERENCES public.employee_offboardings(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_offcycle_items_run ON public.payroll_offcycle_items (company_id, run_id);
CREATE INDEX IF NOT EXISTS idx_offcycle_items_emp ON public.payroll_offcycle_items (employee_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_finalized_offcycle_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run_id uuid := COALESCE(OLD.run_id, NEW.run_id);
  v_status text;
BEGIN
  SELECT status INTO v_status FROM public.payroll_offcycle_runs WHERE id = v_run_id;
  IF v_status = 'finalized' THEN
    RAISE EXCEPTION 'RUN_FINALIZED: Item off-cycle payroll pada run final bersifat immutable.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_offcycle_items_immutable_final ON public.payroll_offcycle_items;
CREATE TRIGGER trg_offcycle_items_immutable_final
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_offcycle_items
  FOR EACH ROW EXECUTE FUNCTION public.prevent_finalized_offcycle_item_mutation();

DROP TRIGGER IF EXISTS trg_offcycle_items_updated_at ON public.payroll_offcycle_items;
CREATE TRIGGER trg_offcycle_items_updated_at
  BEFORE UPDATE ON public.payroll_offcycle_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payroll_offcycle_items ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.employee_has_finalized_offcycle_item(p_run_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.payroll_offcycle_runs r
    JOIN public.payroll_offcycle_items oi ON oi.run_id = r.id
    WHERE r.id = p_run_id
      AND r.status = 'finalized'
      AND oi.employee_id = public.current_employee_id()
  );
$$;

DROP POLICY IF EXISTS offcycle_runs_select_scoped ON public.payroll_offcycle_runs;
CREATE POLICY offcycle_runs_select_scoped ON public.payroll_offcycle_runs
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
        status = 'finalized'
        AND public.is_active_employee()
        AND public.employee_has_finalized_offcycle_item(id)
      )
    )
  );

DROP POLICY IF EXISTS offcycle_items_select_scoped ON public.payroll_offcycle_items;
CREATE POLICY offcycle_items_select_scoped ON public.payroll_offcycle_items
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (
        company_id = public.current_active_company_id()
        AND (
          public.is_current_user_super_admin()
          OR public.has_employee_permission('payroll.view', employee_id)
          OR public.has_employee_permission('payroll.manage', employee_id)
          OR public.has_employee_permission('payroll.approve', employee_id)
        )
      )
      OR (
        public.is_active_employee()
        AND employee_id = public.current_employee_id()
        AND EXISTS (
          SELECT 1 FROM public.payroll_offcycle_runs r
          WHERE r.id = payroll_offcycle_items.run_id
            AND r.status = 'finalized'
        )
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Pillar 4: Controlled Post-Finalization Revision Runs (Append-Only + SoD)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_revision_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  source_period_id uuid NOT NULL,
  revision_no integer NOT NULL CHECK (revision_no >= 1),
  revision_type text NOT NULL CHECK (revision_type IN ('supplement', 'reversal', 'correction')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) >= 10 AND char_length(btrim(reason)) <= 500),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'rejected')),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  idempotency_key text NOT NULL CHECK (char_length(btrim(idempotency_key)) BETWEEN 4 AND 120),
  total_delta_gross bigint NOT NULL DEFAULT 0,
  total_delta_deduction bigint NOT NULL DEFAULT 0,
  total_delta_net bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_revision_runs_id_company UNIQUE (id, company_id),
  CONSTRAINT uq_revision_runs_period_no UNIQUE (source_period_id, revision_no),
  CONSTRAINT uq_revision_runs_company_idem UNIQUE (company_id, idempotency_key),
  CONSTRAINT chk_revision_runs_sod CHECK (approved_by IS NULL OR approved_by <> requested_by),
  CONSTRAINT fk_revision_runs_period_company
    FOREIGN KEY (source_period_id, company_id) REFERENCES public.payroll_periods(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_revision_runs_company_period
  ON public.payroll_revision_runs (company_id, source_period_id, revision_no DESC);

CREATE OR REPLACE FUNCTION public.prevent_finalized_revision_run_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'finalized' THEN
    RAISE EXCEPTION 'REVISION_FINALIZED: Revision payroll run final bersifat immutable.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_revision_runs_immutable_final ON public.payroll_revision_runs;
CREATE TRIGGER trg_revision_runs_immutable_final
  BEFORE UPDATE OR DELETE ON public.payroll_revision_runs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_finalized_revision_run_mutation();

DROP TRIGGER IF EXISTS trg_revision_runs_updated_at ON public.payroll_revision_runs;
CREATE TRIGGER trg_revision_runs_updated_at
  BEFORE UPDATE ON public.payroll_revision_runs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payroll_revision_runs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.payroll_revision_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  revision_run_id uuid NOT NULL,
  source_record_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  employee_code_snapshot text NOT NULL,
  name_snapshot text NOT NULL,
  delta_gross bigint NOT NULL DEFAULT 0,
  delta_deduction bigint NOT NULL DEFAULT 0,
  delta_net bigint NOT NULL DEFAULT 0 CHECK (delta_net = delta_gross - delta_deduction),
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_revision_items_run_emp UNIQUE (revision_run_id, employee_id),
  CONSTRAINT fk_revision_items_run_company
    FOREIGN KEY (revision_run_id, company_id) REFERENCES public.payroll_revision_runs(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_revision_items_record_company
    FOREIGN KEY (source_record_id, company_id) REFERENCES public.payroll_records(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_revision_items_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_revision_items_run ON public.payroll_revision_items (company_id, revision_run_id);

CREATE OR REPLACE FUNCTION public.prevent_finalized_revision_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rev_id uuid := COALESCE(OLD.revision_run_id, NEW.revision_run_id);
  v_status text;
BEGIN
  SELECT status INTO v_status FROM public.payroll_revision_runs WHERE id = v_rev_id;
  IF v_status = 'finalized' THEN
    RAISE EXCEPTION 'REVISION_FINALIZED: Item revisi payroll final bersifat immutable.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_revision_items_immutable_final ON public.payroll_revision_items;
CREATE TRIGGER trg_revision_items_immutable_final
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_revision_items
  FOR EACH ROW EXECUTE FUNCTION public.prevent_finalized_revision_item_mutation();

ALTER TABLE public.payroll_revision_items ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.employee_has_finalized_revision_item(p_revision_run_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.payroll_revision_runs rr
    JOIN public.payroll_revision_items ri ON ri.revision_run_id = rr.id
    WHERE rr.id = p_revision_run_id
      AND rr.status = 'finalized'
      AND ri.employee_id = public.current_employee_id()
  );
$$;

DROP POLICY IF EXISTS revision_runs_select_scoped ON public.payroll_revision_runs;
CREATE POLICY revision_runs_select_scoped ON public.payroll_revision_runs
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
        status = 'finalized'
        AND public.is_active_employee()
        AND public.employee_has_finalized_revision_item(id)
      )
    )
  );

DROP POLICY IF EXISTS revision_items_select_scoped ON public.payroll_revision_items;
CREATE POLICY revision_items_select_scoped ON public.payroll_revision_items
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (
        company_id = public.current_active_company_id()
        AND (
          public.is_current_user_super_admin()
          OR public.has_employee_permission('payroll.view', employee_id)
          OR public.has_employee_permission('payroll.manage', employee_id)
          OR public.has_employee_permission('payroll.approve', employee_id)
        )
      )
      OR (
        public.is_active_employee()
        AND employee_id = public.current_employee_id()
        AND EXISTS (
          SELECT 1 FROM public.payroll_revision_runs rr
          WHERE rr.id = payroll_revision_items.revision_run_id
            AND rr.status = 'finalized'
        )
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 3. Synthetic Bank Transfer Batch CSV (SIMULATION_ONLY, Append-Only, SHA-256)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_bank_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  source_type text NOT NULL CHECK (source_type IN ('regular', 'offcycle', 'revision')),
  source_id uuid NOT NULL,
  currency text NOT NULL DEFAULT 'IDR',
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  total_transfer_amount bigint NOT NULL DEFAULT 0 CHECK (total_transfer_amount >= 0),
  csv_payload text NOT NULL,
  payload_sha256 text NOT NULL CHECK (char_length(payload_sha256) = 64),
  simulation_only boolean NOT NULL DEFAULT true CHECK (simulation_only = true),
  idempotency_key text NOT NULL CHECK (char_length(btrim(idempotency_key)) BETWEEN 4 AND 120),
  generated_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_bank_batches_company_idem UNIQUE (company_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_bank_batches_company_source
  ON public.payroll_bank_batches (company_id, source_type, source_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_bank_batch_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'BANK_BATCH_IMMUTABLE: Log batch transfer bank simulasi bersifat append-only.';
END;
$$;

DROP TRIGGER IF EXISTS trg_bank_batches_append_only ON public.payroll_bank_batches;
CREATE TRIGGER trg_bank_batches_append_only
  BEFORE UPDATE OR DELETE ON public.payroll_bank_batches
  FOR EACH ROW EXECUTE FUNCTION public.prevent_bank_batch_mutation();

ALTER TABLE public.payroll_bank_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bank_batches_select_scoped ON public.payroll_bank_batches;
CREATE POLICY bank_batches_select_scoped ON public.payroll_bank_batches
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

-- -----------------------------------------------------------------------------
-- 4. RPCs — Off-Cycle THR, Final Settlement, Finalize
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_thr_offcycle_run(
  p_company_id uuid,
  p_effective_date date,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.payroll_offcycle_runs;
  v_run_id uuid;
  v_emp record;
  v_comp public.salary_components;
  v_first_start date;
  v_months integer;
  v_ratio numeric(8,6);
  v_basis bigint;
  v_gross bigint;
  v_stat jsonb;
  v_tax bigint;
  v_net bigint;
  v_tot_gross bigint := 0;
  v_tot_tax bigint := 0;
  v_tot_net bigint := 0;
  v_items_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin membuat off-cycle THR pada perusahaan ini.';
  END IF;

  IF p_effective_date IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif THR wajib diisi.';
  END IF;
  IF char_length(btrim(COALESCE(p_idempotency_key, ''))) < 4 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: idempotency_key minimal 4 karakter.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('offcycle:' || p_company_id::text || ':thr:' || btrim(p_idempotency_key)));

  SELECT * INTO v_existing
  FROM public.payroll_offcycle_runs
  WHERE company_id = p_company_id AND idempotency_key = btrim(p_idempotency_key);

  IF FOUND THEN
    RETURN jsonb_build_object(
      'replayed', true,
      'run_id', v_existing.id,
      'run_type', v_existing.run_type,
      'status', v_existing.status,
      'total_gross', v_existing.total_gross,
      'total_tax', v_existing.total_tax,
      'total_net', v_existing.total_net
    );
  END IF;

  INSERT INTO public.payroll_offcycle_runs (
    company_id, run_type, effective_date, status, idempotency_key, note, created_by
  ) VALUES (
    p_company_id, 'thr', p_effective_date, 'draft', btrim(p_idempotency_key),
    'Simulasi THR proporsional berbasis masa kerja (non-filing)', auth.uid()
  )
  RETURNING id INTO v_run_id;

  FOR v_emp IN
    SELECT e.id, e.employee_code, e.full_name, e.hire_date
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = p_company_id
      AND e.status = 'active'
      AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= p_effective_date
    ORDER BY e.employee_code ASC
  LOOP
    SELECT * INTO v_comp
    FROM public.salary_components sc
    WHERE sc.employee_id = v_emp.id
      AND sc.company_id = p_company_id
      AND sc.effective_from <= p_effective_date
    ORDER BY sc.effective_from DESC
    LIMIT 1;

    IF v_comp.id IS NULL THEN
      CONTINUE;
    END IF;

    -- Derive continuous service start from earliest active/completed contract or hire_date
    SELECT COALESCE(MIN(ec.valid_from), v_emp.hire_date) INTO v_first_start
    FROM public.employee_contracts ec
    WHERE ec.employee_id = v_emp.id
      AND ec.company_id = p_company_id
      AND ec.status IN ('active', 'expired');

    -- Complete months of service (Permenaker 6/2016: <1m = 0, 1..11m = m/12, >=12m = 1.0)
    v_months := GREATEST(0, (
      (EXTRACT(YEAR FROM age(p_effective_date, v_first_start))::integer * 12)
      + EXTRACT(MONTH FROM age(p_effective_date, v_first_start))::integer
    ));

    IF v_months < 1 THEN
      v_ratio := 0.000000;
    ELSIF v_months >= 12 THEN
      v_ratio := 1.000000;
    ELSE
      v_ratio := ROUND(v_months::numeric / 12.0, 6);
    END IF;

    v_basis := v_comp.base_salary + v_comp.fixed_allowance;
    v_gross := ROUND(v_basis::numeric * v_ratio)::bigint;

    IF v_gross > 0 THEN
      v_stat := public.calculate_statutory_deductions(
        p_company_id, v_emp.id, v_gross, 0, date_trunc('month', p_effective_date)::date
      );
      v_tax := LEAST(v_gross, COALESCE((v_stat->>'pph21_amount')::bigint, 0));
    ELSE
      v_stat := jsonb_build_object('note', 'Masa kerja < 1 bulan, THR = 0');
      v_tax := 0;
    END IF;

    v_net := v_gross - v_tax;

    INSERT INTO public.payroll_offcycle_items (
      company_id, run_id, employee_id, employee_code_snapshot, name_snapshot,
      service_months, prorata_ratio, base_salary_basis,
      gross_amount, tax_amount, net_amount, calculation_snapshot
    ) VALUES (
      p_company_id, v_run_id, v_emp.id, v_emp.employee_code, v_emp.full_name,
      v_months, v_ratio, v_basis,
      v_gross, v_tax, v_net,
      jsonb_build_object('service_start', v_first_start, 'statutory', v_stat)
    );

    v_tot_gross := v_tot_gross + v_gross;
    v_tot_tax := v_tot_tax + v_tax;
    v_tot_net := v_tot_net + v_net;
    v_items_count := v_items_count + 1;
  END LOOP;

  UPDATE public.payroll_offcycle_runs
  SET total_gross = v_tot_gross, total_tax = v_tot_tax, total_net = v_tot_net
  WHERE id = v_run_id;

  RETURN jsonb_build_object(
    'replayed', false,
    'run_id', v_run_id,
    'run_type', 'thr',
    'status', 'draft',
    'items_count', v_items_count,
    'total_gross', v_tot_gross,
    'total_tax', v_tot_tax,
    'total_net', v_tot_net
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_final_settlement_run(
  p_company_id uuid,
  p_offboarding_id uuid,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.payroll_offcycle_runs;
  v_off public.employee_offboardings;
  v_emp public.employees;
  v_comp public.salary_components;
  v_first_start date;
  v_months integer;
  v_years integer;
  v_basis bigint;
  v_severance bigint := 0;
  v_service_pay bigint := 0;
  v_unused_leave_days numeric := 0;
  v_unused_leave_payout bigint := 0;
  v_gross bigint;
  v_stat jsonb;
  v_tax bigint;
  v_net bigint;
  v_run_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin membuat final settlement pada perusahaan ini.';
  END IF;

  IF char_length(btrim(COALESCE(p_idempotency_key, ''))) < 4 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: idempotency_key minimal 4 karakter.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('offcycle:' || p_company_id::text || ':settlement:' || COALESCE(p_offboarding_id::text, btrim(p_idempotency_key))));

  SELECT * INTO v_existing
  FROM public.payroll_offcycle_runs
  WHERE company_id = p_company_id AND idempotency_key = btrim(p_idempotency_key);

  IF FOUND THEN
    RETURN jsonb_build_object(
      'replayed', true,
      'run_id', v_existing.id,
      'run_type', v_existing.run_type,
      'status', v_existing.status,
      'total_gross', v_existing.total_gross,
      'total_tax', v_existing.total_tax,
      'total_net', v_existing.total_net
    );
  END IF;

  SELECT * INTO v_off
  FROM public.employee_offboardings
  WHERE id = p_offboarding_id AND company_id = p_company_id;

  IF v_off.id IS NULL THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Data offboarding tidak ditemukan pada perusahaan ini.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payroll_offcycle_items oi
    WHERE oi.offboarding_id = p_offboarding_id AND oi.company_id = p_company_id
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_SETTLEMENT: Offboarding ini sudah memiliki run final settlement.';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_off.employee_id AND company_id = p_company_id;

  SELECT * INTO v_comp
  FROM public.salary_components sc
  WHERE sc.employee_id = v_emp.id AND sc.company_id = p_company_id
  ORDER BY sc.effective_from DESC
  LIMIT 1;

  v_basis := COALESCE(v_comp.base_salary, 0) + COALESCE(v_comp.fixed_allowance, 0);

  SELECT COALESCE(MIN(ec.valid_from), v_emp.hire_date) INTO v_first_start
  FROM public.employee_contracts ec
  WHERE ec.employee_id = v_emp.id AND ec.company_id = p_company_id;

  v_months := GREATEST(0, (
    (EXTRACT(YEAR FROM age(v_off.effective_date, v_first_start))::integer * 12)
    + EXTRACT(MONTH FROM age(v_off.effective_date, v_first_start))::integer
  ));
  v_years := FLOOR(v_months / 12.0)::integer;

  -- Simulated PP 35/2021 baseline severance & service pay tiers (non-filing simulation)
  v_severance := v_basis * LEAST(9, GREATEST(1, v_years + 1));
  v_service_pay := CASE WHEN v_years >= 3 THEN v_basis * LEAST(10, 2 + FLOOR((v_years - 3) / 3.0)::integer) ELSE 0 END;

  -- Positive unused leave ledger balance payout (daily basis = basis / 22)
  SELECT GREATEST(0, COALESCE(SUM(lbl.delta_days), 0)) INTO v_unused_leave_days
  FROM public.leave_balance_ledger lbl
  WHERE lbl.employee_id = v_emp.id AND lbl.company_id = p_company_id;

  v_unused_leave_payout := ROUND((v_basis::numeric / 22.0) * v_unused_leave_days)::bigint;
  v_gross := v_severance + v_service_pay + v_unused_leave_payout;

  IF v_gross > 0 THEN
    v_stat := public.calculate_statutory_deductions(
      p_company_id, v_emp.id, v_gross, 0, date_trunc('month', v_off.effective_date)::date
    );
    v_tax := LEAST(v_gross, COALESCE((v_stat->>'pph21_amount')::bigint, 0));
  ELSE
    v_stat := '{}'::jsonb;
    v_tax := 0;
  END IF;

  v_net := v_gross - v_tax;

  INSERT INTO public.payroll_offcycle_runs (
    company_id, run_type, effective_date, status, idempotency_key, note,
    total_gross, total_tax, total_net, created_by
  ) VALUES (
    p_company_id, 'final_settlement', v_off.effective_date, 'draft', btrim(p_idempotency_key),
    'Final settlement simulasi offboarding: ' || v_emp.employee_code,
    v_gross, v_tax, v_net, auth.uid()
  )
  RETURNING id INTO v_run_id;

  INSERT INTO public.payroll_offcycle_items (
    company_id, run_id, employee_id, offboarding_id, employee_code_snapshot, name_snapshot,
    service_months, prorata_ratio, base_salary_basis,
    severance_amount, service_pay_amount, unused_leave_payout,
    gross_amount, tax_amount, net_amount, calculation_snapshot
  ) VALUES (
    p_company_id, v_run_id, v_emp.id, v_off.id, v_emp.employee_code, v_emp.full_name,
    v_months, 1.000000, v_basis,
    v_severance, v_service_pay, v_unused_leave_payout,
    v_gross, v_tax, v_net,
    jsonb_build_object(
      'service_start', v_first_start,
      'service_years', v_years,
      'unused_leave_days', v_unused_leave_days,
      'statutory', v_stat
    )
  );

  RETURN jsonb_build_object(
    'replayed', false,
    'run_id', v_run_id,
    'run_type', 'final_settlement',
    'status', 'draft',
    'offboarding_id', v_off.id,
    'severance_amount', v_severance,
    'service_pay_amount', v_service_pay,
    'unused_leave_payout', v_unused_leave_payout,
    'total_gross', v_gross,
    'total_tax', v_tax,
    'total_net', v_net
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_offcycle_run(p_run_id uuid)
RETURNS public.payroll_offcycle_runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run public.payroll_offcycle_runs;
  v_final public.payroll_offcycle_runs;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_run FROM public.payroll_offcycle_runs WHERE id = p_run_id;
  IF v_run.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Off-cycle run tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_run.company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.approve', 'company', v_run.company_id)
       OR public.has_operational_permission('payroll.manage', 'company', v_run.company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin finalisasi off-cycle run perusahaan ini.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('offcycle_finalize:' || v_run.company_id::text || ':' || p_run_id::text));

  SELECT * INTO v_run FROM public.payroll_offcycle_runs WHERE id = p_run_id FOR UPDATE;
  IF v_run.status = 'finalized' THEN
    RAISE EXCEPTION 'RUN_FINALIZED: Off-cycle payroll run sudah final.';
  END IF;

  UPDATE public.payroll_offcycle_runs
  SET status = 'finalized', finalized_by = auth.uid(), finalized_at = now()
  WHERE id = p_run_id
  RETURNING * INTO v_final;

  RETURN v_final;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPCs — Controlled Revision Run (Append-Only + PostgreSQL SoD)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_payroll_revision_run(
  p_company_id uuid,
  p_source_period_id uuid,
  p_revision_type text,
  p_reason text,
  p_idempotency_key text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.payroll_revision_runs;
  v_period public.payroll_periods;
  v_next_no integer;
  v_rev_id uuid;
  v_item jsonb;
  v_emp_id uuid;
  v_src_rec public.payroll_records;
  v_dg bigint;
  v_dd bigint;
  v_dn bigint;
  v_tot_dg bigint := 0;
  v_tot_dd bigint := 0;
  v_tot_dn bigint := 0;
  v_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin membuat revisi payroll pada perusahaan ini.';
  END IF;

  IF char_length(btrim(COALESCE(p_reason, ''))) < 10 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan revisi wajib minimal 10 karakter.';
  END IF;
  IF char_length(btrim(COALESCE(p_idempotency_key, ''))) < 4 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: idempotency_key minimal 4 karakter.';
  END IF;
  IF jsonb_typeof(COALESCE(p_items, '[]'::jsonb)) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Daftar item revisi tidak boleh kosong.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll_rev:' || p_company_id::text || ':' || p_source_period_id::text));

  SELECT * INTO v_existing
  FROM public.payroll_revision_runs
  WHERE company_id = p_company_id AND idempotency_key = btrim(p_idempotency_key);

  IF FOUND THEN
    RETURN jsonb_build_object(
      'replayed', true,
      'revision_run_id', v_existing.id,
      'revision_no', v_existing.revision_no,
      'status', v_existing.status,
      'total_delta_net', v_existing.total_delta_net
    );
  END IF;

  SELECT * INTO v_period
  FROM public.payroll_periods
  WHERE id = p_source_period_id AND company_id = p_company_id;

  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Periode payroll sumber tidak ditemukan pada perusahaan ini.';
  END IF;
  IF v_period.status <> 'finalized' THEN
    RAISE EXCEPTION 'SOURCE_NOT_FINALIZED: Revisi terkontrol hanya berlaku pada periode payroll yang sudah finalized.';
  END IF;

  SELECT COALESCE(MAX(revision_no), 0) + 1 INTO v_next_no
  FROM public.payroll_revision_runs
  WHERE source_period_id = p_source_period_id;

  INSERT INTO public.payroll_revision_runs (
    company_id, source_period_id, revision_no, revision_type, reason,
    status, requested_by, idempotency_key
  ) VALUES (
    p_company_id, p_source_period_id, v_next_no, p_revision_type, btrim(p_reason),
    'draft', auth.uid(), btrim(p_idempotency_key)
  )
  RETURNING id INTO v_rev_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_emp_id := (v_item->>'employee_id')::uuid;
    SELECT * INTO v_src_rec
    FROM public.payroll_records
    WHERE period_id = p_source_period_id AND employee_id = v_emp_id AND company_id = p_company_id;

    IF v_src_rec.id IS NULL THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Record karyawan sumber tidak ditemukan pada periode ini.';
    END IF;

    v_dg := COALESCE((v_item->>'delta_gross')::bigint, 0);
    v_dd := COALESCE((v_item->>'delta_deduction')::bigint, 0);
    v_dn := v_dg - v_dd;

    INSERT INTO public.payroll_revision_items (
      company_id, revision_run_id, source_record_id, employee_id,
      employee_code_snapshot, name_snapshot,
      delta_gross, delta_deduction, delta_net, note
    ) VALUES (
      p_company_id, v_rev_id, v_src_rec.id, v_emp_id,
      v_src_rec.employee_code_snapshot, v_src_rec.name_snapshot,
      v_dg, v_dd, v_dn, v_item->>'note'
    );

    v_tot_dg := v_tot_dg + v_dg;
    v_tot_dd := v_tot_dd + v_dd;
    v_tot_dn := v_tot_dn + v_dn;
    v_count := v_count + 1;
  END LOOP;

  UPDATE public.payroll_revision_runs
  SET total_delta_gross = v_tot_dg, total_delta_deduction = v_tot_dd, total_delta_net = v_tot_dn
  WHERE id = v_rev_id;

  RETURN jsonb_build_object(
    'replayed', false,
    'revision_run_id', v_rev_id,
    'source_period_id', p_source_period_id,
    'revision_no', v_next_no,
    'status', 'draft',
    'items_count', v_count,
    'total_delta_gross', v_tot_dg,
    'total_delta_deduction', v_tot_dd,
    'total_delta_net', v_tot_dn
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_and_finalize_revision_run(p_revision_run_id uuid)
RETURNS public.payroll_revision_runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rev public.payroll_revision_runs;
  v_final public.payroll_revision_runs;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_rev FROM public.payroll_revision_runs WHERE id = p_revision_run_id;
  IF v_rev.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Revision payroll run tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_rev.company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.approve', 'company', v_rev.company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin menyetujui revisi payroll pada perusahaan ini.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll_rev_approve:' || v_rev.company_id::text || ':' || p_revision_run_id::text));

  SELECT * INTO v_rev FROM public.payroll_revision_runs WHERE id = p_revision_run_id FOR UPDATE;
  IF v_rev.status = 'finalized' THEN
    RAISE EXCEPTION 'REVISION_FINALIZED: Revision payroll run sudah final.';
  END IF;
  IF v_rev.status = 'rejected' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Revision payroll run sudah ditolak.';
  END IF;

  -- Segregation of Duties (SoD): approver MUST differ from requester
  IF v_rev.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'SOD_VIOLATION: Pemohon revisi payroll tidak diperbolehkan menyetujui revisinya sendiri.';
  END IF;

  UPDATE public.payroll_revision_runs
  SET status = 'finalized', approved_by = auth.uid(), approved_at = now()
  WHERE id = p_revision_run_id
  RETURNING * INTO v_final;

  RETURN v_final;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. RPC — Synthetic Bank Transfer Batch CSV (SIMULATION_ONLY + SHA-256)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_synthetic_bank_batch(
  p_company_id uuid,
  p_source_type text,
  p_source_id uuid,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.payroll_bank_batches;
  v_co public.companies;
  v_status text;
  v_csv text := 'mode,company_code,currency,employee_code,employee_name,transfer_amount,reference';
  v_row_count integer := 0;
  v_total_amt bigint := 0;
  v_rec record;
  v_sha text;
  v_batch_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
       OR public.has_operational_permission('payroll.approve', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin membuat bank transfer batch pada perusahaan ini.';
  END IF;

  IF char_length(btrim(COALESCE(p_idempotency_key, ''))) < 4 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: idempotency_key minimal 4 karakter.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bank_batch:' || p_company_id::text || ':' || p_source_type || ':' || p_source_id::text));

  SELECT * INTO v_existing
  FROM public.payroll_bank_batches
  WHERE company_id = p_company_id AND idempotency_key = btrim(p_idempotency_key);

  IF FOUND THEN
    RETURN jsonb_build_object(
      'replayed', true,
      'batch_id', v_existing.id,
      'row_count', v_existing.row_count,
      'total_transfer_amount', v_existing.total_transfer_amount,
      'payload_sha256', v_existing.payload_sha256,
      'simulation_only', v_existing.simulation_only,
      'csv_payload', v_existing.csv_payload
    );
  END IF;

  SELECT * INTO v_co FROM public.companies WHERE id = p_company_id;

  IF p_source_type = 'regular' THEN
    SELECT status INTO v_status FROM public.payroll_periods WHERE id = p_source_id AND company_id = p_company_id;
    IF v_status IS NULL THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Periode payroll tidak ditemukan pada perusahaan ini.'; END IF;
    IF v_status <> 'finalized' THEN RAISE EXCEPTION 'SOURCE_NOT_FINALIZED: Bank batch hanya dapat dibuat dari payroll berstatus finalized.'; END IF;

    FOR v_rec IN
      SELECT employee_code_snapshot AS code, name_snapshot AS name, net AS amt
      FROM public.payroll_records
      WHERE period_id = p_source_id AND company_id = p_company_id AND net > 0
      ORDER BY employee_code_snapshot ASC
    LOOP
      v_csv := v_csv || E'\n' || format('SIMULATION_ONLY,%s,%s,%s,"%s",%s,REG-%s', v_co.code, v_co.currency, v_rec.code, replace(v_rec.name, '"', '""'), v_rec.amt, left(p_source_id::text, 8));
      v_row_count := v_row_count + 1;
      v_total_amt := v_total_amt + v_rec.amt;
    END LOOP;

  ELSIF p_source_type = 'offcycle' THEN
    SELECT status INTO v_status FROM public.payroll_offcycle_runs WHERE id = p_source_id AND company_id = p_company_id;
    IF v_status IS NULL THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Off-cycle run tidak ditemukan pada perusahaan ini.'; END IF;
    IF v_status <> 'finalized' THEN RAISE EXCEPTION 'SOURCE_NOT_FINALIZED: Bank batch hanya dapat dibuat dari off-cycle run berstatus finalized.'; END IF;

    FOR v_rec IN
      SELECT employee_code_snapshot AS code, name_snapshot AS name, net_amount AS amt
      FROM public.payroll_offcycle_items
      WHERE run_id = p_source_id AND company_id = p_company_id AND net_amount > 0
      ORDER BY employee_code_snapshot ASC
    LOOP
      v_csv := v_csv || E'\n' || format('SIMULATION_ONLY,%s,%s,%s,"%s",%s,OFF-%s', v_co.code, v_co.currency, v_rec.code, replace(v_rec.name, '"', '""'), v_rec.amt, left(p_source_id::text, 8));
      v_row_count := v_row_count + 1;
      v_total_amt := v_total_amt + v_rec.amt;
    END LOOP;

  ELSIF p_source_type = 'revision' THEN
    SELECT status INTO v_status FROM public.payroll_revision_runs WHERE id = p_source_id AND company_id = p_company_id;
    IF v_status IS NULL THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Revision run tidak ditemukan pada perusahaan ini.'; END IF;
    IF v_status <> 'finalized' THEN RAISE EXCEPTION 'SOURCE_NOT_FINALIZED: Bank batch hanya dapat dibuat dari revision run berstatus finalized.'; END IF;

    FOR v_rec IN
      SELECT employee_code_snapshot AS code, name_snapshot AS name, delta_net AS amt
      FROM public.payroll_revision_items
      WHERE revision_run_id = p_source_id AND company_id = p_company_id AND delta_net > 0
      ORDER BY employee_code_snapshot ASC
    LOOP
      v_csv := v_csv || E'\n' || format('SIMULATION_ONLY,%s,%s,%s,"%s",%s,REV-%s', v_co.code, v_co.currency, v_rec.code, replace(v_rec.name, '"', '""'), v_rec.amt, left(p_source_id::text, 8));
      v_row_count := v_row_count + 1;
      v_total_amt := v_total_amt + v_rec.amt;
    END LOOP;

  ELSE
    RAISE EXCEPTION 'VALIDATION_FAILED: source_type tidak valid: %', p_source_type;
  END IF;

  v_sha := encode(extensions.digest(v_csv, 'sha256'), 'hex');

  INSERT INTO public.payroll_bank_batches (
    company_id, source_type, source_id, currency, row_count, total_transfer_amount,
    csv_payload, payload_sha256, simulation_only, idempotency_key, generated_by
  ) VALUES (
    p_company_id, p_source_type, p_source_id, v_co.currency, v_row_count, v_total_amt,
    v_csv, v_sha, true, btrim(p_idempotency_key), auth.uid()
  )
  RETURNING id INTO v_batch_id;

  RETURN jsonb_build_object(
    'replayed', false,
    'batch_id', v_batch_id,
    'source_type', p_source_type,
    'source_id', p_source_id,
    'currency', v_co.currency,
    'row_count', v_row_count,
    'total_transfer_amount', v_total_amt,
    'payload_sha256', v_sha,
    'simulation_only', true,
    'csv_payload', v_csv
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Explicit execute grants (least privilege)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.employee_has_finalized_offcycle_item(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.employee_has_finalized_revision_item(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.generate_thr_offcycle_run(uuid, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.generate_final_settlement_run(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_offcycle_run(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_payroll_revision_run(uuid, uuid, text, text, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_and_finalize_revision_run(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.generate_synthetic_bank_batch(uuid, text, uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.employee_has_finalized_offcycle_item(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.employee_has_finalized_revision_item(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_thr_offcycle_run(uuid, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_final_settlement_run(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_offcycle_run(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_payroll_revision_run(uuid, uuid, text, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_and_finalize_revision_run(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_synthetic_bank_batch(uuid, text, uuid, text) TO authenticated;
