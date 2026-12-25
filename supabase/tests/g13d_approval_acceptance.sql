-- PeopleInsight HRIS 2.0 — G13D Configurable Enterprise Approval Engine Acceptance Tests
-- REQUIRES ISOLATED LOCAL POSTGRESQL ENVIRONMENT (DO NOT RUN AGAINST PRODUCTION).
-- Wrapped in BEGIN ... ROLLBACK.

BEGIN;

-- Isolate rolled-back test transaction from pre-existing PI-HQ finalized payroll
UPDATE public.overtime_requests SET payroll_period_id = NULL, is_locked_in_payroll = false
WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND payroll_period_id IS NOT NULL;
DELETE FROM public.payroll_records WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;
DELETE FROM public.payroll_periods WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;

DO $$
DECLARE
  v_admin_uid uuid := gen_random_uuid();
  v_hr_uid uuid := gen_random_uuid();
  v_fin_uid uuid := gen_random_uuid();
  v_mgr_uid uuid := gen_random_uuid();
  v_head_uid uuid := gen_random_uuid();
  v_del_uid uuid := gen_random_uuid();
  v_emp_uid uuid := gen_random_uuid();

  v_dept_id uuid;
  v_emp_hr public.employees;
  v_emp_fin public.employees;
  v_emp_mgr public.employees;
  v_emp_head public.employees;
  v_emp_del public.employees;
  v_emp public.employees;

  v_today date := public.today_wita();
  v_wd1 date;
  v_wd2 date;
  v_wd3 date;
  v_closed_month date := (date_trunc('month', public.today_wita())::date - interval '1 month')::date;

  v_lv_seq public.leave_requests;
  v_lv_par public.leave_requests;
  v_lv_leg public.leave_requests;
  v_inst1 public.approval_instances;
  v_inst1_retry public.approval_instances;
  v_inst_par public.approval_instances;
  v_del public.permission_delegations;
  v_period public.payroll_periods;
  v_wf_res jsonb;
  v_esc_res jsonb;
  v_hist jsonb;
  v_err text;
