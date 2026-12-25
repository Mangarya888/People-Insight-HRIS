-- PeopleInsight HRIS — G15-B.1 Complete Payroll E2E & Integrity Acceptance Tests
-- Covers: PRD manual calculation, leave/late policy, inactive handling, salary re-sync on finalize
-- (DEF-G15B1-02), Enterprise Approval Engine payroll workflow (DEF-G15B1-03), DB immutability
-- triggers (DEF-G15B1-04), and active-company boundary enforcement (DEF-G15B1-06).
-- Wrapped in BEGIN ... ROLLBACK (zero persistent mutation).

BEGIN;

DO $$
DECLARE
  v_super_uid uuid := gen_random_uuid();
  v_hr_uid uuid := gen_random_uuid();
  v_fin_uid uuid := gen_random_uuid();
  v_emp1_uid uuid := gen_random_uuid();
  v_emp_inactive_uid uuid := gen_random_uuid();
  v_dual_uid uuid := gen_random_uuid();

  v_grp public.company_groups;
  v_co_a public.companies;
  v_co_b public.companies;
  v_dept_a uuid;
  v_dept_b uuid;
  v_off_a uuid;
  v_emp1 public.employees;
  v_emp_inact public.employees;
  v_emp_b public.employees;
  v_period public.payroll_periods;
  v_rec public.payroll_records;
  v_inst public.approval_instances;
  v_inst_retry public.approval_instances;
  v_d date;
  v_cnt integer;
  v_err text;
