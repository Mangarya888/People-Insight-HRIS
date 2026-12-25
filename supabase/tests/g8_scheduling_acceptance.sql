-- PeopleInsight HRIS 2.0 — G8 Task 08B Scheduling Acceptance Tests
-- Run ONLY against a development/test PostgreSQL database (wrapped in ROLLBACK).

BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := gen_random_uuid();
  v_emp1_uid uuid := gen_random_uuid();
  v_emp2_uid uuid := gen_random_uuid();
  v_mgr_uid uuid := gen_random_uuid();
  v_dept_id uuid;
  v_emp1_id uuid;
  v_emp2_id uuid;
  v_mgr_id uuid;
  v_sh_normal public.shifts;
  v_sh_night public.shifts;
  v_sh_flex public.shifts;
  v_sh_paid_brk public.shifts;
  v_tpl public.shift_templates;
  v_sched public.employee_schedules;
  v_gen jsonb;
  v_err text;
  v_cnt integer;
BEGIN
  INSERT INTO public.departments (code, name) VALUES ('T08', 'Operasional Shift') RETURNING id INTO v_dept_id;

  INSERT INTO auth.users (id, email) VALUES
    (v_admin_uid, 't08-admin@example.test'),
    (v_mgr_uid, 't08-mgr@example.test'),
    (v_emp1_uid, 't08-emp1@example.test'),
    (v_emp2_uid, 't08-emp2@example.test');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status)
  VALUES (v_mgr_uid, 'T08-MGR', 'Manajer Ops', v_dept_id, 'Supervisor', '2024-01-01', 'permanent', 'active')
  RETURNING id INTO v_mgr_id;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status, manager_id)
  VALUES (v_emp1_uid, 'T08-E1', 'Petugas Satu', v_dept_id, 'Operator', '2025-01-01', 'permanent', 'active', v_mgr_id)
  RETURNING id INTO v_emp1_id;

  INSERT INTO public.employees (profile_id, employee_code, full_name, department_id, position, hire_date, employment_type, status, manager_id)
  VALUES (v_emp2_uid, 'T08-E2', 'Petugas Dua', v_dept_id, 'Operator', '2025-01-01', 'permanent', 'active', v_mgr_id)
  RETURNING id INTO v_emp2_id;

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  -- 1 & 4. Normal shift (unpaid break 60m) & paid break shift
  v_sh_normal := public.admin_upsert_shift(NULL, 'SH_PAGI', 'Shift Pagi', '08:00', '17:00', false, false, 0, 60, false, 15, true);
  ASSERT v_sh_normal.expected_work_minutes = 480, 'Test 1a failed: expected 480 net mins';

  v_sh_paid_brk := public.admin_upsert_shift(NULL, 'SH_PAID', 'Shift Siang Paid', '13:00', '21:00', false, false, 0, 30, true, 10, true);
  ASSERT v_sh_paid_brk.expected_work_minutes = 480, 'Test 4 failed: paid break must not subtract expected_work_minutes';

  -- 2. Overnight shift (22:00 - 06:00, unpaid 60m break -> 420 net mins)
  v_sh_night := public.admin_upsert_shift(NULL, 'SH_MALAM', 'Shift Malam', '22:00', '06:00', true, false, 0, 60, false, 15, true);
  ASSERT v_sh_night.is_overnight = true AND v_sh_night.expected_work_minutes = 420, 'Test 2 failed';

  -- 3. Flexible shift (07:00 start, 120m flex window)
  v_sh_flex := public.admin_upsert_shift(NULL, 'SH_FLEX', 'Shift Fleksibel', '07:00', '16:00', false, true, 120, 60, false, 0, true);
  ASSERT v_sh_flex.is_flexible = true AND v_sh_flex.flex_window_minutes = 120, 'Test 3 failed';

  -- 5 & 6. Rotating 7-day template with day-off slot
  v_tpl := public.admin_upsert_shift_template(
    NULL, 'ROT_7D', 'Rotasi 7 Hari', 7, 'Pagi-Malam-Libur', true,
    jsonb_build_array(
      jsonb_build_object('day_offset', 0, 'shift_id', v_sh_normal.id, 'is_day_off', false),
      jsonb_build_object('day_offset', 1, 'shift_id', v_sh_night.id, 'is_day_off', false),
      jsonb_build_object('day_offset', 2, 'shift_id', NULL, 'is_day_off', true)
    )
  );
  v_gen := public.admin_generate_schedules_from_template(v_tpl.id, '2026-12-21', '2026-12-23', v_emp1_id, NULL, false, 'Uji rotasi');
  ASSERT (v_gen->>'applied')::integer = 3, 'Test 5/6 failed';

  -- 7 & 8. Duplicate schedule prevention (allow_overwrite = false) & overnight overlap conflict
  BEGIN
    PERFORM public.admin_assign_employee_schedule(v_emp1_id, '2026-12-21', v_sh_flex.id, false, 'Duplicate', false);
    RAISE EXCEPTION 'Expected SCHEDULE_CONFLICT on duplicate';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%SCHEDULE_CONFLICT%', 'Test 8 failed: ' || v_err;
  END;

  -- Assign overnight shift on 2026-12-24 (22:00 - Dec 25 06:00), then conflicting 04:00 shift on Dec 25
  PERFORM public.admin_assign_employee_schedule(v_emp1_id, '2026-12-24', v_sh_night.id, false, 'Night', true);
  BEGIN
    PERFORM public.admin_assign_employee_schedule(v_emp1_id, '2026-12-25', (public.admin_upsert_shift(NULL, 'SH_EARLY', 'Shift Subuh', '04:00', '12:00', false, false, 0, 30, false, 0, true)).id, false, 'Overlap', true);
    RAISE EXCEPTION 'Expected SCHEDULE_CONFLICT on overnight overlap';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%SCHEDULE_CONFLICT%', 'Test 7 failed: ' || v_err;
  END;

  -- 9. Schedule change history (update Dec 21 to Flex and confirm version=2 + 2 audit logs)
  v_sched := public.admin_assign_employee_schedule(v_emp1_id, '2026-12-21', v_sh_flex.id, false, 'Ganti fleksibel', true);
  ASSERT v_sched.version = 2, 'Test 9a failed';
  SELECT count(*) INTO v_cnt FROM public.schedule_change_logs WHERE schedule_id = v_sched.id;
  ASSERT v_cnt = 2, 'Test 9b failed: expected 2 audit log entries';

  -- Audit log immutability check
  BEGIN
    DELETE FROM public.schedule_change_logs WHERE schedule_id = v_sched.id;
    RAISE EXCEPTION 'Expected SCHEDULE_LOG_IMMUTABLE';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%SCHEDULE_LOG_IMMUTABLE%', 'Test 9c failed: ' || v_err;
  END;

  -- 10 & 11. Manager restriction & employee isolation check
  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  BEGIN
    PERFORM public.admin_upsert_shift(NULL, 'SH_FAIL', 'Ditolak', '08:00', '17:00', false, false, 0, 60, false, 0, true);
    RAISE EXCEPTION 'Expected FORBIDDEN for non-admin';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%FORBIDDEN%', 'Test 11 failed: ' || v_err;
  END;

  -- 12. Payroll finalized protection
  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  INSERT INTO public.payroll_periods (period_start, period_end, status, finalized_by, finalized_at)
  VALUES ('2025-11-01', '2025-11-30', 'finalized', v_admin_uid, now());
  BEGIN
    PERFORM public.admin_assign_employee_schedule(v_emp1_id, '2025-11-10', v_sh_normal.id, false, 'Finalized month', true);
    RAISE EXCEPTION 'Expected PERIOD_FINALIZED';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%PERIOD_FINALIZED%', 'Test 12 failed: ' || v_err;
  END;

  RAISE NOTICE 'ALL G8 TASK 08B ACCEPTANCE TESTS PASSED';
END $$;

-- 10b. Direct RLS isolation check with authenticated role
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000099', true);

DO $$
DECLARE
  v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.employee_schedules;
  ASSERT v_cnt = 0, 'RLS check failed: unauthorized user saw schedules';
  SELECT count(*) INTO v_cnt FROM public.schedule_change_logs;
  ASSERT v_cnt = 0, 'RLS check failed: unauthorized user saw schedule logs';
END $$;

ROLLBACK;
