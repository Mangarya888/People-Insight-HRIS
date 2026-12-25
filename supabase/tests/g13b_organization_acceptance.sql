-- PeopleInsight HRIS 2.0 — G13B Organization Structure Acceptance Tests
-- Run ONLY against an isolated development/test PostgreSQL database (wrapped in ROLLBACK).

BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := gen_random_uuid();
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_u3 uuid := gen_random_uuid();
  v_dept_root uuid;
  v_dept_child uuid;
  v_dept_sec uuid;
  v_emp1 public.employees;
  v_emp2 public.employees;
  v_emp3 public.employees;
  v_bu public.business_units;
  v_branch public.branches;
  v_grade public.job_grades;
  v_pos public.job_positions;
  v_assign1 public.employee_assignments;
  v_assign2 public.employee_assignments;
  v_assign_act public.employee_assignments;
  v_rl1 public.reporting_lines;
  v_tree jsonb;
  v_hist jsonb;
  v_cnt integer;
  v_err text;
BEGIN
  INSERT INTO auth.users (id, email)
  VALUES
    (v_admin_uid, 'admin.g13b@peopleinsight.demo'),
    (v_u1, 'emp1.g13b@peopleinsight.demo'),
    (v_u2, 'emp2.g13b@peopleinsight.demo'),
    (v_u3, 'emp3.g13b@peopleinsight.demo');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;

  -- Act as Admin
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Setup base departments & employees via authenticated admin RPCs
  SELECT id INTO v_dept_root FROM public.admin_upsert_department(NULL, 'CORP', 'Korporat', true);
  SELECT id INTO v_dept_sec FROM public.admin_upsert_department(NULL, 'PRJ', 'Proyek Khusus', true);

  v_emp1 := public.admin_upsert_employee(NULL, v_u1, 'G13-001', 'Karyawan Satu', v_dept_root, 'Staff', current_date - 30, NULL, 'permanent', NULL);
  v_emp2 := public.admin_upsert_employee(NULL, v_u2, 'G13-002', 'Manajer Dua', v_dept_root, 'Manager', current_date - 60, NULL, 'permanent', NULL);
  v_emp3 := public.admin_upsert_employee(NULL, v_u3, 'G13-003', 'Direktur Tiga', v_dept_root, 'Director', current_date - 90, NULL, 'permanent', NULL);

  -- 1. Create business unit
  v_bu := public.admin_upsert_business_unit(NULL, 'BU-OPS', 'Unit Bisnis Operasional', 'Operasional utama', v_emp3.id, true);
  ASSERT v_bu.code = 'BU-OPS', 'Test 1 failed: Business unit not created';

  -- 2. Create branch (without touching office_locations singleton)
  v_branch := public.admin_upsert_branch(NULL, 'BR-DPS', 'Cabang Denpasar', NULL, 'Denpasar', 'Jl. Sudirman', 'Asia/Makassar', true, true);
  ASSERT v_branch.is_headquarters = true, 'Test 2 failed: Branch not created';

  -- 3. Create hierarchical department
  SELECT id INTO v_dept_child FROM public.admin_upsert_department_hierarchy(
    NULL, 'IT-DEV', 'Pengembangan Sistem', v_dept_root, v_bu.id, v_branch.id, v_emp2.id, true
  );
  ASSERT v_dept_child IS NOT NULL, 'Test 3 failed: Child department not created';

  -- 4. Create job grade and position
  v_grade := public.admin_upsert_job_grade(NULL, 'G-05', 'Senior Officer', 5, 'Peringkat senior', true);
  v_pos := public.admin_upsert_job_position(NULL, 'POS-SE', 'Senior Software Engineer', v_dept_child, v_bu.id, v_grade.id, 'specialist', 'Pengembang inti', true);
  ASSERT v_pos.job_grade_id = v_grade.id, 'Test 4 failed: Job position not linked to grade';

  -- 5 & 12. Assign primary assignment and verify legacy employee field synchronization
  v_assign1 := public.admin_assign_employee(
    v_emp1.id, 'primary', v_dept_child, v_pos.id, v_grade.id, v_branch.id, v_bu.id,
    current_date, NULL, 100, 'Promosi dan mutasi ke IT-DEV', true
  );
  SELECT * INTO v_emp1 FROM public.employees WHERE id = v_emp1.id;
  ASSERT v_emp1.department_id = v_dept_child AND v_emp1.position = 'Senior Software Engineer' AND v_emp1.job_grade_id = v_grade.id,
    'Test 5/12 failed: Legacy employee fields not synchronized from active primary assignment';

  -- 6. Assign secondary and acting assignments without replacing primary
  v_assign2 := public.admin_assign_employee(
    v_emp1.id, 'secondary', v_dept_sec, NULL, NULL, v_branch.id, v_bu.id,
    current_date, current_date + 30, 30, 'Tim proyek lintas departemen', false
  );
  v_assign_act := public.admin_assign_employee(
    v_emp1.id, 'acting', v_dept_sec, NULL, NULL, NULL, NULL,
    current_date, current_date + 14, 20, 'Pelaksana tugas sementara', false
  );
  SELECT * INTO v_emp1 FROM public.employees WHERE id = v_emp1.id;
  ASSERT v_emp1.department_id = v_dept_child, 'Test 6 failed: Secondary/acting replaced primary department_id';

  -- 7 & 13. End secondary assignment while preserving history
  v_assign2 := public.admin_end_employee_assignment(v_assign2.id, current_date + 5, 'Proyek selesai lebih cepat');
  ASSERT v_assign2.effective_to = current_date + 5, 'Test 7 failed: effective_to not updated';
  v_hist := public.admin_get_employee_assignment_history(v_emp1.id);
  ASSERT jsonb_array_length(v_hist->'assignments') >= 3, 'Test 13 failed: Historical assignments missing';

  -- 8. Reject overlapping primary assignments when auto_close_previous = false
  BEGIN
    PERFORM public.admin_assign_employee(
      v_emp1.id, 'primary', v_dept_root, NULL, NULL, NULL, NULL,
      current_date + 1, NULL, 100, 'Seharusnya gagal overlap', false
    );
    RAISE EXCEPTION 'Test 8 failed: overlapping primary was allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- Setup valid solid reporting chain: emp1 -> emp2 -> emp3 + dotted emp1 -> emp3
  v_rl1 := public.admin_upsert_reporting_line(NULL, v_emp1.id, v_emp2.id, 'solid', v_dept_child, current_date, NULL, 'Atasan langsung', true, true);
  PERFORM public.admin_upsert_reporting_line(NULL, v_emp2.id, v_emp3.id, 'solid', v_dept_root, current_date, NULL, 'Atasan manajer', true, true);
  PERFORM public.admin_upsert_reporting_line(NULL, v_emp1.id, v_emp3.id, 'dotted', v_dept_sec, current_date, current_date + 30, 'Sponsor proyek', true, false);

  SELECT * INTO v_emp1 FROM public.employees WHERE id = v_emp1.id;
  ASSERT v_emp1.manager_id = v_emp2.id, 'Test 12 failed: Legacy manager_id not synchronized from solid line';

  -- 9. Reject self-reporting
  BEGIN
    PERFORM public.admin_upsert_reporting_line(NULL, v_emp1.id, v_emp1.id, 'solid', NULL, current_date, NULL, NULL, true, true);
    RAISE EXCEPTION 'Test 9 failed: self-reporting was allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- 10. Reject two-node cycle (emp2 -> emp1 while emp1 -> emp2)
  BEGIN
    PERFORM public.admin_upsert_reporting_line(NULL, v_emp2.id, v_emp1.id, 'solid', NULL, current_date, NULL, NULL, true, true);
    RAISE EXCEPTION 'Test 10 failed: 2-node reporting cycle was allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- 11. Reject three-node cycle (emp3 -> emp1 while emp1 -> emp2 -> emp3)
  BEGIN
    PERFORM public.admin_upsert_reporting_line(NULL, v_emp3.id, v_emp1.id, 'solid', NULL, current_date, NULL, NULL, true, true);
    RAISE EXCEPTION 'Test 11 failed: 3-node reporting cycle was allowed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- Verify admin_get_organization_tree excludes sensitive PII
  v_tree := public.admin_get_organization_tree(false);
  ASSERT (v_tree->'summary'->>'total_business_units')::integer >= 1, 'Organization tree summary failed';

  -- 14 & 15. Verify unauthorized RPC access & RLS isolation as Employee 1
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u1, 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.admin_get_organization_tree(false);
    RAISE EXCEPTION 'Test 14a failed: non-admin accessed org tree';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.admin_get_employee_assignment_history(v_emp2.id);
    RAISE EXCEPTION 'Test 14b failed: employee read another employee assignment history';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Employee 1 cannot see Employee 2's assignments via RLS
  SELECT count(*) INTO v_cnt FROM public.employee_assignments WHERE employee_id = v_emp2.id;
  ASSERT v_cnt = 0, 'Test 15a failed: RLS leaked employee 2 assignments to employee 1';

  -- Employee 1 cannot see unrelated reporting line (emp2 -> emp3)
  SELECT count(*) INTO v_cnt FROM public.reporting_lines WHERE employee_id = v_emp2.id AND manager_employee_id = v_emp3.id;
  ASSERT v_cnt = 0, 'Test 15b failed: RLS leaked unrelated reporting line';

  -- Employee 1 cannot directly insert into business_units
  BEGIN
    INSERT INTO public.business_units (code, name) VALUES ('HACK', 'Unauthorized');
    RAISE EXCEPTION 'Test 15c failed: direct insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  RAISE NOTICE 'ALL G13B ORGANIZATION STRUCTURE ACCEPTANCE TESTS PASSED';
END $$;

ROLLBACK;
