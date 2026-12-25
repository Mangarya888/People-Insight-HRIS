-- PeopleInsight HRIS 2.0 — G8 Task 08C Overtime & Payroll Acceptance Tests
-- Run ONLY against a development/test PostgreSQL database (wrapped in ROLLBACK).

BEGIN;

-- Isolate rolled-back test transaction from pre-existing PI-HQ finalized payroll
UPDATE public.overtime_requests SET payroll_period_id = NULL, is_locked_in_payroll = false
WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND payroll_period_id IS NOT NULL;
DELETE FROM public.payroll_records WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;
DELETE FROM public.payroll_periods WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;

DO $$
DECLARE
  v_admin_uid uuid := gen_random_uuid();
  v_mgr_uid uuid := gen_random_uuid();
  v_emp1_uid uuid := gen_random_uuid();
  v_emp2_uid uuid := gen_random_uuid();
  v_dept_id uuid;
  v_mgr_id uuid;
  v_emp1_id uuid;
  v_emp2_id uuid;
  v_sh_night public.shifts;
  v_sh_flex public.shifts;
  v_pol public.overtime_policies;
  v_ot1 public.overtime_requests;
  v_ot2 public.overtime_requests;
  v_ot_night public.overtime_requests;
  v_ot_flex public.overtime_requests;
  v_period public.payroll_periods;
  v_rec public.payroll_records;
  v_err text;
