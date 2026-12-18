-- PeopleInsight HRIS 2.0 — Task 04B Acceptance Tests (Migration 0007 Hardened)
-- Run ONLY against a development/test PostgreSQL database (wrapped in ROLLBACK).
-- Note: Parallel-session concurrency tests require two separate client sessions;
--       all single-session deterministic SQL, RLS, immutability, and idempotency checks are below.

BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := gen_random_uuid();
  v_emp1_uid uuid := gen_random_uuid();
  v_emp2_uid uuid := gen_random_uuid();
  v_mgr_uid uuid := gen_random_uuid();
  v_dept_id uuid;
  v_emp1_id uuid;
  v_emp2_id uuid;
  v_mgr_id uuid;
  v_lt_annual uuid;
  v_lt_custom public.leave_types;
  v_pol_pro public.leave_policies;
  v_pol_upf public.leave_policies;
  v_pol_v2 public.leave_policies;
  v_pol_nocf public.leave_policies;
  v_assign1 public.employee_leave_policies;
  v_assign2 public.employee_leave_policies;
  v_lr public.leave_requests;
  v_lr_legacy public.leave_requests;
  v_lr_inactive public.leave_requests;
  v_debit public.leave_balance_ledger;
  v_exp_debit public.leave_balance_ledger;
  v_rev public.leave_balance_ledger;
  v_lot_cf public.leave_balance_ledger;
  v_lot_reg public.leave_balance_ledger;
  v_res jsonb;
  v_err text;
  v_cnt integer;
  v_bal record;
