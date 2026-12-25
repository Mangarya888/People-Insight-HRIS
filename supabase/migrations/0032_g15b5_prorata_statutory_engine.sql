-- =============================================================================
-- Migration 0032: G15-B.5 Batch 1 — Prorata, Attendance Lock Integration &
--                 Multi-Country Statutory Engine (ID PPh 21 TER + BPJS & SG Sim)
-- =============================================================================
-- Scope:
--   - Pillar 1: Effective-dated contract prorata (employee_contracts &
--     employee_offboardings from 0030) + attendance_locked_periods &
--     post_lock_adjustment_queue consumption (from 0031).
--   - Pillar 2: Synthetic employee tax/social profiles (employee_tax_profiles),
--     data-driven rule sets (statutory_rule_sets) & PP 58/2023 TER A/B/C
--     brackets (pph21_ter_brackets), itemized payroll_statutory_breakdowns
--     (immutable once finalized), and multi-country calculation RPCs
--     (ID: PPh 21 TER gross/gross_up + BPJS Kes/TK caps; SG: CPF-equivalent sim).
--
-- Backward compatibility:
--   - Strictly additive; preserves all G15-B.1 RPC signatures and payroll_records
--     CHECK constraints; does NOT mutate existing finalized Nov 2026 periods.
--   - All SECURITY DEFINER functions set search_path = ''.
--   - All new tables enable RLS + company_id + composite FKs.
--
-- Rollback notes (manual, non-destructive order if ever needed):
--   1. Restore finalize_payroll body from migration 0027.
--   2. DROP FUNCTION: compute_payroll_period_statutory,
--      calculate_statutory_deductions, calculate_employee_prorata,
--      upsert_employee_tax_profile, prevent_finalized_statutory_breakdown_mutation.
--   3. DROP TABLE: payroll_statutory_breakdowns, pph21_ter_brackets,
--      statutory_rule_sets, employee_tax_profiles.
--   4. DROP COLUMN applied_payroll_period_id, applied_at FROM post_lock_adjustment_queue.
--   5. DROP CONSTRAINT uq_payroll_records_id_company, uq_payroll_periods_id_company.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Composite unique keys on payroll_periods & payroll_records + queue audit link
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_payroll_periods_id_company'
      AND connamespace = 'public'::regnamespace
  ) THEN
    ALTER TABLE public.payroll_periods
      ADD CONSTRAINT uq_payroll_periods_id_company UNIQUE (id, company_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_payroll_records_id_company'
      AND connamespace = 'public'::regnamespace
  ) THEN
    ALTER TABLE public.payroll_records
      ADD CONSTRAINT uq_payroll_records_id_company UNIQUE (id, company_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'post_lock_adjustment_queue'
      AND column_name = 'applied_payroll_period_id'
  ) THEN
    ALTER TABLE public.post_lock_adjustment_queue
      ADD COLUMN applied_payroll_period_id uuid,
      ADD COLUMN applied_at timestamptz;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_post_lock_applied_period_company'
      AND connamespace = 'public'::regnamespace
  ) THEN
    ALTER TABLE public.post_lock_adjustment_queue
      ADD CONSTRAINT fk_post_lock_applied_period_company
      FOREIGN KEY (applied_payroll_period_id, company_id)
      REFERENCES public.payroll_periods(id, company_id) ON DELETE RESTRICT;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Synthetic Employee Tax & Social Security Profiles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_tax_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL UNIQUE,
  country_code text NOT NULL CHECK (country_code IN ('ID', 'SG')),
  ptkp_status text NOT NULL DEFAULT 'TK/0'
    CHECK (ptkp_status IN ('TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3')),
  tax_method text NOT NULL DEFAULT 'gross' CHECK (tax_method IN ('gross', 'gross_up')),
  has_npwp boolean NOT NULL DEFAULT true,
  bpjs_kesehatan_active boolean NOT NULL DEFAULT true,
  bpjs_tk_active boolean NOT NULL DEFAULT true,
  jkk_risk_rate numeric(6,4) NOT NULL DEFAULT 0.0024 CHECK (jkk_risk_rate >= 0 AND jkk_risk_rate <= 0.0500),
  sg_residency_status text NOT NULL DEFAULT 'citizen'
    CHECK (sg_residency_status IN ('citizen', 'pr', 'foreigner')),
  effective_from date NOT NULL DEFAULT '2025-01-01'::date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_tax_profiles_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_employee_tax_profiles_company
  ON public.employee_tax_profiles (company_id, country_code);

DROP TRIGGER IF EXISTS trg_employee_tax_profiles_updated_at ON public.employee_tax_profiles;
CREATE TRIGGER trg_employee_tax_profiles_updated_at
  BEFORE UPDATE ON public.employee_tax_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.employee_tax_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS employee_tax_profiles_select_scoped ON public.employee_tax_profiles;
CREATE POLICY employee_tax_profiles_select_scoped ON public.employee_tax_profiles
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.is_current_user_super_admin()
          OR public.has_employee_permission('payroll.manage', employee_id)
          OR public.has_employee_permission('payroll.view', employee_id)
          OR public.has_employee_permission('payroll.approve', employee_id)
          OR public.has_employee_permission('employee.manage', employee_id)
        )
      )
    )
  );

-- Idempotent synthetic backfill for demo employees (PI-HQ -> ID, PI-SG -> SG)
INSERT INTO public.employee_tax_profiles (
  company_id, employee_id, country_code, ptkp_status, tax_method, has_npwp,
  bpjs_kesehatan_active, bpjs_tk_active, jkk_risk_rate, sg_residency_status, effective_from
)
SELECT
  e.company_id,
  e.id,
  CASE WHEN c.currency = 'SGD' OR c.code = 'PI-SG' THEN 'SG' ELSE 'ID' END,
  CASE e.employee_code
    WHEN 'PI-001' THEN 'K/1'
    WHEN 'PI-002' THEN 'K/0'
    WHEN 'PI-DUAL' THEN 'K/2'
    ELSE 'TK/0'
  END,
  'gross',
  true,
  NOT (c.currency = 'SGD' OR c.code = 'PI-SG'),
  NOT (c.currency = 'SGD' OR c.code = 'PI-SG'),
  0.0024,
  'citizen',
  LEAST(e.hire_date, '2025-01-01'::date)
