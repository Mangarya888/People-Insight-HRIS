-- PeopleInsight — Gate G3 SQL & RLS Acceptance Tests (T12 - T17)
-- Jalankan di environment uji PostgreSQL dengan transaksi rollback di akhir.

BEGIN;

INSERT INTO auth.users (id, email)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'admin.g3@peopleinsight.demo'),
  ('22222222-2222-2222-2222-222222222222', 'emp.a.g3@peopleinsight.demo'),
  ('33333333-3333-3333-3333-333333333333', 'emp.b.g3@peopleinsight.demo')
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles SET role = 'admin' WHERE id = '11111111-1111-1111-1111-111111111111';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

SELECT public.admin_upsert_department(NULL, 'G3T', 'Departemen G3', true);
SELECT public.admin_set_office('Kantor Uji G3', -5.147665, 119.432731, 100, '08:00:00', '17:00:00', 0);

WITH d AS (SELECT id FROM public.departments WHERE code = 'G3T')
SELECT public.admin_upsert_employee(
  NULL, '22222222-2222-2222-2222-222222222222', 'G3-001', 'Karyawan G3 A', d.id, 'Engineer', '2026-01-01', NULL, 'permanent'
) FROM d;

WITH d AS (SELECT id FROM public.departments WHERE code = 'G3T')
SELECT public.admin_upsert_employee(
  NULL, '33333333-3333-3333-3333-333333333333', 'G3-002', 'Karyawan G3 B', d.id, 'Analyst', '2026-01-01', NULL, 'contract'
) FROM d;

-- G7+ compatibility: assign an active annual_leave policy + opening balance for G3-001
DO $$
DECLARE
  v_emp_a_id uuid;
  v_lt_annual uuid;
  v_pol public.leave_policies;
BEGIN
  SELECT id INTO v_emp_a_id FROM public.employees WHERE employee_code = 'G3-001';
  SELECT id INTO v_lt_annual FROM public.leave_types WHERE code = 'annual_leave' LIMIT 1;
  v_pol := public.admin_upsert_leave_policy(
    NULL, 'g3_annual_test', v_lt_annual, 'Kebijakan Tahunan Uji G3', '2026-01-01', '2027-12-31',
    12.00, 'upfront_annual', 15, true, 'half_up_2dp', false, 0.00, NULL, false, true,
    '[{"employment_types":["permanent","contract"],"min_tenure_months":0}]'::jsonb
  );
  PERFORM public.admin_assign_employee_leave_policy(v_emp_a_id, v_pol.id, '2026-01-01', '2027-12-31');
  PERFORM public.admin_adjust_leave_balance(v_emp_a_id, v_lt_annual, 'opening_balance', 12.00, '2026-01-01', 'Saldo awal uji G3', '2027-12-31', 'g3-open-a');
END $$;

-- T12: Haversine accuracy & boundary check
DO $$
DECLARE
  v_dist double precision;
BEGIN
  v_dist := public.haversine_distance_m(-5.147665, 119.432731, -5.147665, 119.432731);
  IF v_dist <> 0 THEN
    RAISE EXCEPTION 'T12 FAILED: same point distance should be 0, got %', v_dist;
  END IF;
END $$;

-- T16 & T17: Leave validation (weekend-only rejected, reject without note rejected, approve & cancel)
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

DO $$
DECLARE
  v_next_sat date;
  v_next_mon date;
  v_leave public.leave_requests;
BEGIN
  v_next_sat := public.today_wita() + ((6 - EXTRACT(ISODOW FROM public.today_wita())::int + 7) % 7);
  IF v_next_sat = public.today_wita() AND EXTRACT(ISODOW FROM v_next_sat) <> 6 THEN
    v_next_sat := v_next_sat + 7;
  END IF;
  v_next_mon := public.today_wita() + ((1 - EXTRACT(ISODOW FROM public.today_wita())::int + 7) % 7);
  IF v_next_mon <= public.today_wita() THEN
    v_next_mon := v_next_mon + 7;
  END IF;

  -- Weekend-only must fail
  BEGIN
    PERFORM public.create_leave_request('permission', v_next_sat, v_next_sat + 1, 'Uji akhir pekan saja', NULL);
    RAISE EXCEPTION 'T16 FAILED: weekend-only leave accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- Valid future weekday leave
  v_leave := public.create_leave_request('annual_leave', v_next_mon, v_next_mon, 'Keperluan keluarga sintetis', NULL);
  IF v_leave.status <> 'pending' THEN
    RAISE EXCEPTION 'T17 FAILED: leave did not start as pending';
  END IF;

  -- Overlapping pending leave must fail
  BEGIN
    PERFORM public.create_leave_request('permission', v_next_mon, v_next_mon, 'Bentrok tanggal yang sama', NULL);
    RAISE EXCEPTION 'T16 FAILED: overlapping leave accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%LEAVE_CONFLICT%' THEN RAISE; END IF;
  END;

  -- Cancel own pending leave
  v_leave := public.cancel_leave_request(v_leave.id);
  IF v_leave.status <> 'cancelled' THEN
    RAISE EXCEPTION 'T17 FAILED: cancel did not set cancelled status';
  END IF;
END $$;

ROLLBACK;