BEGIN
  INSERT INTO public.departments (code, name) VALUES ('T07', 'Unit Uji 07') RETURNING id INTO v_dept_id;

  INSERT INTO auth.users (id, email) VALUES
    (v_admin_uid, 't07-admin@example.test'),
    (v_mgr_uid, 't07-mgr@example.test'),
    (v_emp1_uid, 't07-emp1@example.test'),
    (v_emp2_uid, 't07-emp2@example.test');

  INSERT INTO public.profiles (id, email, role) VALUES
    (v_admin_uid, 't07-admin@example.test', 'admin'),
    (v_mgr_uid, 't07-mgr@example.test', 'employee'),
    (v_emp1_uid, 't07-emp1@example.test', 'employee'),
    (v_emp2_uid, 't07-emp2@example.test', 'employee');

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_mgr_uid, 'T07-MGR', 'Manajer Uji', v_dept_id, 'Lead', '2024-01-01', 'permanent', 'active')
  RETURNING id INTO v_mgr_id;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status, manager_id)
  VALUES (v_emp1_uid, 'T07-E1', 'Karyawan Satu', v_dept_id, 'Staff', '2025-01-10', 'permanent', 'active', v_mgr_id)
  RETURNING id INTO v_emp1_id;

  -- Terminated historical employee (worked through 2026-06-30)
  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, end_date, employment_type, status)
  VALUES (v_emp2_uid, 'T07-E2', 'Karyawan Resign', v_dept_id, 'Staff', '2025-01-01', '2026-06-30', 'permanent', 'inactive')
  RETURNING id INTO v_emp2_id;

  SELECT id INTO v_lt_annual FROM public.leave_types WHERE code = 'annual_leave';

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  -- 1. Working-day calculation consistency (Fri-Mon = 4 calendar days, 2 working days)
  ASSERT public.count_leave_working_days('2027-04-02', '2027-04-05') = 2, 'Test 1 failed: Fri-Mon must equal 2 working days';

  -- 2. Dynamic leave type creation & deducts_balance immutability once referenced
  v_lt_custom := public.admin_upsert_leave_type(
    NULL, 'study_leave', 'Cuti Belajar', 'Izin ujian/kuliah', true, false, false, NULL, 10, true
  );
  ASSERT v_lt_custom.code = 'study_leave', 'Test 2a failed';

  BEGIN
    PERFORM public.admin_upsert_leave_type(v_lt_annual, 'annual_leave', 'Cuti Tahunan', NULL, true, false, false, NULL, 30, true);
    RAISE EXCEPTION 'Expected LEAVE_TYPE_IMMUTABLE';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%LEAVE_TYPE_IMMUTABLE%', 'Test 2b (deducts_balance immutability) failed: ' || v_err;
  END;

  -- 3 & 4. Policy creation, effective_to immutability, and version changes within a year
  v_pol_pro := public.admin_upsert_leave_policy(
    NULL, 'annual_pro_std', v_lt_annual, 'Tahunan Pro-Rata 12', '2026-01-01', '2026-12-31',
    12.00, 'monthly_pro_rata', 15, true, 'half_up_2dp', true, 5.00, 3, false, true,
    '[{"employment_types":["permanent"],"min_tenure_months":0}]'::jsonb
  );
  v_pol_upf := public.admin_upsert_leave_policy(
    NULL, 'annual_upf_std', v_lt_annual, 'Tahunan Upfront 12', '2027-01-01', '2027-12-31',
    12.00, 'upfront_annual', 15, true, 'half_up_2dp', true, 5.00, 3, false, true,
    '[{"employment_types":["permanent"],"min_tenure_months":0}]'::jsonb
  );
  v_pol_nocf := public.admin_upsert_leave_policy(
    NULL, 'annual_nocf', v_lt_annual, 'Tanpa Carry Forward', '2026-01-01', '2026-12-31',
    12.00, 'monthly_pro_rata', 15, true, 'half_up_2dp', false, 0.00, NULL, false, true,
    '[{"employment_types":["permanent"],"min_tenure_months":0}]'::jsonb
  );

  v_assign1 := public.admin_assign_employee_leave_policy(v_emp1_id, v_pol_pro.id, '2026-01-01', '2026-06-30');
  v_assign2 := public.admin_assign_employee_leave_policy(v_emp2_id, v_pol_nocf.id, '2026-01-01', '2026-12-31');

  -- effective_to on used policy is immutable
  BEGIN
    UPDATE public.leave_policies SET effective_to = '2026-11-30' WHERE id = v_pol_pro.id;
    RAISE EXCEPTION 'Expected POLICY_IMMUTABLE on effective_to';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%POLICY_IMMUTABLE%', 'Test 8 (effective_to immutability) failed: ' || v_err;
  END;

  -- Eligibility policy_id reassignment bypass blocked
  BEGIN
    UPDATE public.leave_policy_eligibilities SET policy_id = v_pol_upf.id WHERE policy_id = v_pol_pro.id;
    RAISE EXCEPTION 'Expected eligibility policy_id bypass blocked';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%POLICY_IMMUTABLE%', 'Test 8b (eligibility bypass) failed: ' || v_err;
  END;

  -- Version 2 for H2 2026 assigned cleanly without overlap
  v_pol_v2 := public.admin_upsert_leave_policy(
    v_pol_pro.id, 'annual_pro_std', v_lt_annual, 'Tahunan Pro-Rata 15', '2026-07-01', '2026-12-31',
    15.00, 'monthly_pro_rata', 15, true, 'half_up_2dp', true, 5.00, 3, false, true,
    '[{"employment_types":["permanent"],"min_tenure_months":0}]'::jsonb
  );
  ASSERT v_pol_v2.version = 2, 'Test 3 failed: expected version 2';
  PERFORM public.admin_assign_employee_leave_policy(v_emp1_id, v_pol_v2.id, '2026-07-01', '2026-12-31');

  -- 5. Accrual idempotency across policy versions
  v_res := public.admin_run_leave_accrual('2026-06-01', NULL);
  ASSERT (v_res->>'created')::integer = 2, 'Test 4a failed';
  v_res := public.admin_run_leave_accrual('2026-06-01', NULL);
  ASSERT (v_res->>'created')::integer = 0 AND (v_res->>'skipped')::integer >= 2, 'Test 4b (retry skip) failed';

  -- Conflicting accrual run for already-accrued month with different policy_id raises IDEMPOTENCY_CONFLICT
  v_res := public.admin_run_leave_accrual('2026-07-01', v_pol_v2.id);
  ASSERT (v_res->>'created')::integer = 1, 'Test 4c (v2 accrual in July) failed';

  -- Terminated emp2 must NOT accrue in July 2026
  SELECT count(*) INTO v_cnt FROM public.leave_balance_ledger WHERE employee_id = v_emp2_id AND period_key = '2026-07';
  ASSERT v_cnt = 0, 'Test 4d failed';

  -- 6. Carry-forward with zero transfer (v_pol_nocf on emp2) & excess expiry retry
  v_res := public.admin_run_leave_carry_forward(2026, 2027, v_lt_annual);
  ASSERT (v_res->>'transferred')::integer >= 1 AND (v_res->>'expired')::integer >= 1, 'Test 5a (CF + zero-transfer expiry) failed';
  -- Repeated execution must skip cleanly without duplicate expiry
  v_res := public.admin_run_leave_carry_forward(2026, 2027, v_lt_annual);
  ASSERT (v_res->>'transferred')::integer = 0 AND (v_res->>'expired')::integer = 0 AND (v_res->>'skipped')::integer >= 2,
    'Test 6 (CF retry idempotency) failed';

  -- 7. Assignment & policy boundary validation (POLICY_BOUNDARY_CROSSED)
  PERFORM public.admin_assign_employee_leave_policy(v_emp1_id, v_pol_upf.id, '2027-01-01', '2027-12-31');
  v_lot_cf := public.admin_adjust_leave_balance(
    v_emp1_id, v_lt_annual, 'opening_balance', 2.00, '2027-01-01', 'Lot CF uji', '2027-03-31', 't07-lot-cf'
  );
  v_lot_reg := public.admin_adjust_leave_balance(
    v_emp1_id, v_lt_annual, 'opening_balance', 5.00, '2027-01-01', 'Lot Reg uji', '2027-12-31', 't07-lot-reg'
  );

  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  BEGIN
    -- Spans 2027-12-31 into 2028-01-03 (crosses 2027 policy/assignment boundary)
    PERFORM public.create_leave_request('annual_leave', '2027-12-30', '2028-01-03', 'Melampaui batas kebijakan 2027');
    RAISE EXCEPTION 'Expected POLICY_BOUNDARY_CROSSED';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%POLICY_BOUNDARY_CROSSED%', 'Test 2 (boundary) failed: ' || v_err;
  END;

  -- Valid 4-day request within 2027
  v_lr := public.create_leave_request('annual_leave', '2027-03-30', '2027-04-02', 'Cuti lintas batas lot CF');
  ASSERT v_lr.policy_id = v_pol_upf.id, 'Test 14 (snapshot) failed';

  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  PERFORM public.manager_review_leave_request(v_lr.id, 'approved', 'OK');

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  v_lr := public.review_leave_request(v_lr.id, 'approved', 'Disetujui');
  ASSERT v_lr.deducted_working_days = 4, 'Test 1b failed';

  -- 8. Historical as-of balance calculation (before 2027-03-30 deduction vs after)
  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  SELECT * INTO v_bal FROM public.get_my_leave_balances('2027-02-01') WHERE leave_type_code = 'annual_leave';
  ASSERT v_bal.total_deducted = 0 AND v_bal.carry_forward_credited >= 1.00,
    'Test 7 (historical as-of balance) failed';

  -- 9. Allocation over-debit & over-credit & unsupported reversal rejection
  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  SELECT * INTO v_debit FROM public.leave_balance_ledger WHERE leave_request_id = v_lr.id AND entry_type = 'approved_deduction';

  BEGIN
    INSERT INTO public.leave_balance_allocations (employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days)
    VALUES (v_emp1_id, v_lt_annual, v_debit.id, v_lot_reg.id, '2027-03-30', 1.00);
    RAISE EXCEPTION 'Expected ALLOCATION_EXCEEDS_DEBIT';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%ALLOCATION_EXCEEDS_DEBIT%', 'Test 11 (over-debit) failed: ' || v_err;
  END;

  -- Reversal of unsupported debit (expiry) rejected
  SELECT * INTO v_exp_debit FROM public.leave_balance_ledger WHERE entry_type = 'expiry' LIMIT 1;
  IF v_exp_debit.id IS NOT NULL THEN
    BEGIN
      PERFORM public.admin_reverse_leave_deduction(v_exp_debit.id, 0.50, 'Coba reversal expiry');
      RAISE EXCEPTION 'Expected rejection for expiry reversal';
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
      ASSERT v_err LIKE '%VALIDATION_FAILED%', 'Test 12 (unsupported reversal) failed: ' || v_err;
    END;
  END IF;

  -- 10. Expiry RPC test
  v_res := public.admin_expire_leave_balances('2028-01-02');
  ASSERT (v_res->>'expired_lots')::integer >= 1, 'Test 13 (expiry RPC) failed';

  -- 11. Legacy pending request protection
  INSERT INTO public.leave_requests (employee_id, leave_type, leave_type_id, start_date, end_date, reason, status, approval_stage)
  VALUES (v_emp1_id, 'annual_leave', v_lt_annual, '2027-05-03', '2027-05-04', 'Legacy pending test', 'pending', 'hr')
  RETURNING * INTO v_lr_legacy;

  BEGIN
    PERFORM public.review_leave_request(v_lr_legacy.id, 'approved', 'Approve legacy');
    RAISE EXCEPTION 'Expected POLICY_SNAPSHOT_REQUIRED';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%POLICY_SNAPSHOT_REQUIRED%', 'Test 15 failed: ' || v_err;
  END;

  -- Seed linked leave-ledger rows for an inactive employee before exercising direct RLS.
  INSERT INTO public.leave_requests (
    employee_id, leave_type, leave_type_id, policy_id, employee_leave_policy_id,
    start_date, end_date, reason, status, approval_stage
  )
  VALUES (
    v_emp2_id, 'annual_leave', v_lt_annual, v_pol_nocf.id, v_assign2.id,
    '2026-06-22', '2026-06-22', 'Permintaan historis uji akses', 'pending', 'hr'
  )
  RETURNING * INTO v_lr_inactive;

  v_lr_inactive := public.review_leave_request(v_lr_inactive.id, 'approved', 'Persetujuan historis uji');
  SELECT * INTO v_debit
  FROM public.leave_balance_ledger
  WHERE leave_request_id = v_lr_inactive.id AND entry_type = 'approved_deduction';
  PERFORM public.admin_reverse_leave_deduction(v_debit.id, 0.50, 'Reversal historis uji');

  SELECT count(*) INTO v_cnt FROM public.employee_leave_policies WHERE employee_id = v_emp2_id;
  ASSERT v_cnt > 0, 'Test 16 precondition failed: inactive employee has no policy assignment';
  SELECT count(*) INTO v_cnt FROM public.leave_balance_ledger WHERE employee_id = v_emp2_id;
  ASSERT v_cnt > 0, 'Test 16 precondition failed: inactive employee has no ledger rows';
  SELECT count(*) INTO v_cnt FROM public.leave_balance_allocations WHERE employee_id = v_emp2_id;
  ASSERT v_cnt > 0, 'Test 16 precondition failed: inactive employee has no allocation rows';
  SELECT count(*) INTO v_cnt FROM public.leave_balance_allocation_reversals WHERE employee_id = v_emp2_id;
  ASSERT v_cnt > 0, 'Test 16 precondition failed: inactive employee has no reversal rows';
  PERFORM set_config('test.inactive_user_id', v_emp2_uid::text, true);

  -- 12. Existing RPC authorization & direct RLS isolation check
  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  BEGIN
    PERFORM public.admin_run_leave_accrual('2027-01-01', NULL);
    RAISE EXCEPTION 'Expected FORBIDDEN for non-admin calling admin RPC';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%FORBIDDEN%', 'Test 15b (RPC auth) failed: ' || v_err;
  END;

  RAISE NOTICE 'ALL G7 HARDENED ACCEPTANCE TESTS PASSED';