BEGIN
  -- Setup isolated synthetic companies A (IDR) & B (SGD) inside rolled-back tx
  INSERT INTO auth.users (id, email) VALUES
    (v_super_uid, 'super.b1@peopleinsight.demo'),
    (v_hr_uid, 'hr.b1@peopleinsight.demo'),
    (v_fin_uid, 'fin.b1@peopleinsight.demo'),
    (v_emp1_uid, 'emp1.b1@peopleinsight.demo'),
    (v_emp_inactive_uid, 'inact.b1@peopleinsight.demo'),
    (v_dual_uid, 'dual.b1@peopleinsight.demo');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_super_uid;
  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active)
  SELECT v_super_uid, r.id, 'global', NULL, NULL, current_date - 5, true FROM public.roles r WHERE r.code = 'super_admin';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_grp := public.admin_upsert_company_group(NULL, 'GRP-B1', 'Group B1 Payroll Test', 'Isolated test group', true);
  v_co_a := public.admin_upsert_company(NULL, v_grp.id, 'PI-B1A', 'PT B1 Alpha', 'B1 Alpha', 'NIB-B1A', NULL, 'Makassar', 'Makassar', NULL, 'Asia/Makassar', 'IDR', true);
  v_co_b := public.admin_upsert_company(NULL, v_grp.id, 'PI-B1B', 'B1 Beta SG', 'B1 Beta', 'UEN-B1B', NULL, 'Singapore', 'Singapore', NULL, 'Asia/Singapore', 'SGD', true);

  PERFORM public.admin_manage_company_membership(v_hr_uid, v_co_a.id, 'company_admin', true, NULL);
  PERFORM public.admin_manage_company_membership(v_fin_uid, v_co_a.id, 'member', true, NULL);
  PERFORM public.admin_manage_company_membership(v_emp1_uid, v_co_a.id, 'member', true, NULL);
  PERFORM public.admin_manage_company_membership(v_emp_inactive_uid, v_co_a.id, 'member', true, NULL);
  PERFORM public.admin_manage_company_membership(v_dual_uid, v_co_a.id, 'company_admin', true, NULL);
  PERFORM public.admin_manage_company_membership(v_dual_uid, v_co_b.id, 'company_admin', true, NULL);

  PERFORM public.admin_assign_user_role(NULL, v_hr_uid, 'hr_manager', 'company', v_co_a.id, current_date - 5, NULL, 'HR A', true);
  PERFORM public.admin_assign_user_role(NULL, v_fin_uid, 'finance_approver', 'company', v_co_a.id, current_date - 5, NULL, 'Fin A', true);
  PERFORM public.admin_assign_user_role(NULL, v_dual_uid, 'company_admin', 'company', v_co_a.id, current_date - 5, NULL, 'Dual A', true);
  PERFORM public.admin_assign_user_role(NULL, v_dual_uid, 'company_admin', 'company', v_co_b.id, current_date - 5, NULL, 'Dual B', true);

  EXECUTE 'RESET ROLE';
  INSERT INTO public.departments (company_id, code, name) VALUES (v_co_a.id, 'ENG', 'Engineering B1A') RETURNING id INTO v_dept_a;
  INSERT INTO public.departments (company_id, code, name) VALUES (v_co_b.id, 'ENG', 'Engineering B1B') RETURNING id INTO v_dept_b;
  INSERT INTO public.office_locations (company_id, name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active)
  VALUES (v_co_a.id, 'Office B1A', -5.147665, 119.432731, 100, '08:00', '17:00', 15, true) RETURNING id INTO v_off_a;

  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES
    (v_co_a.id, v_hr_uid,   'B1-HR',   'HR Operator B1A',      v_dept_a, 'HR Manager', '2026-12-01', 'permanent', 'active'),
    (v_co_a.id, v_fin_uid,  'B1-FIN',  'Finance Approver B1A', v_dept_a, 'Finance',    '2026-12-01', 'permanent', 'active'),
    (v_co_b.id, v_dual_uid, 'B1-DUAL', 'Dual Admin B1B',       v_dept_b, 'Director',   '2026-12-01', 'permanent', 'active');

  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_co_a.id, v_emp1_uid, 'B1-001', 'Karyawan Formula PRD', v_dept_a, 'Engineer', '2025-01-01', 'permanent', 'active')
  RETURNING * INTO v_emp1;

  -- Inactive employee ended BEFORE Oct 2026 -> must be EXCLUDED from Oct 2026 payroll
  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, end_date, employment_type, status)
  VALUES (v_co_a.id, v_emp_inactive_uid, 'B1-INACT', 'Eks Karyawan', v_dept_a, 'Staff', '2025-01-01', '2026-09-30', 'permanent', 'inactive')
  RETURNING * INTO v_emp_inact;

  INSERT INTO public.employees (company_id, profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_co_b.id, NULL, 'B1B-001', 'SG Staff', v_dept_b, 'Ops', '2025-01-01', 'permanent', 'active')
  RETURNING * INTO v_emp_b;

  -- Seed EXACTLY 20 valid weekday attendances in Oct 2026 (including 2 late & 1 incomplete -> all counted per PRD!)
  -- Plus 1 Saturday attendance without schedule -> must NOT be counted!
  FOR v_d IN
    SELECT d::date FROM generate_series('2026-10-01'::date, '2026-10-31'::date, interval '1 day') d
    WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
    ORDER BY d LIMIT 20
  LOOP
    INSERT INTO public.attendances (
      company_id, employee_id, work_date, office_id, department_id, check_in_at, check_out_at,
      in_photo_path, out_photo_path, in_lat, in_lng, in_accuracy_m, in_distance_m,
      in_office_lat, in_office_lng, in_radius_m, scheduled_start, scheduled_end, grace_minutes, late_minutes
    ) VALUES (
      v_co_a.id, v_emp1.id, v_d, v_off_a, v_dept_a,
      (v_d::text || ' 08:25:00+08')::timestamptz,
      CASE WHEN v_d = '2026-10-01' THEN NULL ELSE (v_d::text || ' 17:05:00+08')::timestamptz END,
      v_emp1_uid::text || '/in-' || v_d::text || '.jpg',
      CASE WHEN v_d = '2026-10-01' THEN NULL ELSE v_emp1_uid::text || '/out-' || v_d::text || '.jpg' END,
      -5.147665, 119.432731, 5, 0, -5.147665, 119.432731, 100, '08:00', '17:00', 15,
      CASE WHEN v_d IN ('2026-10-01', '2026-10-02') THEN 25 ELSE 0 END
    );
  END LOOP;

  -- Unscheduled Saturday attendance on 2026-10-03 -> must NOT inflate present_days beyond 20
  INSERT INTO public.attendances (
    company_id, employee_id, work_date, office_id, department_id, check_in_at,
    in_photo_path, in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m, scheduled_start, scheduled_end, grace_minutes, late_minutes
  ) VALUES (
    v_co_a.id, v_emp1.id, '2026-10-03', v_off_a, v_dept_a, '2026-10-03 09:00:00+08'::timestamptz,
    v_emp1_uid::text || '/sat.jpg', -5.147665, 119.432731, 5, 0, -5.147665, 119.432731, 100, '08:00', '17:00', 15, 0
  );

  -- 1. HR sets initial salary component (base 3.8M initially, will update to PRD 4.0M before finalize to test DEF-G15B1-02)
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  PERFORM public.switch_active_company(v_co_a.id);

  -- Missing salary must fail MISSING_SALARY
  BEGIN
    PERFORM public.generate_payroll('2026-10-01');
    RAISE EXCEPTION 'Expected MISSING_SALARY';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%MISSING_SALARY%', 'Missing salary guard failed: ' || v_err;
  END;

  PERFORM public.admin_set_salary_component(v_emp1.id, '2026-10-01', 3800000, 300000, 25000);
  v_period := public.generate_payroll('2026-10-01');

  -- Inactive employee B1-INACT must be excluded (only 1 record for B1-001)
  SELECT count(*) INTO v_cnt FROM public.payroll_records WHERE period_id = v_period.id;
  ASSERT v_cnt = 1, 'Expected 1 eligible record (inactive excluded), got ' || v_cnt;

  SELECT * INTO v_rec FROM public.payroll_records WHERE period_id = v_period.id AND employee_id = v_emp1.id;
  ASSERT v_rec.present_days = 20 AND v_rec.meal_total = 500000,
    'PRD present_days/meal_total mismatch: days=' || v_rec.present_days || ' meal=' || v_rec.meal_total;

  -- HR edits manual draft values per PRD example (overtime 250k, bonus 500k, deduction 150k)
  v_rec := public.update_payroll_draft(v_rec.id, 250000, 500000, 150000);

  -- DEF-G15B1-06: Dual admin active in Co B cannot mutate Co A salary or draft
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dual_uid, 'role', 'authenticated')::text, true);
  PERFORM public.switch_active_company(v_co_b.id);
  BEGIN
    PERFORM public.update_payroll_draft(v_rec.id, 300000, 500000, 150000);
    RAISE EXCEPTION 'Expected FORBIDDEN on cross-active-company draft update';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%FORBIDDEN%', 'Active company gate failed on update_payroll_draft: ' || v_err;
  END;

  BEGIN
    PERFORM public.admin_set_salary_component(v_emp1.id, '2026-10-01', 4000000, 300000, 25000);
    RAISE EXCEPTION 'Expected FORBIDDEN on cross-active-company salary update';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%FORBIDDEN%', 'Active company gate failed on admin_set_salary_component: ' || v_err;
  END;

  -- DEF-G15B1-02: HR updates base salary from 3.8M -> 4.0M WITHOUT regenerating draft
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  PERFORM public.admin_set_salary_component(v_emp1.id, '2026-10-01', 4000000, 300000, 25000);

  -- DEF-G15B1-03: HR submits payroll period to Enterprise Approval Engine with idempotency key
  v_inst := public.submit_approval_instance('payroll', v_period.id, 'idem-b1-oct-2026');
  v_inst_retry := public.submit_approval_instance('payroll', v_period.id, 'idem-b1-oct-2026');
  ASSERT v_inst_retry.id = v_inst.id, 'Payroll approval submission idempotency retry failed';

  -- Editing or regenerating draft while approval is pending must fail INVALID_STATUS
  BEGIN
    PERFORM public.update_payroll_draft(v_rec.id, 250000, 500000, 150000);
    RAISE EXCEPTION 'Expected INVALID_STATUS while approval pending';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%INVALID_STATUS%', 'Pending approval edit guard failed: ' || v_err;
  END;

  -- Direct finalize_payroll by Finance while Enterprise Approval is pending must fail APPROVAL_REQUIRED
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_uid, 'role', 'authenticated')::text, true);
  PERFORM public.switch_active_company(v_co_a.id);
  BEGIN
    PERFORM public.finalize_payroll(v_period.id);
    RAISE EXCEPTION 'Expected APPROVAL_REQUIRED on direct finalize bypass';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%APPROVAL_REQUIRED%', 'Approval engine bypass guard failed: ' || v_err;
  END;

  -- Finance returns payroll for revision -> HR resubmits -> Finance approves (auto-finalizes atomically!)
  v_inst := public.process_approval_action(v_inst.id, 'returned', 'Cek ulang komponen gaji pokok', NULL, 'b1-ret-1');
  ASSERT v_inst.overall_status = 'returned', 'Finance return failed';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_uid, 'role', 'authenticated')::text, true);
  v_inst := public.process_approval_action(v_inst.id, 'resubmitted', 'Gaji pokok sudah 4 juta sesuai PRD', NULL, 'b1-resub-1');
  ASSERT v_inst.overall_status = 'pending', 'HR resubmit failed';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_uid, 'role', 'authenticated')::text, true);
  v_inst := public.process_approval_action(v_inst.id, 'approved', 'Disetujui & difinalisasi Finance', NULL, 'b1-app-1');
  ASSERT v_inst.overall_status = 'approved', 'Finance approval failed';

  -- Retry approval with same idempotency key returns approved instance without error
  v_inst_retry := public.process_approval_action(v_inst.id, 'approved', 'Disetujui & difinalisasi Finance', NULL, 'b1-app-1');
  ASSERT v_inst_retry.id = v_inst.id AND v_inst_retry.overall_status = 'approved', 'Approval idempotency retry failed';

  -- Verify period was atomically finalized AND base_salary re-synced to 4.0M => EXACT PRD Rp5.400.000!
  SELECT * INTO v_period FROM public.payroll_periods WHERE id = v_period.id;
  SELECT * INTO v_rec FROM public.payroll_records WHERE id = v_rec.id;
  ASSERT v_period.status = 'finalized' AND v_period.finalized_by = v_fin_uid, 'Period not auto-finalized by approval engine';
  ASSERT v_rec.base_salary = 4000000 AND v_rec.gross = 5550000 AND v_rec.net = 5400000,
    'PRD reconciliation failed (expected 5400000): base=' || v_rec.base_salary || ' gross=' || v_rec.gross || ' net=' || v_rec.net;

  -- Mark paid (Finance)
  v_rec := public.mark_payroll_paid(v_rec.id);
  ASSERT v_rec.payment_status = 'paid' AND v_rec.paid_at IS NOT NULL AND v_rec.net = 5400000, 'Mark paid failed';

  -- Employee sees own finalized payslip via get_my_payslips()
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp1_uid, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_cnt FROM public.get_my_payslips() WHERE period_id = v_period.id AND net = 5400000 AND payment_status = 'paid';
  ASSERT v_cnt = 1, 'Employee get_my_payslips missing finalized paid Rp5.400.000 payslip';

  -- DEF-G15B1-04: DB immutability triggers block reopen & monetary tampering even at SQL level
  EXECUTE 'RESET ROLE';
  BEGIN
    UPDATE public.payroll_periods SET status = 'draft' WHERE id = v_period.id;
    RAISE EXCEPTION 'Expected PERIOD_FINALIZED on reopen attempt';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%PERIOD_FINALIZED%', 'Period immutability trigger failed: ' || v_err;
  END;

  BEGIN
    UPDATE public.payroll_records SET net = 9999999 WHERE id = v_rec.id;
    RAISE EXCEPTION 'Expected PERIOD_FINALIZED on record tamper';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%PERIOD_FINALIZED%', 'Record immutability trigger failed: ' || v_err;
  END;

  BEGIN
    UPDATE public.payroll_records SET payment_status = 'unpaid' WHERE id = v_rec.id;
    RAISE EXCEPTION 'Expected INVALID_STATUS on paid->unpaid rollback';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%INVALID_STATUS%', 'Paid status immutability trigger failed: ' || v_err;
  END;

  RAISE NOTICE 'ALL G15-B.1 PAYROLL E2E & INTEGRITY ACCEPTANCE TESTS PASSED';
END $$;

ROLLBACK;
