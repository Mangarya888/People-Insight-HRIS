-- PeopleInsight — Gate G1 SQL & RLS Acceptance Tests (T01 - T05)
-- Jalankan di environment uji lokal / dev PostgreSQL dengan transaksi rollback di akhir.

BEGIN;

-- Setup synthetic auth users for test transaction
INSERT INTO auth.users (id, email)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'admin.test@peopleinsight.demo'),
  ('22222222-2222-2222-2222-222222222222', 'emp.a@peopleinsight.demo'),
  ('33333333-3333-3333-3333-333333333333', 'emp.b@peopleinsight.demo')
ON CONFLICT (id) DO NOTHING;

-- Promote admin via trusted SQL (never from client)
UPDATE public.profiles
SET role = 'admin'
WHERE id = '11111111-1111-1111-1111-111111111111';

-- Seed department & link employees A and B as admin
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

SELECT public.admin_upsert_department(NULL, 'TST', 'Departemen Uji', true);

WITH d AS (SELECT id FROM public.departments WHERE code = 'TST')
SELECT public.admin_upsert_employee(
  NULL,
  '22222222-2222-2222-2222-222222222222',
  'TST-001',
  'Karyawan Uji A',
  d.id,
  'Engineer',
  '2026-01-01',
  NULL,
  'permanent'
) FROM d;

WITH d AS (SELECT id FROM public.departments WHERE code = 'TST')
SELECT public.admin_upsert_employee(
  NULL,
  '33333333-3333-3333-3333-333333333333',
  'TST-002',
  'Karyawan Uji B',
  d.id,
  'Analyst',
  '2026-01-01',
  NULL,
  'contract'
) FROM d;

-- T02 & T03: Switch to Employee A — verify cannot read Employee B and cannot call admin RPC
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.employees;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'T03 FAILED: Employee A saw % employee rows (expected 1)', v_count;
  END IF;

  BEGIN
    PERFORM public.admin_upsert_department(NULL, 'HACK', 'Unauthorized', true);
    RAISE EXCEPTION 'T02 FAILED: Employee A was able to call admin_upsert_department';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM NOT LIKE '%FORBIDDEN%' THEN
        RAISE;
      END IF;
  END;
END $$;

-- T02: Anonymous role must have 0 access
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.employees;
    RAISE EXCEPTION 'T02 FAILED: anon could select employees';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;
END $$;

-- T04: Admin deactivates Employee A, verify end_date filled and status = inactive
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

DO $$
DECLARE
  v_emp_a uuid;
  v_res public.employees;
BEGIN
  SELECT id INTO v_emp_a FROM public.employees WHERE employee_code = 'TST-001';
  v_res := public.admin_set_employee_status(v_emp_a, 'inactive');
  IF v_res.status <> 'inactive' OR v_res.end_date IS NULL THEN
    RAISE EXCEPTION 'T04 FAILED: Deactivation did not set inactive status and end_date';
  END IF;
END $$;

ROLLBACK;