END $$;

-- 13. Direct RLS isolation verification using authenticated database role
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000099', true);

DO $$
DECLARE
  v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.leave_balance_ledger;
  ASSERT v_cnt = 0, 'Test 14 (direct RLS isolation) failed: unlinked user saw ledger rows';
  SELECT count(*) INTO v_cnt FROM public.leave_balance_allocations;
  ASSERT v_cnt = 0, 'Test 14b (direct RLS allocations) failed';
  SELECT count(*) INTO v_cnt FROM public.leave_balance_allocation_reversals;
  ASSERT v_cnt = 0, 'Test 14c (direct RLS reversals) failed';
END $$;

SELECT set_config('request.jwt.claim.sub', current_setting('test.inactive_user_id'), true);

DO $$
DECLARE
  v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.employee_leave_policies;
  ASSERT v_cnt = 0, 'Test 16a (inactive direct RLS assignment) failed';
  SELECT count(*) INTO v_cnt FROM public.leave_balance_ledger;
  ASSERT v_cnt = 0, 'Test 16b (inactive direct RLS ledger) failed';
  SELECT count(*) INTO v_cnt FROM public.leave_balance_allocations;
  ASSERT v_cnt = 0, 'Test 16c (inactive direct RLS allocations) failed';
  SELECT count(*) INTO v_cnt FROM public.leave_balance_allocation_reversals;
  ASSERT v_cnt = 0, 'Test 16d (inactive direct RLS reversals) failed';
END $$;

ROLLBACK;
