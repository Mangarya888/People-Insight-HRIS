-- =============================================================================
-- PeopleInsight HRIS 2.0 — G15-B.3 SQL Acceptance Suite
-- Enterprise RBAC, Delegation, Approval Engine, Notifications & Multi-Company Integrity
-- Runs in an isolated rolled-back transaction against LOCAL PostgreSQL ONLY.
-- =============================================================================
BEGIN;

DO $$
DECLARE
  v_super_uid uuid := gen_random_uuid();
  v_co1_admin uuid := gen_random_uuid();
  v_co2_admin uuid := gen_random_uuid();
  v_hr_uid    uuid := gen_random_uuid();
  v_fin_uid   uuid := gen_random_uuid();
  v_mgr1_uid  uuid := gen_random_uuid();
  v_head_uid  uuid := gen_random_uuid();
  v_del_uid   uuid := gen_random_uuid();
  v_emp1_uid  uuid := gen_random_uuid();
  v_emp2_uid  uuid := gen_random_uuid();
  v_co2_emp   uuid := gen_random_uuid();

  v_co1_id uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_co2_id uuid;
  v_grp_id uuid;

  v_dept1 uuid;
  v_dept2 uuid;
  v_dept_co2 uuid;

  v_e_hr   public.employees;
  v_e_fin  public.employees;
  v_e_mgr1 public.employees;
  v_e_head public.employees;
  v_e_del  public.employees;
  v_e_emp1 public.employees;
  v_e_emp2 public.employees;
  v_e_co2  public.employees;

  v_today date := public.today_wita();
  v_wd1 date; v_wd2 date; v_wd3 date; v_wd4 date; v_wd_past date;

  v_ura_co2 public.user_role_assignments;
  v_ura_mgr public.user_role_assignments;
  v_del public.permission_delegations;
  v_del_hr public.permission_delegations;

  v_lv public.leave_requests;
  v_lv_cancel public.leave_requests;
  v_lv_any public.leave_requests;
  v_ot public.overtime_requests;
  v_corr public.attendance_correction_requests;

  v_inst public.approval_instances;
  v_inst2 public.approval_instances;
  v_inst_any public.approval_instances;
  v_inst_ot public.approval_instances;
  v_inst_corr public.approval_instances;

  v_wf jsonb;
  v_ov jsonb;
  v_hist jsonb;
  v_mon jsonb;
  v_my_hist jsonb;
  v_notifs jsonb;
  v_notif_cnt_before integer;
  v_notif_cnt_after integer;
  v_esc jsonb;
  v_err text;
