-- PeopleInsight HRIS 2.0 — G8 Task 08D Attendance Corrections Acceptance Tests
-- Run ONLY against a development/test PostgreSQL database (wrapped in ROLLBACK).

BEGIN;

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
  v_c1 public.attendance_correction_requests;
  v_c2 public.attendance_correction_requests;
  v_att public.attendances;
  v_err text;
  v_mon date := (date_trunc('week', public.today_wita())::date - 7);
  v_tue date := (date_trunc('week', public.today_wita())::date - 6);
BEGIN
  INSERT INTO public.departments (code, name) VALUES ('T10', 'Koreksi Absensi') RETURNING id INTO v_dept_id;

  INSERT INTO auth.users (id, email) VALUES
    (v_admin_uid, 't10-admin@example.test'),
    (v_mgr_uid, 't10-mgr@example.test'),
    (v_emp1_uid, 't10-emp1@example.test'),
    (v_emp2_uid, 't10-emp2@example.test');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_mgr_uid, 'T10-MGR', 'Manajer Koreksi', v_dept_id, 'Supervisor', '2024-01-01', 'permanent', 'active')
  RETURNING id INTO v_mgr_id;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status, manager_id)
  VALUES (v_emp1_uid, 'T10-E1', 'Pegawai Satu', v_dept_id, 'Staff', '2024-01-01', 'permanent', 'active', v_mgr_id)
  RETURNING id INTO v_emp1_id;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_emp2_uid, 'T10-E2', 'Pegawai Dua', v_dept_id, 'Staff', '2024-01-01', 'permanent', 'active')
  RETURNING id INTO v_emp2_id;

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  -- Seed office & update workforce policy window to allow backdated test date
  PERFORM public.admin_set_office('Kantor Uji Koreksi', -8.650000, 115.216667, 200, '08:00:00', '17:00:00', 0);
  UPDATE public.workforce_policies SET correction_window_days = 31 WHERE is_active = true;

  -- 1. Missing check-in on last week's Tuesday (guaranteed weekday within 31d window)
  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  v_c1 := public.create_attendance_correction_request(
    v_tue,
    'missing_checkin',
    (v_tue::text || ' 08:10:00+08')::timestamptz,
    NULL,
    'HP mati saat tiba di kantor',
    NULL
  );

  -- Duplicate pending correction on same date must fail
  BEGIN
    PERFORM public.create_attendance_correction_request(
      v_tue,
      'missing_checkin',
      (v_tue::text || ' 08:15:00+08')::timestamptz,
      NULL,
      'Pengajuan duplikat',
      NULL
    );
    RAISE EXCEPTION 'Expected CORRECTION_DUPLICATE';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%CORRECTION_DUPLICATE%', 'Duplicate prevention failed: ' || v_err;
  END;

  -- Manager return -> employee resubmit -> manager approve -> HR approve
  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  v_c1 := public.manager_review_attendance_correction(v_c1.id, 'returned', 'Lengkapi jam perkiraan');
  ASSERT v_c1.approval_stage = 'returned', 'Manager return failed';

  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  v_c1 := public.resubmit_attendance_correction_request(
    v_c1.id, 'missing_checkin',
    (v_tue::text || ' 08:05:00+08')::timestamptz,
    NULL, 'Revisi alasan HP mati di gerbang', NULL
  );

  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  v_c1 := public.manager_review_attendance_correction(v_c1.id, 'approved', 'Sesuai');

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  v_c1 := public.review_attendance_correction(v_c1.id, 'approved', 'Disetujui HR');
  ASSERT v_c1.status = 'approved' AND v_c1.applied_at IS NOT NULL, 'HR approval did not apply correction';

  SELECT * INTO v_att FROM public.attendances WHERE employee_id = v_emp1_id AND work_date = v_tue;
  ASSERT v_att.is_corrected = true AND v_att.last_correction_id = v_c1.id, 'Attendance row not updated';

  -- DEF-G15A-03 regression: get_attendance_correction_logs must work without SQLSTATE 42702
  -- and enforce ownership/manager/HR/company isolation
  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  ASSERT (SELECT count(*) FROM public.get_attendance_correction_logs(v_c1.id)) >= 4,
    'Employee owner could not read get_attendance_correction_logs';

  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  ASSERT (SELECT count(*) FROM public.get_attendance_correction_logs(v_c1.id)) >= 4,
    'Assigned manager could not read get_attendance_correction_logs';

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  ASSERT (SELECT count(*) FROM public.get_attendance_correction_logs(v_c1.id)) >= 4,
    'HR admin could not read get_attendance_correction_logs';

  PERFORM set_config('request.jwt.claim.sub', v_emp2_uid::text, true);
  BEGIN
    PERFORM * FROM public.get_attendance_correction_logs(v_c1.id);
    RAISE EXCEPTION 'Expected FORBIDDEN for unrelated employee on get_attendance_correction_logs';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%FORBIDDEN%', 'Cross-employee log isolation failed: ' || v_err;
  END;

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);

  -- Audit log immutability
  BEGIN
    DELETE FROM public.attendance_correction_logs WHERE correction_request_id = v_c1.id;
    RAISE EXCEPTION 'Expected CORRECTION_LOG_IMMUTABLE';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%CORRECTION_LOG_IMMUTABLE%', 'Log immutability failed: ' || v_err;
  END;

  -- 2. Overnight missing check-out test on last week's Monday
  v_sh_night := public.admin_upsert_shift(NULL, 'SH_C10', 'Shift Malam 10', '22:00', '06:00', true, false, 0, 60, false, 15, true);
  PERFORM public.admin_assign_employee_schedule(v_emp2_id, v_mon, v_sh_night.id, false, 'Uji malam', true);
  INSERT INTO public.attendances (
    employee_id, work_date, office_id, department_id, check_in_at,
    in_photo_path, in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m, scheduled_start, scheduled_end, grace_minutes, late_minutes,
    shift_id, scheduled_start_at, scheduled_end_at
  )
  SELECT
    v_emp2_id, v_mon, o.id, v_dept_id,
    (v_mon::text || ' 22:00:00+08')::timestamptz,
    v_emp2_uid::text || '/in-night.jpg', o.latitude, o.longitude, 5, 5,
    o.latitude, o.longitude, o.radius_m, '22:00:00', '06:00:00', 15, 0,
    v_sh_night.id,
    (v_mon::text || ' 22:00:00+08')::timestamptz,
    (v_tue::text || ' 06:00:00+08')::timestamptz
  FROM public.office_locations o WHERE o.company_id = '00000000-0000-4000-8000-000000000010'::uuid AND o.is_active = true LIMIT 1;

  PERFORM set_config('request.jwt.claim.sub', v_emp2_uid::text, true);
  v_c2 := public.create_attendance_correction_request(
    v_mon, 'missing_checkout', NULL,
    (v_tue::text || ' 06:05:00+08')::timestamptz,
    'Lupa klik absen pulang shift malam', NULL
  );
  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  v_c2 := public.review_attendance_correction(v_c2.id, 'approved', 'OK');
  SELECT * INTO v_att FROM public.attendances WHERE id = v_c2.attendance_id;
  ASSERT v_att.worked_minutes = 425, 'Overnight break deduction/worked minutes mismatch: ' || v_att.worked_minutes;

  RAISE NOTICE 'ALL G8 TASK 08D ACCEPTANCE TESTS PASSED';
END $$;

ROLLBACK;
