-- ============================================================================
-- Migration 0049: v4.0.0 Batch 2 — Accounting GL Journal Export per Cost Center
--                 (ERP-01)
-- ============================================================================
-- Additive, idempotent migration introducing:
--   1. public.payroll_gl_mappings (company-scoped GL account mapping table)
--      with 100% RLS isolation and updated_at trigger.
--   2. Idempotent synthetic default GL account mappings for all IDR & SGD
--      entities (PI-HQ, PI-JKT, PI-SG, and any existing companies).
--   3. 3 hardened SECURITY DEFINER RPCs (SET search_path = ''):
--      - public.get_payroll_gl_mappings(p_company_id uuid)
--      - public.upsert_payroll_gl_mapping(...)
--      - public.get_payroll_gl_journal(p_period_id uuid)
--   4. Zero mutations to historical payroll periods or employee records.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Create public.payroll_gl_mappings with strict constraints & RLS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_gl_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  line_category text NOT NULL CHECK (btrim(line_category) <> ''),
  component_code text NOT NULL DEFAULT '*' CHECK (btrim(component_code) <> ''),
  account_code text NOT NULL CHECK (btrim(account_code) <> ''),
  account_name text NOT NULL CHECK (btrim(account_name) <> ''),
  normal_side text NOT NULL CHECK (normal_side IN ('debit', 'credit')),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, line_category, component_code)
);

CREATE INDEX IF NOT EXISTS idx_payroll_gl_mappings_company_active
  ON public.payroll_gl_mappings (company_id, is_active, line_category, component_code);

DROP TRIGGER IF EXISTS trg_payroll_gl_mappings_updated_at ON public.payroll_gl_mappings;
CREATE TRIGGER trg_payroll_gl_mappings_updated_at
  BEFORE UPDATE ON public.payroll_gl_mappings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payroll_gl_mappings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payroll_gl_mappings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payroll_gl_mappings TO authenticated;

DROP POLICY IF EXISTS payroll_gl_mappings_select_scoped ON public.payroll_gl_mappings;
CREATE POLICY payroll_gl_mappings_select_scoped
  ON public.payroll_gl_mappings
  FOR SELECT
  TO authenticated
  USING (
    NOT public.is_current_user_suspended()
    AND public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('payroll.view', 'company', company_id)
      OR public.has_operational_permission('payroll.manage', 'company', company_id)
      OR public.has_operational_permission('payroll.approve', 'company', company_id)
    )
  );

-- ----------------------------------------------------------------------------
-- 2. Idempotent synthetic default GL account mapping seeds (IDR & SGD)
-- ----------------------------------------------------------------------------
INSERT INTO public.payroll_gl_mappings (
  company_id,
  line_category,
  component_code,
  account_code,
  account_name,
  normal_side,
  is_active
)
SELECT
  c.id,
  s.line_category,
  '*',
  s.account_code,
  s.account_name,
  s.normal_side,
  true
FROM public.companies c
CROSS JOIN (
  VALUES
    ('base_salary', '5101', 'Beban Gaji Pokok', 'debit'),
    ('allowance', '5102', 'Beban Tunjangan', 'debit'),
    ('overtime', '5103', 'Beban Lembur', 'debit'),
    ('custom_earning', '5104', 'Beban Komponen Kustom', 'debit'),
    ('bpjs_company', '5105', 'Beban BPJS Perusahaan', 'debit'),
    ('net_pay_payable', '2101', 'Utang Gaji', 'credit'),
    ('tax_pph21', '2102', 'Utang PPh 21', 'credit'),
    ('bpjs_employee', '2103', 'Utang BPJS', 'credit'),
    ('bpjs_company_payable', '2103', 'Utang BPJS', 'credit'),
    ('custom_deduction', '2104', 'Potongan Karyawan', 'credit')
) AS s(line_category, account_code, account_name, normal_side)
WHERE upper(COALESCE(NULLIF(btrim(c.currency), ''), 'IDR')) <> 'SGD'
ON CONFLICT (company_id, line_category, component_code) DO NOTHING;

