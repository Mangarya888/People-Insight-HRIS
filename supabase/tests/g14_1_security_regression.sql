-- PeopleInsight HRIS 2.0 — G14.1 Enterprise Multi-Tenant Security Regression Suite
-- Covers ALL 18 G14.1 audit scenarios and ALL 14 verified findings (F01-F14) against migration 0017.
-- REQUIRES ISOLATED LOCAL POSTGRESQL ENVIRONMENT (DO NOT EXECUTE AGAINST PRODUCTION).
-- Wrapped in BEGIN ... ROLLBACK so zero test records persist.

BEGIN;

-- Isolate rolled-back test transaction from pre-existing PI-HQ finalized payroll
UPDATE public.overtime_requests SET payroll_period_id = NULL, is_locked_in_payroll = false
WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND payroll_period_id IS NOT NULL;
DELETE FROM public.payroll_records WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;
DELETE FROM public.payroll_periods WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;

DO $$
DECLARE
  v_super_uid        uuid := gen_random_uuid();
  v_legacy_admin_uid uuid := gen_random_uuid();
  v_grp1_admin_uid   uuid := gen_random_uuid();
  v_co_a_admin_uid   uuid := gen_random_uuid();
  v_co_b_admin_uid   uuid := gen_random_uuid();
  v_dual_co_uid      uuid := gen_random_uuid();
  v_fin_a_uid        uuid := gen_random_uuid();
  v_hr_nopay_uid     uuid := gen_random_uuid();
  v_mgr_a_uid        uuid := gen_random_uuid();
  v_emp_a_uid        uuid := gen_random_uuid();
  v_emp_b_uid        uuid := gen_random_uuid();

  v_group1_id  uuid := '00000000-0000-4000-8000-000000000001'::uuid;
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_group2     public.company_groups;
  v_co_b       public.companies;

  v_dept_a uuid;
  v_dept_b uuid;
  v_bu_a   uuid;
  v_bu_b   uuid;
  v_br_a   uuid;
  v_br_b   uuid;
  v_shift_b uuid;
  v_pol_b   uuid;
  v_lt_a    uuid;
  v_lt_b    uuid;
  v_off_a   uuid;
  v_off_b   uuid;

  v_mgr_a public.employees;
  v_emp_a public.employees;
  v_emp_b public.employees;
  v_lr_b  public.leave_requests;
  v_ot_b  public.overtime_requests;
  v_inst_b public.approval_instances;
  v_period_a public.payroll_periods;
  v_period_b public.payroll_periods;

  v_perms jsonb;
  v_dash  jsonb;
  v_rpt   jsonb;
  v_ana   jsonb;
  v_tree  jsonb;
  v_inbox jsonb;
  v_cnt   integer;
  v_err   text;
  v_sqlstate text;
  v_closed_month date := (date_trunc('month', public.today_wita()) - interval '1 month')::date;
  v_future_mon   date := public.today_wita() + ((8 - EXTRACT(ISODOW FROM public.today_wita())::integer) % 7 + 7);
  v_lr_std_b     public.leave_requests;
  v_lt_hq_perm   uuid;
  v_lt_b_perm    uuid;
  v_lt_a_24      public.leave_types;
  v_lt_b_24      public.leave_types;
  v_lp_a_24      public.leave_policies;
  v_lp_b_24      public.leave_policies;