FROM public.employees e
JOIN public.companies c ON c.id = e.company_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.employee_tax_profiles etp WHERE etp.employee_id = e.id
)
ON CONFLICT (employee_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Data-Driven Statutory Rule Sets & PP 58/2023 PPh 21 TER Brackets
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.statutory_rule_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE RESTRICT,
  country_code text NOT NULL CHECK (country_code IN ('ID', 'SG')),
  rule_code text NOT NULL CHECK (char_length(btrim(rule_code)) BETWEEN 2 AND 60),
  effective_from date NOT NULL,
  effective_to date,
  is_simulation boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL CHECK (jsonb_typeof(config) = 'object'),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_statutory_rules_dates CHECK (effective_to IS NULL OR effective_to > effective_from)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_statutory_rule_sets_scope_code_eff
  ON public.statutory_rule_sets (
    COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
    country_code,
    upper(rule_code),
    effective_from
  );

CREATE INDEX IF NOT EXISTS idx_statutory_rule_sets_lookup
  ON public.statutory_rule_sets (country_code, rule_code, effective_from DESC)
  WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_statutory_rule_sets_updated_at ON public.statutory_rule_sets;
CREATE TRIGGER trg_statutory_rule_sets_updated_at
  BEFORE UPDATE ON public.statutory_rule_sets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.statutory_rule_sets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS statutory_rule_sets_select_auth ON public.statutory_rule_sets;
CREATE POLICY statutory_rule_sets_select_auth ON public.statutory_rule_sets
  FOR SELECT TO authenticated
  USING (company_id IS NULL OR public.can_access_company(company_id));

-- Seed default ID BPJS & SG CPF-equivalent simulation rules (idempotent)
INSERT INTO public.statutory_rule_sets (company_id, country_code, rule_code, effective_from, is_simulation, config)
VALUES
  (
    NULL,
    'ID',
    'BPJS_ID_2024',
    '2024-01-01'::date,
    true,
    jsonb_build_object(
      'bpjs_kes_emp_rate', 0.01,
      'bpjs_kes_comp_rate', 0.04,
      'bpjs_kes_cap', 12000000,
      'jht_emp_rate', 0.02,
      'jht_comp_rate', 0.037,
      'jp_emp_rate', 0.01,
      'jp_comp_rate', 0.02,
      'jp_cap', 10042300,
      'jkm_comp_rate', 0.003,
      'jkk_default_rate', 0.0024,
      'currency', 'IDR',
      'disclaimer', 'Simulasi aturan BPJS Kesehatan & Ketenagakerjaan Indonesia (non-filing)'
    )
  ),
  (
    NULL,
    'SG',
    'CPF_SG_SIM_2025',
    '2025-01-01'::date,
    true,
    jsonb_build_object(
      'cpf_emp_rate_citizen', 0.20,
      'cpf_comp_rate_citizen', 0.17,
      'cpf_emp_rate_pr', 0.20,
      'cpf_comp_rate_pr', 0.17,
      'cpf_emp_rate_foreigner', 0.0,
      'cpf_comp_rate_foreigner', 0.0,
      'ordinary_wage_ceiling', 7400,
      'currency', 'SGD',
      'disclaimer', 'Simulasi statutory SG (CPF-equivalent non-filing)'
    )
  )
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.pph21_ter_brackets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE RESTRICT,
  ter_category text NOT NULL CHECK (ter_category IN ('A', 'B', 'C')),
  min_gross bigint NOT NULL CHECK (min_gross >= 0),
  max_gross bigint,
  rate_pct numeric(6,4) NOT NULL CHECK (rate_pct >= 0 AND rate_pct <= 100),
  effective_from date NOT NULL DEFAULT '2024-01-01'::date,
  effective_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_ter_bracket_bounds CHECK (max_gross IS NULL OR max_gross >= min_gross),
  CONSTRAINT chk_ter_bracket_dates CHECK (effective_to IS NULL OR effective_to > effective_from)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pph21_ter_brackets_unique
  ON public.pph21_ter_brackets (
    COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
    ter_category,
    min_gross,
    effective_from
  );

CREATE INDEX IF NOT EXISTS idx_pph21_ter_brackets_lookup
  ON public.pph21_ter_brackets (ter_category, effective_from DESC, min_gross ASC);

ALTER TABLE public.pph21_ter_brackets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pph21_ter_brackets_select_auth ON public.pph21_ter_brackets;
CREATE POLICY pph21_ter_brackets_select_auth ON public.pph21_ter_brackets
  FOR SELECT TO authenticated
  USING (company_id IS NULL OR public.can_access_company(company_id));

-- Seed complete PP 58/2023 TER A, B, C brackets (idempotent)
INSERT INTO public.pph21_ter_brackets (company_id, ter_category, min_gross, max_gross, rate_pct, effective_from)
VALUES
  -- TER A (TK/0, TK/1, K/0)
  (NULL,'A',0,5400000,0.00,'2024-01-01'),
  (NULL,'A',5400001,5650000,0.25,'2024-01-01'),
  (NULL,'A',5650001,5950000,0.50,'2024-01-01'),
  (NULL,'A',5950001,6300000,0.75,'2024-01-01'),
  (NULL,'A',6300001,6750000,1.00,'2024-01-01'),
  (NULL,'A',6750001,7500000,1.25,'2024-01-01'),
  (NULL,'A',7500001,8550000,1.50,'2024-01-01'),
  (NULL,'A',8550001,9650000,1.75,'2024-01-01'),
  (NULL,'A',9650001,10050000,2.00,'2024-01-01'),
  (NULL,'A',10050001,10350000,2.25,'2024-01-01'),
  (NULL,'A',10350001,10700000,2.50,'2024-01-01'),
  (NULL,'A',10700001,11050000,3.00,'2024-01-01'),
  (NULL,'A',11050001,11600000,3.50,'2024-01-01'),
  (NULL,'A',11600001,12500000,4.00,'2024-01-01'),
  (NULL,'A',12500001,13750000,5.00,'2024-01-01'),
  (NULL,'A',13750001,15100000,6.00,'2024-01-01'),
  (NULL,'A',15100001,16950000,7.00,'2024-01-01'),
  (NULL,'A',16950001,19750000,8.00,'2024-01-01'),
  (NULL,'A',19750001,24150000,9.00,'2024-01-01'),
  (NULL,'A',24150001,26450000,10.00,'2024-01-01'),
  (NULL,'A',26450001,28000000,11.00,'2024-01-01'),
  (NULL,'A',28000001,30050000,12.00,'2024-01-01'),
  (NULL,'A',30050001,32400000,13.00,'2024-01-01'),
  (NULL,'A',32400001,35400000,14.00,'2024-01-01'),
  (NULL,'A',35400001,39100000,15.00,'2024-01-01'),
  (NULL,'A',39100001,43850000,16.00,'2024-01-01'),
  (NULL,'A',43850001,47800000,17.00,'2024-01-01'),
  (NULL,'A',47800001,51400000,18.00,'2024-01-01'),
  (NULL,'A',51400001,56300000,19.00,'2024-01-01'),
  (NULL,'A',56300001,62200000,20.00,'2024-01-01'),
  (NULL,'A',62200001,68600000,21.00,'2024-01-01'),
  (NULL,'A',68600001,77500000,22.00,'2024-01-01'),
  (NULL,'A',77500001,89000000,23.00,'2024-01-01'),
  (NULL,'A',89000001,103000000,24.00,'2024-01-01'),
  (NULL,'A',103000001,125000000,25.00,'2024-01-01'),
  (NULL,'A',125000001,157000000,26.00,'2024-01-01'),
  (NULL,'A',157000001,206000000,27.00,'2024-01-01'),
  (NULL,'A',206000001,337000000,28.00,'2024-01-01'),
  (NULL,'A',337000001,454000000,29.00,'2024-01-01'),
  (NULL,'A',454000001,550000000,30.00,'2024-01-01'),
  (NULL,'A',550000001,695000000,31.00,'2024-01-01'),
  (NULL,'A',695000001,910000000,32.00,'2024-01-01'),
  (NULL,'A',910000001,1400000000,33.00,'2024-01-01'),
  (NULL,'A',1400000001,NULL,34.00,'2024-01-01'),
  -- TER B (TK/2, TK/3, K/1, K/2)
  (NULL,'B',0,6200000,0.00,'2024-01-01'),
  (NULL,'B',6200001,6500000,0.25,'2024-01-01'),
  (NULL,'B',6500001,6850000,0.50,'2024-01-01'),
  (NULL,'B',6850001,7300000,0.75,'2024-01-01'),
  (NULL,'B',7300001,9200000,1.00,'2024-01-01'),
  (NULL,'B',9200001,10750000,1.50,'2024-01-01'),
  (NULL,'B',10750001,11250000,2.00,'2024-01-01'),
  (NULL,'B',11250001,11600000,2.50,'2024-01-01'),
  (NULL,'B',11600001,12600000,3.00,'2024-01-01'),
  (NULL,'B',12600001,13600000,4.00,'2024-01-01'),
  (NULL,'B',13600001,14950000,5.00,'2024-01-01'),
  (NULL,'B',14950001,16400000,6.00,'2024-01-01'),
  (NULL,'B',16400001,18450000,7.00,'2024-01-01'),
  (NULL,'B',18450001,21850000,8.00,'2024-01-01'),
  (NULL,'B',21850001,26000000,9.00,'2024-01-01'),
  (NULL,'B',26000001,27700000,10.00,'2024-01-01'),
  (NULL,'B',27700001,29350000,11.00,'2024-01-01'),
  (NULL,'B',29350001,31450000,12.00,'2024-01-01'),
  (NULL,'B',31450001,33950000,13.00,'2024-01-01'),
  (NULL,'B',33950001,37100000,14.00,'2024-01-01'),
  (NULL,'B',37100001,41100000,15.00,'2024-01-01'),
  (NULL,'B',41100001,45800000,16.00,'2024-01-01'),
  (NULL,'B',45800001,49500000,17.00,'2024-01-01'),
  (NULL,'B',49500001,53800000,18.00,'2024-01-01'),
  (NULL,'B',53800001,58500000,19.00,'2024-01-01'),
  (NULL,'B',58500001,64000000,20.00,'2024-01-01'),
  (NULL,'B',64000001,71000000,21.00,'2024-01-01'),
  (NULL,'B',71000001,80000000,22.00,'2024-01-01'),
  (NULL,'B',80000001,93000000,23.00,'2024-01-01'),
  (NULL,'B',93000001,109000000,24.00,'2024-01-01'),
  (NULL,'B',109000001,129000000,25.00,'2024-01-01'),
  (NULL,'B',129000001,163000000,26.00,'2024-01-01'),
  (NULL,'B',163000001,211000000,27.00,'2024-01-01'),
  (NULL,'B',211000001,374000000,28.00,'2024-01-01'),
  (NULL,'B',374000001,459000000,29.00,'2024-01-01'),
  (NULL,'B',459000001,555000000,30.00,'2024-01-01'),
  (NULL,'B',555000001,704000000,31.00,'2024-01-01'),
  (NULL,'B',704000001,957000000,32.00,'2024-01-01'),
  (NULL,'B',957000001,1405000000,33.00,'2024-01-01'),
  (NULL,'B',1405000001,NULL,34.00,'2024-01-01'),
  -- TER C (K/3)
  (NULL,'C',0,6600000,0.00,'2024-01-01'),
  (NULL,'C',6600001,6950000,0.25,'2024-01-01'),
  (NULL,'C',6950001,7350000,0.50,'2024-01-01'),
  (NULL,'C',7350001,7800000,0.75,'2024-01-01'),
  (NULL,'C',7800001,8850000,1.00,'2024-01-01'),
  (NULL,'C',8850001,9800000,1.25,'2024-01-01'),
  (NULL,'C',9800001,10950000,1.50,'2024-01-01'),
  (NULL,'C',10950001,11200000,1.75,'2024-01-01'),
  (NULL,'C',11200001,12050000,2.00,'2024-01-01'),
  (NULL,'C',12050001,12950000,3.00,'2024-01-01'),
  (NULL,'C',12950001,14150000,4.00,'2024-01-01'),
  (NULL,'C',14150001,15550000,5.00,'2024-01-01'),
  (NULL,'C',15550001,17050000,6.00,'2024-01-01'),
  (NULL,'C',17050001,19500000,7.00,'2024-01-01'),
  (NULL,'C',19500001,22700000,8.00,'2024-01-01'),
  (NULL,'C',22700001,26600000,9.00,'2024-01-01'),
  (NULL,'C',26600001,28100000,10.00,'2024-01-01'),
  (NULL,'C',28100001,30100000,11.00,'2024-01-01'),
  (NULL,'C',30100001,32600000,12.00,'2024-01-01'),
  (NULL,'C',32600001,35400000,13.00,'2024-01-01'),
  (NULL,'C',35400001,38900000,14.00,'2024-01-01'),
  (NULL,'C',38900001,43000000,15.00,'2024-01-01'),
  (NULL,'C',43000001,47400000,16.00,'2024-01-01'),
  (NULL,'C',47400001,51200000,17.00,'2024-01-01'),
  (NULL,'C',51200001,55800000,18.00,'2024-01-01'),
  (NULL,'C',55800001,60400000,19.00,'2024-01-01'),
  (NULL,'C',60400001,66700000,20.00,'2024-01-01'),
  (NULL,'C',66700001,74500000,21.00,'2024-01-01'),
  (NULL,'C',74500001,83200000,22.00,'2024-01-01'),
  (NULL,'C',83200001,95600000,23.00,'2024-01-01'),
  (NULL,'C',95600001,110500000,24.00,'2024-01-01'),
  (NULL,'C',110500001,134000000,25.00,'2024-01-01'),
  (NULL,'C',134000001,169000000,26.00,'2024-01-01'),
  (NULL,'C',169000001,221000000,27.00,'2024-01-01'),
  (NULL,'C',221000001,390000000,28.00,'2024-01-01'),
  (NULL,'C',390000001,463000000,29.00,'2024-01-01'),
  (NULL,'C',463000001,561000000,30.00,'2024-01-01'),
  (NULL,'C',561000001,709000000,31.00,'2024-01-01'),
  (NULL,'C',709000001,965000000,32.00,'2024-01-01'),
  (NULL,'C',965000001,1419000000,33.00,'2024-01-01'),
  (NULL,'C',1419000001,NULL,34.00,'2024-01-01')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Payroll Statutory & Prorata Breakdowns (1-to-1 to payroll_records, immutable)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_statutory_breakdowns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  period_id uuid NOT NULL,
  payroll_record_id uuid NOT NULL UNIQUE,
  employee_id uuid NOT NULL,
  prorata_factor numeric(8,6) NOT NULL DEFAULT 1.0 CHECK (prorata_factor >= 0 AND prorata_factor <= 1),
  active_contract_days integer NOT NULL DEFAULT 0 CHECK (active_contract_days >= 0),
  total_period_days integer NOT NULL DEFAULT 1 CHECK (total_period_days > 0),
  prorated_base_salary bigint NOT NULL DEFAULT 0 CHECK (prorated_base_salary >= 0),
  prorated_fixed_allowance bigint NOT NULL DEFAULT 0 CHECK (prorated_fixed_allowance >= 0),
  attendance_locked_period_id uuid,
  post_lock_adjustments_applied integer NOT NULL DEFAULT 0 CHECK (post_lock_adjustments_applied >= 0),
  country_code text NOT NULL CHECK (country_code IN ('ID', 'SG')),
  ter_category text CHECK (ter_category IS NULL OR ter_category IN ('A', 'B', 'C')),
  tax_rate_pct numeric(6,4) NOT NULL DEFAULT 0 CHECK (tax_rate_pct >= 0 AND tax_rate_pct <= 100),
  pph21_amount bigint NOT NULL DEFAULT 0 CHECK (pph21_amount >= 0),
  bpjs_kes_employee bigint NOT NULL DEFAULT 0 CHECK (bpjs_kes_employee >= 0),
  bpjs_kes_employer bigint NOT NULL DEFAULT 0 CHECK (bpjs_kes_employer >= 0),
  bpjs_tk_jht_employee bigint NOT NULL DEFAULT 0 CHECK (bpjs_tk_jht_employee >= 0),
  bpjs_tk_jht_employer bigint NOT NULL DEFAULT 0 CHECK (bpjs_tk_jht_employer >= 0),
  bpjs_tk_jp_employee bigint NOT NULL DEFAULT 0 CHECK (bpjs_tk_jp_employee >= 0),
  bpjs_tk_jp_employer bigint NOT NULL DEFAULT 0 CHECK (bpjs_tk_jp_employer >= 0),
  bpjs_tk_jkk_employer bigint NOT NULL DEFAULT 0 CHECK (bpjs_tk_jkk_employer >= 0),
  bpjs_tk_jkm_employer bigint NOT NULL DEFAULT 0 CHECK (bpjs_tk_jkm_employer >= 0),
  sg_cpf_employee bigint NOT NULL DEFAULT 0 CHECK (sg_cpf_employee >= 0),
  sg_cpf_employer bigint NOT NULL DEFAULT 0 CHECK (sg_cpf_employer >= 0),
  total_employee_statutory bigint NOT NULL DEFAULT 0 CHECK (total_employee_statutory >= 0),
  total_employer_statutory bigint NOT NULL DEFAULT 0 CHECK (total_employer_statutory >= 0),
  calculation_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_psb_record_company
    FOREIGN KEY (payroll_record_id, company_id) REFERENCES public.payroll_records(id, company_id) ON DELETE CASCADE,
  CONSTRAINT fk_psb_period_company
    FOREIGN KEY (period_id, company_id) REFERENCES public.payroll_periods(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_psb_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_psb_locked_period_company
    FOREIGN KEY (attendance_locked_period_id, company_id) REFERENCES public.attendance_locked_periods(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_psb_company_period ON public.payroll_statutory_breakdowns (company_id, period_id);
CREATE INDEX IF NOT EXISTS idx_psb_employee ON public.payroll_statutory_breakdowns (employee_id, period_id);

CREATE OR REPLACE FUNCTION public.prevent_finalized_statutory_breakdown_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period_id uuid := COALESCE(OLD.period_id, NEW.period_id);
  v_status text;
BEGIN
  SELECT status INTO v_status FROM public.payroll_periods WHERE id = v_period_id;
  IF v_status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED: Rincian statutory payroll pada periode final bersifat immutable.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_psb_immutable_final ON public.payroll_statutory_breakdowns;
CREATE TRIGGER trg_psb_immutable_final
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_statutory_breakdowns
  FOR EACH ROW EXECUTE FUNCTION public.prevent_finalized_statutory_breakdown_mutation();

DROP TRIGGER IF EXISTS trg_psb_updated_at ON public.payroll_statutory_breakdowns;
CREATE TRIGGER trg_psb_updated_at
  BEFORE UPDATE ON public.payroll_statutory_breakdowns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payroll_statutory_breakdowns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS psb_select_scoped ON public.payroll_statutory_breakdowns;
CREATE POLICY psb_select_scoped ON public.payroll_statutory_breakdowns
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
          SELECT 1 FROM public.payroll_periods pp
          WHERE pp.id = payroll_statutory_breakdowns.period_id
            AND pp.status = 'finalized'
        )
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 5. RPCs: Upsert Tax Profile, Prorata, Statutory Calculator & Period Engine
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_employee_tax_profile(
  p_company_id uuid,
  p_employee_id uuid,
  p_country_code text,
  p_ptkp_status text DEFAULT 'TK/0',
  p_tax_method text DEFAULT 'gross',
  p_has_npwp boolean DEFAULT true,
  p_bpjs_kesehatan_active boolean DEFAULT true,
  p_bpjs_tk_active boolean DEFAULT true,
  p_jkk_risk_rate numeric DEFAULT 0.0024,
  p_sg_residency_status text DEFAULT 'citizen',
  p_effective_from date DEFAULT '2025-01-01'::date
)
RETURNS public.employee_tax_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.employee_tax_profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
       OR public.has_operational_permission('employee.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mengelola profil pajak/statutory pada perusahaan ini.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.employees e WHERE e.id = p_employee_id AND e.company_id = p_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Karyawan tidak ditemukan pada perusahaan ini.';
  END IF;

  INSERT INTO public.employee_tax_profiles (
    company_id, employee_id, country_code, ptkp_status, tax_method, has_npwp,
    bpjs_kesehatan_active, bpjs_tk_active, jkk_risk_rate, sg_residency_status, effective_from
  ) VALUES (
    p_company_id, p_employee_id, p_country_code, p_ptkp_status, p_tax_method, p_has_npwp,
    p_bpjs_kesehatan_active, p_bpjs_tk_active, p_jkk_risk_rate, p_sg_residency_status, p_effective_from
  )
  ON CONFLICT (employee_id) DO UPDATE SET
    country_code = EXCLUDED.country_code,
    ptkp_status = EXCLUDED.ptkp_status,
    tax_method = EXCLUDED.tax_method,
    has_npwp = EXCLUDED.has_npwp,
    bpjs_kesehatan_active = EXCLUDED.bpjs_kesehatan_active,
    bpjs_tk_active = EXCLUDED.bpjs_tk_active,
    jkk_risk_rate = EXCLUDED.jkk_risk_rate,
    sg_residency_status = EXCLUDED.sg_residency_status,
    effective_from = EXCLUDED.effective_from
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_employee_prorata(
  p_company_id uuid,
  p_employee_id uuid,
  p_period_start date,
  p_period_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp public.employees;
  v_total_days integer;
  v_active_days integer := 0;
  v_contract_count integer := 0;
  v_offboard_date date;
  v_factor numeric(8,6);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.view', 'company', p_company_id)
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
       OR public.has_operational_permission('payroll.approve', 'company', p_company_id)
       OR public.has_operational_permission('employee.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin menghitung prorata pada perusahaan ini.';
  END IF;

  IF p_period_start IS NULL OR p_period_end IS NULL OR p_period_end < p_period_start THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang periode prorata tidak valid.';
  END IF;

  SELECT * INTO v_emp
  FROM public.employees
  WHERE id = p_employee_id AND company_id = p_company_id;

  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Karyawan tidak ditemukan pada perusahaan ini.';
  END IF;

  v_total_days := (p_period_end - p_period_start) + 1;

  SELECT MIN(eo.effective_date) INTO v_offboard_date
  FROM public.employee_offboardings eo
  WHERE eo.employee_id = p_employee_id
    AND eo.company_id = p_company_id
    AND eo.status = 'executed';

  SELECT COUNT(*)::integer INTO v_contract_count
  FROM public.employee_contracts ec
  WHERE ec.employee_id = p_employee_id
    AND ec.company_id = p_company_id
    AND ec.status IN ('active', 'expired', 'terminated');

  IF v_contract_count > 0 THEN
    -- Distinct covered calendar days across all non-overlapping half-open contracts [valid_from, valid_to)
    -- bounded by executed offboarding effective_date (exclusive termination effective date, matching 0030)
    SELECT COUNT(DISTINCT d::date)::integer INTO v_active_days
    FROM generate_series(p_period_start::timestamp, p_period_end::timestamp, interval '1 day') AS gs(d)
    WHERE EXISTS (
      SELECT 1
      FROM public.employee_contracts ec
      WHERE ec.employee_id = p_employee_id
        AND ec.company_id = p_company_id
        AND ec.status IN ('active', 'expired', 'terminated')
        AND d::date >= ec.valid_from
        AND (ec.valid_to IS NULL OR d::date < ec.valid_to)
    )
    AND (v_offboard_date IS NULL OR d::date < v_offboard_date);
  ELSE
    -- Fallback to employees.hire_date .. employees.end_date if no contract rows exist
    SELECT COUNT(DISTINCT d::date)::integer INTO v_active_days
    FROM generate_series(p_period_start::timestamp, p_period_end::timestamp, interval '1 day') AS gs(d)
    WHERE d::date >= v_emp.hire_date
      AND (v_emp.end_date IS NULL OR d::date < v_emp.end_date)
      AND (v_offboard_date IS NULL OR d::date < v_offboard_date);
  END IF;

  v_factor := ROUND(v_active_days::numeric / v_total_days::numeric, 6);

  RETURN jsonb_build_object(
    'company_id', p_company_id,
    'employee_id', p_employee_id,
    'period_start', p_period_start,
    'period_end', p_period_end,
    'active_days', v_active_days,
    'total_days', v_total_days,
    'prorata_factor', v_factor,
    'contract_count', v_contract_count,
    'offboarding_effective_date', v_offboard_date
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_statutory_deductions(
  p_company_id uuid,
  p_employee_id uuid,
  p_gross_amount bigint,
  p_base_plus_fixed bigint,
  p_period_start date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp public.employees;
  v_co public.companies;
  v_prof public.employee_tax_profiles;
  v_country text;
  v_rule jsonb;
  v_ter_cat text := NULL;
  v_rate_pct numeric(6,4) := 0;
  v_pph21 bigint := 0;
  v_tax_allowance bigint := 0;
  v_kes_emp bigint := 0;
  v_kes_comp bigint := 0;
  v_jht_emp bigint := 0;
  v_jht_comp bigint := 0;
  v_jp_emp bigint := 0;
  v_jp_comp bigint := 0;
  v_jkk_comp bigint := 0;
  v_jkm_comp bigint := 0;
  v_sg_emp bigint := 0;
  v_sg_comp bigint := 0;
  v_kes_basis bigint;
  v_jp_basis bigint;
  v_taxable_base bigint;
  v_iter integer;
  v_try_gross bigint;
  v_try_rate numeric(6,4);
  v_next_allowance bigint;
  v_cpf_basis bigint;
  v_cpf_emp_rate numeric;
  v_cpf_comp_rate numeric;
  v_total_emp bigint := 0;
  v_total_comp bigint := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.view', 'company', p_company_id)
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
       OR public.has_operational_permission('payroll.approve', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin menghitung statutory payroll pada perusahaan ini.';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND company_id = p_company_id;
  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Karyawan tidak ditemukan pada perusahaan ini.';
  END IF;

  SELECT * INTO v_co FROM public.companies WHERE id = p_company_id;
  SELECT * INTO v_prof FROM public.employee_tax_profiles WHERE employee_id = p_employee_id AND company_id = p_company_id;

  v_country := COALESCE(
    v_prof.country_code,
    CASE WHEN v_co.currency = 'SGD' OR v_co.code = 'PI-SG' THEN 'SG' ELSE 'ID' END
  );

  IF v_country = 'ID' THEN
    SELECT srs.config INTO v_rule
    FROM public.statutory_rule_sets srs
    WHERE srs.country_code = 'ID'
      AND srs.rule_code = 'BPJS_ID_2024'
      AND srs.is_active = true
      AND (srs.company_id = p_company_id OR srs.company_id IS NULL)
      AND srs.effective_from <= p_period_start
      AND (srs.effective_to IS NULL OR p_period_start < srs.effective_to)
    ORDER BY (srs.company_id IS NOT NULL) DESC, srs.effective_from DESC
    LIMIT 1;

    IF v_rule IS NULL THEN
      RAISE EXCEPTION 'RULE_SET_MISSING: Aturan BPJS_ID_2024 tidak ditemukan untuk tanggal %.', p_period_start;
    END IF;

    -- BPJS Kesehatan (capped at bpjs_kes_cap)
    IF COALESCE(v_prof.bpjs_kesehatan_active, true) AND p_base_plus_fixed > 0 THEN
      v_kes_basis := LEAST(p_base_plus_fixed, (v_rule->>'bpjs_kes_cap')::bigint);
      v_kes_emp := ROUND(v_kes_basis * (v_rule->>'bpjs_kes_emp_rate')::numeric)::bigint;
      v_kes_comp := ROUND(v_kes_basis * (v_rule->>'bpjs_kes_comp_rate')::numeric)::bigint;
    END IF;

    -- BPJS Ketenagakerjaan (JHT, JP capped at jp_cap, JKK, JKM)
    IF COALESCE(v_prof.bpjs_tk_active, true) AND p_base_plus_fixed > 0 THEN
      v_jht_emp := ROUND(p_base_plus_fixed * (v_rule->>'jht_emp_rate')::numeric)::bigint;
      v_jht_comp := ROUND(p_base_plus_fixed * (v_rule->>'jht_comp_rate')::numeric)::bigint;

      v_jp_basis := LEAST(p_base_plus_fixed, (v_rule->>'jp_cap')::bigint);
      v_jp_emp := ROUND(v_jp_basis * (v_rule->>'jp_emp_rate')::numeric)::bigint;
      v_jp_comp := ROUND(v_jp_basis * (v_rule->>'jp_comp_rate')::numeric)::bigint;

      v_jkk_comp := ROUND(p_base_plus_fixed * COALESCE(v_prof.jkk_risk_rate, (v_rule->>'jkk_default_rate')::numeric))::bigint;
      v_jkm_comp := ROUND(p_base_plus_fixed * (v_rule->>'jkm_comp_rate')::numeric)::bigint;
    END IF;

    -- PP 58/2023 TER Category mapping
    v_ter_cat := CASE COALESCE(v_prof.ptkp_status, 'TK/0')
      WHEN 'TK/0' THEN 'A'
      WHEN 'TK/1' THEN 'A'
      WHEN 'K/0'  THEN 'A'
      WHEN 'TK/2' THEN 'B'
      WHEN 'TK/3' THEN 'B'
      WHEN 'K/1'  THEN 'B'
      WHEN 'K/2'  THEN 'B'
      WHEN 'K/3'  THEN 'C'
      ELSE 'A'
    END;

    -- Taxable gross per PP 58/2023 includes employer BPJS Kesehatan, JKK, and JKM
    v_taxable_base := GREATEST(0, p_gross_amount) + v_kes_comp + v_jkk_comp + v_jkm_comp;

    IF COALESCE(v_prof.tax_method, 'gross') = 'gross_up' THEN
      v_tax_allowance := 0;
      FOR v_iter IN 1..8 LOOP
        v_try_gross := v_taxable_base + v_tax_allowance;
        SELECT tb.rate_pct INTO v_try_rate
        FROM public.pph21_ter_brackets tb
        WHERE tb.ter_category = v_ter_cat
          AND (tb.company_id = p_company_id OR tb.company_id IS NULL)
          AND tb.effective_from <= p_period_start
          AND (tb.effective_to IS NULL OR p_period_start < tb.effective_to)
          AND v_try_gross >= tb.min_gross
          AND (tb.max_gross IS NULL OR v_try_gross <= tb.max_gross)
        ORDER BY (tb.company_id IS NOT NULL) DESC, tb.effective_from DESC
        LIMIT 1;
        v_try_rate := COALESCE(v_try_rate, 0);
        IF v_try_rate <= 0 OR v_try_rate >= 100 THEN
          v_next_allowance := 0;
        ELSE
          v_next_allowance := ROUND((v_taxable_base::numeric * v_try_rate) / (100.0 - v_try_rate))::bigint;
        END IF;
        v_rate_pct := v_try_rate;
        EXIT WHEN v_next_allowance = v_tax_allowance;
        v_tax_allowance := v_next_allowance;
      END LOOP;
      v_pph21 := ROUND(((v_taxable_base + v_tax_allowance)::numeric * v_rate_pct) / 100.0)::bigint;
      v_tax_allowance := v_pph21;
    ELSE
      SELECT tb.rate_pct INTO v_rate_pct
      FROM public.pph21_ter_brackets tb
      WHERE tb.ter_category = v_ter_cat
        AND (tb.company_id = p_company_id OR tb.company_id IS NULL)
        AND tb.effective_from <= p_period_start
        AND (tb.effective_to IS NULL OR p_period_start < tb.effective_to)
        AND v_taxable_base >= tb.min_gross
        AND (tb.max_gross IS NULL OR v_taxable_base <= tb.max_gross)
      ORDER BY (tb.company_id IS NOT NULL) DESC, tb.effective_from DESC
      LIMIT 1;
      v_rate_pct := COALESCE(v_rate_pct, 0);
      v_pph21 := ROUND((v_taxable_base::numeric * v_rate_pct) / 100.0)::bigint;
    END IF;

    v_total_emp := v_pph21 + v_kes_emp + v_jht_emp + v_jp_emp;
    v_total_comp := v_kes_comp + v_jht_comp + v_jp_comp + v_jkk_comp + v_jkm_comp + v_tax_allowance;

  ELSE
    -- SG Statutory Simulation (CPF-equivalent non-filing; strictly 0 ID PPh 21 & 0 ID BPJS)
    SELECT srs.config INTO v_rule
    FROM public.statutory_rule_sets srs
    WHERE srs.country_code = 'SG'
      AND srs.rule_code = 'CPF_SG_SIM_2025'
      AND srs.is_active = true
      AND (srs.company_id = p_company_id OR srs.company_id IS NULL)
      AND srs.effective_from <= p_period_start
      AND (srs.effective_to IS NULL OR p_period_start < srs.effective_to)
    ORDER BY (srs.company_id IS NOT NULL) DESC, srs.effective_from DESC
    LIMIT 1;

    IF v_rule IS NULL THEN
      RAISE EXCEPTION 'RULE_SET_MISSING: Aturan CPF_SG_SIM_2025 tidak ditemukan untuk tanggal %.', p_period_start;
    END IF;

    v_cpf_basis := LEAST(GREATEST(0, p_base_plus_fixed), (v_rule->>'ordinary_wage_ceiling')::bigint);
    CASE COALESCE(v_prof.sg_residency_status, 'citizen')
      WHEN 'citizen' THEN
        v_cpf_emp_rate := (v_rule->>'cpf_emp_rate_citizen')::numeric;
        v_cpf_comp_rate := (v_rule->>'cpf_comp_rate_citizen')::numeric;
      WHEN 'pr' THEN
        v_cpf_emp_rate := (v_rule->>'cpf_emp_rate_pr')::numeric;
        v_cpf_comp_rate := (v_rule->>'cpf_comp_rate_pr')::numeric;
      ELSE
        v_cpf_emp_rate := (v_rule->>'cpf_emp_rate_foreigner')::numeric;
        v_cpf_comp_rate := (v_rule->>'cpf_comp_rate_foreigner')::numeric;
    END CASE;

    v_sg_emp := ROUND(v_cpf_basis * v_cpf_emp_rate)::bigint;
    v_sg_comp := ROUND(v_cpf_basis * v_cpf_comp_rate)::bigint;
    v_total_emp := v_sg_emp;
    v_total_comp := v_sg_comp;
  END IF;

  RETURN jsonb_build_object(
    'country_code', v_country,
    'currency', COALESCE(v_co.currency, 'IDR'),
    'ptkp_status', COALESCE(v_prof.ptkp_status, 'TK/0'),
    'tax_method', COALESCE(v_prof.tax_method, 'gross'),
    'has_npwp', COALESCE(v_prof.has_npwp, true),
    'ter_category', v_ter_cat,
    'tax_rate_pct', v_rate_pct,
    'tax_allowance_amount', v_tax_allowance,
    'pph21_amount', v_pph21,
    'bpjs_kes_employee', v_kes_emp,
    'bpjs_kes_employer', v_kes_comp,
    'bpjs_tk_jht_employee', v_jht_emp,
    'bpjs_tk_jht_employer', v_jht_comp,
    'bpjs_tk_jp_employee', v_jp_emp,
    'bpjs_tk_jp_employer', v_jp_comp,
    'bpjs_tk_jkk_employer', v_jkk_comp,
    'bpjs_tk_jkm_employer', v_jkm_comp,
    'sg_cpf_employee', v_sg_emp,
    'sg_cpf_employer', v_sg_comp,
    'total_employee_statutory', v_total_emp,
    'total_employer_statutory', v_total_comp,
    'is_simulation', true,
    'rule_disclaimer', COALESCE(v_rule->>'disclaimer', 'Simulasi statutory non-filing')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_payroll_period_statutory(p_period_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period public.payroll_periods;
  v_locked_period_id uuid;
  v_rec public.payroll_records;
  v_comp public.salary_components;
  v_prorata jsonb;
  v_factor numeric(8,6);
  v_active_days integer;
  v_total_days integer;
  v_prorated_base bigint;
  v_prorated_fixed bigint;
  v_adj_count integer;
  v_stat jsonb;
  v_tax_allowance bigint;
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

  -- Link to matching locked attendance period snapshot (if locked in 0031)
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
    -- Always derive original full monthly base/fixed from latest salary_components <= period_start
    -- so repeated runs of compute_payroll_period_statutory remain 100% idempotent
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

    -- Consume queued/approved post-lock adjustments from 0031 for this employee & company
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

    -- Include any previously consumed adjustments linked to this same draft period on replay
    IF v_adj_count = 0 THEN
      SELECT COUNT(*)::integer INTO v_adj_count
      FROM public.post_lock_adjustment_queue q
      WHERE q.company_id = v_period.company_id
        AND q.employee_id = v_rec.employee_id
        AND q.applied_payroll_period_id = v_period.id;
    END IF;

    -- Calculate statutory deductions on pre-gross-up gross
    v_new_gross := v_prorated_base + v_prorated_fixed + v_rec.meal_total + v_rec.overtime + v_rec.bonus;
    v_stat := public.calculate_statutory_deductions(
      v_period.company_id,
      v_rec.employee_id,
      v_new_gross,
      v_prorated_base + v_prorated_fixed,
      v_period.period_start
    );

    v_tax_allowance := COALESCE((v_stat->>'tax_allowance_amount')::bigint, 0);
    v_new_bonus := v_rec.bonus + v_tax_allowance;
    v_new_gross := v_prorated_base + v_prorated_fixed + v_rec.meal_total + v_rec.overtime + v_new_bonus;
    v_new_deduction := LEAST(v_new_gross, (v_stat->>'total_employee_statutory')::bigint);
    v_new_net := v_new_gross - v_new_deduction;

    UPDATE public.payroll_records
    SET
      base_salary = v_prorated_base,
      fixed_allowance = v_prorated_fixed,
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
      (v_stat->>'total_employee_statutory')::bigint, (v_stat->>'total_employer_statutory')::bigint,
      jsonb_build_object('prorata', v_prorata, 'statutory', v_stat)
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
    v_sum_emp_stat := v_sum_emp_stat + (v_stat->>'total_employee_statutory')::bigint;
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

-- -----------------------------------------------------------------------------
-- 6. Backward-compatible finalize_payroll update: preserves prorated base/fixed
--    when a statutory breakdown exists, otherwise 100% identical to 0027.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_payroll(p_period_id uuid)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
  v_rec record;
  v_comp public.salary_components;
  v_psb public.payroll_statutory_breakdowns;
  v_eff_base bigint;
  v_eff_fixed bigint;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_total_ot bigint;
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
    AND public.has_operational_permission('payroll.approve', 'company', v_period.company_id)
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

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_total_ot := v_ot_auto + v_rec.overtime_manual_adjustment;
    v_gross := v_eff_base + v_eff_fixed + v_meal + v_total_ot + v_rec.bonus;
    v_net := v_gross - v_rec.deduction;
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
      gross = v_gross,
      net = v_net
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.payroll_periods SET status = 'finalized', finalized_by = v_uid, finalized_at = now()
  WHERE id = v_period.id RETURNING * INTO v_final;
  RETURN v_final;
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Explicit execute grants (least privilege)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.upsert_employee_tax_profile(uuid, uuid, text, text, text, boolean, boolean, boolean, numeric, text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.calculate_employee_prorata(uuid, uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.calculate_statutory_deductions(uuid, uuid, bigint, bigint, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.compute_payroll_period_statutory(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.upsert_employee_tax_profile(uuid, uuid, text, text, text, boolean, boolean, boolean, numeric, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.calculate_employee_prorata(uuid, uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.calculate_statutory_deductions(uuid, uuid, bigint, bigint, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_payroll_period_statutory(uuid) TO authenticated;
