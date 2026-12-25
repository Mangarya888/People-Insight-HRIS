-- =============================================================================
-- G15-B.5 Batch 1 SQL Acceptance Test (Migration 0032: Prorata & Statutory Engine)
-- Runs entirely inside a transaction and rolls back cleanly (zero DB clutter).
-- =============================================================================
\set ON_ERROR_STOP on
BEGIN;

CREATE TEMP TABLE test_results (
  test_id text PRIMARY KEY,
  status text NOT NULL,
  detail text NOT NULL
);

DO $$
DECLARE
  v_hq uuid := '00000000-0000-4000-8000-000000000010';
  v_sg uuid := '535ee645-5f93-4c1c-9d59-d2975fbd4f8f';
  v_nov_hq_period uuid := '0a761850-810c-4588-a9d4-dfd7d24098f8';
  v_super_uid uuid;
  v_emp1 record;
  v_sg_emp record;
  v_hq_dept uuid;
  v_grp_id uuid;
  v_join_person uuid;
  v_join_emp uuid;
  v_off_person uuid;
  v_off_emp uuid;
  v_res jsonb;
  v_res2 jsonb;
  v_gross_pph bigint;
  v_grossup_pph bigint;
  v_draft_period_id uuid;
  v_locked_period_id uuid;
  v_adj_id uuid;
  v_adj_status text;
  v_adj_period uuid;
  v_err boolean;
  v_msg text;
  v_nov_rec_id uuid;
  v_nov_emp_id uuid;
