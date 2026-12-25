-- =============================================================================
-- G15-B.4 Batch 2 SQL Acceptance Test (M05-M08 + DEF-G15B4-01 + EXP-4)
-- Runs inside a transaction and rolls back cleanly (zero DB clutter).
-- =============================================================================
\set ON_ERROR_STOP on
BEGIN;

CREATE TEMP TABLE test_results (
  test_id text PRIMARY KEY,
  status text NOT NULL,
  detail text NOT NULL
);

DO $$
DECLARE
  v_hq uuid := '00000000-0000-4000-8000-000000000010';
  v_sg uuid := '535ee645-5f93-4c1c-9d59-d2975fbd4f8f';
  v_super_uid uuid;
  v_emp1 record;
  v_sg_emp record;
  v_hq_office record;
  v_sg_office record;
  v_hq_shift_reg uuid;
  v_hq_shift_ngt uuid;
  v_sg_shift_reg uuid;
  v_sched_id uuid;
  v_res jsonb;
  v_tz_hq text;
  v_tz_sg text;
  v_tz_fallback text;
  v_w_start timestamptz;
  v_w_end timestamptz;
  v_err boolean;
  v_msg text;
  v_lp_id uuid;
BEGIN
  SELECT id INTO v_super_uid FROM auth.users WHERE email = 'super.e2e@peopleinsight.local';
  SELECT * INTO v_emp1 FROM public.employees WHERE employee_code = 'PI-001' AND company_id = v_hq;
  SELECT * INTO v_sg_emp FROM public.employees WHERE employee_code = 'SG-001' AND company_id = v_sg;
  SELECT * INTO v_hq_office FROM public.office_locations WHERE company_id = v_hq AND is_active = true LIMIT 1;
  SELECT * INTO v_sg_office FROM public.office_locations WHERE company_id = v_sg AND is_active = true LIMIT 1;
  SELECT id INTO v_hq_shift_reg FROM public.shifts WHERE company_id = v_hq AND code = 'SH-E2E-REG';
  SELECT id INTO v_hq_shift_ngt FROM public.shifts WHERE company_id = v_hq AND code = 'SH-E2E-NGT';
  SELECT id INTO v_sg_shift_reg FROM public.shifts WHERE company_id = v_sg AND code = 'SH-E2E-REG';

  -- T01: DEF-G15B4-01 Company timezone resolution (PI-HQ vs PI-SG vs null fallback)
  v_tz_hq := public.get_company_timezone(v_hq);
  v_tz_sg := public.get_company_timezone(v_sg);
  v_tz_fallback := public.get_company_timezone(NULL);
  INSERT INTO test_results VALUES (
    'T01_COMPANY_TIMEZONE_RESOLUTION',
    CASE WHEN v_tz_hq = 'Asia/Makassar' AND v_tz_sg = 'Asia/Singapore' AND v_tz_fallback = 'Asia/Makassar' THEN 'PASS' ELSE 'FAIL' END,
    format('hq=%s sg=%s fallback=%s', v_tz_hq, v_tz_sg, v_tz_fallback)
  );

  -- T02: DEF-G15B4-01 Overnight shift window (22:00-06:00) spans across midnight in company TZ
  SELECT start_at, end_at INTO v_w_start, v_w_end
  FROM public.compute_shift_window_tz('2026-12-25'::date, '22:00'::time, '06:00'::time, true, 'Asia/Singapore');
  INSERT INTO test_results VALUES (
    'T02_OVERNIGHT_WINDOW_TZ',
    CASE WHEN EXTRACT(EPOCH FROM (v_w_end - v_w_start)) / 3600.0 = 8 THEN 'PASS' ELSE 'FAIL' END,
    format('start=%s end=%s hours=%s', v_w_start, v_w_end, EXTRACT(EPOCH FROM (v_w_end - v_w_start)) / 3600.0)
  );

  -- T03: M06 Valid GPS inside HQ office radius
  v_res := public.validate_attendance_gps(v_hq, v_hq_office.id, v_hq_office.latitude, v_hq_office.longitude, 15.0);
  INSERT INTO test_results VALUES (
    'T03_GPS_VALID_INSIDE_RADIUS',
    CASE WHEN (v_res->>'valid')::boolean = true THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T04: M06 GPS outside radius rejected
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.validate_attendance_gps(v_hq, v_hq_office.id, v_hq_office.latitude + 0.05, v_hq_office.longitude + 0.05, 10.0);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%OUTSIDE_RADIUS%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T04_GPS_OUTSIDE_RADIUS_REJECTED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T05: M06 GPS inaccurate (>50m) rejected
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.validate_attendance_gps(v_hq, v_hq_office.id, v_hq_office.latitude, v_hq_office.longitude, 85.0);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%GPS_INACCURATE%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T05_GPS_INACCURATE_REJECTED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T06: M06 Cross-company office location rejected
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.validate_attendance_gps(v_hq, v_sg_office.id, v_sg_office.latitude, v_sg_office.longitude, 10.0);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T06_GPS_CROSS_COMPANY_OFFICE_REJECTED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T07: M06 Invalid coordinates rejected
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.validate_attendance_gps(v_hq, v_hq_office.id, 999, 119, 10.0);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%VALIDATION_FAILED%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T07_GPS_INVALID_COORD_REJECTED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- Set JWT context as Super Admin P0 for RPC tests
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);

  -- Create a test schedule row for T08-T10
  SELECT start_at, end_at INTO v_w_start, v_w_end
  FROM public.compute_shift_window_tz('2027-03-10'::date, '08:30'::time, '17:30'::time, false, 'Asia/Makassar');
  INSERT INTO public.employee_schedules (
    company_id, employee_id, work_date, shift_id, is_day_off, source_type, version, scheduled_start_at, scheduled_end_at
  ) VALUES (
    v_hq, v_emp1.id, '2027-03-10'::date, v_hq_shift_reg, false, 'manual', 1, v_w_start, v_w_end
  ) RETURNING id INTO v_sched_id;

  -- T08: M07 Versioned schedule revision bumps version & preserves history
  v_res := public.revise_employee_schedule_versioned(v_hq, v_sched_id, 1, v_hq_shift_ngt, false, 'Switch to overnight');
  INSERT INTO test_results VALUES (
    'T08_SCHEDULE_REVISION_OK',
    CASE WHEN (v_res->>'new_version')::int = 2 AND (v_res->>'revision_no')::int = 1 THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T09: M07 Stale expected_version returns OPTIMISTIC_LOCK_CONFLICT_409
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.revise_employee_schedule_versioned(v_hq, v_sched_id, 1, v_hq_shift_reg, false, 'Stale write');
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%OPTIMISTIC_LOCK_CONFLICT_409%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T09_SCHEDULE_OPTIMISTIC_LOCK_409', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T10: M07 Cross-company shift in schedule revision rejected
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.revise_employee_schedule_versioned(v_hq, v_sched_id, 2, v_sg_shift_reg, false, 'Cross co shift');
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T10_SCHEDULE_CROSS_CO_SHIFT_REJECTED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T11: M08 Reconciliation batch invariant total = accepted + duplicate + rejected (incl overnight)
  v_res := public.reconcile_attendance_batch(
    v_hq, 'RECON-B4-TEST-001',
    jsonb_build_array(
      -- 1 valid overnight 22:00-06:00
      jsonb_build_object('employee_id', v_emp1.id, 'work_date', '2027-04-01', 'check_in_at', '2027-04-01T22:00:00+08:00', 'check_out_at', '2027-04-02T06:00:00+08:00'),
      -- 1 duplicate of row above
      jsonb_build_object('employee_id', v_emp1.id, 'work_date', '2027-04-01', 'check_in_at', '2027-04-01T22:00:00+08:00', 'check_out_at', '2027-04-02T06:00:00+08:00'),
      -- 1 rejected (cross-company employee)
      jsonb_build_object('employee_id', v_sg_emp.id, 'work_date', '2027-04-01', 'check_in_at', '2027-04-01T09:00:00+08:00', 'check_out_at', '2027-04-01T18:00:00+08:00')
    )
  );
  INSERT INTO test_results VALUES (
    'T11_RECON_INVARIANT_EXACT',
    CASE WHEN (v_res->>'total_rows')::int = 3 AND (v_res->>'accepted_rows')::int = 1 AND (v_res->>'duplicate_rows')::int = 1 AND (v_res->>'rejected_rows')::int = 1 AND (v_res->>'invariant_ok')::boolean = true THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T12: M08 Reconciliation idempotent replay returns same batch without duplicates
  v_res := public.reconcile_attendance_batch(v_hq, 'RECON-B4-TEST-001', '[]'::jsonb);
  INSERT INTO test_results VALUES (
    'T12_RECON_IDEMPOTENT_REPLAY',
    CASE WHEN (v_res->>'replayed')::boolean = true AND (v_res->>'total_rows')::int = 3 THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T13: M08 Lock attendance period snapshot + hash
  v_res := public.lock_attendance_period(v_hq, '2027-04-01'::date, '2027-04-30'::date);
  v_lp_id := (v_res->>'locked_period_id')::uuid;
  INSERT INTO test_results VALUES (
    'T13_LOCKED_PERIOD_SNAPSHOT',
    CASE WHEN v_lp_id IS NOT NULL AND (v_res->>'attendance_count')::int = 1 AND length(v_res->>'snapshot_hash') = 64 THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T14: M08 Post-lock reconciliation rejects direct write into locked period
  v_res := public.reconcile_attendance_batch(
    v_hq, 'RECON-B4-POSTLOCK-001',
    jsonb_build_array(
      jsonb_build_object('employee_id', v_emp1.id, 'work_date', '2027-04-05', 'check_in_at', '2027-04-05T08:00:00+08:00', 'check_out_at', '2027-04-05T17:00:00+08:00')
    )
  );
  INSERT INTO test_results VALUES (
    'T14_LOCKED_PERIOD_BLOCKS_WRITE',
    CASE WHEN (v_res->>'rejected_rows')::int = 1 AND v_res::text LIKE '%PERIOD_LOCKED%' THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T15: M08 Post-lock adjustment queue accepts adjustment separately
  v_res := public.queue_post_lock_adjustment(v_hq, v_lp_id, v_emp1.id, '2027-04-05'::date, 'worked_minutes_delta', 60, 'Approved late correction post-lock');
  INSERT INTO test_results VALUES (
    'T15_POST_LOCK_QUEUE_OK',
    CASE WHEN (v_res->>'status') = 'queued' THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );
END;
$$;

SELECT test_id, status, detail FROM test_results ORDER BY test_id;
SELECT count(*) FILTER (WHERE status = 'PASS') AS passed, count(*) AS total FROM test_results;

ROLLBACK;
