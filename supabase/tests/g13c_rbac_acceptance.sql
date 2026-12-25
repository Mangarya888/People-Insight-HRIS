-- PeopleInsight HRIS 2.0 — G13C Advanced RBAC & Scope-Based Delegation Acceptance Tests
-- Run ONLY against an isolated development/test PostgreSQL database (wrapped in ROLLBACK).

BEGIN;

DO $$
DECLARE
  v_super_uid uuid := gen_random_uuid();
  v_admin_uid uuid := gen_random_uuid();
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_hr_uid uuid := gen_random_uuid();
  v_mgr_uid uuid := gen_random_uuid();
  v_emp_uid uuid := gen_random_uuid();
  v_other_emp_uid uuid := gen_random_uuid();
  v_bu public.business_units;
  v_branch1 public.branches;
  v_branch2 public.branches;
  v_dept_parent uuid;
  v_dept_child uuid;
  v_dept_other uuid;
  v_emp_mgr public.employees;
  v_emp1 public.employees;
  v_emp2 public.employees;
  v_ura public.user_role_assignments;
  v_del public.permission_delegations;
  v_my_perms jsonb;
  v_cnt integer;
  v_err text;
BEGIN
  INSERT INTO auth.users (id, email)
  VALUES
    (v_super_uid, 'super.g13c@peopleinsight.demo'),
    (v_admin_uid, 'admin.g13c@peopleinsight.demo'),
    (v_hr_uid, 'hr.g13c@peopleinsight.demo'),
    (v_mgr_uid, 'mgr.g13c@peopleinsight.demo'),
    (v_emp_uid, 'emp1.g13c@peopleinsight.demo'),
    (v_other_emp_uid, 'emp2.g13c@peopleinsight.demo');

  UPDATE public.profiles SET role = 'admin' WHERE id IN (v_super_uid, v_admin_uid);

  -- Explicit global super_admin bootstrap (post-0017 F01 legacy admin is strictly capped to PI-HQ company scope)
  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active, note)
  SELECT v_super_uid, r.id, 'global', NULL, NULL, current_date - 5, true, 'Bootstrap Super Admin G13C'
  FROM public.roles r WHERE r.code = 'super_admin';

  -- Act as Legacy Admin (zero explicit user_role_assignments)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Setup org scopes from G13B via authenticated admin RPCs
  SELECT id INTO v_dept_parent FROM public.admin_upsert_department(NULL, 'CORP13', 'Korporat RBAC', true);
  SELECT id INTO v_dept_other FROM public.admin_upsert_department(NULL, 'OTHER13', 'Departemen Lain', true);

  v_emp_mgr := public.admin_upsert_employee(NULL, v_mgr_uid, 'RB-001', 'Manajer RBAC', v_dept_parent, 'Manager', current_date - 30, NULL, 'permanent', NULL);
  v_emp1 := public.admin_upsert_employee(NULL, v_emp_uid, 'RB-002', 'Staf Delegasi', v_dept_parent, 'Staff', current_date - 20, NULL, 'permanent', v_emp_mgr.id);
  v_emp2 := public.admin_upsert_employee(NULL, v_other_emp_uid, 'RB-003', 'Staf Lain', v_dept_other, 'Staff', current_date - 20, NULL, 'permanent', NULL);

  v_bu := public.admin_upsert_business_unit(NULL, 'BU-RBAC', 'Unit Bisnis RBAC', 'Uji RBAC', v_emp_mgr.id, true);
  v_branch1 := public.admin_upsert_branch(NULL, 'BR-RB1', 'Cabang RBAC 1', NULL, 'Denpasar', NULL, 'Asia/Makassar', true, true);
  v_branch2 := public.admin_upsert_branch(NULL, 'BR-RB2', 'Cabang RBAC 2', NULL, 'Surabaya', NULL, 'Asia/Makassar', false, true);

  SELECT id INTO v_dept_child FROM public.admin_upsert_department_hierarchy(
    NULL, 'SUB13', 'Sub Departemen RBAC', v_dept_parent, v_bu.id, v_branch1.id, v_emp_mgr.id, true
  );

  -- 1. Legacy admin fallback retains default-company (PI-HQ) permissions without explicit assignments, and is capped from global (0017 F01)
  ASSERT public.has_permission('access_control.manage', 'company', v_default_co) = true, 'Test 1a failed: legacy admin fallback missing PI-HQ scope';
  ASSERT public.has_permission('access_control.manage', 'global', NULL) = false, 'Test 1c failed: legacy admin fallback must not hold global scope post-0017 F01';
  v_my_perms := public.get_my_permissions();
  ASSERT (v_my_perms->>'is_legacy_admin_fallback')::boolean = true, 'Test 1b failed: legacy fallback flag false';

  -- Switch to explicit global super_admin for global role assignment & role-catalog tests
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);

  -- 3. Assign global hr_manager role to v_hr_uid
  v_ura := public.admin_assign_user_role(
    NULL, v_hr_uid, 'hr_manager', 'global', NULL, current_date, NULL, 'Penugasan HR Global', true
  );
  ASSERT v_ura.scope_type = 'global', 'Test 3 failed: global role assignment not created';

  -- 4 & 5 & 6. Assign department_manager (on v_dept_parent) + finance_approver (on v_branch1)
  PERFORM public.admin_assign_user_role(
    NULL, v_mgr_uid, 'department_manager', 'department', v_dept_parent, current_date, NULL, 'Scope parent dept', true
  );
  PERFORM public.admin_assign_user_role(
    NULL, v_emp_uid, 'department_manager', 'branch', v_branch1.id, current_date, NULL, 'Scope cabang 1', true
  );
  PERFORM public.admin_assign_user_role(
    NULL, v_emp_uid, 'employee_self', 'business_unit', v_bu.id, current_date, NULL, 'Scope BU', true
  );

  -- 7. Reject invalid/nonexistent scope & reserved unactivated company scope
  BEGIN
    PERFORM public.admin_assign_user_role(
      NULL, v_emp_uid, 'department_manager', 'department', gen_random_uuid(), current_date, NULL, 'Invalid ID', true
    );
    RAISE EXCEPTION 'Test 7a failed: nonexistent department scope accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.admin_assign_user_role(
      NULL, v_emp_uid, 'company_admin', 'company', gen_random_uuid(), current_date, NULL, 'Company reserved', true
    );
    RAISE EXCEPTION 'Test 7b failed: reserved company scope accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- Check scoped resolution as v_mgr_uid (dept_parent covers child dept, NOT unrelated dept or branch)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_permission('leave.approve', 'department', v_dept_parent) = true, 'Test 5a failed: parent dept';
  ASSERT public.has_permission('leave.approve', 'department', v_dept_child) = true, 'Test 5b failed: child dept inheritance';
  ASSERT public.has_permission('leave.approve', 'department', v_dept_other) = false, 'Test 5c failed: leaked to unrelated dept';
  ASSERT public.has_permission('leave.approve', 'branch', v_branch1.id) = false, 'Test 5d failed: dept granted branch permission';

  -- Check v_emp_uid (branch1 does NOT grant unrelated dept or branch2; BU covers dept_child in BU)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_permission('leave.approve', 'branch', v_branch1.id) = true, 'Test 6a failed: branch1';
  ASSERT public.has_permission('leave.approve', 'branch', v_branch2.id) = false, 'Test 6b failed: leaked branch2';
  ASSERT public.has_permission('leave.approve', 'department', v_dept_child) = false, 'Test 6c failed: branch granted dept permission';
  ASSERT public.has_permission('leave.view', 'business_unit', v_bu.id) = true, 'Test 4 failed: business_unit scope';
  ASSERT public.has_permission('leave.view', 'department', v_dept_child) = true, 'Test 4b failed: business_unit covers child dept';

  -- 2 & 16. Employee default restrictions & unauthorized RPC rejection
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_other_emp_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_permission('access_control.manage', 'global', NULL) = false, 'Test 2 failed: employee fallback leaked';
  BEGIN
    PERFORM public.admin_list_rbac_overview(50);
    RAISE EXCEPTION 'Test 16 failed: unauthorized user listed RBAC overview';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 8 & 9. Role assignment authorization & self-elevation rejection (as HR Manager rank 70)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.admin_assign_user_role(NULL, v_other_emp_uid, 'department_manager', 'global', NULL, current_date, NULL, 'HR has no access_control.manage', true);
    RAISE EXCEPTION 'Test 9 failed: user without access_control.manage assigned role';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Assign company_admin (rank 80) to v_hr_uid as super_admin (with explicit PI-HQ company membership first), then verify self-elevation to super_admin is rejected
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  PERFORM public.admin_manage_company_membership(v_hr_uid, v_default_co, 'company_admin', true, NULL);
  PERFORM public.admin_upsert_role_permissions('company_admin', ARRAY['access_control.view', 'access_control.manage', 'leave.approve'], NULL, NULL, NULL);
  PERFORM public.admin_assign_user_role(NULL, v_hr_uid, 'company_admin', 'company', v_default_co, current_date, NULL, 'Rank 80', true);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.admin_assign_user_role(NULL, v_hr_uid, 'super_admin', 'global', NULL, current_date, NULL, 'Self elevation', true);
    RAISE EXCEPTION 'Test 8 failed: self-elevation to super_admin allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 10, 11, 12, 13, 14. Delegation lifecycle & security
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);

  -- 14. Reject permission expansion (mgr does NOT hold payroll.approve)
  BEGIN
    PERFORM public.manage_permission_delegation(
      v_mgr_uid, v_other_emp_uid, ARRAY['payroll.approve'], 'department', v_dept_parent,
      now(), now() + interval '2 days', 'Expansion attempt', false
    );
    RAISE EXCEPTION 'Test 14 failed: permission expansion allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Reject delegating access_control.manage
  BEGIN
    PERFORM public.manage_permission_delegation(
      v_mgr_uid, v_other_emp_uid, ARRAY['access_control.manage'], 'department', v_dept_parent,
      now(), now() + interval '2 days', 'Sensitive delegation', false
    );
    RAISE EXCEPTION 'Test 14b failed: sensitive delegation allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 10. Valid delegation: mgr delegates leave.approve on v_dept_parent to v_other_emp_uid
  v_del := public.manage_permission_delegation(
    v_mgr_uid, v_other_emp_uid, ARRAY['leave.approve'], 'department', v_dept_parent,
    now() - interval '1 hour', now() + interval '2 days', 'Cuti tahunan manajer', false
  );

  -- Verify v_other_emp_uid now has delegated leave.approve on v_dept_child
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_other_emp_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_permission('leave.approve', 'department', v_dept_child) = true, 'Test 10 failed: valid delegation did not grant access';

  -- 13. Reject re-delegation (v_other_emp_uid tries to re-delegate leave.approve to v_emp_uid)
  BEGIN
    PERFORM public.manage_permission_delegation(
      v_other_emp_uid, v_emp_uid, ARRAY['leave.approve'], 'department', v_dept_child,
      now(), now() + interval '1 day', 'Re-delegation attempt', false
    );
    RAISE EXCEPTION 'Test 13 failed: re-delegation was allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- 12. Revoke delegation immediately invalidates access
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);
  PERFORM public.admin_revoke_permission_delegation(v_del.id, 'Manajer kembali bekerja');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_other_emp_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_permission('leave.approve', 'department', v_dept_child) = false, 'Test 12 failed: revoked delegation still granted access';

  -- 11. Expired delegation must not grant permissions (create past-dated expired delegation as admin)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  PERFORM public.manage_permission_delegation(
    v_mgr_uid, v_other_emp_uid, ARRAY['leave.approve'], 'department', v_dept_parent,
    now() - interval '5 days', now() - interval '1 day', 'Delegasi masa lampau', false
  );
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_other_emp_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_permission('leave.approve', 'department', v_dept_child) = false, 'Test 11 failed: expired delegation granted access';

  -- 17. RLS isolation: employee cannot see audit logs or other users' assignments
  SELECT count(*) INTO v_cnt FROM public.rbac_audit_logs;
  ASSERT v_cnt = 0, 'Test 17a failed: employee saw RBAC audit logs via RLS';

  SELECT count(*) INTO v_cnt FROM public.user_role_assignments WHERE profile_id <> v_other_emp_uid;
  ASSERT v_cnt = 0, 'Test 17b failed: employee saw other user role assignments';

  -- 15. Audit logs are immutable
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  BEGIN
    DELETE FROM public.rbac_audit_logs;
    RAISE EXCEPTION 'Test 15a failed: audit log DELETE allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  RAISE NOTICE 'ALL G13C RBAC ACCEPTANCE TESTS PASSED';
END $$;

ROLLBACK;