BEGIN
  SELECT id INTO v_super_uid FROM auth.users WHERE email = 'super.e2e@peopleinsight.local';
  SELECT * INTO v_emp1 FROM public.employees WHERE employee_code = 'PI-001' AND company_id = v_hq;
  SELECT * INTO v_sg_emp FROM public.employees WHERE employee_code = 'SG-001' AND company_id = v_sg;
  SELECT id INTO v_hq_dept FROM public.departments WHERE company_id = v_hq AND is_active = true LIMIT 1;
  SELECT group_id INTO v_grp_id FROM public.companies WHERE id = v_hq;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  UPDATE public.profiles SET active_company_id = v_hq WHERE id = v_super_uid;

  -- T01: Full-month prorata = 1.000000 (PI-001 active since 2025-02-03, testing Nov 2026 30 days)
  v_res := public.calculate_employee_prorata(v_hq, v_emp1.id, '2026-11-01'::date, '2026-11-30'::date);
  INSERT INTO test_results VALUES (
    'T01_PRORATA_FULL_MONTH',
    CASE WHEN (v_res->>'active_days')::int = 30 AND (v_res->>'total_days')::int = 30 AND (v_res->>'prorata_factor')::numeric = 1.0 THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T02: Mid-month join prorata (contract valid_from = 2026-12-16 in 31-day Dec -> 16/31 = 0.516129)
  INSERT INTO public.persons (company_id, group_id, person_code, full_name, is_active)
  VALUES (v_hq, v_grp_id, 'PER-B5-JOIN', 'Join Mid Month Demo', true) RETURNING id INTO v_join_person;
  INSERT INTO public.employees (company_id, person_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_hq, v_join_person, 'PI-B5-JOIN', 'Join Mid Month Demo', v_hq_dept, 'Staff', '2026-12-16'::date, 'contract', 'active') RETURNING id INTO v_join_emp;
  INSERT INTO public.employee_contracts (company_id, person_id, employee_id, contract_number, contract_type, status, valid_from)
  VALUES (v_hq, v_join_person, v_join_emp, 'CTR-B5-JOIN-01', 'contract', 'active', '2026-12-16'::date);

  v_res := public.calculate_employee_prorata(v_hq, v_join_emp, '2026-12-01'::date, '2026-12-31'::date);
  INSERT INTO test_results VALUES (
    'T02_PRORATA_MID_MONTH_JOIN',
    CASE WHEN (v_res->>'active_days')::int = 16 AND (v_res->>'total_days')::int = 31 AND (v_res->>'prorata_factor')::numeric = 0.516129 THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T03: Mid-month offboarding prorata (active since 2025-01-01, offboarded effective 2026-12-15 -> half-open [Dec 1, Dec 15) = 14/31 = 0.451613)
  INSERT INTO public.persons (company_id, group_id, person_code, full_name, is_active)
  VALUES (v_hq, v_grp_id, 'PER-B5-OFF', 'Offboard Mid Month Demo', true) RETURNING id INTO v_off_person;
  INSERT INTO public.employees (company_id, person_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_hq, v_off_person, 'PI-B5-OFF', 'Offboard Mid Month Demo', v_hq_dept, 'Staff', '2025-01-01'::date, 'permanent', 'active') RETURNING id INTO v_off_emp;
  INSERT INTO public.employee_contracts (company_id, person_id, employee_id, contract_number, contract_type, status, valid_from)
  VALUES (v_hq, v_off_person, v_off_emp, 'CTR-B5-OFF-01', 'permanent', 'active', '2025-01-01'::date);
  PERFORM public.offboard_employee_effective(v_hq, v_off_emp, '2026-12-15'::date, 'Resignation mid-month test');

  v_res := public.calculate_employee_prorata(v_hq, v_off_emp, '2026-12-01'::date, '2026-12-31'::date);
  INSERT INTO test_results VALUES (
    'T03_PRORATA_MID_MONTH_OFFBOARD',
    CASE WHEN (v_res->>'active_days')::int = 14 AND (v_res->>'total_days')::int = 31 AND (v_res->>'prorata_factor')::numeric = 0.451613 THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T04: PPh 21 TER Category A (TK/0, gross 10.000.000 + employer BPJS Kes 400k + JKK 24k + JKM 30k = 10.454.000 -> TER A 2.50%)
  PERFORM public.upsert_employee_tax_profile(v_hq, v_emp1.id, 'ID', 'TK/0', 'gross', true, true, true, 0.0024, 'citizen', '2025-01-01'::date);
  v_res := public.calculate_statutory_deductions(v_hq, v_emp1.id, 10000000, 10000000, '2026-12-01'::date);
  v_gross_pph := (v_res->>'pph21_amount')::bigint;
  INSERT INTO test_results VALUES (
    'T04_PPH21_TER_A_GROSS',
    CASE WHEN v_res->>'ter_category' = 'A' AND (v_res->>'tax_rate_pct')::numeric = 2.50 AND v_gross_pph = ROUND(10454000 * 0.025) THEN 'PASS' ELSE 'FAIL' END,
    format('cat=%s rate=%s pph21=%s', v_res->>'ter_category', v_res->>'tax_rate_pct', v_gross_pph)
  );

  -- T05: PPh 21 TER Category B (K/1, taxable 10.454.000 -> TER B 1.50%)
  PERFORM public.upsert_employee_tax_profile(v_hq, v_emp1.id, 'ID', 'K/1', 'gross', true, true, true, 0.0024, 'citizen', '2025-01-01'::date);
  v_res := public.calculate_statutory_deductions(v_hq, v_emp1.id, 10000000, 10000000, '2026-12-01'::date);
  INSERT INTO test_results VALUES (
    'T05_PPH21_TER_B_GROSS',
    CASE WHEN v_res->>'ter_category' = 'B' AND (v_res->>'tax_rate_pct')::numeric = 1.50 AND (v_res->>'pph21_amount')::bigint = ROUND(10454000 * 0.015) THEN 'PASS' ELSE 'FAIL' END,
    format('cat=%s rate=%s pph21=%s', v_res->>'ter_category', v_res->>'tax_rate_pct', v_res->>'pph21_amount')
  );

  -- T06: PPh 21 TER Category C (K/3, taxable 10.454.000 -> TER C 1.50%)
  PERFORM public.upsert_employee_tax_profile(v_hq, v_emp1.id, 'ID', 'K/3', 'gross', true, true, true, 0.0024, 'citizen', '2025-01-01'::date);
  v_res := public.calculate_statutory_deductions(v_hq, v_emp1.id, 10000000, 10000000, '2026-12-01'::date);
  INSERT INTO test_results VALUES (
    'T06_PPH21_TER_C_GROSS',
    CASE WHEN v_res->>'ter_category' = 'C' AND (v_res->>'tax_rate_pct')::numeric = 1.50 AND (v_res->>'pph21_amount')::bigint = ROUND(10454000 * 0.015) THEN 'PASS' ELSE 'FAIL' END,
    format('cat=%s rate=%s pph21=%s', v_res->>'ter_category', v_res->>'tax_rate_pct', v_res->>'pph21_amount')
  );

  -- T07: PPh 21 TER gross_up method (TK/0, tax_allowance = pph21 > gross pph21)
  PERFORM public.upsert_employee_tax_profile(v_hq, v_emp1.id, 'ID', 'TK/0', 'gross_up', true, true, true, 0.0024, 'citizen', '2025-01-01'::date);
  v_res := public.calculate_statutory_deductions(v_hq, v_emp1.id, 10000000, 10000000, '2026-12-01'::date);
  v_grossup_pph := (v_res->>'pph21_amount')::bigint;
  INSERT INTO test_results VALUES (
    'T07_PPH21_TER_A_GROSS_UP',
    CASE WHEN v_grossup_pph > v_gross_pph AND (v_res->>'tax_allowance_amount')::bigint = v_grossup_pph THEN 'PASS' ELSE 'FAIL' END,
    format('gross_pph=%s grossup_pph=%s allowance=%s rate=%s', v_gross_pph, v_grossup_pph, v_res->>'tax_allowance_amount', v_res->>'tax_rate_pct')
  );

  -- T08: BPJS Kesehatan & JP caps respected above ceiling (base+fixed = 25.000.000)
  PERFORM public.upsert_employee_tax_profile(v_hq, v_emp1.id, 'ID', 'TK/0', 'gross', true, true, true, 0.0024, 'citizen', '2025-01-01'::date);
  v_res := public.calculate_statutory_deductions(v_hq, v_emp1.id, 25000000, 25000000, '2026-12-01'::date);
  INSERT INTO test_results VALUES (
    'T08_BPJS_CAPS_ABOVE_CEILING',
    CASE
      WHEN (v_res->>'bpjs_kes_employee')::bigint = 120000
       AND (v_res->>'bpjs_kes_employer')::bigint = 480000
       AND (v_res->>'bpjs_tk_jp_employee')::bigint = 100423
       AND (v_res->>'bpjs_tk_jp_employer')::bigint = 200846
       AND (v_res->>'bpjs_tk_jht_employee')::bigint = 500000
      THEN 'PASS' ELSE 'FAIL'
    END,
    format('kes_e=%s kes_c=%s jp_e=%s jp_c=%s jht_e=%s', v_res->>'bpjs_kes_employee', v_res->>'bpjs_kes_employer', v_res->>'bpjs_tk_jp_employee', v_res->>'bpjs_tk_jp_employer', v_res->>'bpjs_tk_jht_employee')
  );

  -- T09: BPJS Kesehatan & JP below ceiling (base+fixed = 6.000.000)
  v_res := public.calculate_statutory_deductions(v_hq, v_emp1.id, 6000000, 6000000, '2026-12-01'::date);
  INSERT INTO test_results VALUES (
    'T09_BPJS_BELOW_CEILING',
    CASE
      WHEN (v_res->>'bpjs_kes_employee')::bigint = 60000
       AND (v_res->>'bpjs_kes_employer')::bigint = 240000
       AND (v_res->>'bpjs_tk_jp_employee')::bigint = 60000
       AND (v_res->>'bpjs_tk_jht_employee')::bigint = 120000
      THEN 'PASS' ELSE 'FAIL'
    END,
    format('kes_e=%s kes_c=%s jp_e=%s jht_e=%s', v_res->>'bpjs_kes_employee', v_res->>'bpjs_kes_employer', v_res->>'bpjs_tk_jp_employee', v_res->>'bpjs_tk_jht_employee')
  );

  -- T10: PI-SG Citizen uses SG simulation (0 PPh21, 0 BPJS ID, CPF capped at 7400 SGD)
  v_res := public.calculate_statutory_deductions(v_sg, v_sg_emp.id, 9000, 9000, '2026-12-01'::date);
  INSERT INTO test_results VALUES (
    'T10_SG_STATUTORY_SIM_CITIZEN',
    CASE
      WHEN v_res->>'country_code' = 'SG'
       AND (v_res->>'pph21_amount')::bigint = 0
       AND (v_res->>'bpjs_kes_employee')::bigint = 0
       AND (v_res->>'bpjs_tk_jht_employee')::bigint = 0
       AND (v_res->>'sg_cpf_employee')::bigint = 1480
       AND (v_res->>'sg_cpf_employer')::bigint = 1258
      THEN 'PASS' ELSE 'FAIL'
    END,
    format('country=%s pph21=%s bpjs=%s cpf_e=%s cpf_c=%s', v_res->>'country_code', v_res->>'pph21_amount', v_res->>'bpjs_kes_employee', v_res->>'sg_cpf_employee', v_res->>'sg_cpf_employer')
  );

  -- T11: PI-SG Foreigner yields 0 CPF
  PERFORM public.upsert_employee_tax_profile(v_sg, v_sg_emp.id, 'SG', 'TK/0', 'gross', false, false, false, 0, 'foreigner', '2025-01-01'::date);
  v_res := public.calculate_statutory_deductions(v_sg, v_sg_emp.id, 6000, 6000, '2026-12-01'::date);
  INSERT INTO test_results VALUES (
    'T11_SG_FOREIGNER_ZERO_CPF',
    CASE WHEN (v_res->>'sg_cpf_employee')::bigint = 0 AND (v_res->>'sg_cpf_employer')::bigint = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('cpf_e=%s cpf_c=%s', v_res->>'sg_cpf_employee', v_res->>'sg_cpf_employer')
  );

  -- T12: compute_payroll_period_statutory integrates attendance_locked_periods + post_lock_adjustment_queue + idempotent replay
  v_res := public.lock_attendance_period(v_hq, '2026-10-01'::date, '2026-10-31'::date);
  v_locked_period_id := (v_res->>'locked_period_id')::uuid;
  v_res := public.queue_post_lock_adjustment(v_hq, v_locked_period_id, v_emp1.id, '2026-10-15'::date, 'worked_minutes_delta', 60, 'Approved late OT adjustment');
  v_adj_id := (v_res->>'adjustment_id')::uuid;

  INSERT INTO public.payroll_periods (company_id, period_start, period_end, status)
  VALUES (v_hq, '2026-10-01'::date, '2026-10-31'::date, 'draft')
  RETURNING id INTO v_draft_period_id;

  INSERT INTO public.payroll_records (
    company_id, period_id, employee_id, employee_code_snapshot, name_snapshot,
    department_id, department_name_snapshot,
    base_salary, fixed_allowance, meal_rate, present_days,
    meal_total, overtime_auto, overtime_manual_adjustment, overtime, bonus, deduction, gross, net, payment_status
  ) VALUES (
    v_hq, v_draft_period_id, v_emp1.id, v_emp1.employee_code, v_emp1.full_name,
    v_emp1.department_id, 'Teknologi Informasi',
    7500000, 750000, 35000, 20,
    700000, 0, 0, 0, 0, 0, 8950000, 8950000, 'unpaid'
  );

  v_res := public.compute_payroll_period_statutory(v_draft_period_id);
  v_res2 := public.compute_payroll_period_statutory(v_draft_period_id);
  SELECT status, applied_payroll_period_id INTO v_adj_status, v_adj_period
  FROM public.post_lock_adjustment_queue WHERE id = v_adj_id;

  INSERT INTO test_results VALUES (
    'T12_COMPUTE_PERIOD_LOCK_QUEUE_IDEMPOTENT',
    CASE
      WHEN (v_res->>'records_computed')::int = 1
       AND (v_res->>'attendance_locked_period_id')::uuid = v_locked_period_id
       AND (v_res->>'total_post_lock_adjustments_applied')::int = 1
       AND (v_res2->>'total_employee_statutory')::bigint = (v_res->>'total_employee_statutory')::bigint
       AND v_adj_status = 'applied_next_period'
       AND v_adj_period = v_draft_period_id
      THEN 'PASS' ELSE 'FAIL'
    END,
    format('r1=%s adj_status=%s', v_res::text, v_adj_status)
  );

  -- T13: Existing finalized Nov 2026 period rejects compute_payroll_period_statutory (immutable)
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.compute_payroll_period_statutory(v_nov_hq_period);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%PERIOD_FINALIZED%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T13_FINALIZED_NOV26_RPC_IMMUTABLE', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T14: Direct breakdown insert on finalized Nov 2026 period blocked by trigger
  SELECT id, employee_id INTO v_nov_rec_id, v_nov_emp_id
  FROM public.payroll_records WHERE period_id = v_nov_hq_period LIMIT 1;
  v_err := false; v_msg := NULL;
  BEGIN
    INSERT INTO public.payroll_statutory_breakdowns (
      company_id, period_id, payroll_record_id, employee_id, country_code
    ) VALUES (
      v_hq, v_nov_hq_period, v_nov_rec_id, v_nov_emp_id, 'ID'
    );
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%PERIOD_FINALIZED%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T14_FINALIZED_NOV26_TRIGGER_IMMUTABLE', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T15: Cross-company employee blocked on calculate_statutory_deductions & calculate_employee_prorata
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.calculate_statutory_deductions(v_hq, v_sg_emp.id, 5000, 5000, '2026-12-01'::date);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T15_CROSS_COMPANY_BLOCKED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));
END;
$$;

SELECT test_id, status, detail FROM test_results ORDER BY test_id;
SELECT count(*) FILTER (WHERE status = 'PASS') AS passed, count(*) AS total FROM test_results;

ROLLBACK;