BEGIN
  SELECT d::date INTO v_wd1 FROM generate_series(v_today + 2, v_today + 12, interval '1 day') d WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5 ORDER BY d LIMIT 1;
  SELECT d::date INTO v_wd2 FROM generate_series(v_wd1 + 1, v_wd1 + 10, interval '1 day') d WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5 ORDER BY d LIMIT 1;
  SELECT d::date INTO v_wd3 FROM generate_series(v_wd2 + 1, v_wd2 + 10, interval '1 day') d WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5 ORDER BY d LIMIT 1;
  SELECT d::date INTO v_wd4 FROM generate_series(v_wd3 + 1, v_wd3 + 10, interval '1 day') d WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5 ORDER BY d LIMIT 1;
  SELECT d::date INTO v_wd_past FROM generate_series(v_today - 10, v_today - 1, interval '1 day') d WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5 ORDER BY d DESC LIMIT 1;

  INSERT INTO auth.users (id, email) VALUES
    (v_super_uid, 'super.b3@test.local'),
    (v_co1_admin, 'co1adm.b3@test.local'),
    (v_co2_admin, 'co2adm.b3@test.local'),
    (v_hr_uid,    'hr.b3@test.local'),
    (v_fin_uid,   'fin.b3@test.local'),
    (v_mgr1_uid,  'mgr1.b3@test.local'),
    (v_head_uid,  'head.b3@test.local'),
    (v_del_uid,   'del.b3@test.local'),
    (v_emp1_uid,  'emp1.b3@test.local'),
    (v_emp2_uid,  'emp2.b3@test.local'),
    (v_co2_emp,   'co2emp.b3@test.local');

  UPDATE public.profiles SET role = 'admin' WHERE id IN (v_super_uid, v_co1_admin);

  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active, note)
  SELECT v_super_uid, r.id, 'global', NULL, NULL, v_today - 5, true, 'Bootstrap Super Admin B3'
  FROM public.roles r WHERE r.code = 'super_admin';

  SELECT group_id INTO v_grp_id FROM public.companies WHERE id = v_co1_id;

  -- Act as Super Admin to provision isolated Co2 + users
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  SELECT (public.admin_upsert_company(
    NULL, v_grp_id, 'PI-B3', 'PT B3 Test', 'PeopleInsight B3', NULL, NULL, NULL, 'Jakarta', NULL, 'Asia/Makassar', 'IDR', true
  )).id INTO v_co2_id;

  -- Provision memberships
  PERFORM public.admin_manage_company_membership(v_co1_admin, v_co1_id, 'company_admin', true, NULL);
  PERFORM public.admin_manage_company_membership(v_co2_admin, v_co2_id, 'company_admin', true, NULL);
  PERFORM public.admin_manage_company_membership(v_co2_emp,   v_co2_id, 'member', true, NULL);

  -- Setup Co1 org & employees
  PERFORM public.switch_active_company(v_co1_id);
  SELECT id INTO v_dept1 FROM public.admin_upsert_department_hierarchy(NULL, 'B3D1', 'Dept B3 Satu', NULL, NULL, NULL, NULL, true);
  SELECT id INTO v_dept2 FROM public.admin_upsert_department_hierarchy(NULL, 'B3D2', 'Dept B3 Dua',  NULL, NULL, NULL, NULL, true);

  v_e_hr   := public.admin_upsert_employee(NULL, v_hr_uid,   'B3-HR',  'HR B3',      v_dept1, 'HR Manager',  v_today - 90, NULL, 'permanent', NULL);
  v_e_fin  := public.admin_upsert_employee(NULL, v_fin_uid,  'B3-FIN', 'Finance B3', v_dept1, 'Finance',     v_today - 90, NULL, 'permanent', NULL);
  v_e_mgr1 := public.admin_upsert_employee(NULL, v_mgr1_uid, 'B3-MGR', 'Manager B3', v_dept1, 'Manager',     v_today - 90, NULL, 'permanent', NULL);
  v_e_head := public.admin_upsert_employee(NULL, v_head_uid, 'B3-HD',  'Head B3',    v_dept1, 'Dept Head',   v_today - 90, NULL, 'permanent', NULL);
  v_e_del  := public.admin_upsert_employee(NULL, v_del_uid,  'B3-DEL', 'Delegate B3',v_dept1, 'Senior',      v_today - 90, NULL, 'permanent', v_e_mgr1.id);
  v_e_emp1 := public.admin_upsert_employee(NULL, v_emp1_uid, 'B3-E1',  'Staff B3 1', v_dept1, 'Staff',       v_today - 90, NULL, 'permanent', v_e_mgr1.id);
  v_e_emp2 := public.admin_upsert_employee(NULL, v_emp2_uid, 'B3-E2',  'Staff B3 2', v_dept2, 'Staff',       v_today - 90, NULL, 'permanent', v_e_mgr1.id);
  PERFORM public.admin_upsert_department_hierarchy(v_dept1, 'B3D1', 'Dept B3 Satu', NULL, NULL, NULL, v_e_head.id, true);

  -- Setup Co2 dept & employee
  PERFORM public.switch_active_company(v_co2_id);
  SELECT id INTO v_dept_co2 FROM public.admin_upsert_department_hierarchy(NULL, 'B3C2', 'Dept Co2', NULL, NULL, NULL, NULL, true);
  PERFORM public.admin_upsert_employee(NULL, v_co2_admin, 'B3C2-A', 'Co2 Admin B3', v_dept_co2, 'Company Admin', v_today - 90, NULL, 'permanent', NULL);
  v_e_co2 := public.admin_upsert_employee(NULL, v_co2_emp, 'B3C2-1', 'Staff Co2', v_dept_co2, 'Staff', v_today - 90, NULL, 'permanent', NULL);

  -- Assign RBAC roles (keep v_co1_admin as Legacy PI-HQ Admin with company-scoped access_control.manage on PI-HQ!)
  PERFORM public.switch_active_company(v_co1_id);
  v_ura_co2 := public.admin_assign_user_role(NULL, v_co2_admin, 'company_admin', 'company', v_co2_id, v_today - 5, NULL, 'Co2 Admin', true);
  PERFORM public.admin_assign_user_role(NULL, v_hr_uid,  'hr_manager',       'company',    v_co1_id, v_today - 5, NULL, 'HR Co1', true);
  PERFORM public.admin_assign_user_role(NULL, v_fin_uid, 'finance_approver', 'company',    v_co1_id, v_today - 5, NULL, 'Fin Co1', true);
  v_ura_mgr := public.admin_assign_user_role(NULL, v_mgr1_uid, 'department_manager', 'department', v_dept1, v_today - 5, NULL, 'Mgr Dept1', true);

  -- Create a custom role with access_control.manage (rank 60) WITHOUT payroll.approve to prove no-permission-expansion
  PERFORM public.admin_upsert_role_permissions('rbac_sub_admin', ARRAY['access_control.view', 'access_control.manage', 'leave.view'], 'RBAC Sub Admin', 'No payroll perm', 60);
  PERFORM public.admin_assign_user_role(NULL, v_e_head.profile_id, 'rbac_sub_admin', 'company', v_co1_id, v_today - 5, NULL, 'Sub Admin', true);

  -- Prove no-permission-expansion: v_head_uid (holds access_control.manage, NO payroll.approve) CANNOT assign finance_approver (rank 50 < 60, has payroll.approve)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_head_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.admin_assign_user_role(NULL, v_emp1_uid, 'finance_approver', 'company', v_co1_id, v_today, NULL, 'Expand perm try', true);
    RAISE EXCEPTION 'B3-01c failed: actor granted permission (payroll.approve) they do not hold!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- =========================================================================
  -- 1. DEF-G15B3-01: Cross-company URA hijack blocked + audit log company_id + scope_label
  -- =========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co1_admin, 'role', 'authenticated')::text, true);
  PERFORM public.switch_active_company(v_co1_id);
  BEGIN
    PERFORM public.admin_assign_user_role(v_ura_co2.id, v_co2_admin, 'department_manager', 'company', v_co1_id, v_today, NULL, 'Hijack try', true);
    RAISE EXCEPTION 'B3-01a failed: cross-company URA hijack allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  v_ov := public.admin_list_rbac_overview(50);
  ASSERT (v_ov->'assignments'->0->>'scope_label') LIKE 'Departemen:%'
      OR (v_ov->'assignments'->0->>'scope_label') LIKE 'Perusahaan:%',
    'B3-08 failed: scope_label not human readable: ' || COALESCE(v_ov->'assignments'->0->>'scope_label', 'null');
  ASSERT (v_ov->'summary'->>'active_assignments')::integer >= 4, 'B3-10 failed: active_assignments inaccurate';

  -- =========================================================================
  -- 2. DEF-G15B3-02: Delegation create, edit, scope boundary, HR delegation, & membership revocation
  -- =========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr1_uid, 'role', 'authenticated')::text, true);
  v_del := public.manage_permission_delegation(
    v_mgr1_uid, v_del_uid, ARRAY['leave.approve'], 'department', v_dept1,
    now() - interval '5 minutes', now() + interval '1 day', 'Cuti manager', false
  );

  -- Update delegation (Scope B: Mengubah delegasi)
  v_del := public.update_permission_delegation(
    v_del.id, ARRAY['leave.approve', 'overtime.approve'], 'department', v_dept1,
    now() - interval '5 minutes', now() + interval '2 days', 'Diperpanjang 2 hari'
  );
  ASSERT 'overtime.approve' = ANY(v_del.delegated_permissions), 'B3-02a failed: update_permission_delegation';

  -- Re-delegation chain blocked (v_del_uid tries to re-delegate leave.approve to v_emp1_uid)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.manage_permission_delegation(
      v_del_uid, v_emp1_uid, ARRAY['leave.approve'], 'department', v_dept1,
      now(), now() + interval '4 hours', 'Re-delegation try', false
    );
    RAISE EXCEPTION 'B3-02b failed: re-delegation chain allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Check delegate received notifications (delegation_created + delegation_updated)
  v_notifs := public.get_my_notifications(false, 20);
  ASSERT (v_notifs->>'unread_count')::integer >= 2, 'B3-05a failed: delegate missing creation/update notifications';

  -- HR delegates leave.manage to v_del_uid for testing HR-stage delegation
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  v_del_hr := public.manage_permission_delegation(
    v_hr_uid, v_del_uid, ARRAY['leave.manage'], 'company', v_co1_id,
    now() - interval '5 minutes', now() + interval '1 day', 'Delegasi HR sementara', false
  );

  -- Verify Co1 Admin sees delegation audit logs (company_id properly stamped)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co1_admin, 'role', 'authenticated')::text, true);
  v_ov := public.admin_list_rbac_overview(50);
  ASSERT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_ov->'audit_logs') l WHERE l->>'action' = 'delegation_updated'
  ), 'B3-01b failed: company_id missing on delegation rbac_audit_logs';

  -- =========================================================================
  -- 3. DEF-G15B3-02 (Scope Leak): Dept1 delegation CANNOT approve Dept2 employee request!
  -- =========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp2_uid, 'role', 'authenticated')::text, true);
  v_lv := public.create_leave_request('permission', v_wd1, v_wd1, 'Uji isolasi scope delegasi dept2', NULL);
  v_inst := public.submit_approval_instance('leave', v_lv.id, 'b3-scope-leak-1');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.process_approval_action(v_inst.id, 'approved', 'Cross-dept delegation try', NULL, NULL);
    RAISE EXCEPTION 'B3-02c failed: Dept1 delegation approved Dept2 request!';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- =========================================================================
  -- 4. DEF-G15B3-03, 05, 06, 09: Full Leave Lifecycle (Return -> resubmit_leave_request -> Delegated Approve -> HR Delegated Final Approve)
  -- =========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp1_uid, 'role', 'authenticated')::text, true);
  v_lv := public.create_leave_request('permission', v_wd2, v_wd2, 'Pengajuan cuti siklus penuh B3', NULL);
  v_inst := public.submit_approval_instance('leave', v_lv.id, 'b3-full-1');

  -- Current-step delegate CAN view timeline BEFORE deciding (DEF-G15B3-09)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  v_hist := public.get_approval_instance_history(v_inst.id);
  ASSERT jsonb_array_length(v_hist) = 1
     AND (v_hist->0->>'previous_status') = 'draft'
     AND (v_hist->0->>'new_status') = 'pending', 'B3-06/09 failed: delegate pre-decision timeline & status audit';

  -- Delegate returns request
  v_inst := public.process_approval_action(v_inst.id, 'returned', 'Perbaiki alasan B3', NULL, 'b3-ret-1');
  ASSERT v_inst.overall_status = 'returned', 'B3-03a failed: return';

  -- Requester revises via resubmit_leave_request (previously crashed with USE_APPROVAL_ENGINE!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp1_uid, 'role', 'authenticated')::text, true);
  v_lv := public.resubmit_leave_request(v_lv.id, 'permission', v_wd2, v_wd2, 'Alasan sudah diperbaiki lengkap B3', NULL);
  ASSERT v_lv.approval_stage = 'manager', 'B3-03b failed: resubmit_leave_request stage mismatch';

  -- Delegate approves Step 1 (solid_manager) AND Step 2 (hr via v_del_hr!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  v_inst := public.process_approval_action(v_inst.id, 'approved', 'OK Step 1 delegasi', NULL, 'b3-app-s1');
  ASSERT v_inst.current_step_order = 2, 'B3-03c failed: step 1 advance';

  -- Idempotent retry does NOT duplicate notifications
  SELECT count(*) INTO v_notif_cnt_before FROM public.notifications WHERE approval_instance_id = v_inst.id;
  v_inst := public.process_approval_action(v_inst.id, 'approved', 'OK Step 1 delegasi', NULL, 'b3-app-s1');
  SELECT count(*) INTO v_notif_cnt_after FROM public.notifications WHERE approval_instance_id = v_inst.id;
  ASSERT v_notif_cnt_before = v_notif_cnt_after, 'B3-05b failed: idempotent retry duplicated notifications!';

  -- Delegate approves Step 2 (hr stage via HR delegation DEF-G15B3-02!)
  v_inst := public.process_approval_action(v_inst.id, 'approved', 'OK Step 2 HR delegasi', NULL, 'b3-app-s2');
  ASSERT v_inst.overall_status = 'approved', 'B3-02d failed: HR-stage delegated approval failed';

  -- Check personal approval history (DEF-G15B3-09)
  v_my_hist := public.get_my_approval_history(20);
  ASSERT jsonb_array_length(v_my_hist) >= 3, 'B3-09b failed: get_my_approval_history missing entries';

  -- =========================================================================
  -- 5. DEF-G15B3-03: cancel_leave_request syncs attached approval_instance!
  -- =========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp1_uid, 'role', 'authenticated')::text, true);
  v_lv_cancel := public.create_leave_request('permission', v_wd3, v_wd3, 'Pengajuan untuk dibatalkan B3', NULL);
  v_inst2 := public.submit_approval_instance('leave', v_lv_cancel.id, 'b3-cancel-1');
  v_lv_cancel := public.cancel_leave_request(v_lv_cancel.id);
  ASSERT v_lv_cancel.status = 'cancelled', 'B3-03d failed: cancel_leave_request status';
  ASSERT (SELECT overall_status FROM public.approval_instances WHERE id = v_inst2.id) = 'cancelled',
    'B3-03e failed: attached approval_instance not synced to cancelled';

  -- =========================================================================
  -- 6. DEF-G15B3-12 (P0): Attendance Correction & Overtime final approval (NO 42703 crash!)
  --    Chain: Correction approved via Engine -> creates verified Attendance (08:05-19:45) -> Overtime approved & verified!
  -- =========================================================================
  EXECUTE 'RESET ROLE';
  INSERT INTO public.salary_components (company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate)
  VALUES (v_co1_id, v_e_emp1.id, date_trunc('month', v_today - 90)::date, 6000000, 500000, 25000)
  ON CONFLICT (employee_id, effective_from) DO NOTHING;
  EXECUTE 'SET LOCAL ROLE authenticated';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp1_uid, 'role', 'authenticated')::text, true);
  v_corr := public.create_attendance_correction_request(
    v_wd_past, 'missing_checkin',
    (v_wd_past::text || ' 08:05:00+08')::timestamptz,
    (v_wd_past::text || ' 19:45:00+08')::timestamptz,
    'Koreksi absensi uji engine B3', NULL
  );
  v_inst_corr := public.submit_approval_instance('attendance_correction', v_corr.id, 'b3-corr-1');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr1_uid, 'role', 'authenticated')::text, true);
  v_inst_corr := public.process_approval_action(v_inst_corr.id, 'approved', 'Mgr Corr OK', NULL, 'b3-corr-s1');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  v_inst_corr := public.process_approval_action(v_inst_corr.id, 'approved', 'HR Corr Final OK', NULL, 'b3-corr-s2');
  ASSERT v_inst_corr.overall_status = 'approved', 'B3-12c failed: correction final approval';
  ASSERT (SELECT applied_at IS NOT NULL AND status = 'approved' FROM public.attendance_correction_requests WHERE id = v_corr.id),
    'B3-12d failed: attendance correction not applied';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp1_uid, 'role', 'authenticated')::text, true);
  v_ot := public.create_overtime_request(
    v_wd_past,
    (v_wd_past::text || ' 17:30:00+08')::timestamptz,
    (v_wd_past::text || ' 19:30:00+08')::timestamptz,
    'Lembur uji engine B3'
  );
  v_inst_ot := public.submit_approval_instance('overtime', v_ot.id, 'b3-ot-1');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr1_uid, 'role', 'authenticated')::text, true);
  v_inst_ot := public.process_approval_action(v_inst_ot.id, 'approved', 'Mgr OT OK', NULL, 'b3-ot-s1');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  v_inst_ot := public.process_approval_action(v_inst_ot.id, 'approved', 'HR OT Final OK', NULL, 'b3-ot-s2');
  ASSERT v_inst_ot.overall_status = 'approved', 'B3-12a failed: overtime final approval';
  ASSERT (SELECT status = 'approved' AND approved_minutes > 0 AND calculated_amount > 0 FROM public.overtime_requests WHERE id = v_ot.id),
    'B3-12b failed: overtime table not verified/updated';

  -- =========================================================================
  -- 7. DEF-G15B3-07: Parallel ANY workflow + Inconsistent mode validation + Department Monitoring Filter
  -- =========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co1_admin, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.admin_upsert_approval_workflow(
      'leave_bad_par', 'leave', 'Bad Parallel', NULL, 'department', v_dept1, v_today, NULL, true,
      jsonb_build_array(
        jsonb_build_object('step_order', 1, 'approval_mode', 'all', 'step_name', 'A', 'approver_type', 'solid_manager', 'sla_hours', 12),
        jsonb_build_object('step_order', 1, 'approval_mode', 'any', 'step_name', 'B', 'approver_type', 'department_head', 'sla_hours', 12)
      )
    );
    RAISE EXCEPTION 'B3-07a failed: inconsistent parallel approval_mode accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- Valid Parallel ANY workflow on Dept1
  v_wf := public.admin_upsert_approval_workflow(
    'leave_par_any_b3', 'leave', 'Parallel ANY B3', 'Salah satu setuju langsung selesai', 'department', v_dept1, v_today, NULL, true,
    jsonb_build_array(
      jsonb_build_object('step_order', 1, 'parallel_group_key', 'any_a', 'approval_mode', 'any', 'step_name', 'Manager (ANY)', 'approver_type', 'solid_manager', 'sla_hours', 12),
      jsonb_build_object('step_order', 1, 'parallel_group_key', 'any_b', 'approval_mode', 'any', 'step_name', 'Dept Head (ANY)', 'approver_type', 'department_head', 'sla_hours', 12)
    )
  );
  ASSERT (v_wf->>'version')::integer = 1, 'B3-07b failed: parallel ANY workflow creation';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp1_uid, 'role', 'authenticated')::text, true);
  v_lv_any := public.create_leave_request('permission', v_wd4, v_wd4, 'Uji parallel ANY B3', NULL);
  v_inst_any := public.submit_approval_instance('leave', v_lv_any.id, 'b3-any-1');

  -- Single approver (Dept Head) immediately finishes Parallel ANY step!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_head_uid, 'role', 'authenticated')::text, true);
  v_inst_any := public.process_approval_action(v_inst_any.id, 'approved', 'Head ANY OK', NULL, 'b3-any-dec-1');
  ASSERT v_inst_any.overall_status = 'approved', 'B3-07c failed: parallel ANY did not complete on first approval';

  -- Monitoring v2 department filter + cross-company department tampering blocked
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_co1_admin, 'role', 'authenticated')::text, true);
  v_mon := public.get_approval_monitoring_v2('leave', 'approved', false, v_dept1);
  ASSERT jsonb_array_length(v_mon) >= 2, 'B3-09c failed: monitoring_v2 dept filter';

  BEGIN
    PERFORM public.get_approval_monitoring_v2(NULL, NULL, false, v_dept_co2);
    RAISE EXCEPTION 'B3-09d failed: cross-company dept accepted in monitoring_v2';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- =========================================================================
  -- 8. DEF-G15B3-02: Revoking delegator membership immediately disables delegate permission!
  -- =========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_permission('leave.approve', 'department', v_dept1) = true, 'B3-02e failed: delegate should hold leave.approve before delegator revocation';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  PERFORM public.admin_manage_company_membership(v_mgr1_uid, v_co1_id, 'member', false, 'Suspended');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  ASSERT public.has_permission('leave.approve', 'department', v_dept1) = false,
    'B3-02f failed: delegate STILL held leave.approve after delegator company membership was revoked!';

  -- =========================================================================
  -- 9. DEF-G15B3-05: Direct notification write blocked + mark_notification_read works
  -- =========================================================================
  BEGIN
    INSERT INTO public.notifications (company_id, recipient_profile_id, event_type, title, body)
    VALUES (v_co1_id, v_del_uid, 'request_created', 'Spoof', 'Spoof');
    RAISE EXCEPTION 'B3-05c failed: direct INSERT into notifications allowed for authenticated';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM public.mark_all_notifications_read();
  v_notifs := public.get_my_notifications(true, 10);
  ASSERT (v_notifs->>'unread_count')::integer = 0, 'B3-05d failed: mark_all_notifications_read did not clear unread count';

  -- =========================================================================
  -- 10. DEF-G15B3-06: Immutability of approval_step_decisions & rbac_audit_logs
  -- =========================================================================
  EXECUTE 'RESET ROLE';
  BEGIN
    UPDATE public.approval_step_decisions SET note = 'Tampered' WHERE instance_id = v_inst.id;
    RAISE EXCEPTION 'B3-06b failed: UPDATE on approval_step_decisions allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%append-only%' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM public.rbac_audit_logs WHERE company_id = v_co1_id;
    RAISE EXCEPTION 'B3-06c failed: DELETE on rbac_audit_logs allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%RBAC_AUDIT_IMMUTABLE%' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'G15-B.3 SQL ACCEPTANCE SUITE: ALL 10 VERIFICATION BLOCKS PASSED!';
END;
$$;

ROLLBACK;
