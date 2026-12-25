-- PeopleInsight HRIS 2.0 — G14 Enterprise Multi-Company & Tenant Isolation Acceptance Tests
-- REQUIRES ISOLATED LOCAL POSTGRESQL ENVIRONMENT (DO NOT RUN AGAINST PRODUCTION).
-- Wrapped in BEGIN ... ROLLBACK.

BEGIN;

DO $$
DECLARE
  v_super_uid uuid := gen_random_uuid();
  v_legacy_admin_uid uuid := gen_random_uuid();
  v_co_a_admin_uid uuid := gen_random_uuid();
  v_co_b_admin_uid uuid := gen_random_uuid();
  v_fin_a_uid uuid := gen_random_uuid();
  v_emp_a_uid uuid := gen_random_uuid();
  v_emp_b_uid uuid := gen_random_uuid();

  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_group2 public.company_groups;
  v_co_b public.companies;
  v_dept_a uuid;
  v_dept_b uuid;
  v_emp_a public.employees;
  v_emp_b public.employees;
  v_pp_draft uuid;
  v_pp_fin uuid;
  v_pr_fin uuid;
  v_dash jsonb;
  v_dash_b jsonb;
  v_cnt integer;
  v_err text;
BEGIN
  -- Provision synthetic users
  INSERT INTO auth.users (id, email)
  VALUES
    (v_super_uid,        'super.g14@peopleinsight.demo'),
    (v_legacy_admin_uid, 'legacy.g14@peopleinsight.demo'),
    (v_co_a_admin_uid,   'coadmin.a.g14@peopleinsight.demo'),
    (v_co_b_admin_uid,   'coadmin.b.g14@peopleinsight.demo'),
    (v_fin_a_uid,        'fin.a.g14@peopleinsight.demo'),
    (v_emp_a_uid,        'emp.a.g14@peopleinsight.demo'),
    (v_emp_b_uid,        'emp.b.g14@peopleinsight.demo');

  UPDATE public.profiles SET role = 'admin' WHERE id IN (v_super_uid, v_legacy_admin_uid);

  -- Give v_super_uid explicit global super_admin role; keep v_legacy_admin_uid with 0 RBAC rows & default-company-only membership!
  INSERT INTO public.user_company_memberships (profile_id, company_id, membership_role, is_default, is_active)
  VALUES
    (v_super_uid,        v_default_co, 'group_admin',   true, true),
    (v_legacy_admin_uid, v_default_co, 'company_admin', true, true),
    (v_co_a_admin_uid,   v_default_co, 'company_admin', true, true),
    (v_fin_a_uid,        v_default_co, 'member',        true, true),
    (v_emp_a_uid,        v_default_co, 'member',        true, true)
  ON CONFLICT (profile_id, company_id) DO NOTHING;

  -- Bootstrap explicit global super_admin directly as postgres setup (post-0017 F01 legacy admin cannot self-assign global super_admin)
  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active, note)
  SELECT v_super_uid, r.id, 'global', NULL, NULL, current_date - 5, true, 'Global Super Admin'
  FROM public.roles r WHERE r.code = 'super_admin';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Create Group 2 & Company B (SGD currency, Asia/Singapore timezone)
  v_group2 := public.admin_upsert_company_group(NULL, 'GRP-SG', 'Nusantara SG Holdings', 'Grup lintas mata uang', true);
  v_co_b := public.admin_upsert_company(
    NULL, v_group2.id, 'PI-SG-T14', 'PeopleInsight Singapore Pte Ltd', 'PeopleInsight SG',
    'UEN-DEMO-999', 'TAX-SG-999', 'Marina Demo Blvd 1', 'Singapore', NULL, 'Asia/Singapore', 'SGD', true
  );

  -- Provision Company B memberships BEFORE assigning Company B scoped RBAC roles
  PERFORM public.admin_manage_company_membership(v_co_b_admin_uid, v_co_b.id, 'company_admin', true, NULL);
  PERFORM public.admin_manage_company_membership(v_emp_b_uid,      v_co_b.id, 'member',        true, NULL);

  -- Assign Company A & Company B scoped roles
  PERFORM public.admin_assign_user_role(NULL, v_co_a_admin_uid, 'company_admin',    'company', v_default_co, current_date - 5, NULL, 'Admin Co A', true);
  PERFORM public.admin_assign_user_role(NULL, v_co_b_admin_uid, 'company_admin',    'company', v_co_b.id,    current_date - 5, NULL, 'Admin Co B', true);
  PERFORM public.admin_assign_user_role(NULL, v_fin_a_uid,      'finance_approver', 'company', v_default_co, current_date - 5, NULL, 'Finance Co A', true);

  -- Seed departments & employees in Company A and Company B
  EXECUTE 'RESET ROLE';
  INSERT INTO public.departments (company_id, code, name) VALUES (v_default_co, 'ENG14', 'Engineering Co A') RETURNING id INTO v_dept_a;
  INSERT INTO public.departments (company_id, code, name) VALUES (v_co_b.id,    'ENG14', 'Engineering Co B') RETURNING id INTO v_dept_b;

  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_default_co, v_emp_a_uid, 'PI-14A', 'Karyawan Co A', v_dept_a, 'Engineer A', current_date - 30, 'permanent', 'active')
  RETURNING * INTO v_emp_a;

  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_co_b.id, v_emp_b_uid, 'PI-14A', 'Karyawan Co B', v_dept_b, 'Engineer B', current_date - 30, 'permanent', 'active')
  RETURNING * INTO v_emp_b;

  -- 1. Cross-company FK constraint trigger must block linking Emp A to Dept B
  BEGIN
    UPDATE public.employees SET department_id = v_dept_b WHERE id = v_emp_a.id;
    RAISE EXCEPTION 'Test 1 failed: cross-company department FK accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 2. Legacy admin fallback MUST NOT bypass tenant isolation to Company B!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_legacy_admin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.can_access_company(v_default_co) = true,  'Test 2a failed: legacy admin lost default company';
  ASSERT public.can_access_company(v_co_b.id) = false,    'Test 2b failed: legacy admin bypassed tenant isolation to Company B';

  SELECT count(*) INTO v_cnt FROM public.employees WHERE id = v_emp_b.id;
  ASSERT v_cnt = 0, 'Test 2c failed: legacy admin read Company B employee';

  BEGIN
    PERFORM public.switch_active_company(v_co_b.id);
    RAISE EXCEPTION 'Test 2d failed: legacy admin switched into unauthorized Company B';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 3. Company A Admin cannot access Company B employees, forged company_id dashboard, or switch to Company B
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_a_admin_uid, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_cnt FROM public.employees WHERE company_id = v_co_b.id;
  ASSERT v_cnt = 0, 'Test 3a failed: Company A admin read Company B employees';

  BEGIN
    PERFORM public.get_group_dashboard(NULL, v_co_b.id);
    RAISE EXCEPTION 'Test 3b failed: forged p_company_id accepted for Company B';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 4. Super Admin group dashboard separates IDR and SGD currencies (never sums mixed currencies)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  v_dash := public.get_group_dashboard(NULL, NULL);
  ASSERT (v_dash->>'total_companies')::integer >= 2, 'Test 4a failed: group dashboard missing companies';
  ASSERT jsonb_array_length(v_dash->'payroll_by_currency') >= 2, 'Test 4b failed: mixed currencies not segregated';

  -- 4c–4f (DEF-G15A-07 / Migration 0026): Draft, Finalized, Paid, and Mixed Draft+Finalized payroll periods
  EXECUTE 'RESET ROLE';
  INSERT INTO public.payroll_periods (company_id, period_start, period_end, status)
  VALUES (v_co_b.id, '2026-08-01', '2026-08-31', 'draft')
  RETURNING id INTO v_pp_draft;

  INSERT INTO public.payroll_records (
    company_id, period_id, employee_id, employee_code_snapshot, name_snapshot,
    department_id, department_name_snapshot, base_salary, fixed_allowance,
    meal_rate, present_days, meal_total, gross, net, payment_status
  ) VALUES (
    v_co_b.id, v_pp_draft, v_emp_b.id, 'PI-14A', 'Karyawan Co B',
    v_dept_b, 'Engineering Co B', 4000, 500, 25, 20, 500, 5000, 5000, 'unpaid'
  );

  -- 4c. Draft-only payroll: Company B (SGD) MUST STILL appear in payroll_by_currency with total_finalized_net = 0
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  v_dash_b := public.get_group_dashboard(NULL, v_co_b.id);
  ASSERT jsonb_array_length(v_dash_b->'payroll_by_currency') = 1,
    'Test 4c failed: draft-only company omitted from payroll_by_currency: ' || v_dash_b::text;
  ASSERT (v_dash_b->'payroll_by_currency'->0->>'currency') = 'SGD'
     AND (v_dash_b->'payroll_by_currency'->0->>'company_count')::integer = 1
     AND (v_dash_b->'payroll_by_currency'->0->>'total_finalized_net')::bigint = 0,
    'Test 4c failed: draft-only currency totals mismatch: ' || v_dash_b::text;

  -- 4d. Finalized (unpaid) payroll: total_finalized_net = 5000
  EXECUTE 'RESET ROLE';
  UPDATE public.payroll_periods SET status = 'finalized', finalized_at = now() WHERE id = v_pp_draft;
  v_pp_fin := v_pp_draft;
  SELECT id INTO v_pr_fin FROM public.payroll_records WHERE period_id = v_pp_fin LIMIT 1;

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  v_dash_b := public.get_group_dashboard(NULL, v_co_b.id);
  ASSERT (v_dash_b->'payroll_by_currency'->0->>'total_finalized_net')::bigint = 5000
     AND (v_dash_b->'companies'->0->>'finalized_payroll_net')::bigint = 5000,
    'Test 4d failed: finalized unpaid payroll mismatch: ' || v_dash_b::text;

  -- 4e. Paid payroll + concurrent second Draft period: total_finalized_net stays 5000, company_count stays 1
  EXECUTE 'RESET ROLE';
  UPDATE public.payroll_records SET payment_status = 'paid', paid_at = now() WHERE id = v_pr_fin;

  INSERT INTO public.payroll_periods (company_id, period_start, period_end, status)
  VALUES (v_co_b.id, '2026-09-01', '2026-09-30', 'draft')
  RETURNING id INTO v_pp_draft;

  INSERT INTO public.payroll_records (
    company_id, period_id, employee_id, employee_code_snapshot, name_snapshot,
    department_id, department_name_snapshot, base_salary, fixed_allowance,
    meal_rate, present_days, meal_total, gross, net, payment_status
  ) VALUES (
    v_co_b.id, v_pp_draft, v_emp_b.id, 'PI-14A', 'Karyawan Co B',
    v_dept_b, 'Engineering Co B', 8000, 500, 25, 20, 500, 9000, 9000, 'unpaid'
  );

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  v_dash_b := public.get_group_dashboard(NULL, v_co_b.id);
  ASSERT (v_dash_b->'payroll_by_currency'->0->>'company_count')::integer = 1
     AND (v_dash_b->'payroll_by_currency'->0->>'total_finalized_net')::bigint = 5000
     AND (v_dash_b->'companies'->0->>'finalized_payroll_net')::bigint = 5000,
    'Test 4e failed: paid + draft mixed period leaked draft amount or double-counted company: ' || v_dash_b::text;

  -- 4f. Group-wide IDR and SGD remain strictly segregated (never summed together)
  v_dash := public.get_group_dashboard(NULL, NULL);
  ASSERT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_dash->'payroll_by_currency') elem
    WHERE elem->>'currency' = 'IDR' AND (elem->>'company_count')::integer >= 1
  ) AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_dash->'payroll_by_currency') elem
    WHERE elem->>'currency' = 'SGD'
      AND (elem->>'total_finalized_net')::bigint >= 5000
      AND (elem->>'company_count')::integer >= 1
  ) AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_dash->'companies') c
    WHERE c->>'company_code' = 'PI-SG-T14' AND (c->>'finalized_payroll_net')::bigint = 5000
  ), 'Test 4f failed: IDR and SGD currency buckets not segregated accurately: ' || v_dash::text;

  -- 5. Revoked company membership immediately blocks access & clears active_company_id
  PERFORM public.admin_manage_company_membership(v_co_b_admin_uid, v_co_b.id, 'company_admin', false, 'Mutasi keluar');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_b_admin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.can_access_company(v_co_b.id) = false, 'Test 5a failed: revoked membership still has access';
  BEGIN
    PERFORM public.switch_active_company(v_co_b.id);
    RAISE EXCEPTION 'Test 5b failed: revoked user switched into Company B';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 6. Company deactivation immediately blocks switching and access
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  PERFORM public.admin_manage_company_membership(v_co_b_admin_uid, v_co_b.id, 'company_admin', true, NULL);
  PERFORM public.admin_upsert_company(
    v_co_b.id, v_group2.id, 'PI-SG-T14', 'PeopleInsight Singapore Pte Ltd', 'PeopleInsight SG',
    'UEN-DEMO-999', 'TAX-SG-999', 'Marina Demo Blvd 1', 'Singapore', NULL, 'Asia/Singapore', 'SGD', false
  );
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_b_admin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.can_access_company(v_co_b.id) = false, 'Test 6 failed: deactivated company still accessible';
END;
$$;

ROLLBACK;
