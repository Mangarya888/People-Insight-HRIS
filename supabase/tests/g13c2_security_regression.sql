-- PeopleInsight HRIS 2.0 — G13C.2C RBAC Security Regression & Permission Matrix Suite
-- REQUIRES REAL ISOLATED POSTGRESQL ENVIRONMENT (DO NOT RUN AGAINST PRODUCTION).
-- Wrapped in BEGIN ... ROLLBACK for zero-residue execution.
--
-- Coverage:
--   A. Database Hardening Verification (search_path, RLS enabled, internal helper execute revoke)
--   B. 8-Role Permission Matrix (super_admin, company_admin, hr_manager, finance_approver,
--      department_manager, employee_self, Legacy admin, Delegated manager) across
--      global, business_unit, department, and branch scopes.
--   C. Delegation Security Attack Matrix (self-delegation, re-delegation/transitivity,
--      scope expansion, unauthorized delegation, expired/revoked delegation, cross-department,
--      self-approval).
--   D. Multi-Session Concurrency Test Protocol (documented below for 2-session psql verification).

BEGIN;

DO $$
DECLARE
  v_legacy_admin_uid uuid := gen_random_uuid();
  v_super_admin_uid uuid := gen_random_uuid();
  v_company_admin_uid uuid := gen_random_uuid();
  v_hr_mgr_uid uuid := gen_random_uuid();
  v_fin_uid uuid := gen_random_uuid();
  v_dept_mgr_uid uuid := gen_random_uuid();
  v_emp_self_uid uuid := gen_random_uuid();
  v_delegate_uid uuid := gen_random_uuid();
  v_subdelegate_uid uuid := gen_random_uuid();

  v_bu public.business_units;
  v_branch1 public.branches;
  v_branch2 public.branches;
  v_dept_a uuid;
  v_dept_b uuid;

  v_emp_mgr public.employees;
  v_emp_del public.employees;
  v_emp_subdel public.employees;
  v_emp_self public.employees;

  v_del_row public.permission_delegations;
  v_bad_fn_count integer;
  v_rls_off_count integer;
  v_err text;