INSERT INTO public.payroll_gl_mappings (
  company_id,
  line_category,
  component_code,
  account_code,
  account_name,
  normal_side,
  is_active
)
SELECT
  c.id,
  s.line_category,
  '*',
  s.account_code,
  s.account_name,
  s.normal_side,
  true
FROM public.companies c
CROSS JOIN (
  VALUES
    ('base_salary', '5101', 'Salaries Expense', 'debit'),
    ('allowance', '5102', 'Allowances Expense', 'debit'),
    ('overtime', '5103', 'Overtime Expense', 'debit'),
    ('custom_earning', '5104', 'Custom Earnings Expense', 'debit'),
    ('cpf_company', '5105', 'Employer CPF Expense', 'debit'),
    ('net_pay_payable', '2101', 'Net Pay Payable', 'credit'),
    ('cpf_employee', '2104', 'CPF Payable', 'credit'),
    ('cpf_company_payable', '2104', 'CPF Payable', 'credit'),
    ('custom_deduction', '2105', 'Employee Deductions Payable', 'credit')
) AS s(line_category, account_code, account_name, normal_side)
WHERE upper(COALESCE(NULLIF(btrim(c.currency), ''), 'IDR')) = 'SGD'
ON CONFLICT (company_id, line_category, component_code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. RPC #1: public.get_payroll_gl_mappings(p_company_id uuid)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_payroll_gl_mappings(
  p_company_id uuid DEFAULT NULL
)
RETURNS SETOF public.payroll_gl_mappings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF public.is_current_user_suspended() THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED';
  END IF;

  v_company_id := COALESCE(p_company_id, public.current_active_company_id());
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan aktif tidak ditemukan.';
  END IF;

  IF NOT (
    public.can_access_company(v_company_id)
    AND v_company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('payroll.view', 'company', v_company_id)
      OR public.has_operational_permission('payroll.manage', 'company', v_company_id)
      OR public.has_operational_permission('payroll.approve', 'company', v_company_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak memiliki izin untuk melihat pemetaan akun GL perusahaan ini.';
  END IF;

  RETURN QUERY
  SELECT m.*
  FROM public.payroll_gl_mappings m
  WHERE m.company_id = v_company_id
  ORDER BY
    CASE WHEN m.normal_side = 'debit' THEN 0 ELSE 1 END ASC,
    m.account_code ASC,
    m.line_category ASC,
    m.component_code ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_payroll_gl_mappings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_payroll_gl_mappings(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. RPC #2: public.upsert_payroll_gl_mapping(...)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_payroll_gl_mapping(
  p_company_id uuid,
  p_line_category text,
  p_component_code text,
  p_account_code text,
  p_account_name text,
  p_normal_side text
)
RETURNS public.payroll_gl_mappings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid;
  v_category text;
  v_comp_code text;
  v_acct_code text;
  v_acct_name text;
  v_side text;
  v_row public.payroll_gl_mappings;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF public.is_current_user_suspended() THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED';
  END IF;

  v_company_id := COALESCE(p_company_id, public.current_active_company_id());
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan aktif tidak ditemukan.';
  END IF;

  IF NOT (
    public.can_access_company(v_company_id)
    AND v_company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('payroll.manage', 'company', v_company_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak memiliki izin untuk mengubah pemetaan akun GL.';
  END IF;

  v_category := lower(btrim(COALESCE(p_line_category, '')));
  IF v_category NOT IN (
    'base_salary',
    'allowance',
    'overtime',
    'custom_earning',
    'bpjs_company',
    'cpf_company',
    'net_pay_payable',
    'tax_pph21',
    'bpjs_employee',
    'bpjs_company_payable',
    'cpf_employee',
    'cpf_company_payable',
    'custom_deduction'
  ) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kategori pemetaan akun GL tidak valid.';
  END IF;

  v_comp_code := COALESCE(NULLIF(upper(btrim(COALESCE(p_component_code, ''))), ''), '*');
  IF char_length(v_comp_code) > 40 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode komponen maksimal 40 karakter.';
  END IF;

  v_acct_code := upper(btrim(COALESCE(p_account_code, '')));
  IF char_length(v_acct_code) < 2 OR char_length(v_acct_code) > 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode akun GL harus terdiri dari 2–30 karakter.';
  END IF;

  v_acct_name := btrim(COALESCE(p_account_name, ''));
  IF char_length(v_acct_name) < 2 OR char_length(v_acct_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama akun GL harus terdiri dari 2–120 karakter.';
  END IF;

  v_side := lower(btrim(COALESCE(p_normal_side, '')));
  IF v_side NOT IN ('debit', 'credit') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Sisi normal akun harus debit atau credit.';
  END IF;

  INSERT INTO public.payroll_gl_mappings (
    company_id,
    line_category,
    component_code,
    account_code,
    account_name,
    normal_side,
    is_active,
    updated_by
  )
  VALUES (
    v_company_id,
    v_category,
    v_comp_code,
    v_acct_code,
    v_acct_name,
    v_side,
    true,
    v_uid
  )
  ON CONFLICT (company_id, line_category, component_code)
  DO UPDATE SET
    account_code = EXCLUDED.account_code,
    account_name = EXCLUDED.account_name,
    normal_side = EXCLUDED.normal_side,
    is_active = true,
    updated_by = v_uid,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_payroll_gl_mapping(uuid, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_payroll_gl_mapping(uuid, text, text, text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. RPC #3: public.get_payroll_gl_journal(p_period_id uuid)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_payroll_gl_journal(
  p_period_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_period public.payroll_periods;
  v_company public.companies;
  v_currency text;
  v_is_sgd boolean;
  v_period_code text;
  v_is_preview boolean;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF public.is_current_user_suspended() THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED';
  END IF;

  IF p_period_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID periode payroll wajib diisi.';
  END IF;

  SELECT * INTO v_period
  FROM public.payroll_periods
  WHERE id = p_period_id;

  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Periode payroll tidak ditemukan.';
  END IF;

  IF NOT (
    public.can_access_company(v_period.company_id)
    AND v_period.company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('payroll.view', 'company', v_period.company_id)
      OR public.has_operational_permission('payroll.manage', 'company', v_period.company_id)
      OR public.has_operational_permission('payroll.approve', 'company', v_period.company_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak memiliki izin untuk mengakses jurnal GL periode ini.';
  END IF;

  SELECT * INTO v_company
  FROM public.companies
  WHERE id = v_period.company_id;

  v_currency := upper(COALESCE(NULLIF(btrim(v_company.currency), ''), 'IDR'));
  v_is_sgd := (v_currency = 'SGD');
  v_period_code := to_char(v_period.period_start, 'YYYY-MM');
  v_is_preview := (v_period.status <> 'finalized');

  WITH
  -- Step 1: Enrich each payroll record with effective cost center as of period_end
  base_records AS (
    SELECT
      pr.id AS payroll_record_id,
      pr.employee_id,
      COALESCE(
        NULLIF(btrim(ea_eff.cost_center_code), ''),
        CASE
          WHEN d.code IS NOT NULL AND char_length(btrim(d.code)) >= 1
            THEN 'CC-' || left(upper(regexp_replace(btrim(d.code), '[^A-Za-z0-9-]+', '-', 'g')), 30)
          ELSE NULL
        END,
        'GEN-000'
      ) AS cost_center_code,
      COALESCE(pr.base_salary, 0)::numeric(16,2) AS base_salary,
      COALESCE(pr.overtime, 0)::numeric(16,2) AS overtime,
      COALESCE(pr.gross, 0)::numeric(16,2) AS gross,
      COALESCE(pr.deduction, 0)::numeric(16,2) AS deduction,
      COALESCE(pr.net, 0)::numeric(16,2) AS net,
      COALESCE(pr.custom_earning_total, 0)::numeric(16,2) AS custom_earning_total,
      COALESCE(pr.custom_deduction_total, 0)::numeric(16,2) AS custom_deduction_total,
      COALESCE(psb.country_code, CASE WHEN v_is_sgd THEN 'SG' ELSE 'ID' END) AS country_code,
      GREATEST(COALESCE(psb.pph21_amount, 0)::numeric(16,2), 0) AS pph21_amount,
      GREATEST(
        (
          COALESCE(psb.bpjs_kes_employee, 0)
          + COALESCE(psb.bpjs_tk_jht_employee, 0)
          + COALESCE(psb.bpjs_tk_jp_employee, 0)
        )::numeric(16,2),
        0
      ) AS bpjs_employee_amount,
      GREATEST(
        COALESCE(
          psb.total_employer_statutory,
          COALESCE(psb.bpjs_kes_employer, 0)
            + COALESCE(psb.bpjs_tk_jht_employer, 0)
            + COALESCE(psb.bpjs_tk_jp_employer, 0)
            + COALESCE(psb.bpjs_tk_jkk_employer, 0)
            + COALESCE(psb.bpjs_tk_jkm_employer, 0)
        )::numeric(16,2),
        0
      ) AS bpjs_employer_amount,
      GREATEST(COALESCE(psb.sg_cpf_employee, 0)::numeric(16,2), 0) AS cpf_employee_amount,
      GREATEST(COALESCE(psb.sg_cpf_employer, 0)::numeric(16,2), 0) AS cpf_employer_amount,
      COALESCE(li_sum.earn_sum, 0)::numeric(16,2) AS li_earn_sum,
      COALESCE(li_sum.ded_sum, 0)::numeric(16,2) AS li_ded_sum
    FROM public.payroll_records pr
    LEFT JOIN public.employees e ON e.id = pr.employee_id
    LEFT JOIN public.departments d ON d.id = COALESCE(pr.department_id, e.department_id)
    LEFT JOIN LATERAL (
      SELECT ea.cost_center_code
      FROM public.employee_assignments ea
      WHERE ea.employee_id = pr.employee_id
        AND ea.company_id = v_period.company_id
        AND ea.assignment_type = 'primary'
        AND ea.is_active = true
        AND ea.effective_from <= v_period.period_end
        AND (ea.effective_to IS NULL OR ea.effective_to >= v_period.period_end)
      ORDER BY ea.effective_from DESC, ea.created_at DESC
      LIMIT 1
    ) ea_eff ON true
    LEFT JOIN public.payroll_statutory_breakdowns psb
      ON psb.payroll_record_id = pr.id
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(SUM(CASE WHEN li.category = 'earning' AND li.total_amount > 0 THEN li.total_amount ELSE 0 END), 0)::numeric(16,2) AS earn_sum,
        COALESCE(SUM(CASE WHEN li.category = 'deduction' AND li.total_amount > 0 THEN li.total_amount ELSE 0 END), 0)::numeric(16,2) AS ded_sum
      FROM public.payroll_record_line_items li
      WHERE li.payroll_record_id = pr.id
    ) li_sum ON true
    WHERE pr.period_id = p_period_id
      AND pr.company_id = v_period.company_id
  ),
  -- Step 2: Emit itemized custom earning/deduction postings from payroll_record_line_items
  line_item_postings AS (
    SELECT
      br.employee_id,
      br.cost_center_code,
      CASE WHEN li.category = 'earning' THEN 'custom_earning' ELSE 'custom_deduction' END AS line_category,
      COALESCE(NULLIF(upper(btrim(li.code)), ''), '*') AS component_code,
      CASE WHEN li.category = 'earning' THEN li.total_amount::numeric(16,2) ELSE 0::numeric(16,2) END AS debit_amount,
      CASE WHEN li.category = 'deduction' THEN li.total_amount::numeric(16,2) ELSE 0::numeric(16,2) END AS credit_amount
    FROM base_records br
    JOIN public.payroll_record_line_items li
      ON li.payroll_record_id = br.payroll_record_id
    WHERE li.total_amount > 0
      AND li.category IN ('earning', 'deduction')
  ),
  -- Step 3: Emit all balanced core, statutory, and net-pay-payable postings
  raw_postings AS (
    -- 3a. Base salary (debit)
    SELECT
      br.employee_id,
      br.cost_center_code,
      'base_salary'::text AS line_category,
      '*'::text AS component_code,
      GREATEST(br.base_salary, 0) AS debit_amount,
      GREATEST(-br.base_salary, 0) AS credit_amount
    FROM base_records br
    WHERE br.base_salary <> 0

    UNION ALL

    -- 3b. Overtime (debit)
    SELECT
      br.employee_id,
      br.cost_center_code,
      'overtime'::text,
      '*'::text,
      GREATEST(br.overtime, 0),
      GREATEST(-br.overtime, 0)
    FROM base_records br
    WHERE br.overtime <> 0

    UNION ALL

    -- 3c. Itemized custom earnings & deductions from payroll_record_line_items
    SELECT
      lip.employee_id,
      lip.cost_center_code,
      lip.line_category,
      lip.component_code,
      lip.debit_amount,
      lip.credit_amount
    FROM line_item_postings lip

    UNION ALL

    -- 3d. Residual custom earning (if custom_earning_total exceeds itemized rows)
    SELECT
      br.employee_id,
      br.cost_center_code,
      'custom_earning'::text,
      '*'::text,
      (br.custom_earning_total - br.li_earn_sum),
      0::numeric(16,2)
    FROM base_records br
    WHERE br.custom_earning_total > br.li_earn_sum

    UNION ALL

    -- 3e. Allowance / remaining gross earnings (fixed_allowance + meal + tax_allowance + manual_bonus)
    --     Guarantees sum(gross debits - gross credits) = br.gross identically
    SELECT
      br.employee_id,
      br.cost_center_code,
      'allowance'::text,
      '*'::text,
      GREATEST(br.gross - br.base_salary - br.overtime - GREATEST(br.custom_earning_total, br.li_earn_sum), 0),
      GREATEST(-(br.gross - br.base_salary - br.overtime - GREATEST(br.custom_earning_total, br.li_earn_sum)), 0)
    FROM base_records br
    WHERE (br.gross - br.base_salary - br.overtime - GREATEST(br.custom_earning_total, br.li_earn_sum)) <> 0

    UNION ALL

    -- 3f. Employer statutory expense (Debit): BPJS Perusahaan (ID) or Employer CPF (SG)
    SELECT
      br.employee_id,
      br.cost_center_code,
      CASE WHEN v_is_sgd THEN 'cpf_company' ELSE 'bpjs_company' END,
      '*'::text,
      CASE WHEN v_is_sgd THEN br.cpf_employer_amount ELSE br.bpjs_employer_amount END,
      0::numeric(16,2)
    FROM base_records br
    WHERE (CASE WHEN v_is_sgd THEN br.cpf_employer_amount ELSE br.bpjs_employer_amount END) > 0

    UNION ALL

    -- 3g. Employer statutory payable (Credit): Utang BPJS (ID) or CPF Payable (SG)
    SELECT
      br.employee_id,
      br.cost_center_code,
      CASE WHEN v_is_sgd THEN 'cpf_company_payable' ELSE 'bpjs_company_payable' END,
      '*'::text,
      0::numeric(16,2),
      CASE WHEN v_is_sgd THEN br.cpf_employer_amount ELSE br.bpjs_employer_amount END
    FROM base_records br
    WHERE (CASE WHEN v_is_sgd THEN br.cpf_employer_amount ELSE br.bpjs_employer_amount END) > 0

    UNION ALL

    -- 3h. Employee PPh 21 tax payable (Credit, IDR)
    SELECT
      br.employee_id,
      br.cost_center_code,
      'tax_pph21'::text,
      '*'::text,
      0::numeric(16,2),
      br.pph21_amount
    FROM base_records br
    WHERE NOT v_is_sgd AND br.pph21_amount > 0

    UNION ALL

    -- 3i. Employee BPJS payable (Credit, IDR)
    SELECT
      br.employee_id,
      br.cost_center_code,
      'bpjs_employee'::text,
      '*'::text,
      0::numeric(16,2),
      br.bpjs_employee_amount
    FROM base_records br
    WHERE NOT v_is_sgd AND br.bpjs_employee_amount > 0

    UNION ALL

    -- 3j. Employee CPF payable (Credit, SGD)
    SELECT
      br.employee_id,
      br.cost_center_code,
      'cpf_employee'::text,
      '*'::text,
      0::numeric(16,2),
      br.cpf_employee_amount
    FROM base_records br
    WHERE v_is_sgd AND br.cpf_employee_amount > 0

    UNION ALL

    -- 3k. Residual custom/manual employee deductions (ensures exact reconciliation with br.deduction)
    SELECT
      br.employee_id,
      br.cost_center_code,
      'custom_deduction'::text,
      '*'::text,
      GREATEST(-(
        br.deduction
        - (CASE WHEN v_is_sgd THEN br.cpf_employee_amount ELSE (br.pph21_amount + br.bpjs_employee_amount) END)
        - br.li_ded_sum
      ), 0),
      GREATEST(
        br.deduction
        - (CASE WHEN v_is_sgd THEN br.cpf_employee_amount ELSE (br.pph21_amount + br.bpjs_employee_amount) END)
        - br.li_ded_sum,
        0
      )
    FROM base_records br
    WHERE (
      br.deduction
      - (CASE WHEN v_is_sgd THEN br.cpf_employee_amount ELSE (br.pph21_amount + br.bpjs_employee_amount) END)
      - br.li_ded_sum
    ) <> 0

    UNION ALL

    -- 3l. Net pay payable (Credit balancing entry: gross - deduction = net)
    SELECT
      br.employee_id,
      br.cost_center_code,
      'net_pay_payable'::text,
      '*'::text,
      GREATEST(-(br.gross - br.deduction), 0),
      GREATEST((br.gross - br.deduction), 0)
    FROM base_records br
    WHERE (br.gross - br.deduction) <> 0
  ),
  -- Step 4: Resolve GL account code & name per posting (exact component -> wildcard -> currency fallback)
  mapped_postings AS (
    SELECT
      rp.employee_id,
      rp.cost_center_code,
      rp.line_category,
      COALESCE(
        m_exact.account_code,
        m_wild.account_code,
        CASE rp.line_category
          WHEN 'base_salary' THEN '5101'
          WHEN 'allowance' THEN '5102'
          WHEN 'overtime' THEN '5103'
          WHEN 'custom_earning' THEN '5104'
          WHEN 'bpjs_company' THEN '5105'
          WHEN 'cpf_company' THEN '5105'
          WHEN 'net_pay_payable' THEN '2101'
          WHEN 'tax_pph21' THEN '2102'
          WHEN 'bpjs_employee' THEN '2103'
          WHEN 'bpjs_company_payable' THEN '2103'
          WHEN 'cpf_employee' THEN '2104'
          WHEN 'cpf_company_payable' THEN '2104'
          WHEN 'custom_deduction' THEN CASE WHEN v_is_sgd THEN '2105' ELSE '2104' END
          ELSE '5999'
        END
      ) AS account_code,
      COALESCE(
        m_exact.account_name,
        m_wild.account_name,
        CASE rp.line_category
          WHEN 'base_salary' THEN CASE WHEN v_is_sgd THEN 'Salaries Expense' ELSE 'Beban Gaji Pokok' END
          WHEN 'allowance' THEN CASE WHEN v_is_sgd THEN 'Allowances Expense' ELSE 'Beban Tunjangan' END
          WHEN 'overtime' THEN CASE WHEN v_is_sgd THEN 'Overtime Expense' ELSE 'Beban Lembur' END
          WHEN 'custom_earning' THEN CASE WHEN v_is_sgd THEN 'Custom Earnings Expense' ELSE 'Beban Komponen Kustom' END
          WHEN 'bpjs_company' THEN 'Beban BPJS Perusahaan'
          WHEN 'cpf_company' THEN 'Employer CPF Expense'
          WHEN 'net_pay_payable' THEN CASE WHEN v_is_sgd THEN 'Net Pay Payable' ELSE 'Utang Gaji' END
          WHEN 'tax_pph21' THEN 'Utang PPh 21'
          WHEN 'bpjs_employee' THEN 'Utang BPJS'
          WHEN 'bpjs_company_payable' THEN 'Utang BPJS'
          WHEN 'cpf_employee' THEN 'CPF Payable'
          WHEN 'cpf_company_payable' THEN 'CPF Payable'
          WHEN 'custom_deduction' THEN CASE WHEN v_is_sgd THEN 'Employee Deductions Payable' ELSE 'Potongan Karyawan' END
          ELSE 'Akun Payroll Lainnya'
        END
      ) AS account_name,
      CASE WHEN rp.debit_amount > 0 THEN 'debit' ELSE 'credit' END AS posting_side,
      rp.debit_amount,
      rp.credit_amount
    FROM raw_postings rp
    LEFT JOIN public.payroll_gl_mappings m_exact
      ON m_exact.company_id = v_period.company_id
     AND m_exact.is_active = true
     AND m_exact.line_category = rp.line_category
     AND m_exact.component_code = rp.component_code
     AND rp.component_code <> '*'
    LEFT JOIN public.payroll_gl_mappings m_wild
      ON m_wild.company_id = v_period.company_id
     AND m_wild.is_active = true
     AND m_wild.line_category = rp.line_category
     AND m_wild.component_code = '*'
    WHERE rp.debit_amount > 0 OR rp.credit_amount > 0
  ),
  -- Step 5: Aggregate cleanly per (cost_center_code, account_code, account_name, posting_side)
  aggregated_lines AS (
    SELECT
      mp.cost_center_code AS cost_center,
      mp.account_code,
      mp.account_name,
      mp.posting_side AS normal_side,
      format('Payroll %s - %s (%s)', v_period_code, mp.account_name, mp.cost_center_code) AS description,
      ROUND(SUM(mp.debit_amount), 2) AS debit,
      ROUND(SUM(mp.credit_amount), 2) AS credit,
      COUNT(DISTINCT mp.employee_id)::integer AS employee_count,
      ARRAY_AGG(DISTINCT mp.line_category ORDER BY mp.line_category) AS line_categories
    FROM mapped_postings mp
    GROUP BY mp.cost_center_code, mp.account_code, mp.account_name, mp.posting_side
    HAVING ROUND(SUM(mp.debit_amount), 2) > 0 OR ROUND(SUM(mp.credit_amount), 2) > 0
  ),
  totals AS (
    SELECT
      COALESCE(ROUND(SUM(al.debit), 2), 0::numeric(16,2)) AS total_debit,
      COALESCE(ROUND(SUM(al.credit), 2), 0::numeric(16,2)) AS total_credit,
      COUNT(*)::integer AS line_count,
      COUNT(DISTINCT al.cost_center)::integer AS cost_center_count
    FROM aggregated_lines al
  ),
  emp_stats AS (
    SELECT COUNT(*)::integer AS employee_count FROM base_records
  )
  SELECT jsonb_build_object(
    'period_id', v_period.id,
    'company_id', v_period.company_id,
    'company_code', COALESCE(v_company.code, 'PI'),
    'period_code', v_period_code,
    'period_start', v_period.period_start,
    'period_end', v_period.period_end,
    'journal_date', v_period.period_end,
    'status', v_period.status,
    'is_preview', v_is_preview,
    'currency', v_currency,
    'employee_count', es.employee_count,
    'cost_center_count', t.cost_center_count,
    'line_count', t.line_count,
    'total_debit', t.total_debit,
    'total_credit', t.total_credit,
    'imbalance', ROUND(ABS(t.total_debit - t.total_credit), 2),
    'is_balanced', (ABS(t.total_debit - t.total_credit) <= 0.01),
    'lines', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'cost_center', al.cost_center,
            'account_code', al.account_code,
            'account_name', al.account_name,
            'normal_side', al.normal_side,
            'description', al.description,
            'debit', al.debit,
            'credit', al.credit,
            'employee_count', al.employee_count,
            'line_categories', to_jsonb(al.line_categories)
          )
          ORDER BY
            al.cost_center ASC,
            CASE WHEN al.normal_side = 'debit' THEN 0 ELSE 1 END ASC,
            al.account_code ASC,
            al.account_name ASC
        )
        FROM aggregated_lines al
      ),
      '[]'::jsonb
    )
  )
  INTO v_result
  FROM totals t
  CROSS JOIN emp_stats es;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_payroll_gl_journal(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_payroll_gl_journal(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