BEGIN
  SELECT d::date INTO v_wd1 FROM generate_series(v_today + 1, v_today + 10, interval '1 day') d WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5 ORDER BY d LIMIT 1;
  SELECT d::date INTO v_wd2 FROM generate_series(v_wd1 + 1, v_wd1 + 10, interval '1 day') d WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5 ORDER BY d LIMIT 1;
  SELECT d::date INTO v_wd3 FROM generate_series(v_wd2 + 1, v_wd2 + 10, interval '1 day') d WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5 ORDER BY d LIMIT 1;

  INSERT INTO auth.users (id, email)
  VALUES
    (v_admin_uid, 'admin.g13d@peopleinsight.demo'),
    (v_hr_uid,    'hr.g13d@peopleinsight.demo'),
    (v_fin_uid,   'fin.g13d@peopleinsight.demo'),
    (v_mgr_uid,   'mgr.g13d@peopleinsight.demo'),
    (v_head_uid,  'head.g13d@peopleinsight.demo'),
    (v_del_uid,   'del.g13d@peopleinsight.demo'),
    (v_emp_uid,   'emp.g13d@peopleinsight.demo');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;

  -- Bootstrap explicit global super_admin (post-0017 F01 legacy admin is capped to PI-HQ company scope)
  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active, note)
  SELECT v_admin_uid, r.id, 'global', NULL, NULL, v_today - 5, true, 'Bootstrap Super Admin G13D'
  FROM public.roles r WHERE r.code = 'super_admin';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  SELECT id INTO v_dept_id FROM public.admin_upsert_department_hierarchy(NULL, 'D13D', 'Dept Approval Engine', NULL, NULL, NULL, NULL, true);
  v_emp_hr   := public.admin_upsert_employee(NULL, v_hr_uid,   'D13-01', 'HR G13D',       v_dept_id, 'HR Manager',  v_closed_month - 60, NULL, 'permanent', NULL);
  v_emp_fin  := public.admin_upsert_employee(NULL, v_fin_uid,  'D13-02', 'Finance G13D',  v_dept_id, 'Finance',     v_closed_month - 60, NULL, 'permanent', NULL);
  v_emp_mgr  := public.admin_upsert_employee(NULL, v_mgr_uid,  'D13-03', 'Manager G13D',  v_dept_id, 'Manager',     v_closed_month - 60, NULL, 'permanent', NULL);
  v_emp_head := public.admin_upsert_employee(NULL, v_head_uid, 'D13-04', 'Dept Head 13D', v_dept_id, 'Head',        v_closed_month - 60, NULL, 'permanent', NULL);
  v_emp_del  := public.admin_upsert_employee(NULL, v_del_uid,  'D13-05', 'Delegate G13D', v_dept_id, 'Senior',      v_closed_month - 60, NULL, 'permanent', v_emp_mgr.id);
  v_emp      := public.admin_upsert_employee(NULL, v_emp_uid,  'D13-06', 'Staff G13D',    v_dept_id, 'Staff',       v_closed_month - 60, NULL, 'permanent', v_emp_mgr.id);

  -- Set department head
  PERFORM public.admin_upsert_department_hierarchy(v_dept_id, 'D13D', 'Dept Approval Engine', NULL, NULL, NULL, v_emp_head.id, true);

  -- Assign RBAC roles
  PERFORM public.admin_assign_user_role(NULL, v_hr_uid,  'hr_manager',         'global',     NULL,      v_today - 5, NULL, 'HR Global', true);
  PERFORM public.admin_assign_user_role(NULL, v_fin_uid, 'finance_approver',   'global',     NULL,      v_today - 5, NULL, 'Finance Global', true);
  PERFORM public.admin_assign_user_role(NULL, v_mgr_uid, 'department_manager', 'department', v_dept_id, v_today - 5, NULL, 'Manager Dept', true);

  -- ==========================================================================
  -- 1. SEQUENTIAL APPROVAL + WORKFLOW SNAPSHOT + IDEMPOTENCY + SELF-APPROVAL
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_uid, 'role', 'authenticated')::text, true);
  v_lv_seq := public.create_leave_request('permission', v_wd1, v_wd1, 'Uji sequential G13D', NULL);
  v_inst1 := public.submit_approval_instance('leave', v_lv_seq.id, 'idem-seq-1');
  ASSERT v_inst1.overall_status = 'pending' AND v_inst1.current_step_order = 1, 'Test 1a failed: sequential start';

  -- Duplicate idempotency retry returns same instance
  v_inst1_retry := public.submit_approval_instance('leave', v_lv_seq.id, 'idem-seq-1');
  ASSERT v_inst1_retry.id = v_inst1.id, 'Test 8a failed: idempotency retry mismatch';

  -- Duplicate submission with different key fails
  BEGIN
    PERFORM public.submit_approval_instance('leave', v_lv_seq.id, 'idem-seq-dup');
    RAISE EXCEPTION 'Test 8b failed: duplicate active instance accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%DUPLICATE_APPROVAL_INSTANCE%' THEN RAISE; END IF;
  END;

  -- Self-approval blocked
  BEGIN
    PERFORM public.process_approval_action(v_inst1.id, 'approved', 'Self try', NULL, NULL);
    RAISE EXCEPTION 'Test 7 failed: self-approval accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%SELF_APPROVAL_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Admin creates v2 of leave_default while v_inst1 is running -> v_inst1 MUST keep v1 snapshot!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  v_wf_res := public.admin_upsert_approval_workflow(
    'leave_default', 'leave', 'Persetujuan Izin v2', 'Parallel Dept Head + Manager', 'global', NULL, v_today, NULL, true,
    jsonb_build_array(
      jsonb_build_object('step_order', 1, 'parallel_group_key', 'grp1_a', 'approval_mode', 'all', 'step_name', 'Atasan Langsung', 'approver_type', 'solid_manager', 'sla_hours', 24),
      jsonb_build_object('step_order', 1, 'parallel_group_key', 'grp1_b', 'approval_mode', 'all', 'step_name', 'Kepala Departemen', 'approver_type', 'department_head', 'sla_hours', 24),
      jsonb_build_object('step_order', 2, 'parallel_group_key', 'seq_2', 'approval_mode', 'all', 'step_name', 'HR Final', 'approver_type', 'hr', 'sla_hours', 48)
    )
  );
  ASSERT (v_wf_res->>'version')::integer = 2, 'Test 4a failed: v2 not created';

  -- ==========================================================================
  -- 5 & 6. DELEGATION + RETURN/RESUBMIT + REVOKED DELEGATION
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);
  v_del := public.manage_permission_delegation(
    v_mgr_uid, v_del_uid, ARRAY['leave.approve'], 'department', v_dept_id,
    now() - interval '5 minutes', now() + interval '1 day', 'Delegasi G13D', false
  );

  -- Delegate returns v_inst1 for revision
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  v_inst1 := public.process_approval_action(v_inst1.id, 'returned', 'Mohon lengkapi catatan', NULL, 'dec-ret-1');
  ASSERT v_inst1.overall_status = 'returned', 'Test 3a failed: return transition';

  -- Requester resubmits
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_uid, 'role', 'authenticated')::text, true);
  v_inst1 := public.process_approval_action(v_inst1.id, 'resubmitted', 'Sudah dilengkapi', NULL, 'dec-resub-1');
  ASSERT v_inst1.overall_status = 'pending' AND v_inst1.current_step_order = 1, 'Test 3b failed: resubmit transition';

  -- Delegate approves Step 1 (sequential v1 snapshot -> advances to step 2 HR)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  v_inst1 := public.process_approval_action(v_inst1.id, 'approved', 'Setuju delegasi', NULL, 'dec-app-1');
  ASSERT v_inst1.current_step_order = 2 AND v_inst1.workflow_version = 1, 'Test 1b/4b/5 failed: delegated step 1 advance';

  -- Revoke delegation and verify delegate cannot act anymore
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);
  PERFORM public.admin_revoke_permission_delegation(v_del.id, 'Selesai dinas');

  -- HR approves Step 2 -> Terminal approved!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  v_inst1 := public.process_approval_action(v_inst1.id, 'approved', 'Final HR OK', NULL, 'dec-hr-1');
  ASSERT v_inst1.overall_status = 'approved', 'Test 1c failed: sequential final approval';

  -- Verify append-only history preserved all transitions
  v_hist := public.get_approval_instance_history(v_inst1.id);
  ASSERT jsonb_array_length(v_hist) = 5, 'Test 3c failed: expected 5 immutable history entries';

  -- ==========================================================================
  -- 2. PARALLEL APPROVAL GROUP (v2: BOTH solid_manager AND department_head)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_uid, 'role', 'authenticated')::text, true);
  v_lv_par := public.create_leave_request('permission', v_wd2, v_wd2, 'Uji parallel G13D', NULL);
  v_inst_par := public.submit_approval_instance('leave', v_lv_par.id, 'idem-par-1');
  ASSERT v_inst_par.workflow_version = 2, 'Test 2a failed: new request did not use v2';

  -- Revoked delegate is rejected on v_inst_par
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.process_approval_action(v_inst_par.id, 'approved', 'Revoked try', NULL, NULL);
    RAISE EXCEPTION 'Test 6 failed: revoked delegate approved parallel step';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Manager approves first parallel branch -> still on step 1!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);
  v_inst_par := public.process_approval_action(v_inst_par.id, 'approved', 'Manager parallel OK', NULL, 'par-m-1');
  ASSERT v_inst_par.current_step_order = 1 AND v_inst_par.overall_status = 'pending', 'Test 2b failed: parallel advanced prematurely';

  -- Department Head approves second parallel branch -> advances to step 2!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_head_uid, 'role', 'authenticated')::text, true);
  v_inst_par := public.process_approval_action(v_inst_par.id, 'approved', 'Head parallel OK', NULL, 'par-h-1');
  ASSERT v_inst_par.current_step_order = 2, 'Test 2c failed: parallel did not advance after all approvers approved';

  -- SLA Escalation test
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  v_esc_res := public.admin_escalate_overdue_approvals(v_inst_par.id, 'Uji eskalasi manual');
  ASSERT (v_esc_res->>'escalated_count')::integer = 1, 'Test SLA escalation failed';

  -- ==========================================================================
  -- 10. PAYROLL FINALIZED PROTECTION
  -- ==========================================================================
  EXECUTE 'RESET ROLE';
  INSERT INTO public.salary_components (company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate)
  SELECT e.company_id, e.id, v_closed_month, 5000000, 500000, 25000
  FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND (e.status = 'active' OR e.end_date IS NULL)
  ON CONFLICT (employee_id, effective_from) DO NOTHING;
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);

  v_period := public.generate_payroll(v_closed_month);
  v_period := public.finalize_payroll(v_period.id);

  BEGIN
    PERFORM public.submit_approval_instance('payroll', v_period.id, 'idem-pay-fin');
    RAISE EXCEPTION 'Test 10 failed: finalized payroll period accepted for approval';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%PERIOD_FINALIZED%' THEN RAISE; END IF;
  END;

  -- ==========================================================================
  -- 11. LEGACY PENDING REQUEST COMPATIBILITY (approval_instance_id IS NULL)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_uid, 'role', 'authenticated')::text, true);
  v_lv_leg := public.create_leave_request('permission', v_wd3, v_wd3, 'Legacy G6 compatibility', NULL);
  ASSERT v_lv_leg.approval_instance_id IS NULL, 'Test 11a failed: legacy leave unexpectedly linked';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);
  v_lv_leg := public.manager_review_leave_request(v_lv_leg.id, 'approved', 'Legacy mgr OK');
  ASSERT v_lv_leg.approval_stage = 'hr', 'Test 11b failed: legacy manager review broke';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  v_lv_leg := public.review_leave_request(v_lv_leg.id, 'approved', 'Legacy HR OK');
  ASSERT v_lv_leg.status = 'approved', 'Test 11c failed: legacy HR review broke';
END;
$$;

ROLLBACK;
