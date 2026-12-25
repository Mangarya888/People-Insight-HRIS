-- =============================================================================
-- G15-B.5 Phase A SQL Acceptance Test (Migration 0033: Off-Cycle, Revision, Bank)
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
  v_nov_hq uuid := '0a761850-810c-4588-a9d4-dfd7d24098f8';
  v_super_uid uuid;
  v_admin_uid uuid;
  v_fin_uid uuid;
  v_hq_dept uuid;
  v_grp_id uuid;
  v_emp1 record;
  v_p_lt1 uuid; v_e_lt1 uuid;
  v_p_6m uuid;  v_e_6m uuid;
  v_p_off uuid; v_e_off uuid;
  v_res jsonb;
  v_res2 jsonb;
  v_thr_run_id uuid;
  v_r_lt1 numeric; v_g_lt1 bigint;
  v_r_6m numeric;
  v_r_12m numeric;
  v_off_id uuid;
  v_set_run_id uuid;
  v_rev_id uuid;
  v_nov_sum_before bigint;
  v_nov_sum_after bigint;
  v_err boolean;
  v_msg text;
  v_batch_id uuid;
BEGIN
  SELECT id INTO v_super_uid FROM auth.users WHERE email = 'super.e2e@peopleinsight.local';
  SELECT id INTO v_admin_uid FROM auth.users WHERE email = 'admin.e2e@peopleinsight.local';
  SELECT id INTO v_fin_uid FROM auth.users WHERE email = 'emp4.e2e@peopleinsight.local';
  SELECT * INTO v_emp1 FROM public.employees WHERE employee_code = 'PI-001' AND company_id = v_hq;
  SELECT id INTO v_hq_dept FROM public.departments WHERE company_id = v_hq AND is_active = true LIMIT 1;
  SELECT group_id INTO v_grp_id FROM public.companies WHERE id = v_hq;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  UPDATE public.profiles SET active_company_id = v_hq WHERE id = v_admin_uid;

  -- Synthetic employees for THR tiers: <1m (joined 2026-12-10), 6m (joined 2026-06-15), >=12m (PI-001 joined 2025-02-03)
  INSERT INTO public.persons (company_id, group_id, person_code, full_name) VALUES (v_hq, v_grp_id, 'PER-THR-LT1', 'THR New Joiner') RETURNING id INTO v_p_lt1;
  INSERT INTO public.employees (company_id, person_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_hq, v_p_lt1, 'PI-THR-LT1', 'THR New Joiner', v_hq_dept, 'Staff', '2026-12-10'::date, 'contract', 'active') RETURNING id INTO v_e_lt1;
  INSERT INTO public.employee_contracts (company_id, person_id, employee_id, contract_number, contract_type, status, valid_from)
  VALUES (v_hq, v_p_lt1, v_e_lt1, 'CTR-THR-LT1', 'contract', 'active', '2026-12-10'::date);
  INSERT INTO public.salary_components (company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate)
  VALUES (v_hq, v_e_lt1, '2026-12-01'::date, 6000000, 0, 0);

  INSERT INTO public.persons (company_id, group_id, person_code, full_name) VALUES (v_hq, v_grp_id, 'PER-THR-6M', 'THR Six Months') RETURNING id INTO v_p_6m;
  INSERT INTO public.employees (company_id, person_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_hq, v_p_6m, 'PI-THR-6M', 'THR Six Months', v_hq_dept, 'Staff', '2026-06-15'::date, 'contract', 'active') RETURNING id INTO v_e_6m;
  INSERT INTO public.employee_contracts (company_id, person_id, employee_id, contract_number, contract_type, status, valid_from)
  VALUES (v_hq, v_p_6m, v_e_6m, 'CTR-THR-6M', 'contract', 'active', '2026-06-15'::date);
  INSERT INTO public.salary_components (company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate)
  VALUES (v_hq, v_e_6m, '2026-06-01'::date, 12000000, 0, 0);

  -- T01: THR tiers (<1m=0, 6m=0.5, >=12m=1.0) + idempotent replay
  v_res := public.generate_thr_offcycle_run(v_hq, '2026-12-25'::date, 'THR-B5-TEST-01');
  v_thr_run_id := (v_res->>'run_id')::uuid;
  v_res2 := public.generate_thr_offcycle_run(v_hq, '2026-12-25'::date, 'THR-B5-TEST-01');
  SELECT prorata_ratio, gross_amount INTO v_r_lt1, v_g_lt1 FROM public.payroll_offcycle_items WHERE run_id = v_thr_run_id AND employee_id = v_e_lt1;
  SELECT prorata_ratio INTO v_r_6m FROM public.payroll_offcycle_items WHERE run_id = v_thr_run_id AND employee_id = v_e_6m;
  SELECT prorata_ratio INTO v_r_12m FROM public.payroll_offcycle_items WHERE run_id = v_thr_run_id AND employee_id = v_emp1.id;
  INSERT INTO test_results VALUES (
    'T01_THR_TIERS_AND_IDEMPOTENCY',
    CASE WHEN v_r_lt1 = 0 AND v_g_lt1 = 0 AND v_r_6m = 0.500000 AND v_r_12m = 1.000000 AND (v_res2->>'replayed')::boolean = true THEN 'PASS' ELSE 'FAIL' END,
    format('lt1=%s/%s 6m=%s 12m=%s replay=%s', v_r_lt1, v_g_lt1, v_r_6m, v_r_12m, v_res2->>'replayed')
  );

  -- T02: Bank batch rejects DRAFT offcycle run
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.generate_synthetic_bank_batch(v_hq, 'offcycle', v_thr_run_id, 'BANK-DRAFT-BLOCK');
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%SOURCE_NOT_FINALIZED%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T02_BANK_BATCH_REJECTS_DRAFT', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T03: Finalize off-cycle run & enforce immutability
  PERFORM public.finalize_offcycle_run(v_thr_run_id);
  v_err := false; v_msg := NULL;
  BEGIN
    UPDATE public.payroll_offcycle_runs SET note = 'tamper' WHERE id = v_thr_run_id;
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%RUN_FINALIZED%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T03_OFFCYCLE_FINALIZED_IMMUTABLE', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T04: Final Settlement linked to employee_offboardings + idempotent replay
  INSERT INTO public.persons (company_id, group_id, person_code, full_name) VALUES (v_hq, v_grp_id, 'PER-OFF-SET', 'Settlement Demo') RETURNING id INTO v_p_off;
  INSERT INTO public.employees (company_id, person_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_hq, v_p_off, 'PI-OFF-SET', 'Settlement Demo', v_hq_dept, 'Senior Staff', '2022-01-01'::date, 'permanent', 'active') RETURNING id INTO v_e_off;
  INSERT INTO public.employee_contracts (company_id, person_id, employee_id, contract_number, contract_type, status, valid_from)
  VALUES (v_hq, v_p_off, v_e_off, 'CTR-OFF-SET', 'permanent', 'active', '2022-01-01'::date);
  INSERT INTO public.salary_components (company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate)
  VALUES (v_hq, v_e_off, '2025-01-01'::date, 10000000, 1000000, 0);

  v_res := public.offboard_employee_effective(v_hq, v_e_off, '2026-12-20'::date, 'Mutual separation demo');
  v_off_id := (v_res->>'offboarding_id')::uuid;
  v_res := public.generate_final_settlement_run(v_hq, v_off_id, 'SET-B5-TEST-01');
  v_set_run_id := (v_res->>'run_id')::uuid;
  v_res2 := public.generate_final_settlement_run(v_hq, v_off_id, 'SET-B5-TEST-01');
  INSERT INTO test_results VALUES (
    'T04_FINAL_SETTLEMENT_AND_REPLAY',
    CASE WHEN (v_res->>'severance_amount')::bigint > 0 AND (v_res->>'service_pay_amount')::bigint > 0 AND (v_res2->>'replayed')::boolean = true THEN 'PASS' ELSE 'FAIL' END,
    format('sev=%s svc=%s net=%s replay=%s', v_res->>'severance_amount', v_res->>'service_pay_amount', v_res->>'total_net', v_res2->>'replayed')
  );

  -- T05: Controlled Revision Run append-only on finalized Nov 2026 (0 mutation on Nov 2026)
  SELECT SUM(net) INTO v_nov_sum_before FROM public.payroll_records WHERE period_id = v_nov_hq;
  v_res := public.create_payroll_revision_run(
    v_hq, v_nov_hq, 'supplement', 'Koreksi tunjangan lembur susulan Nov 2026', 'REV-B5-TEST-01',
    jsonb_build_array(jsonb_build_object('employee_id', v_emp1.id, 'delta_gross', 500000, 'delta_deduction', 25000, 'note', 'Susulan OT'))
  );
  v_rev_id := (v_res->>'revision_run_id')::uuid;
  SELECT SUM(net) INTO v_nov_sum_after FROM public.payroll_records WHERE period_id = v_nov_hq;
  INSERT INTO test_results VALUES (
    'T05_REVISION_APPEND_ONLY_NOV26_INTACT',
    CASE WHEN (v_res->>'revision_no')::int = 1 AND (v_res->>'total_delta_net')::bigint = 475000 AND v_nov_sum_before = v_nov_sum_after THEN 'PASS' ELSE 'FAIL' END,
    format('rev_no=%s delta_net=%s nov_before=%s nov_after=%s', v_res->>'revision_no', v_res->>'total_delta_net', v_nov_sum_before, v_nov_sum_after)
  );

  -- T06: SoD blocks self-approval by requester (admin_uid)
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.approve_and_finalize_revision_run(v_rev_id);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%SOD_VIOLATION%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T06_REVISION_SOD_SELF_APPROVE_BLOCKED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T07: P3 Finance Approver approves revision -> finalized & immutable
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_uid, 'role', 'authenticated')::text, true);
  PERFORM public.approve_and_finalize_revision_run(v_rev_id);
  v_err := false; v_msg := NULL;
  BEGIN
    UPDATE public.payroll_revision_runs SET reason = 'tampered reason text' WHERE id = v_rev_id;
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%REVISION_FINALIZED%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T07_REVISION_P3_APPROVE_AND_IMMUTABLE', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T08: Synthetic Bank Batch CSV on finalized regular + finalized offcycle + finalized revision + SHA-256 + append-only
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  v_res := public.generate_synthetic_bank_batch(v_hq, 'regular', v_nov_hq, 'BANK-REG-TEST-01');
  v_batch_id := (v_res->>'batch_id')::uuid;
  v_res2 := public.generate_synthetic_bank_batch(v_hq, 'regular', v_nov_hq, 'BANK-REG-TEST-01');
  v_err := false;
  BEGIN
    DELETE FROM public.payroll_bank_batches WHERE id = v_batch_id;
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%BANK_BATCH_IMMUTABLE%');
  END;
  INSERT INTO test_results VALUES (
    'T08_BANK_BATCH_FINALIZED_SHA256_IMMUTABLE',
    CASE
      WHEN (v_res->>'simulation_only')::boolean = true
       AND char_length(v_res->>'payload_sha256') = 64
       AND (v_res->>'csv_payload') LIKE '%SIMULATION_ONLY%'
       AND (v_res2->>'replayed')::boolean = true
       AND v_err = true
      THEN 'PASS' ELSE 'FAIL'
    END,
    format('rows=%s amt=%s sha_len=%s replay=%s immutable=%s', v_res->>'row_count', v_res->>'total_transfer_amount', char_length(v_res->>'payload_sha256'), v_res2->>'replayed', v_err)
  );

  -- T09: Cross-company offboarding rejected on Final Settlement
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
    PERFORM public.generate_final_settlement_run(v_sg, v_off_id, 'SET-CROSS-CO');
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T09_CROSS_COMPANY_SETTLEMENT_BLOCKED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T10: Bank batch on finalized offcycle & revision both succeed
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  v_res := public.generate_synthetic_bank_batch(v_hq, 'offcycle', v_thr_run_id, 'BANK-OFF-TEST-01');
  v_res2 := public.generate_synthetic_bank_batch(v_hq, 'revision', v_rev_id, 'BANK-REV-TEST-01');
  INSERT INTO test_results VALUES (
    'T10_BANK_BATCH_OFFCYCLE_AND_REVISION',
    CASE WHEN (v_res->>'row_count')::int > 0 AND (v_res2->>'row_count')::int = 1 AND (v_res2->>'total_transfer_amount')::bigint = 475000 THEN 'PASS' ELSE 'FAIL' END,
    format('off_rows=%s rev_amt=%s', v_res->>'row_count', v_res2->>'total_transfer_amount')
  );
END;
$$;

SELECT test_id, status, detail FROM test_results ORDER BY test_id;
SELECT count(*) FILTER (WHERE status = 'PASS') AS passed, count(*) AS total FROM test_results;

ROLLBACK;