BEGIN
  INSERT INTO public.departments (code, name) VALUES ('T09', 'Operasional Lembur') RETURNING id INTO v_dept_id;

  INSERT INTO auth.users (id, email) VALUES
    (v_admin_uid, 't09-admin@example.test'),
    (v_mgr_uid, 't09-mgr@example.test'),
    (v_emp1_uid, 't09-emp1@example.test'),
    (v_emp2_uid, 't09-emp2@example.test');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_mgr_uid, 'T09-MGR', 'Manajer Lembur', v_dept_id, 'Supervisor', '2024-01-01', 'permanent', 'active')
  RETURNING id INTO v_mgr_id;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status, manager_id)
  VALUES (v_emp1_uid, 'T09-E1', 'Karyawan Lembur 1', v_dept_id, 'Engineer', '2024-01-01', 'permanent', 'active', v_mgr_id)
  RETURNING id INTO v_emp1_id;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_emp2_uid, 'T09-E2', 'Karyawan Lembur 2', v_dept_id, 'Engineer', '2024-01-01', 'permanent', 'active')
  RETURNING id INTO v_emp2_id;

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  -- Setup office location (in case seed DB has none) & salary components (base 17.300.000 -> hourly rate 100.000 with divisor 173)
  PERFORM public.admin_set_office('Kantor Uji Lembur', -8.650000, 115.216667, 200, '08:00:00', '17:00:00', 0);
  PERFORM public.admin_set_salary_component(v_emp1_id, '2025-01-01', 17300000, 0, 0);
  PERFORM public.admin_set_salary_component(v_emp2_id, '2025-01-01', 5000000, 0, 0);
  PERFORM public.admin_set_salary_component(v_mgr_id, '2025-01-01', 10000000, 0, 0);
  INSERT INTO public.salary_components (company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate)
  SELECT e.company_id, e.id, '2025-01-01'::date, 5000000, 0, 0
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.status = 'active'
    AND COALESCE(p.role, 'employee') = 'employee'
    AND NOT EXISTS (SELECT 1 FROM public.salary_components sc WHERE sc.employee_id = e.id AND sc.effective_from <= '2026-01-31'::date);

  -- 1. Overtime policy creation (15m floor rounding, 1.5x first hour, 2.0x next)
  v_pol := public.admin_upsert_overtime_policy(
    NULL, 'ot_test_pol', 'Kebijakan Lembur Uji', 15, 'floor', 30, 173, 1.50, 2.00, 2.00, 3.00, 240, 1080, true
  );
  UPDATE public.overtime_policies SET is_active = (id = v_pol.id);

  -- Seed office & attendance for 2026-01-05 (Monday): scheduled 08:00-17:00, checked in 08:00, checked out 19:20 WITA
  INSERT INTO public.attendances (
    employee_id, work_date, office_id, department_id, check_in_at, check_out_at,
    in_photo_path, out_photo_path, in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m, scheduled_start, scheduled_end, grace_minutes, late_minutes,
    scheduled_start_at, scheduled_end_at
  )
  SELECT
    v_emp1_id, '2026-01-05', o.id, v_dept_id,
    '2026-01-05 08:00:00+08'::timestamptz, '2026-01-05 19:20:00+08'::timestamptz,
    v_emp1_uid::text || '/in-0105.jpg', v_emp1_uid::text || '/out-0105.jpg',
    o.latitude, o.longitude, 5, 5, o.latitude, o.longitude, o.radius_m,
    '08:00:00', '17:00:00', 0, 0,
    '2026-01-05 08:00:00+08'::timestamptz, '2026-01-05 17:00:00+08'::timestamptz
  FROM public.office_locations o WHERE o.company_id = '00000000-0000-4000-8000-000000000010'::uuid AND o.is_active = true LIMIT 1;

  -- 2, 3, 5. Employee submits 17:00-20:00 (180m requested), Manager returns, Employee resubmits, Manager approves, HR approves
  -- Actual checkout 19:20 -> verified 140m -> floor(15) = 135m (1h@1.5x + 1.25h@2.0x = 150k + 250k = 400.000)
  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  v_ot1 := public.create_overtime_request(
    '2026-01-05', '2026-01-05 17:00:00+08'::timestamptz, '2026-01-05 20:00:00+08'::timestamptz, 'Deploy fitur produksi'
  );

  -- Overlapping request must fail
  BEGIN
    PERFORM public.create_overtime_request(
      '2026-01-05', '2026-01-05 18:00:00+08'::timestamptz, '2026-01-05 21:00:00+08'::timestamptz, 'Lembur tumpang tindih'
    );
    RAISE EXCEPTION 'Expected OVERTIME_OVERLAP';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%OVERTIME_OVERLAP%', 'Overlap test failed: ' || v_err;
  END;

  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  v_ot1 := public.manager_review_overtime_request(v_ot1.id, 'returned', 'Mohon perjelas detail tugas');
  ASSERT v_ot1.approval_stage = 'returned', 'Return stage test failed';

  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  v_ot1 := public.resubmit_overtime_request(
    v_ot1.id, '2026-01-05', '2026-01-05 17:00:00+08'::timestamptz, '2026-01-05 20:00:00+08'::timestamptz, 'Deploy fitur produksi & verifikasi log'
  );

  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  v_ot1 := public.manager_review_overtime_request(v_ot1.id, 'approved', 'Disetujui atasan');

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  v_ot1 := public.review_overtime_request(v_ot1.id, 'approved', 'Disetujui HR');
  ASSERT v_ot1.approved_minutes = 135 AND v_ot1.calculated_amount = 400000,
    'Overtime verification/rounding/calculation failed: mins=' || v_ot1.approved_minutes || ' amt=' || v_ot1.calculated_amount;

  -- DEF-G15A-04 regression: get_overtime_approval_logs must work without SQLSTATE 42702
  -- and enforce ownership/manager/HR/company isolation
  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  ASSERT (SELECT count(*) FROM public.get_overtime_approval_logs(v_ot1.id)) >= 4,
    'Employee owner could not read get_overtime_approval_logs';

  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  ASSERT (SELECT count(*) FROM public.get_overtime_approval_logs(v_ot1.id)) >= 4,
    'Assigned manager could not read get_overtime_approval_logs';

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  ASSERT (SELECT count(*) FROM public.get_overtime_approval_logs(v_ot1.id)) >= 4,
    'HR admin could not read get_overtime_approval_logs';

  PERFORM set_config('request.jwt.claim.sub', v_emp2_uid::text, true);
  BEGIN
    PERFORM * FROM public.get_overtime_approval_logs(v_ot1.id);
    RAISE EXCEPTION 'Expected FORBIDDEN for unrelated employee on get_overtime_approval_logs';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%FORBIDDEN%', 'Cross-employee overtime log isolation failed: ' || v_err;
  END;

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);

  -- 6 & 7. Overnight overtime & Flexible shift overtime + Holiday rate
  INSERT INTO public.attendances (
    employee_id, work_date, office_id, department_id, check_in_at, check_out_at,
    in_photo_path, out_photo_path, in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m, scheduled_start, scheduled_end, grace_minutes, late_minutes,
    scheduled_start_at, scheduled_end_at
  )
  SELECT
    v_emp2_id, '2026-01-10', o.id, v_dept_id,
    '2026-01-10 22:00:00+08'::timestamptz, '2026-01-11 02:00:00+08'::timestamptz,
    v_emp2_uid::text || '/in-0110.jpg', v_emp2_uid::text || '/out-0110.jpg',
    o.latitude, o.longitude, 5, 5, o.latitude, o.longitude, o.radius_m,
    '08:00:00', '17:00:00', 0, 0,
    '2026-01-10 08:00:00+08'::timestamptz, '2026-01-10 17:00:00+08'::timestamptz
  FROM public.office_locations o WHERE o.company_id = '00000000-0000-4000-8000-000000000010'::uuid AND o.is_active = true LIMIT 1;

  PERFORM set_config('request.jwt.claim.sub', v_emp2_uid::text, true);
  v_ot_night := public.create_overtime_request(
    '2026-01-10', '2026-01-10 22:00:00+08'::timestamptz, '2026-01-11 02:00:00+08'::timestamptz, 'Maintenance Sabtu malam'
  );
  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  v_ot_night := public.review_overtime_request(v_ot_night.id, 'approved', 'Sabtu holiday rate');
  ASSERT v_ot_night.is_holiday_rate = true AND v_ot_night.approved_minutes = 240, 'Weekend/overnight OT failed';

  -- 12 & 13. Payroll generation includes overtime_auto & finalize locks against duplicate inclusion
  v_period := public.generate_payroll('2026-01-01');
  SELECT * INTO v_rec FROM public.payroll_records WHERE period_id = v_period.id AND employee_id = v_emp1_id;
  ASSERT v_rec.overtime_auto = 400000 AND v_rec.overtime = 400000, 'Payroll overtime_auto mismatch';

  -- Manual adjustment adds cleanly without losing overtime_auto
  v_rec := public.update_payroll_draft(v_rec.id, 450000, 0, 0);
  ASSERT v_rec.overtime_auto = 400000 AND v_rec.overtime_manual_adjustment = 50000, 'Manual adjustment split mismatch';

  PERFORM public.finalize_payroll(v_period.id);

  -- Submitting overtime into finalized month must fail PERIOD_FINALIZED
  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  BEGIN
    PERFORM public.create_overtime_request(
      '2026-01-06', '2026-01-06 17:30:00+08'::timestamptz, '2026-01-06 19:00:00+08'::timestamptz, 'Bulan sudah final'
    );
    RAISE EXCEPTION 'Expected PERIOD_FINALIZED';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%PERIOD_FINALIZED%', 'Finalized payroll protection failed: ' || v_err;
  END;

  RAISE NOTICE 'ALL G8 TASK 08C OVERTIME ACCEPTANCE TESTS PASSED';
END $$;

ROLLBACK;
