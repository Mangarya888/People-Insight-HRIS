-- PeopleInsight HRIS 2.0 — G8 Task 08E Workforce Analytics Acceptance Tests
-- Run ONLY against a development/test PostgreSQL database (wrapped in ROLLBACK).

BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := gen_random_uuid();
  v_emp1_uid uuid := gen_random_uuid();
  v_dept_id uuid;
  v_emp1_id uuid;
  v_sh_night public.shifts;
  v_res jsonb;
  v_emp_res jsonb;
  v_err text;
  v_mon date := '2026-02-02';
  v_tue date := '2026-02-03';
BEGIN
  INSERT INTO public.departments (code, name) VALUES ('T11', 'Analitik Ops') RETURNING id INTO v_dept_id;

  INSERT INTO auth.users (id, email) VALUES
    (v_admin_uid, 't11-admin@example.test'),
    (v_emp1_uid, 't11-emp1@example.test');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_emp1_uid, 'T11-E1', 'Pegawai Analitik', v_dept_id, 'Ops', '2025-01-01', 'permanent', 'active')
  RETURNING id INTO v_emp1_id;

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM public.admin_set_office('Kantor Uji Analitik', -8.650000, 115.216667, 200, '08:00:00', '17:00:00', 0);

  -- 1. Historical range with NO employee_schedules -> scheduled_hours must be NULL (not fabricated as 0)
  v_res := public.get_workforce_analytics('2026-01-05', '2026-01-09', v_dept_id);
  ASSERT (v_res->'summary'->>'scheduled_shifts')::integer = 0, 'Expected 0 scheduled_shifts';
  ASSERT (v_res->'summary'->'scheduled_hours') = 'null'::jsonb, 'Missing historical schedule must yield NULL scheduled_hours';

  -- 2. Seed overnight shift on v_mon (22:00-06:00, 420m) + actual attendance early checkout + pending OT (excluded)
  v_sh_night := public.admin_upsert_shift(NULL, 'SH_A11', 'Malam Analitik', '22:00', '06:00', true, false, 0, 60, false, 15, true);
  PERFORM public.admin_assign_employee_schedule(v_emp1_id, v_mon, v_sh_night.id, false, 'Shift uji', true);

  INSERT INTO public.attendances (
    employee_id, work_date, office_id, department_id, check_in_at, check_out_at,
    in_photo_path, out_photo_path, in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m, scheduled_start, scheduled_end, grace_minutes, late_minutes,
    shift_id, scheduled_start_at, scheduled_end_at, worked_minutes
  )
  SELECT
    v_emp1_id, v_mon, o.id, v_dept_id,
    (v_mon::text || ' 22:00:00+08')::timestamptz,
    (v_tue::text || ' 05:30:00+08')::timestamptz,
    v_emp1_uid::text || '/in-a11.jpg', v_emp1_uid::text || '/out-a11.jpg',
    o.latitude, o.longitude, 5, 5, o.latitude, o.longitude, o.radius_m,
    '22:00:00', '06:00:00', 15, 0,
    v_sh_night.id,
    (v_mon::text || ' 22:00:00+08')::timestamptz,
    (v_tue::text || ' 06:00:00+08')::timestamptz,
    390
  FROM public.office_locations o WHERE o.company_id = '00000000-0000-4000-8000-000000000010'::uuid AND o.is_active = true LIMIT 1;

  -- Unapproved (pending) overtime must NOT be counted in approved overtime analytics
  INSERT INTO public.overtime_requests (
    employee_id, work_date, requested_start_at, requested_end_at, estimated_minutes,
    reason, status, approval_stage, approved_minutes, calculated_amount
  )
  VALUES (
    v_emp1_id, v_mon, (v_tue::text || ' 06:00:00+08')::timestamptz, (v_tue::text || ' 08:00:00+08')::timestamptz,
    120, 'Pending OT test', 'pending', 'hr', 120, 200000
  );

  v_res := public.get_workforce_analytics(v_mon, v_tue, v_dept_id);
  ASSERT (v_res->'summary'->>'early_departures')::integer = 1, 'Expected 1 early departure on overnight shift';
  ASSERT (v_res->'summary'->>'total_overtime_cost')::bigint = 0, 'Pending OT must not be included in overtime analytics';
  ASSERT (v_res->'summary'->>'scheduled_hours')::numeric = 7.00, 'Expected 7.00 scheduled hours';
  ASSERT (v_res->'summary'->>'actual_hours')::numeric = 6.50, 'Expected 6.50 actual hours';

  -- 3. Security: Employee cannot call get_workforce_analytics, can call get_my_workforce_summary
  PERFORM set_config('request.jwt.claim.sub', v_emp1_uid::text, true);
  BEGIN
    PERFORM public.get_workforce_analytics(v_mon, v_tue, NULL);
    RAISE EXCEPTION 'Expected FORBIDDEN for employee calling admin analytics';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%FORBIDDEN%', 'Security check failed: ' || v_err;
  END;

  v_emp_res := public.get_my_workforce_summary(v_mon, v_tue);
  ASSERT (v_emp_res->>'present_days')::integer = 1, 'Employee summary check failed';

  RAISE NOTICE 'ALL G8 TASK 08E ANALYTICS ACCEPTANCE TESTS PASSED';
END $$;

ROLLBACK;