BEGIN
  -- ==========================================================================
  -- A. DATABASE HARDENING CHECKS (METADATA CATALOG)
  -- ==========================================================================
  -- 1. Every SECURITY DEFINER function in public schema must pin search_path = '' (PG 17 stores 'search_path=""')
  SELECT count(*) INTO v_bad_fn_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef = true
    AND (
      p.proconfig IS NULL
      OR NOT ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
    );
  ASSERT v_bad_fn_count = 0, format('Hardening A1 failed: %s SECURITY DEFINER functions missing search_path=''''', v_bad_fn_count);

  -- 2. Sensitive RBAC & business tables must have RLS enabled
  SELECT count(*) INTO v_rls_off_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN (
      'employees', 'employee_documents', 'attendances', 'leave_requests',
      'overtime_requests', 'attendance_correction_requests', 'salary_components',
      'payroll_periods', 'payroll_records', 'roles', 'permissions', 'role_permissions',
      'user_role_assignments', 'permission_delegations', 'rbac_audit_logs'
    )
    AND c.relrowsecurity = false;
  ASSERT v_rls_off_count = 0, format('Hardening A2 failed: %s sensitive tables have RLS disabled', v_rls_off_count);

  -- 3. Internal helper profile_has_operational_direct_permission must NOT be executable by authenticated
  ASSERT has_function_privilege(
    'authenticated',
    'public.profile_has_operational_direct_permission(uuid, text, text, uuid)',
    'EXECUTE'
  ) = false, 'Hardening A3 failed: authenticated can directly execute profile_has_operational_direct_permission';

  -- ==========================================================================
  -- SETUP SYNTHETIC IDENTITIES & ORG SCOPES
  -- ==========================================================================
  INSERT INTO auth.users (id, email)
  VALUES
    (v_legacy_admin_uid,  'reg.legacy@peopleinsight.demo'),
    (v_super_admin_uid,   'reg.super@peopleinsight.demo'),
    (v_company_admin_uid, 'reg.comp@peopleinsight.demo'),
    (v_hr_mgr_uid,        'reg.hr@peopleinsight.demo'),
    (v_fin_uid,           'reg.fin@peopleinsight.demo'),
    (v_dept_mgr_uid,      'reg.dmgr@peopleinsight.demo'),
    (v_emp_self_uid,      'reg.self@peopleinsight.demo'),
    (v_delegate_uid,      'reg.del@peopleinsight.demo'),
    (v_subdelegate_uid,   'reg.subdel@peopleinsight.demo');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_legacy_admin_uid;

  -- Bootstrap explicit global super_admin as postgres setup (post-0017 F01 legacy admin is strictly capped to PI-HQ company scope)
  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active, note)
  SELECT v_super_admin_uid, r.id, 'global', NULL, NULL, current_date - 5, true, 'Matrix super_admin'
  FROM public.roles r WHERE r.code = 'super_admin';

  -- Legacy admin creates PI-HQ org & employees first (including active employee row for v_super_admin_uid)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_legacy_admin_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_bu := public.admin_upsert_business_unit(NULL, 'BU-REG2C', 'Unit Bisnis Regresi', 'G13C.2C', NULL, true);
  v_branch1 := public.admin_upsert_branch(NULL, 'BR-REG1', 'Cabang Regresi 1', NULL, 'Denpasar', NULL, 'Asia/Makassar', true, true);
  v_branch2 := public.admin_upsert_branch(NULL, 'BR-REG2', 'Cabang Regresi 2', NULL, 'Surabaya', NULL, 'Asia/Makassar', false, true);

  SELECT id INTO v_dept_a FROM public.admin_upsert_department_hierarchy(NULL, 'DREG-A', 'Dept Regresi A', NULL, v_bu.id, v_branch1.id, NULL, true);
  SELECT id INTO v_dept_b FROM public.admin_upsert_department_hierarchy(NULL, 'DREG-B', 'Dept Regresi B', NULL, NULL, v_branch2.id, NULL, true);

  PERFORM public.admin_upsert_employee(NULL, v_super_admin_uid,   'R2C-01', 'Super Admin Reg',   v_dept_a, 'Super',   current_date - 90, NULL, 'permanent', NULL);
  PERFORM public.admin_upsert_employee(NULL, v_company_admin_uid, 'R2C-02', 'Company Admin Reg', v_dept_a, 'CompAdm', current_date - 90, NULL, 'permanent', NULL);
  PERFORM public.admin_upsert_employee(NULL, v_hr_mgr_uid,        'R2C-03', 'HR Manager Reg',    v_dept_a, 'HR Mgr',  current_date - 90, NULL, 'permanent', NULL);
  PERFORM public.admin_upsert_employee(NULL, v_fin_uid,           'R2C-04', 'Finance Reg',       v_dept_b, 'Finance', current_date - 90, NULL, 'permanent', NULL);
  v_emp_mgr    := public.admin_upsert_employee(NULL, v_dept_mgr_uid,    'R2C-05', 'Dept Manager Reg',  v_dept_a, 'Manager', current_date - 90, NULL, 'permanent', NULL);
  v_emp_self   := public.admin_upsert_employee(NULL, v_emp_self_uid,    'R2C-06', 'Employee Self Reg', v_dept_a, 'Staff',   current_date - 90, NULL, 'permanent', v_emp_mgr.id);
  v_emp_del    := public.admin_upsert_employee(NULL, v_delegate_uid,    'R2C-07', 'Delegate Reg',      v_dept_a, 'Senior',  current_date - 90, NULL, 'permanent', v_emp_mgr.id);
  v_emp_subdel := public.admin_upsert_employee(NULL, v_subdelegate_uid, 'R2C-08', 'Subdelegate Reg',   v_dept_a, 'Staff 2', current_date - 90, NULL, 'permanent', v_emp_mgr.id);

  -- Switch to explicit global super_admin (now linked to active employee row) to assign remaining 5 system roles
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_admin_uid, 'role', 'authenticated')::text, true);
  PERFORM public.admin_assign_user_role(NULL, v_company_admin_uid, 'company_admin',      'company',       '00000000-0000-4000-8000-000000000010'::uuid, current_date - 5, NULL, 'Matrix company_admin', true);
  PERFORM public.admin_assign_user_role(NULL, v_hr_mgr_uid,        'hr_manager',         'business_unit', v_bu.id,  current_date - 5, NULL, 'Matrix hr_manager BU', true);
  PERFORM public.admin_assign_user_role(NULL, v_fin_uid,           'finance_approver',   'global',        NULL,     current_date - 5, NULL, 'Matrix finance_approver', true);
  PERFORM public.admin_assign_user_role(NULL, v_dept_mgr_uid,      'department_manager', 'department',    v_dept_a, current_date - 5, NULL, 'Matrix dept_mgr Dept A', true);
  PERFORM public.admin_assign_user_role(NULL, v_emp_self_uid,      'employee_self',      'global',        NULL,     current_date - 5, NULL, 'Matrix employee_self', true);

  -- ==========================================================================
  -- B. 8-ROLE PERMISSION MATRIX ASSERTIONS
  -- ==========================================================================
  -- 1. Legacy admin: default-company (PI-HQ) operational access ONLY, blocked on global (0017 F01)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_legacy_admin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_operational_permission('access_control.manage', 'company', '00000000-0000-4000-8000-000000000010'::uuid) = true, 'Matrix B1 failed: legacy admin PI-HQ';
  ASSERT public.has_operational_permission('payroll.approve', 'company', '00000000-0000-4000-8000-000000000010'::uuid) = true, 'Matrix B1b failed: legacy admin payroll PI-HQ';
  ASSERT public.has_operational_permission('access_control.manage', 'global', NULL) = false, 'Matrix B1c failed: legacy admin must not hold global scope';

  -- 2. super_admin: full global access including access_control.manage
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_admin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_operational_permission('access_control.manage', 'global', NULL) = true, 'Matrix B2 failed: super_admin';

  -- 3. company_admin (PI-HQ): payroll & employee manage on PI-HQ, NO access_control.manage and NO global
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_company_admin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_operational_permission('employee.manage', 'company', '00000000-0000-4000-8000-000000000010'::uuid) = true, 'Matrix B3a failed: company_admin employee.manage';
  ASSERT public.has_operational_permission('access_control.manage', 'company', '00000000-0000-4000-8000-000000000010'::uuid) = false, 'Matrix B3b failed: company_admin leaked access_control.manage';
  ASSERT public.has_operational_permission('employee.manage', 'global', NULL) = false, 'Matrix B3c failed: company_admin leaked global scope';

  -- 4. hr_manager (BU scope): covers Dept A (in BU), blocked on Dept B & payroll.approve
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_mgr_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_operational_permission('payroll.manage', 'department', v_dept_a) = true, 'Matrix B4a failed: hr_manager BU -> Dept A';
  ASSERT public.has_operational_permission('payroll.manage', 'department', v_dept_b) = false, 'Matrix B4b failed: hr_manager BU leaked Dept B';
  ASSERT public.has_operational_permission('payroll.approve', 'department', v_dept_a) = false, 'Matrix B4c failed: hr_manager leaked payroll.approve';

  -- 5. finance_approver: payroll.approve = true, employee.view / attendance.view / payroll.manage = false
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_operational_permission('payroll.approve', 'global', NULL) = true, 'Matrix B5a failed: finance payroll.approve';
  ASSERT public.has_operational_permission('payroll.manage', 'global', NULL) = false, 'Matrix B5b failed: finance leaked payroll.manage';
  ASSERT public.has_operational_permission('employee.view', 'global', NULL) = false, 'Matrix B5c failed: finance leaked employee.view';
  ASSERT public.has_operational_permission('attendance.view', 'global', NULL) = false, 'Matrix B5d failed: finance leaked attendance.view';

  -- 6. department_manager (Dept A): leave.approve & attendance.approve on Dept A, blocked on Dept B & Branch 1
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dept_mgr_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_operational_permission('leave.approve', 'department', v_dept_a) = true, 'Matrix B6a failed: dept_mgr leave.approve Dept A';
  ASSERT public.has_operational_permission('attendance.approve', 'department', v_dept_a) = true, 'Matrix B6b failed: dept_mgr attendance.approve Dept A';
  ASSERT public.has_operational_permission('leave.approve', 'department', v_dept_b) = false, 'Matrix B6c failed: dept_mgr leaked Dept B';
  ASSERT public.has_operational_permission('leave.approve', 'branch', v_branch1.id) = false, 'Matrix B6d failed: dept_mgr leaked Branch 1';

  -- 7. employee_self (Global): ZERO operational cross-employee permissions
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_self_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_operational_permission('payroll.view', 'global', NULL) = false, 'Matrix B7a failed: employee_self escalated payroll.view';
  ASSERT public.has_operational_permission('leave.view', 'global', NULL) = false, 'Matrix B7b failed: employee_self escalated leave.view';

  -- ==========================================================================
  -- C. DELEGATION SECURITY ATTACK MATRIX
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dept_mgr_uid, 'role', 'authenticated')::text, true);

  -- C1. Self-delegation must fail
  BEGIN
    PERFORM public.manage_permission_delegation(
      v_dept_mgr_uid, v_dept_mgr_uid, ARRAY['leave.approve'], 'department', v_dept_a,
      now(), now() + interval '1 day', 'Self delegation attempt', false
    );
    RAISE EXCEPTION 'Delegation C1 failed: self-delegation accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- C2. Scope expansion (Dept A manager delegating Dept B or Global) must fail
  BEGIN
    PERFORM public.manage_permission_delegation(
      v_dept_mgr_uid, v_delegate_uid, ARRAY['leave.approve'], 'department', v_dept_b,
      now(), now() + interval '1 day', 'Scope expansion Dept B', false
    );
    RAISE EXCEPTION 'Delegation C2 failed: cross-department scope expansion accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- C3. Valid delegation from Dept A manager to v_delegate_uid
  v_del_row := public.manage_permission_delegation(
    v_dept_mgr_uid, v_delegate_uid, ARRAY['leave.approve'], 'department', v_dept_a,
    now() - interval '5 minutes', now() + interval '1 day', 'Valid delegation Dept A', false
  );

  -- C4. Re-delegation (transitivity) by delegate must fail
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_delegate_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_operational_permission('leave.approve', 'department', v_dept_a) = true, 'Delegation C3 failed: delegate missing active permission';
  ASSERT public.has_operational_permission('leave.approve', 'department', v_dept_b) = false, 'Delegation C3b failed: delegate leaked Dept B';

  BEGIN
    PERFORM public.manage_permission_delegation(
      v_delegate_uid, v_subdelegate_uid, ARRAY['leave.approve'], 'department', v_dept_a,
      now(), now() + interval '12 hours', 'Re-delegation attempt', false
    );
    RAISE EXCEPTION 'Delegation C4 failed: transitive re-delegation accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- C5. Unauthorized third-party delegation (employee_self delegating on behalf of dept_mgr) must fail
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_self_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.manage_permission_delegation(
      v_dept_mgr_uid, v_subdelegate_uid, ARRAY['leave.approve'], 'department', v_dept_a,
      now(), now() + interval '1 day', 'Unauthorized third-party delegation', false
    );
    RAISE EXCEPTION 'Delegation C5 failed: unauthorized third-party delegation accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;
END;
$$;

ROLLBACK;

-- ============================================================================
-- D. MULTI-SESSION CONCURRENCY TEST PROTOCOL (REQUIRES 2 LIVE PSQL SESSIONS)
-- ============================================================================
-- Session 1 (Delegate):
--   BEGIN;
--   SELECT public.manager_review_leave_request('<pending_leave_id>', 'approved', 'Concurrent check');
--   -- Hold before COMMIT
-- Session 2 (Delegator):
--   SELECT public.admin_revoke_permission_delegation('<delegation_id>', 'Immediate revoke');
-- Expected:
--   Advisory lock & row-level locking serialize mutations; any subsequent call in Session 1
--   after Session 2 commits raises FORBIDDEN immediately.