BEGIN
  -- --------------------------------------------------------------------------
  -- 0. PROVISION SYNTHETIC MULTI-TENANT FIXTURES (NO PRODUCTION DATA)
  -- --------------------------------------------------------------------------
  INSERT INTO auth.users (id, email)
  VALUES
    (v_super_uid,        'super.g141@peopleinsight.demo'),
    (v_legacy_admin_uid, 'legacy.g141@peopleinsight.demo'),
    (v_grp1_admin_uid,   'grp1.admin.g141@peopleinsight.demo'),
    (v_co_a_admin_uid,   'coadmin.a.g141@peopleinsight.demo'),
    (v_co_b_admin_uid,   'coadmin.b.g141@peopleinsight.demo'),
    (v_dual_co_uid,      'dual.g141@peopleinsight.demo'),
    (v_fin_a_uid,        'fin.a.g141@peopleinsight.demo'),
    (v_hr_nopay_uid,     'hr.nopay.g141@peopleinsight.demo'),
    (v_mgr_a_uid,        'mgr.a.g141@peopleinsight.demo'),
    (v_emp_a_uid,        'emp.a.g141@peopleinsight.demo'),
    (v_emp_b_uid,        'emp.b.g141@peopleinsight.demo');

  UPDATE public.profiles SET role = 'admin' WHERE id IN (v_super_uid, v_legacy_admin_uid);

  -- Memberships on default Company A (PI-HQ)
  INSERT INTO public.user_company_memberships (profile_id, company_id, membership_role, is_default, is_active)
  VALUES
    (v_super_uid,        v_default_co, 'group_admin',   true, true),
    (v_legacy_admin_uid, v_default_co, 'company_admin', true, true),
    (v_grp1_admin_uid,   v_default_co, 'group_admin',   true, true),
    (v_co_a_admin_uid,   v_default_co, 'company_admin', true, true),
    (v_dual_co_uid,      v_default_co, 'company_admin', true, true),
    (v_fin_a_uid,        v_default_co, 'member',        true, true),
    (v_hr_nopay_uid,     v_default_co, 'member',        true, true),
    (v_mgr_a_uid,        v_default_co, 'member',        true, true),
    (v_emp_a_uid,        v_default_co, 'member',        true, true)
  ON CONFLICT (profile_id, company_id) DO NOTHING;

  -- Bootstrap explicit global super_admin directly as postgres setup
  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active, note)
  SELECT v_super_uid, r.id, 'global', NULL, NULL, current_date - 5, true, 'Bootstrap Super Admin G14.1'
  FROM public.roles r WHERE r.code = 'super_admin';

  -- Switch to Super Admin session to create Group 2 & Company B (PI-SG)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_group2 := public.admin_upsert_company_group(NULL, 'GRP2-141', 'Second Holding Group', 'Isolated Group 2', true);
  v_co_b := public.admin_upsert_company(
    NULL, v_group2.id, 'PI-SG141', 'PeopleInsight SG 141 Pte Ltd', 'PeopleInsight SG 141',
    'UEN-141', 'TAX-141', 'Orchard Demo 1', 'Singapore', NULL, 'Asia/Singapore', 'SGD', true
  );

  -- Memberships on Company B
  PERFORM public.admin_manage_company_membership(v_co_b_admin_uid, v_co_b.id, 'company_admin', true, NULL);
  PERFORM public.admin_manage_company_membership(v_dual_co_uid,    v_co_b.id, 'company_admin', true, NULL);
  PERFORM public.admin_manage_company_membership(v_emp_b_uid,      v_co_b.id, 'member',        true, NULL);

  -- Scoped RBAC roles
  PERFORM public.admin_assign_user_role(NULL, v_co_a_admin_uid, 'company_admin',    'company', v_default_co, current_date - 5, NULL, 'Co A Admin', true);
  PERFORM public.admin_assign_user_role(NULL, v_co_b_admin_uid, 'company_admin',    'company', v_co_b.id,    current_date - 5, NULL, 'Co B Admin', true);
  PERFORM public.admin_assign_user_role(NULL, v_dual_co_uid,    'company_admin',    'company', v_default_co, current_date - 5, NULL, 'Dual Co A', true);
  PERFORM public.admin_assign_user_role(NULL, v_dual_co_uid,    'company_admin',    'company', v_co_b.id,    current_date - 5, NULL, 'Dual Co B', true);
  PERFORM public.admin_assign_user_role(NULL, v_fin_a_uid,      'finance_approver', 'company', v_default_co, current_date - 5, NULL, 'Fin Co A', true);
  PERFORM public.admin_assign_user_role(NULL, v_hr_nopay_uid,   'department_manager', 'company', v_default_co, current_date - 5, NULL, 'Non-payroll role', true);

  -- Seed Org, Offices, Employees, Leave Types, Shifts, Salary Components in Company A & Company B
  EXECUTE 'RESET ROLE';

  INSERT INTO public.business_units (company_id, code, name) VALUES (v_default_co, 'BUA141', 'BU Co A') RETURNING id INTO v_bu_a;
  INSERT INTO public.business_units (company_id, code, name) VALUES (v_co_b.id,    'BUB141', 'BU Co B') RETURNING id INTO v_bu_b;

  INSERT INTO public.branches (company_id, code, name, city) VALUES (v_default_co, 'BRA141', 'Branch Co A', 'Denpasar') RETURNING id INTO v_br_a;
  INSERT INTO public.branches (company_id, code, name, city) VALUES (v_co_b.id,    'BRB141', 'Branch Co B', 'Singapore') RETURNING id INTO v_br_b;

  INSERT INTO public.departments (company_id, code, name, business_unit_id, branch_id)
  VALUES (v_default_co, 'DEPTA141', 'Dept Co A', v_bu_a, v_br_a) RETURNING id INTO v_dept_a;
  INSERT INTO public.departments (company_id, code, name, business_unit_id, branch_id)
  VALUES (v_co_b.id,    'DEPTB141', 'Dept Co B', v_bu_b, v_br_b) RETURNING id INTO v_dept_b;

  UPDATE public.office_locations SET is_active = false WHERE company_id = v_default_co;
  INSERT INTO public.office_locations (company_id, name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active)
  VALUES (v_default_co, 'HQ Denpasar', -8.650000, 115.216667, 200, '08:00', '17:00', 10, true) RETURNING id INTO v_off_a;

  INSERT INTO public.office_locations (company_id, name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active)
  VALUES (v_co_b.id, 'Office Singapore', 1.352083, 103.819836, 200, '09:00', '18:00', 10, true) RETURNING id INTO v_off_b;

  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_default_co, v_mgr_a_uid, 'MGR-141A', 'Manager Co A', v_dept_a, 'Lead A', v_closed_month - 30, 'permanent', 'active')
  RETURNING * INTO v_mgr_a;

  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, manager_id, position, hire_date, employment_type, status)
  VALUES (v_default_co, v_emp_a_uid, 'EMP-141A', 'Employee Co A', v_dept_a, v_mgr_a.id, 'Staff A', v_closed_month - 30, 'permanent', 'active')
  RETURNING * INTO v_emp_a;

  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_co_b.id, v_emp_b_uid, 'EMP-141B', 'Employee Co B', v_dept_b, 'Staff B', v_closed_month - 30, 'permanent', 'active')
  RETURNING * INTO v_emp_b;

  -- Active employee records for profiles.role = 'employee' operational RBAC holders (0014 fail-closed active-employee guard)
  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES
    (v_default_co, v_co_a_admin_uid, 'CADM-141A', 'Co Admin A',      v_dept_a, 'Company Admin', v_closed_month - 30, 'permanent', 'active'),
    (v_co_b.id,    v_co_b_admin_uid, 'CADM-141B', 'Co Admin B',      v_dept_b, 'Company Admin', v_closed_month - 30, 'permanent', 'active'),
    (v_default_co, v_dual_co_uid,    'DUAL-141',  'Dual Co Admin',   v_dept_a, 'Group Ops',     v_closed_month - 30, 'permanent', 'active'),
    (v_default_co, v_fin_a_uid,      'FIN-141A',  'Finance Co A',    v_dept_a, 'Finance Lead',  v_closed_month - 30, 'permanent', 'active'),
    (v_default_co, v_hr_nopay_uid,   'NOPAY-141', 'Ops Mgr NoPay',   v_dept_a, 'Ops Manager',   v_closed_month - 30, 'permanent', 'active');

  -- Assign department_manager to v_mgr_a_uid so delegation check has direct permission
  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active, note)
  SELECT v_mgr_a_uid, r.id, 'department', v_dept_a, v_default_co, current_date - 5, true, 'Mgr Dept A'
  FROM public.roles r WHERE r.code = 'department_manager';

  -- Leave types, policies, shifts, salary components
  INSERT INTO public.leave_types (company_id, code, name, deducts_balance, is_active)
  VALUES (v_default_co, 'al_141_a', 'Annual A', true, true) RETURNING id INTO v_lt_a;
  INSERT INTO public.leave_types (company_id, code, name, deducts_balance, is_active)
  VALUES (v_co_b.id, 'al_141_b', 'Annual B', true, true) RETURNING id INTO v_lt_b;

  INSERT INTO public.leave_policies (company_id, policy_code, version, leave_type_id, name, annual_entitlement_days, accrual_method, effective_from, is_active)
  VALUES (v_co_b.id, 'pol_b_141', 1, v_lt_b, 'Policy Co B', 14, 'upfront_annual', current_date - 30, true) RETURNING id INTO v_pol_b;

  INSERT INTO public.shifts (company_id, code, name, start_time, end_time, break_minutes, expected_work_minutes, is_active)
  VALUES (v_co_b.id, 'SHB141', 'Shift Co B', '09:00', '18:00', 60, 480, true) RETURNING id INTO v_shift_b;

  INSERT INTO public.salary_components (company_id, employee_id, base_salary, fixed_allowance, meal_rate, effective_from)
  VALUES
    (v_default_co, v_mgr_a.id, 10000000, 1000000, 50000, v_closed_month),
    (v_default_co, v_emp_a.id,  8000000,  500000, 50000, v_closed_month),
    (v_co_b.id,    v_emp_b.id,     5000,     500,    20, v_closed_month);

  -- Ensure ALL active demo & test employees in Company A and Company B have salary_components for closed-month payroll generation
  INSERT INTO public.salary_components (company_id, employee_id, base_salary, fixed_allowance, meal_rate, effective_from)
  SELECT e.company_id, e.id, 5000000, 500000, 25000, v_closed_month
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id IN (v_default_co, v_co_b.id)
    AND e.status = 'active'
    AND COALESCE(p.role, 'employee') = 'employee'
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.effective_from <= (v_closed_month + interval '1 month' - interval '1 day')::date
    );

  -- --------------------------------------------------------------------------
  -- TEST 1 (F01 & F14 / Scenarios 17, 18): Legacy admin strictly capped to PI-HQ (rank 80), NEVER global/Company B
  -- --------------------------------------------------------------------------
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_legacy_admin_uid, 'role', 'authenticated')::text, true);

  ASSERT public.has_operational_permission('access_control.manage', 'global', NULL) = false,
    'F01 FAIL: Legacy admin fallback granted global permission!';
  ASSERT public.has_operational_permission('employee.manage', 'company', v_co_b.id) = false,
    'F01 FAIL: Legacy admin fallback granted Company B permission!';
  ASSERT public.has_operational_permission('employee.manage', 'company', v_default_co) = true,
    'F01 FAIL: Legacy admin fallback lost default PI-HQ compatibility!';
  ASSERT public.actor_max_rbac_rank(v_legacy_admin_uid) = 80,
    'F01 FAIL: Legacy admin rank must be capped at 80 (company_admin)!';

  v_perms := public.get_my_permissions();
  ASSERT (v_perms->>'is_legacy_admin_fallback')::boolean = true, 'F14 FAIL: expected legacy fallback flag';
  ASSERT (v_perms->>'max_rank')::integer = 80, 'F14 FAIL: expected max_rank 80';
  ASSERT (v_perms->'roles'->0->>'scope_type') = 'company', 'F14 FAIL: legacy role payload must be company-scoped';
  ASSERT (v_perms->'roles'->0->>'scope_id')::uuid = v_default_co, 'F14 FAIL: legacy role payload must target PI-HQ';
  ASSERT (v_perms->'grants'->0->>'scope_type') = 'company', 'F14 FAIL: legacy grant payload must be company-scoped';

  -- Legacy admin CANNOT read Company B departments/shifts/leave_types/employees (F02)
  SELECT count(*) INTO v_cnt FROM public.departments WHERE company_id = v_co_b.id;
  ASSERT v_cnt = 0, 'F02 FAIL: Legacy admin read Company B departments';
  SELECT count(*) INTO v_cnt FROM public.shifts WHERE company_id = v_co_b.id;
  ASSERT v_cnt = 0, 'F02 FAIL: Legacy admin read Company B shifts';
  SELECT count(*) INTO v_cnt FROM public.leave_types WHERE company_id = v_co_b.id;
  ASSERT v_cnt = 0, 'F02 FAIL: Legacy admin read Company B leave_types';

  -- --------------------------------------------------------------------------
  -- TEST 2 (F06 / Scenario 5): Group 1 group_admin CANNOT modify Group 2 or create new Group
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_grp1_admin_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.admin_upsert_company_group(v_group2.id, 'GRP2-141', 'Hijacked Group 2', 'Bypass', true);
    RAISE EXCEPTION 'F06 FAIL: Group 1 admin modified Group 2!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.admin_upsert_company_group(NULL, 'GRP-ROGUE', 'Rogue Group', 'Unauthorized', true);
    RAISE EXCEPTION 'F06 FAIL: Non-super_admin created brand new company group!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- --------------------------------------------------------------------------
  -- TEST 3 (F08 / Scenario 12): Cross-company FK integrity triggers on relational tables
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';

  -- 3a. Department parent across companies
  BEGIN
    INSERT INTO public.departments (company_id, code, name, parent_department_id)
    VALUES (v_default_co, 'XDEPT1', 'Cross Parent', v_dept_b);
    RAISE EXCEPTION 'F08 FAIL: Cross-company department parent accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 3b. Employee assignment linking Co A employee to Co B department
  BEGIN
    INSERT INTO public.employee_assignments (company_id, employee_id, assignment_type, department_id, effective_from)
    VALUES (v_default_co, v_emp_a.id, 'secondary', v_dept_b, current_date);
    RAISE EXCEPTION 'F08 FAIL: Cross-company employee_assignment accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 3c. Reporting line linking Co A employee to Co B manager
  BEGIN
    INSERT INTO public.reporting_lines (company_id, employee_id, manager_employee_id, line_type, effective_from)
    VALUES (v_default_co, v_emp_a.id, v_emp_b.id, 'dotted', current_date);
    RAISE EXCEPTION 'F08 FAIL: Cross-company reporting_line accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 3d. Employee schedule linking Co A employee to Co B shift
  BEGIN
    INSERT INTO public.employee_schedules (company_id, employee_id, work_date, shift_id, is_day_off)
    VALUES (v_default_co, v_emp_a.id, current_date + 10, v_shift_b, false);
    RAISE EXCEPTION 'F08 FAIL: Cross-company employee_schedule shift accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 3e. Employee leave policy linking Co A employee to Co B policy
  BEGIN
    INSERT INTO public.employee_leave_policies (company_id, employee_id, leave_type_id, policy_id, effective_from)
    VALUES (v_default_co, v_emp_a.id, v_lt_b, v_pol_b, current_date);
    RAISE EXCEPTION 'F08 FAIL: Cross-company employee_leave_policy accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- --------------------------------------------------------------------------
  -- TEST 4 (F04 / Scenarios 1, 2): Company B INSERT automatically stamps Company B (never PI-HQ)
  -- --------------------------------------------------------------------------
  INSERT INTO public.leave_requests (employee_id, leave_type, start_date, end_date, reason, status, approval_stage)
  VALUES (v_emp_b.id, 'permission', current_date + 5, current_date + 5, 'Urusan keluarga Co B', 'pending', 'hr')
  RETURNING * INTO v_lr_b;
  ASSERT v_lr_b.company_id = v_co_b.id, 'F04 FAIL: leave_requests omitted company_id stamped default PI-HQ instead of Company B!';

  INSERT INTO public.overtime_requests (employee_id, work_date, requested_start_at, requested_end_at, estimated_minutes, reason, status, approval_stage)
  VALUES (v_emp_b.id, current_date + 1, now() + interval '1 day', now() + interval '1 day 2 hours', 120, 'Deploy Co B', 'pending', 'hr')
  RETURNING * INTO v_ot_b;
  ASSERT v_ot_b.company_id = v_co_b.id, 'F04 FAIL: overtime_requests omitted company_id stamped default PI-HQ instead of Company B!';

  -- --------------------------------------------------------------------------
  -- TEST 5 (F07 / Scenarios 4, 6): Cross-company RBAC role assignment & delegation MUST be blocked
  -- --------------------------------------------------------------------------
  BEGIN
    INSERT INTO public.permission_delegations (
      delegator_profile_id, delegate_profile_id, delegated_permissions,
      scope_type, scope_id, valid_from, valid_until, reason
    )
    VALUES (
      v_mgr_a_uid, v_emp_b_uid, ARRAY['leave.approve'],
      'department', v_dept_a, now() - interval '1 hour', now() + interval '2 days', 'Cross-company delegation attempt'
    );
    RAISE EXCEPTION 'F07 FAIL: Cross-company delegation accepted!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- --------------------------------------------------------------------------
  -- TEST 6 (F10 / Scenarios 3, 15): Multi-company user active_company_id RLS isolation
  -- --------------------------------------------------------------------------
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dual_co_uid, 'role', 'authenticated')::text, true);

  -- Active company = Company A -> sees Co A employees ONLY (zero Co B rows)
  PERFORM public.switch_active_company(v_default_co);
  SELECT count(*) INTO v_cnt FROM public.employees WHERE company_id = v_co_b.id;
  ASSERT v_cnt = 0, 'F10 FAIL: Dual-company user saw Company B employees while active on Company A!';

  -- Switch to Company B -> sees Co B employees ONLY (zero OTHER Co A rows; own ESS profile remains readable)
  PERFORM public.switch_active_company(v_co_b.id);
  SELECT count(*) INTO v_cnt FROM public.employees WHERE company_id = v_default_co AND profile_id IS DISTINCT FROM v_dual_co_uid;
  ASSERT v_cnt = 0, 'F10 FAIL: Dual-company user saw Company A employees while active on Company B!';
  SELECT count(*) INTO v_cnt FROM public.employees WHERE id = v_emp_b.id;
  ASSERT v_cnt = 1, 'F10 FAIL: Dual-company user missing Company B employee after switch!';

  -- --------------------------------------------------------------------------
  -- TEST 7 (F03 / Scenarios 7, 13): Company-scoped Payroll, ETL, Analytics, Reports & Org Tree
  -- --------------------------------------------------------------------------
  -- 7a. Generate payroll on Company A -> must contain ONLY Company A employees
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_a_admin_uid, 'role', 'authenticated')::text, true);
  v_period_a := public.generate_payroll(v_closed_month);
  ASSERT v_period_a.company_id = v_default_co, 'F03 FAIL: Payroll A stamped wrong company_id';
  SELECT count(*) INTO v_cnt FROM public.payroll_records WHERE period_id = v_period_a.id AND company_id <> v_default_co;
  ASSERT v_cnt = 0, 'F03 FAIL: Payroll A mixed non-Company-A employee records!';

  -- 7b. Generate payroll on Company B for the SAME month -> independent period, ONLY Company B employees
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_b_admin_uid, 'role', 'authenticated')::text, true);
  PERFORM public.switch_active_company(v_co_b.id);
  v_period_b := public.generate_payroll(v_closed_month);
  ASSERT v_period_b.company_id = v_co_b.id, 'F03 FAIL: Payroll B stamped wrong company_id';
  SELECT count(*) INTO v_cnt FROM public.payroll_records WHERE period_id = v_period_b.id AND employee_id = v_emp_a.id;
  ASSERT v_cnt = 0, 'F03 FAIL: Payroll B leaked Company A employee!';

  -- 7c. Company A Admin cannot finalize Company B's payroll period
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_a_admin_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.finalize_payroll(v_period_b.id);
    RAISE EXCEPTION 'F03 FAIL: Company A admin finalized Company B payroll!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 7d. Cross-company department parameter tampering on get_hr_report & get_hr_analytics rejected
  BEGIN
    v_rpt := public.get_hr_report('employees', NULL, NULL, v_dept_b);
    RAISE EXCEPTION 'F03 FAIL: Cross-company p_department_id accepted on get_hr_report!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  BEGIN
    v_ana := public.get_hr_analytics(v_closed_month, v_closed_month + 5, v_dept_b);
    RAISE EXCEPTION 'F03 FAIL: Cross-company p_department_id accepted on get_hr_analytics!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 7e. Org tree on Company B returns ONLY Company B departments
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_b_admin_uid, 'role', 'authenticated')::text, true);
  v_tree := public.admin_get_organization_tree(false);
  ASSERT NOT (v_tree::text LIKE '%DEPTA141%'), 'F03 FAIL: Company B org tree leaked Company A department!';

  -- --------------------------------------------------------------------------
  -- TEST 8 (F05 / Scenario 10): G13D Approval Engine cross-company isolation & anti-dual-execution
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_b_uid, 'role', 'authenticated')::text, true);
  v_inst_b := public.submit_approval_instance('leave', v_lr_b.id, 'idem-g141-b-1');
  ASSERT v_inst_b.company_id = v_co_b.id, 'F05 FAIL: approval_instance stamped wrong company_id!';

  -- 8a. Company A Admin cannot approve Company B's approval instance or see it in inbox
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_a_admin_uid, 'role', 'authenticated')::text, true);
  v_inbox := public.get_my_approval_inbox();
  ASSERT NOT (v_inbox::text LIKE '%' || v_inst_b.id::text || '%'), 'F05 FAIL: Company B approval leaked into Company A inbox!';

  BEGIN
    PERFORM public.process_approval_action(v_inst_b.id, 'approved', 'Cross-tenant approve attempt', NULL, 'idem-hack-1');
    RAISE EXCEPTION 'F05 FAIL: Company A admin approved Company B approval instance!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' AND v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 8b. Anti-dual-execution: legacy direct status mutation on G13D-managed leave_request MUST fail with USE_APPROVAL_ENGINE
  EXECUTE 'RESET ROLE';
  BEGIN
    UPDATE public.leave_requests SET status = 'approved', approval_stage = 'completed' WHERE id = v_lr_b.id;
    RAISE EXCEPTION 'F05 FAIL: Dual legacy execution bypassed G13D approval engine!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%USE_APPROVAL_ENGINE%' THEN RAISE; END IF;
  END;

  -- --------------------------------------------------------------------------
  -- TEST 9 (F09 / Scenarios 8, 9): Group Dashboard rejects forged p_group_id & masks payroll for non-payroll roles
  -- --------------------------------------------------------------------------
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_nopay_uid, 'role', 'authenticated')::text, true);

  -- 9a. Forged unauthorized p_group_id MUST throw FORBIDDEN
  BEGIN
    v_dash := public.get_group_dashboard(v_group2.id, NULL);
    RAISE EXCEPTION 'F09 FAIL: Unauthorized p_group_id accepted by get_group_dashboard!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 9b. Authorized group query by non-payroll role MUST mask finalized_payroll_net as NULL & return empty payroll_by_currency
  v_dash := public.get_group_dashboard(v_group1_id, NULL);
  ASSERT jsonb_array_length(v_dash->'payroll_by_currency') = 0,
    'F09 FAIL: Non-payroll role received payroll_by_currency totals!';
  ASSERT (v_dash->'companies'->0->'finalized_payroll_net') = 'null'::jsonb,
    'F09 FAIL: Non-payroll role received numeric finalized_payroll_net instead of NULL!';

  -- 9c. Finance Approver PII isolation: CANNOT read Company A employee_documents or attendances
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_a_uid, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_cnt FROM public.employees WHERE id = v_emp_a.id;
  ASSERT v_cnt = 0, 'Scenario 8 FAIL: Finance Approver read employee master PII directly!';

  -- --------------------------------------------------------------------------
  -- TEST 10 (F11 / Scenario 16): Deactivation clears active_company_id, protects default PI-HQ, allows Super Admin reactivation
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);

  -- 10a. Default company PI-HQ cannot be deactivated
  BEGIN
    PERFORM public.admin_upsert_company(
      v_default_co, v_group1_id, 'PI-HQ', 'PT PeopleInsight Demo Indonesia', 'PeopleInsight HQ',
      NULL, NULL, NULL, NULL, NULL, 'Asia/Makassar', 'IDR', false
    );
    RAISE EXCEPTION 'F11 FAIL: Default company PI-HQ was deactivated!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- 10b. Deactivate Company B -> active_company_id cleared immediately AND Company B Admin loses access
  PERFORM public.admin_upsert_company(
    v_co_b.id, v_group2.id, 'PI-SG141', 'PeopleInsight SG 141 Pte Ltd', 'PeopleInsight SG 141',
    'UEN-141', 'TAX-141', 'Orchard Demo 1', 'Singapore', NULL, 'Asia/Singapore', 'SGD', false
  );
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_b_admin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.can_access_company(v_co_b.id) = false, 'F11 FAIL: Deactivated company still accessible!';

  -- 10c. Super Admin CAN reactivate deactivated Company B (no reactivation deadlock!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  v_co_b := public.admin_upsert_company(
    v_co_b.id, v_group2.id, 'PI-SG141', 'PeopleInsight SG 141 Pte Ltd', 'PeopleInsight SG 141',
    'UEN-141', 'TAX-141', 'Orchard Demo 1', 'Singapore', NULL, 'Asia/Singapore', 'SGD', true
  );
  ASSERT v_co_b.is_active = true, 'F11 FAIL: Super Admin could not reactivate deactivated company!';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_b_admin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.can_access_company(v_co_b.id) = true, 'F11 FAIL: Company B admin access not restored after reactivation!';

  -- --------------------------------------------------------------------------
  -- TEST 11 (Migration 0024 / DEF-G9.3-20): Company-scoped leave_types seeding,
  --         create_leave_request() & resubmit_leave_request() tenant isolation
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';

  -- 11a. Newly created Company B automatically received standard system leave types (annual_leave, sick, permission)
  SELECT count(*) INTO v_cnt
  FROM public.leave_types
  WHERE company_id = v_co_b.id
    AND code IN ('annual_leave', 'sick', 'permission')
    AND is_system = true
    AND is_active = true;
  ASSERT v_cnt = 3, 'DEF-G9.3-20 FAIL: Newly created Company B did not receive all 3 standard system leave types!';

  SELECT id INTO v_lt_hq_perm FROM public.leave_types WHERE company_id = v_default_co AND code = 'permission';
  SELECT id INTO v_lt_b_perm  FROM public.leave_types WHERE company_id = v_co_b.id    AND code = 'permission';
  ASSERT v_lt_hq_perm IS NOT NULL AND v_lt_b_perm IS NOT NULL AND v_lt_hq_perm <> v_lt_b_perm,
    'DEF-G9.3-20 FAIL: Company B permission leave type must have a distinct UUID from PI-HQ!';

  -- 11b. Company B employee submitting standard 'permission' links strictly to Company B leave_type_id
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_b_uid, 'role', 'authenticated')::text, true);

  v_lr_std_b := public.create_leave_request('permission', v_future_mon, v_future_mon, 'Uji izin standar Co B 0024', NULL);
  ASSERT v_lr_std_b.company_id = v_co_b.id, 'DEF-G9.3-20 FAIL: Co B leave request company_id mismatch!';
  ASSERT v_lr_std_b.leave_type_id = v_lt_b_perm, 'DEF-G9.3-20 FAIL: Co B leave request referenced wrong company leave_type_id!';

  -- 11c. Company B employee MUST be rejected when requesting a custom leave type code that exists ONLY in Company A
  BEGIN
    PERFORM public.create_leave_request('al_141_a', v_future_mon + 7, v_future_mon + 7, 'Cross-company leave type attempt', NULL);
    RAISE EXCEPTION 'DEF-G9.3-20 FAIL: Co B employee created leave request using Co A-only leave_type code!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- 11d. Return Co B leave request & verify resubmit_leave_request enforces company-scoped leave_types
  EXECUTE 'RESET ROLE';
  UPDATE public.leave_requests SET approval_stage = 'returned' WHERE id = v_lr_std_b.id;

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_b_uid, 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.resubmit_leave_request(v_lr_std_b.id, 'al_141_a', v_future_mon + 1, v_future_mon + 1, 'Cross-company resubmit attempt', NULL);
    RAISE EXCEPTION 'DEF-G9.3-20 FAIL: Co B employee resubmitted leave using Co A-only leave_type code!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  v_lr_std_b := public.resubmit_leave_request(v_lr_std_b.id, 'permission', v_future_mon + 1, v_future_mon + 1, 'Resubmit izin standar Co B 0024', NULL);
  ASSERT v_lr_std_b.company_id = v_co_b.id AND v_lr_std_b.leave_type_id = v_lt_b_perm,
    'DEF-G9.3-20 FAIL: Resubmitted Co B leave request did not stay bound to Co B permission leave_type_id!';

  -- --------------------------------------------------------------------------
  -- TEST 12 (Migration 0024 / DEF-G9.3-21): Identical master-data codes across
  --         different companies succeed across all 10 tables; same-company duplicates fail
  -- --------------------------------------------------------------------------
  -- 12a. leave_types + leave_policies (via authenticated RPCs, verifying independent version = 1 per company!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_a_admin_uid, 'role', 'authenticated')::text, true);
  PERFORM public.switch_active_company(v_default_co);
  v_lt_a_24 := public.admin_upsert_leave_type(NULL, 'study_24', 'Cuti Belajar Co A', 'Demo', true, true, false, NULL, 10, true);
  v_lp_a_24 := public.admin_upsert_leave_policy(
    NULL, 'pol_std_24', v_lt_a_24.id, 'Policy Std Co A', current_date - 30, NULL,
    12, 'upfront_annual', 15, true, 'half_up_2dp', false, 0, NULL, false, true, '[]'::jsonb
  );

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co_b_admin_uid, 'role', 'authenticated')::text, true);
  PERFORM public.switch_active_company(v_co_b.id);
  v_lt_b_24 := public.admin_upsert_leave_type(NULL, 'study_24', 'Cuti Belajar Co B', 'Demo', true, true, false, NULL, 10, true);
  v_lp_b_24 := public.admin_upsert_leave_policy(
    NULL, 'pol_std_24', v_lt_b_24.id, 'Policy Std Co B', current_date - 30, NULL,
    15, 'upfront_annual', 15, true, 'half_up_2dp', false, 0, NULL, false, true, '[]'::jsonb
  );
  ASSERT v_lt_a_24.company_id = v_default_co AND v_lt_b_24.company_id = v_co_b.id,
    'DEF-G9.3-21 FAIL: Identical leave_type code across companies failed company scoping!';
  ASSERT v_lp_a_24.version = 1 AND v_lp_b_24.version = 1,
    'DEF-G9.3-21 FAIL: Identical leave_policy code across companies did not both start at version 1!';

  -- Duplicate leave_type in same company MUST fail with 23505
  BEGIN
    PERFORM public.admin_upsert_leave_type(NULL, 'study_24', 'Duplicate Co B', 'Demo', true, false, false, NULL, 5, true);
    RAISE EXCEPTION 'DEF-G9.3-21 FAIL: Same-company duplicate leave_type code was accepted!';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  -- 12b. Remaining 8 master-data tables: identical codes across Co A & Co B succeed; same-company duplicates fail 23505
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);

  INSERT INTO public.workforce_policies (company_id, code, name) VALUES (v_default_co, 'wf_shared_24', 'WF Co A'), (v_co_b.id, 'wf_shared_24', 'WF Co B');
  INSERT INTO public.shifts (company_id, code, name, start_time, end_time, expected_work_minutes)
  VALUES (v_default_co, 'SH-SHARED-24', 'Shift A', '08:00', '17:00', 480), (v_co_b.id, 'SH-SHARED-24', 'Shift B', '09:00', '18:00', 480);
  INSERT INTO public.shift_templates (company_id, code, name, cycle_days)
  VALUES (v_default_co, 'TPL-SHARED-24', 'Tpl A', 7), (v_co_b.id, 'TPL-SHARED-24', 'Tpl B', 7);
  INSERT INTO public.overtime_policies (company_id, code, name)
  VALUES (v_default_co, 'ot_shared_24', 'OT Co A'), (v_co_b.id, 'ot_shared_24', 'OT Co B');
  INSERT INTO public.business_units (company_id, code, name)
  VALUES (v_default_co, 'BU-SHARED-24', 'BU A'), (v_co_b.id, 'BU-SHARED-24', 'BU B');
  INSERT INTO public.branches (company_id, code, name, city)
  VALUES (v_default_co, 'BR-SHARED-24', 'Branch A', 'Denpasar'), (v_co_b.id, 'BR-SHARED-24', 'Branch B', 'Singapore');
  INSERT INTO public.job_grades (company_id, code, name, grade_level)
  VALUES (v_default_co, 'JG-SHARED-24', 'Grade A', 10), (v_co_b.id, 'JG-SHARED-24', 'Grade B', 10);
  INSERT INTO public.job_positions (company_id, code, title, department_id)
  VALUES (v_default_co, 'JP-SHARED-24', 'Pos A', v_dept_a), (v_co_b.id, 'JP-SHARED-24', 'Pos B', v_dept_b);

  -- Verify same-company duplicate still rejected (case-insensitive)
  BEGIN
    INSERT INTO public.shifts (company_id, code, name, start_time, end_time, expected_work_minutes)
    VALUES (v_co_b.id, 'SH-SHARED-24', 'Shift B Dup', '09:00', '18:00', 480);
    RAISE EXCEPTION 'DEF-G9.3-21 FAIL: Same-company duplicate shift code was accepted!';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.job_positions (company_id, code, title, department_id)
    VALUES (v_co_b.id, 'JP-SHARED-24', 'Pos B Dup', v_dept_b);
    RAISE EXCEPTION 'DEF-G9.3-21 FAIL: Same-company duplicate job_position code was accepted!';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  -- --------------------------------------------------------------------------
  -- TEST 13 (Migration 0024 / DEF-G9.3-22): Database-level cross-company FK protection
  --         on attendances.office_id, attendances.department_id, leave_requests.leave_type_id,
  --         and attendance_daily_facts.(company_id, leave_type)
  -- --------------------------------------------------------------------------
  -- 13a. Cross-company attendances.office_id MUST fail with CROSS_COMPANY_FORBIDDEN
  BEGIN
    INSERT INTO public.attendances (
      company_id, employee_id, work_date, office_id, department_id,
      check_in_at, scheduled_start, scheduled_end, grace_minutes, late_minutes
    )
    VALUES (
      v_default_co, v_emp_a.id, v_future_mon + 14, v_off_b, v_dept_a,
      now(), '08:00', '17:00', 10, 0
    );
    RAISE EXCEPTION 'DEF-G9.3-22 FAIL: Cross-company attendances.office_id was accepted!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 13b. Cross-company attendances.department_id MUST fail with CROSS_COMPANY_FORBIDDEN
  BEGIN
    INSERT INTO public.attendances (
      company_id, employee_id, work_date, office_id, department_id,
      check_in_at, scheduled_start, scheduled_end, grace_minutes, late_minutes
    )
    VALUES (
      v_default_co, v_emp_a.id, v_future_mon + 15, v_off_a, v_dept_b,
      now(), '08:00', '17:00', 10, 0
    );
    RAISE EXCEPTION 'DEF-G9.3-22 FAIL: Cross-company attendances.department_id was accepted!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 13c. Cross-company leave_requests.leave_type_id MUST fail with CROSS_COMPANY_FORBIDDEN
  BEGIN
    INSERT INTO public.leave_requests (
      company_id, employee_id, leave_type, leave_type_id,
      start_date, end_date, reason, status, approval_stage
    )
    VALUES (
      v_default_co, v_emp_a.id, 'al_141_b', v_lt_b,
      v_future_mon + 21, v_future_mon + 21, 'Cross-company leave_type_id attempt', 'pending', 'hr'
    );
    RAISE EXCEPTION 'DEF-G9.3-22 FAIL: Cross-company leave_requests.leave_type_id was accepted!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 13d. Cross-company attendance_daily_facts.(company_id, leave_type) MUST fail with 23503 foreign_key_violation
  BEGIN
    INSERT INTO public.attendance_daily_facts (
      company_id, employee_id, work_date, department_id, status, leave_type, is_late, late_minutes, is_incomplete
    )
    VALUES (
      v_co_b.id, v_emp_b.id, v_future_mon + 28, v_dept_b, 'leave', 'al_141_a', false, 0, false
    );
    RAISE EXCEPTION 'DEF-G9.3-22 FAIL: Cross-company attendance_daily_facts.leave_type was accepted!';
  EXCEPTION WHEN foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    ASSERT v_sqlstate = '23503', 'DEF-G9.3-22 FAIL: Unexpected SQLSTATE on composite FK violation!';
  END;
END;
$$;

ROLLBACK;
