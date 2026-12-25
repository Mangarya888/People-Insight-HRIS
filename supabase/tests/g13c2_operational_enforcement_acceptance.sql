-- PeopleInsight HRIS 2.0 — G13C.2A Operational RBAC Database Enforcement Acceptance Tests
-- Run ONLY against an isolated development/test PostgreSQL database (wrapped in ROLLBACK).
-- Covers:
--   1. Legacy admin compatibility (profiles.role = 'admin', 0 explicit user_role_assignments)
--   2. Department scope isolation (parent -> child inheritance vs unrelated department rejection)
--   3. Branch scope isolation (branch-scoped HR vs unrelated branch & department-wide analytics rejection)
--   4. Business unit scope (BU covers linked parent/child departments, blocks unrelated departments/branches)
--   5. Finance PII, document, storage & medical-evidence isolation + payroll separation of duties
--   6. Manager delegation (active delegate reviews M1's subordinate leave, overtime & attendance correction)
--   7. Delegation expiration and revocation (immediate FORBIDDEN & 0 queue/RLS visibility)
--   8. Unauthorized cross-employee access (employee_self assignment cannot confer operational/cross-employee access)
--   9. Self-service ownership preservation & self-approval / self-mutation prevention
--  10. Existing approval workflow compatibility (legacy assigned_manager_id without RBAC rows + Stage-1 vs Stage-2 guard)

BEGIN;

-- Isolate rolled-back test transaction from pre-existing PI-HQ finalized payroll
UPDATE public.overtime_requests SET payroll_period_id = NULL, is_locked_in_payroll = false
WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND payroll_period_id IS NOT NULL;
DELETE FROM public.payroll_records WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;
DELETE FROM public.payroll_periods WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;

DO $$
DECLARE
  v_legacy_admin_uid uuid := gen_random_uuid();
  v_hr_dept_a_uid uuid := gen_random_uuid();
  v_hr_branch1_uid uuid := gen_random_uuid();
  v_hr_bu_uid uuid := gen_random_uuid();
  v_hr_global_uid uuid := gen_random_uuid();
  v_fin_uid uuid := gen_random_uuid();
  v_mgr1_uid uuid := gen_random_uuid();
  v_mgr2_uid uuid := gen_random_uuid();
  v_del_uid uuid := gen_random_uuid();
  v_emp_a_uid uuid := gen_random_uuid();
  v_emp_sub_uid uuid := gen_random_uuid();
  v_emp_b_uid uuid := gen_random_uuid();

  v_today date := public.today_wita();
  v_workday1 date;
  v_workday2 date;
  v_past_workday date;
  v_closed_month_start date := (date_trunc('month', public.today_wita())::date - interval '1 month')::date;

  v_bu1 public.business_units;
  v_branch1 public.branches;
  v_branch2 public.branches;
  v_dept_a uuid;
  v_dept_sub_a uuid;
  v_dept_b uuid;

  v_emp_hr_dept_a public.employees;
  v_emp_hr_branch1 public.employees;
  v_emp_hr_bu public.employees;
  v_emp_hr_global public.employees;
  v_emp_fin public.employees;
  v_emp_mgr1 public.employees;
  v_emp_mgr2 public.employees;
  v_emp_del public.employees;
  v_emp_a public.employees;
  v_emp_sub public.employees;
  v_emp_b public.employees;

  v_leave_a1 public.leave_requests;
  v_leave_a2 public.leave_requests;
  v_leave_b1 public.leave_requests;
  v_ot_a1 public.overtime_requests;
  v_corr_a1 public.attendance_correction_requests;
  v_doc_a1 public.employee_documents;
  v_del_active public.permission_delegations;
  v_del_short public.permission_delegations;
  v_period public.payroll_periods;
  v_rec_a public.payroll_records;

  v_json jsonb;
  v_cnt integer;
  v_err text;
BEGIN
  -- Compute deterministic future & past weekdays (Mon-Fri) relative to today_wita()
  SELECT d::date INTO v_workday1
  FROM generate_series(v_today + 1, v_today + 10, interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
  ORDER BY d ASC
  LIMIT 1;

  SELECT d::date INTO v_workday2
  FROM generate_series(v_workday1 + 1, v_workday1 + 10, interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
  ORDER BY d ASC
  LIMIT 1;

  SELECT d::date INTO v_past_workday
  FROM generate_series(v_today - 5, v_today - 1, interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
  ORDER BY d DESC
  LIMIT 1;

  -- Provision synthetic Auth users
  INSERT INTO auth.users (id, email)
  VALUES
    (v_legacy_admin_uid, 'legacy.admin.g13c2@peopleinsight.demo'),
    (v_hr_dept_a_uid,    'hr.depta.g13c2@peopleinsight.demo'),
    (v_hr_branch1_uid,   'hr.branch1.g13c2@peopleinsight.demo'),
    (v_hr_bu_uid,        'hr.bu1.g13c2@peopleinsight.demo'),
    (v_hr_global_uid,    'hr.global.g13c2@peopleinsight.demo'),
    (v_fin_uid,          'finance.g13c2@peopleinsight.demo'),
    (v_mgr1_uid,         'mgr1.g13c2@peopleinsight.demo'),
    (v_mgr2_uid,         'mgr2.g13c2@peopleinsight.demo'),
    (v_del_uid,          'delegate.g13c2@peopleinsight.demo'),
    (v_emp_a_uid,        'empa.g13c2@peopleinsight.demo'),
    (v_emp_sub_uid,      'empsub.g13c2@peopleinsight.demo'),
    (v_emp_b_uid,        'empb.g13c2@peopleinsight.demo');

  -- Keep ONLY v_legacy_admin_uid as profiles.role = 'admin'; all operational scoped roles stay 'employee'
  UPDATE public.profiles SET role = 'admin' WHERE id = v_legacy_admin_uid;

  -- ==========================================================================
  -- SCENARIO 1: LEGACY ADMIN COMPATIBILITY (0 user_role_assignments)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_legacy_admin_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  PERFORM public.admin_set_office(
    'Kantor Pusat Demo G13C2', -8.650000, 115.216667, 200, '08:00'::time, '17:00'::time, 15
  );
  PERFORM public.admin_upsert_workforce_policy(
    NULL, 'wp_g13c2', 'Kebijakan Kerja G13C2', 15, 60, false, true, 60, 240, 1080, true, 14, true
  );
  PERFORM public.admin_upsert_overtime_policy(
    NULL, 'ot_g13c2', 'Kebijakan Lembur G13C2', 15, 'floor', 30, 173, 1.5, 2.0, 2.0, 3.0, 240, 1080, true
  );

  v_bu1 := public.admin_upsert_business_unit(NULL, 'BU-OPS14', 'Unit Bisnis Operasional', 'Pengujian G13C.2A', NULL, true);
  v_branch1 := public.admin_upsert_branch(NULL, 'BR-DPS14', 'Cabang Denpasar', NULL, 'Denpasar', NULL, 'Asia/Makassar', true, true);
  v_branch2 := public.admin_upsert_branch(NULL, 'BR-SBY14', 'Cabang Surabaya', NULL, 'Surabaya', NULL, 'Asia/Makassar', false, true);

  SELECT id INTO v_dept_a FROM public.admin_upsert_department_hierarchy(
    NULL, 'DEPTA14', 'Departemen A', NULL, v_bu1.id, v_branch1.id, NULL, true
  );
  SELECT id INTO v_dept_sub_a FROM public.admin_upsert_department_hierarchy(
    NULL, 'SUBA14', 'Sub-Departemen A1', v_dept_a, v_bu1.id, v_branch1.id, NULL, true
  );
  SELECT id INTO v_dept_b FROM public.admin_upsert_department_hierarchy(
    NULL, 'DEPTB14', 'Departemen B', NULL, NULL, v_branch2.id, NULL, true
  );

  v_emp_hr_dept_a  := public.admin_upsert_employee(NULL, v_hr_dept_a_uid,  'E14-01', 'HR Scoped Dept A',   v_dept_a,     'HR Officer',       v_closed_month_start - 60, NULL, 'permanent', NULL);
  v_emp_hr_branch1 := public.admin_upsert_employee(NULL, v_hr_branch1_uid, 'E14-02', 'HR Scoped Branch 1', v_dept_a,     'Branch HR',        v_closed_month_start - 60, NULL, 'permanent', NULL);
  v_emp_hr_bu      := public.admin_upsert_employee(NULL, v_hr_bu_uid,      'E14-03', 'HR Scoped BU 1',     v_dept_a,     'BU HR Partner',    v_closed_month_start - 60, NULL, 'permanent', NULL);
  v_emp_hr_global  := public.admin_upsert_employee(NULL, v_hr_global_uid,  'E14-04', 'HR Global',          v_dept_a,     'HR Manager',       v_closed_month_start - 60, NULL, 'permanent', NULL);
  v_emp_fin        := public.admin_upsert_employee(NULL, v_fin_uid,        'E14-05', 'Finance Approver',   v_dept_b,     'Finance Lead',     v_closed_month_start - 60, NULL, 'permanent', NULL);
  v_emp_mgr1       := public.admin_upsert_employee(NULL, v_mgr1_uid,       'E14-06', 'Manajer Dept A',     v_dept_a,     'Dept Manager A',   v_closed_month_start - 60, NULL, 'permanent', NULL);
  v_emp_mgr2       := public.admin_upsert_employee(NULL, v_mgr2_uid,       'E14-07', 'Manajer Dept B',     v_dept_b,     'Dept Manager B',   v_closed_month_start - 60, NULL, 'permanent', NULL);
  v_emp_del        := public.admin_upsert_employee(NULL, v_del_uid,        'E14-08', 'Staf Delegasi A',    v_dept_a,     'Senior Staff A',   v_closed_month_start - 60, NULL, 'permanent', v_emp_mgr1.id);
  v_emp_a          := public.admin_upsert_employee(NULL, v_emp_a_uid,      'E14-09', 'Karyawan A',         v_dept_a,     'Staff A',          v_closed_month_start - 60, NULL, 'permanent', v_emp_mgr1.id);
  v_emp_sub        := public.admin_upsert_employee(NULL, v_emp_sub_uid,    'E14-10', 'Karyawan Sub A',     v_dept_sub_a, 'Staff Sub A',      v_closed_month_start - 60, NULL, 'permanent', v_emp_mgr1.id);
  v_emp_b          := public.admin_upsert_employee(NULL, v_emp_b_uid,      'E14-11', 'Karyawan B',         v_dept_b,     'Staff B',          v_closed_month_start - 60, NULL, 'permanent', v_emp_mgr2.id);

  -- Assign primary employee assignments with explicit branches (Emp A in Branch 1; Emp B in Branch 2)
  PERFORM public.admin_assign_employee(
    v_emp_a.id, 'primary', v_dept_a, NULL, NULL, v_branch1.id, v_bu1.id, v_closed_month_start - 30, NULL, 100, 'Primary A Branch 1', true
  );
  PERFORM public.admin_assign_employee(
    v_emp_b.id, 'primary', v_dept_b, NULL, NULL, v_branch2.id, NULL, v_closed_month_start - 30, NULL, 100, 'Primary B Branch 2', true
  );

  -- Provision salary components for all active/open employees in PI-HQ (as setup)
  EXECUTE 'RESET ROLE';
  INSERT INTO public.salary_components (company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate)
  SELECT e.company_id, e.id, v_closed_month_start, 6000000, 1000000, 50000
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = '00000000-0000-4000-8000-000000000010'::uuid
    AND COALESCE(p.role, 'employee') = 'employee'
    AND (e.status = 'active' OR e.end_date IS NULL)
  ON CONFLICT (employee_id, effective_from) DO NOTHING;
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_legacy_admin_uid, 'role', 'authenticated')::text, true);

  -- Legacy admin verifies analytics & report access with 0 explicit RBAC assignments
  v_json := public.get_hr_analytics(v_closed_month_start, v_today, NULL);
  ASSERT v_json ? 'kpis', 'Scenario 1 failed: legacy admin could not execute get_hr_analytics';

  -- Provision scoped RBAC roles within PI-HQ company scope (without granting profiles.role = 'admin')
  PERFORM public.admin_assign_user_role(NULL, v_hr_dept_a_uid,  'hr_manager',         'department',    v_dept_a,     v_today - 10, NULL, 'HR Dept A', true);
  PERFORM public.admin_assign_user_role(NULL, v_hr_branch1_uid, 'hr_manager',         'branch',        v_branch1.id, v_today - 10, NULL, 'HR Branch 1', true);
  PERFORM public.admin_assign_user_role(NULL, v_hr_bu_uid,      'hr_manager',         'business_unit', v_bu1.id,     v_today - 10, NULL, 'HR BU 1', true);
  PERFORM public.admin_assign_user_role(NULL, v_hr_global_uid,  'hr_manager',         'company',       '00000000-0000-4000-8000-000000000010'::uuid, v_today - 10, NULL, 'HR Company PI-HQ', true);
  PERFORM public.admin_assign_user_role(NULL, v_fin_uid,        'finance_approver',   'company',       '00000000-0000-4000-8000-000000000010'::uuid, v_today - 10, NULL, 'Finance Company PI-HQ', true);
  PERFORM public.admin_assign_user_role(NULL, v_mgr1_uid,       'department_manager', 'department',    v_dept_a,     v_today - 10, NULL, 'Manager Dept A', true);
  -- Deliberately leave v_mgr2_uid WITHOUT user_role_assignments to prove Scenario 10 legacy assigned_manager_id compatibility!
  -- Deliberately assign employee_self on BU 1 to v_emp_b_uid to prove Scenario 8 zero privilege escalation!
  PERFORM public.admin_assign_user_role(NULL, v_emp_b_uid,      'employee_self',      'business_unit', v_bu1.id,     v_today - 10, NULL, 'Employee Self BU1', true);

  -- Seed synthetic private storage objects + employee document + past attendance for Emp A (using superuser temporarily inside DO block)
  EXECUTE 'RESET ROLE';
  INSERT INTO storage.objects (id, bucket_id, name, owner)
  VALUES
    (gen_random_uuid(), 'employee-documents',  v_emp_a_uid::text || '/ktp_sample_v1.pdf', v_emp_a_uid),
    (gen_random_uuid(), 'attendance-photos',   v_emp_a_uid::text || '/checkin_a.jpg',     v_emp_a_uid),
    (gen_random_uuid(), 'leave-evidence',      v_emp_a_uid::text || '/surat_izin_a.pdf',  v_emp_a_uid),
    (gen_random_uuid(), 'correction-evidence', v_emp_a_uid::text || '/bukti_koreksi.pdf', v_emp_a_uid);

  INSERT INTO public.attendances (
    employee_id, work_date, office_id, department_id, check_in_at, check_out_at,
    in_photo_path, out_photo_path, in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m, scheduled_start, scheduled_end, grace_minutes, late_minutes,
    scheduled_start_at, scheduled_end_at, worked_minutes
  )
  SELECT
    v_emp_a.id,
    v_past_workday,
    o.id,
    v_dept_a,
    (v_past_workday::text || ' 08:00:00+08')::timestamptz,
    (v_past_workday::text || ' 19:30:00+08')::timestamptz,
    v_emp_a_uid::text || '/checkin_a.jpg',
    v_emp_a_uid::text || '/checkout_a.jpg',
    o.latitude, o.longitude, 10, 5, o.latitude, o.longitude, o.radius_m,
    '08:00'::time, '17:00'::time, 15, 0,
    (v_past_workday::text || ' 08:00:00+08')::timestamptz,
    (v_past_workday::text || ' 17:00:00+08')::timestamptz,
    630
  FROM public.office_locations o WHERE o.company_id = '00000000-0000-4000-8000-000000000010'::uuid AND o.is_active = true LIMIT 1;
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- ==========================================================================
  -- SCENARIO 9: SELF-SERVICE OWNERSHIP PRESERVATION & SELF-MUTATION BLOCK
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_a_uid, 'role', 'authenticated')::text, true);

  PERFORM public.update_my_profile('Karyawan A Updated', '081234567890', 'Jl. Demo Sintetis No. 1', '1998-05-10'::date, 'Kontak Darurat Sintetis', '5171000000000009');
  v_doc_a1 := public.register_document('ktp_sample', v_emp_a_uid::text || '/ktp_sample_v1.pdf', 'application/pdf', 24500);
  ASSERT v_doc_a1.status = 'pending', 'Scenario 9a failed: employee could not register own document';

  v_leave_a1 := public.create_leave_request('permission', v_workday1, v_workday1, 'Urusan keluarga sintetis 1', v_emp_a_uid::text || '/surat_izin_a.pdf');
  ASSERT v_leave_a1.approval_stage = 'manager' AND v_leave_a1.assigned_manager_id = v_emp_mgr1.id,
    'Scenario 9b failed: leave request did not route to assigned manager';

  v_ot_a1 := public.create_overtime_request(
    v_past_workday,
    (v_past_workday::text || ' 17:30:00+08')::timestamptz,
    (v_past_workday::text || ' 19:30:00+08')::timestamptz,
    'Penyelesaian laporan bulanan sintetis'
  );
  ASSERT v_ot_a1.approval_stage = 'manager', 'Scenario 9c failed: overtime request did not route to manager';

  v_corr_a1 := public.create_attendance_correction_request(
    v_past_workday,
    'incorrect_checkout',
    NULL,
    (v_past_workday::text || ' 19:15:00+08')::timestamptz,
    'Penyesuaian jam pulang aktual sintetis',
    v_emp_a_uid::text || '/bukti_koreksi.pdf'
  );
  ASSERT v_corr_a1.approval_stage = 'manager', 'Scenario 9d failed: correction request did not route to manager';

  -- Self-service summary works for own record
  v_json := public.get_my_workforce_summary(v_past_workday, v_today);
  ASSERT v_json IS NOT NULL, 'Scenario 9e failed: get_my_workforce_summary failed for active employee';

  -- ==========================================================================
  -- SCENARIO 8: UNAUTHORIZED CROSS-EMPLOYEE ACCESS (employee_self ROLE CHECK)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_b_uid, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_cnt FROM public.employees WHERE id = v_emp_a.id;
  ASSERT v_cnt = 0, 'Scenario 8a failed: employee_self read another employee PII';

  SELECT count(*) INTO v_cnt FROM public.attendances WHERE employee_id = v_emp_a.id;
  ASSERT v_cnt = 0, 'Scenario 8b failed: employee_self read another employee attendance';

  SELECT count(*) INTO v_cnt FROM public.leave_requests WHERE employee_id = v_emp_a.id;
  ASSERT v_cnt = 0, 'Scenario 8c failed: employee_self read another employee leave request';

  SELECT count(*) INTO v_cnt FROM storage.objects WHERE name LIKE (v_emp_a_uid::text || '/%');
  ASSERT v_cnt = 0, 'Scenario 8d failed: employee_self read another employee private storage objects';

  BEGIN
    PERFORM public.get_hr_analytics(v_closed_month_start, v_today, v_dept_a);
    RAISE EXCEPTION 'Scenario 8e failed: employee_self allowed into get_hr_analytics';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Emp B submits leave routed to v_emp_mgr2 (who has NO explicit RBAC rows)
  v_leave_b1 := public.create_leave_request('permission', v_workday1, v_workday1, 'Izin karyawan B ke manajer legacy', NULL);
  ASSERT v_leave_b1.assigned_manager_id = v_emp_mgr2.id, 'Scenario 10 setup failed: v_leave_b1 manager mismatch';

  -- ==========================================================================
  -- SCENARIO 2: DEPARTMENT SCOPE ISOLATION (DEPT A -> SUB-DEPT A vs DEPT B)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_dept_a_uid, 'role', 'authenticated')::text, true);

  -- Can read & update Emp A (Dept A) and Emp Sub (child Sub-Dept A1), CANNOT read or update Emp B (Dept B)
  SELECT count(*) INTO v_cnt FROM public.employees WHERE id IN (v_emp_a.id, v_emp_sub.id);
  ASSERT v_cnt = 2, 'Scenario 2a failed: HR Dept A could not read Dept A + child Sub-Dept A employees';

  SELECT count(*) INTO v_cnt FROM public.employees WHERE id = v_emp_b.id;
  ASSERT v_cnt = 0, 'Scenario 2b failed: HR Dept A leaked Dept B employee PII';

  PERFORM public.admin_upsert_employee(
    v_emp_sub.id, NULL, 'E14-10', 'Karyawan Sub A Terverifikasi', v_dept_sub_a, 'Senior Staff Sub A',
    v_closed_month_start - 60, NULL, 'permanent', v_emp_mgr1.id
  );

  -- HR Dept A cannot mutate her OWN employee record (anti self-elevation/self-edit via admin RPC)
  BEGIN
    PERFORM public.admin_upsert_employee(
      v_emp_hr_dept_a.id, NULL, 'E14-01', 'HR Self Edit', v_dept_a, 'Director',
      v_closed_month_start - 60, NULL, 'permanent', NULL
    );
    RAISE EXCEPTION 'Scenario 2c failed: HR Dept A mutated own employment record';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- HR Dept A cannot mutate Emp B (Dept B) or query Dept B / Global analytics
  BEGIN
    PERFORM public.admin_upsert_employee(
      v_emp_b.id, NULL, 'E14-11', 'Karyawan B Tamper', v_dept_b, 'Staff B',
      v_closed_month_start - 60, NULL, 'permanent', v_emp_mgr2.id
    );
    RAISE EXCEPTION 'Scenario 2d failed: HR Dept A mutated Dept B employee';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  v_json := public.get_hr_analytics(v_closed_month_start, v_today, v_dept_sub_a);
  ASSERT v_json ? 'kpis', 'Scenario 2e failed: HR Dept A blocked from child Sub-Dept A analytics';

  BEGIN
    PERFORM public.get_hr_analytics(v_closed_month_start, v_today, NULL);
    RAISE EXCEPTION 'Scenario 2f failed: HR Dept A allowed global analytics without p_department_id';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.get_hr_analytics(v_closed_month_start, v_today, v_dept_b);
    RAISE EXCEPTION 'Scenario 2g failed: HR Dept A allowed Dept B analytics';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- ==========================================================================
  -- SCENARIO 3: BRANCH SCOPE ISOLATION (BRANCH 1 vs BRANCH 2 & DEPT ISOLATION)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_branch1_uid, 'role', 'authenticated')::text, true);

  -- Emp A has home_branch_id = Branch 1 (visible); Emp B has home_branch_id = Branch 2 (invisible)
  SELECT count(*) INTO v_cnt FROM public.employees WHERE id = v_emp_a.id;
  ASSERT v_cnt = 1, 'Scenario 3a failed: HR Branch 1 could not see Branch 1 employee';

  SELECT count(*) INTO v_cnt FROM public.employees WHERE id = v_emp_b.id;
  ASSERT v_cnt = 0, 'Scenario 3b failed: HR Branch 1 saw Branch 2 employee';

  -- Branch-scoped HR can review Emp A's pending document
  v_doc_a1 := public.review_document(v_doc_a1.id, 'verified', 'Dokumen sintetis sesuai cabang');
  ASSERT v_doc_a1.status = 'verified', 'Scenario 3c failed: HR Branch 1 could not verify Branch 1 document';

  -- Branch permission does NOT automatically grant department-wide analytics
  BEGIN
    PERFORM public.get_workforce_analytics(v_closed_month_start, v_today, v_dept_a);
    RAISE EXCEPTION 'Scenario 3d failed: Branch 1 permission leaked department-wide analytics';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- ==========================================================================
  -- SCENARIO 4: BUSINESS UNIT SCOPE (BU 1 COVERS DEPT A & SUB-DEPT A, NOT DEPT B)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_bu_uid, 'role', 'authenticated')::text, true);

  v_json := public.get_workforce_analytics(v_closed_month_start, v_today, v_dept_a);
  ASSERT v_json ? 'summary', 'Scenario 4a failed: HR BU 1 could not query Dept A workforce analytics';

  v_json := public.get_hr_report('employees', NULL, NULL, v_dept_sub_a);
  ASSERT jsonb_typeof(v_json) = 'array', 'Scenario 4b failed: HR BU 1 could not export child Sub-Dept A report';

  BEGIN
    PERFORM public.get_hr_report('employees', NULL, NULL, v_dept_b);
    RAISE EXCEPTION 'Scenario 4c failed: HR BU 1 exported unrelated Dept B report';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- ==========================================================================
  -- SCENARIO 6 & 7: MANAGER DELEGATION, EXPIRATION & REVOCATION
  -- ==========================================================================
  -- Manager 1 delegates leave.approve, overtime.approve, attendance.approve on Dept A to v_del_uid
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr1_uid, 'role', 'authenticated')::text, true);

  -- Stage-1 Manager 1 cannot bypass directly to Stage-2 HR review_leave_request
  BEGIN
    PERFORM public.review_leave_request(v_leave_a1.id, 'approved', 'Bypass percobaan');
    RAISE EXCEPTION 'Scenario 10a failed: Stage-1 department_manager bypassed Stage-2 HR review';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  v_del_active := public.manage_permission_delegation(
    v_mgr1_uid,
    v_del_uid,
    ARRAY['leave.approve', 'overtime.approve', 'attendance.approve'],
    'department',
    v_dept_a,
    now() - interval '1 hour',
    now() + interval '2 days',
    'Delegasi persetujuan tim selama dinas luar',
    false
  );

  -- Switch to Delegate (v_del_uid)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_cnt FROM public.get_manager_leave_requests() WHERE id = v_leave_a1.id;
  ASSERT v_cnt = 1, 'Scenario 6a failed: delegate could not see M1 subordinate leave request in queue';

  SELECT count(*) INTO v_cnt FROM public.get_manager_overtime_requests() WHERE id = v_ot_a1.id;
  ASSERT v_cnt = 1, 'Scenario 6b failed: delegate could not see M1 subordinate overtime request in queue';

  SELECT count(*) INTO v_cnt FROM public.get_manager_attendance_corrections() WHERE id = v_corr_a1.id;
  ASSERT v_cnt = 1, 'Scenario 6c failed: delegate could not see M1 subordinate attendance correction in queue';

  -- Delegate can view M1 subordinate leave & correction evidence objects, CANNOT view employee-documents PII
  SELECT count(*) INTO v_cnt FROM storage.objects
  WHERE bucket_id IN ('leave-evidence', 'correction-evidence')
    AND name LIKE (v_emp_a_uid::text || '/%');
  ASSERT v_cnt = 2, 'Scenario 6d failed: delegate could not view subordinate request evidence';

  SELECT count(*) INTO v_cnt FROM storage.objects
  WHERE bucket_id = 'employee-documents'
    AND name LIKE (v_emp_a_uid::text || '/%');
  ASSERT v_cnt = 0, 'Scenario 6e failed: delegate leaked subordinate personal employee-documents';

  -- Delegate approves Stage-1 for M1's subordinate (leave, overtime, correction)
  v_leave_a1 := public.manager_review_leave_request(v_leave_a1.id, 'approved', 'Disetujui oleh delegasi M1');
  ASSERT v_leave_a1.approval_stage = 'hr', 'Scenario 6f failed: delegated leave review did not advance to hr';

  v_ot_a1 := public.manager_review_overtime_request(v_ot_a1.id, 'approved', 'Lembur disetujui delegasi M1');
  ASSERT v_ot_a1.approval_stage = 'hr', 'Scenario 6g failed: delegated overtime review did not advance to hr';

  v_corr_a1 := public.manager_review_attendance_correction(v_corr_a1.id, 'approved', 'Koreksi disetujui delegasi M1');
  ASSERT v_corr_a1.approval_stage = 'hr', 'Scenario 6h failed: delegated correction review did not advance to hr';

  -- Delegate CANNOT approve M2's subordinate request (v_leave_b1)
  BEGIN
    PERFORM public.manager_review_leave_request(v_leave_b1.id, 'approved', 'Cross-manager attempt');
    RAISE EXCEPTION 'Scenario 6i failed: delegate approved unrelated manager M2 request';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Delegate CANNOT self-approve own request even while holding active delegation from own manager M1
  DECLARE
    v_del_own_leave public.leave_requests;
  BEGIN
    v_del_own_leave := public.create_leave_request('permission', v_workday1, v_workday1, 'Izin pribadi penerima delegasi', NULL);
    BEGIN
      PERFORM public.manager_review_leave_request(v_del_own_leave.id, 'approved', 'Self approve via delegation');
      RAISE EXCEPTION 'Scenario 6j failed: delegate self-approved own leave request';
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
      IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
    END;
  END;

  -- Emp A creates a second leave request (v_leave_a2) to test revocation & expiration
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_a_uid, 'role', 'authenticated')::text, true);
  v_leave_a2 := public.create_leave_request('permission', v_workday2, v_workday2, 'Izin kedua uji cabut delegasi', NULL);

  -- Manager 1 revokes v_del_active
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr1_uid, 'role', 'authenticated')::text, true);
  PERFORM public.admin_revoke_permission_delegation(v_del_active.id, 'Dinas luar selesai lebih cepat');

  -- Delegate immediately loses queue visibility and review permission
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_cnt FROM public.get_manager_leave_requests() WHERE id = v_leave_a2.id;
  ASSERT v_cnt = 0, 'Scenario 7a failed: revoked delegate still sees subordinate leave request';

  BEGIN
    PERFORM public.manager_review_leave_request(v_leave_a2.id, 'approved', 'Setelah dicabut');
    RAISE EXCEPTION 'Scenario 7b failed: revoked delegate still approved leave request';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Test expired delegation window (create valid delegation, then simulate expired valid_until)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr1_uid, 'role', 'authenticated')::text, true);
  v_del_short := public.manage_permission_delegation(
    v_mgr1_uid, v_del_uid, ARRAY['leave.approve'], 'department', v_dept_a,
    now() - interval '2 hours', now() + interval '10 minutes', 'Delegasi singkat', false
  );
  EXECUTE 'RESET ROLE';
  UPDATE public.permission_delegations
  SET valid_until = now() - interval '1 minute'
  WHERE id = v_del_short.id;
  EXECUTE 'SET LOCAL ROLE authenticated';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_del_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.manager_review_leave_request(v_leave_a2.id, 'approved', 'Setelah kedaluwarsa');
    RAISE EXCEPTION 'Scenario 7c failed: expired delegation still approved leave request';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- ==========================================================================
  -- SCENARIO 10: EXISTING WORKFLOW COMPATIBILITY (LEGACY MANAGER + STAGE-2 HR)
  -- ==========================================================================
  -- v_mgr2_uid has ZERO user_role_assignments, only employees.manager_id / assigned_manager_id
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr2_uid, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_cnt FROM public.get_manager_leave_requests() WHERE id = v_leave_b1.id;
  ASSERT v_cnt = 1, 'Scenario 10b failed: legacy assigned manager lost queue visibility';

  v_leave_b1 := public.manager_review_leave_request(v_leave_b1.id, 'approved', 'Disetujui atasan langsung tanpa RBAC row');
  ASSERT v_leave_b1.approval_stage = 'hr', 'Scenario 10c failed: legacy manager approval failed';

  -- Scoped HR Dept A completes Stage-2 final approval for v_leave_a1 & v_ot_a1
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_dept_a_uid, 'role', 'authenticated')::text, true);
  v_leave_a1 := public.review_leave_request(v_leave_a1.id, 'approved', 'Final HR Dept A OK');
  ASSERT v_leave_a1.status = 'approved' AND v_leave_a1.approval_stage = 'completed',
    'Scenario 10d failed: scoped HR could not complete Stage-2 leave approval';

  v_ot_a1 := public.review_overtime_request(v_ot_a1.id, 'approved', 'Verifikasi lembur aktual OK');
  ASSERT v_ot_a1.status = 'approved' AND v_ot_a1.approval_stage = 'completed',
    'Scenario 10e failed: scoped HR could not complete Stage-2 overtime approval';

  -- ==========================================================================
  -- SCENARIO 5: FINANCE PII ISOLATION & PAYROLL SEPARATION OF DUTIES
  -- ==========================================================================
  -- First, Global HR (has payroll.manage, lacks payroll.approve) generates closed-month payroll draft
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hr_global_uid, 'role', 'authenticated')::text, true);
  v_period := public.generate_payroll(v_closed_month_start);
  ASSERT v_period.status = 'draft', 'Scenario 5a failed: Global HR could not generate payroll draft';

  -- Global HR CANNOT finalize payroll (lacks payroll.approve -> separation of duties!)
  BEGIN
    PERFORM public.finalize_payroll(v_period.id);
    RAISE EXCEPTION 'Scenario 5b failed: hr_manager without payroll.approve finalized payroll';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Switch to Finance Approver (profiles.role = 'employee', assigned global finance_approver)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_uid, 'role', 'authenticated')::text, true);

  -- Finance CANNOT read other employees' PII, documents, attendances, leave requests, salary_components, or private storage!
  SELECT count(*) INTO v_cnt FROM public.employees WHERE id <> v_emp_fin.id;
  ASSERT v_cnt = 0, 'Scenario 5c failed: finance_approver read other employees PII';

  SELECT count(*) INTO v_cnt FROM public.employee_documents WHERE employee_id <> v_emp_fin.id;
  ASSERT v_cnt = 0, 'Scenario 5d failed: finance_approver read employee_documents';

  SELECT count(*) INTO v_cnt FROM public.attendances WHERE employee_id <> v_emp_fin.id;
  ASSERT v_cnt = 0, 'Scenario 5e failed: finance_approver read attendances';

  SELECT count(*) INTO v_cnt FROM public.leave_requests WHERE employee_id <> v_emp_fin.id;
  ASSERT v_cnt = 0, 'Scenario 5f failed: finance_approver read leave_requests';

  SELECT count(*) INTO v_cnt FROM public.salary_components;
  ASSERT v_cnt = 0, 'Scenario 5g failed: finance_approver read master salary_components';

  SELECT count(*) INTO v_cnt FROM storage.objects
  WHERE bucket_id IN ('employee-documents', 'attendance-photos', 'leave-evidence', 'correction-evidence')
    AND name LIKE (v_emp_a_uid::text || '/%');
  ASSERT v_cnt = 0, 'Scenario 5h failed: finance_approver read private employee storage buckets';

  -- Finance CANNOT generate payroll or set salary components (lacks payroll.manage)
  BEGIN
    PERFORM public.generate_payroll(v_closed_month_start);
    RAISE EXCEPTION 'Scenario 5i failed: finance_approver allowed to generate_payroll';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Finance CANNOT export employee/attendance/leave reports
  BEGIN
    PERFORM public.get_hr_report('employees', NULL, NULL, NULL);
    RAISE EXCEPTION 'Scenario 5j failed: finance_approver exported employees PII report';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.get_hr_report('leave_summary', v_closed_month_start, v_today, NULL);
    RAISE EXCEPTION 'Scenario 5k failed: finance_approver exported leave_summary report';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Finance CAN read payroll_periods & payroll_records, finalize payroll, mark paid, and export payroll_final report!
  SELECT count(*) INTO v_cnt FROM public.payroll_records WHERE period_id = v_period.id;
  ASSERT v_cnt > 0, 'Scenario 5l failed: finance_approver could not read payroll_records';

  v_period := public.finalize_payroll(v_period.id);
  ASSERT v_period.status = 'finalized', 'Scenario 5m failed: finance_approver could not finalize payroll';

  SELECT * INTO v_rec_a FROM public.payroll_records WHERE period_id = v_period.id AND employee_id = v_emp_a.id;
  v_rec_a := public.mark_payroll_paid(v_rec_a.id);
  ASSERT v_rec_a.payment_status = 'paid', 'Scenario 5n failed: finance_approver could not mark payroll paid';

  v_json := public.get_hr_report('payroll_final', v_closed_month_start, v_today, NULL);
  ASSERT jsonb_typeof(v_json) = 'array' AND jsonb_array_length(v_json) > 0,
    'Scenario 5o failed: finance_approver could not export payroll_final report';

  -- Workforce analytics omits correction_patterns for Finance (lacks attendance.view/manage)
  v_json := public.get_workforce_analytics(v_closed_month_start, v_today, NULL);
  ASSERT jsonb_array_length(v_json->'correction_patterns') = 0,
    'Scenario 5p failed: get_workforce_analytics leaked correction_patterns to finance_approver';

  -- HR analytics omits monthly_payroll for Department Manager (lacks payroll.view)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr1_uid, 'role', 'authenticated')::text, true);
  v_json := public.get_hr_analytics(v_closed_month_start, v_today, v_dept_a);
  ASSERT jsonb_array_length(v_json->'monthly_payroll') = 0,
    'Scenario 5q failed: get_hr_analytics leaked monthly_payroll to department_manager';

  -- Active employee still reads own finalized payslip via get_my_payslips()
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp_a_uid, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_cnt FROM public.get_my_payslips() WHERE period_id = v_period.id;
  ASSERT v_cnt = 1, 'Scenario 9f failed: employee lost access to own finalized payslip';
END;
$$;

ROLLBACK;
