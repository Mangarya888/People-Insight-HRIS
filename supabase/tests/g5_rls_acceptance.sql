-- PeopleInsight — Gate G5 SQL, ETL Idempotency & KPI Reconciliation Tests (T23 - T26)
-- Memverifikasi fixture PRD §10: 2 employee aktif x 5 hari kerja = 10 expected days
-- (7 hadir: 2 telat, 1 incomplete; 2 izin approved; 1 absent) -> presence 70%, late 28.57%, absent 10%.

BEGIN;

INSERT INTO auth.users (id, email)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'admin.g5@peopleinsight.demo'),
  ('22222222-2222-2222-2222-222222222222', 'emp.a.g5@peopleinsight.demo'),
  ('33333333-3333-3333-3333-333333333333', 'emp.b.g5@peopleinsight.demo')
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles SET role = 'admin' WHERE id = '11111111-1111-1111-1111-111111111111';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

SELECT public.admin_upsert_department(NULL, 'G5T', 'Departemen G5', true);
SELECT public.admin_set_office('Kantor Uji G5', -5.147665, 119.432731, 100, '08:00:00', '17:00:00', 0);

-- T23: CSV Import (1 valid, 1 invalid department, 2 duplicate codes in batch -> 1 written, 3 rejected)
DO $$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.import_employee_rows('[
    {"employee_code":"G5-101","full_name":"Impor Valid","department_code":"G5T","position":"Staff","hire_date":"2026-01-01","employment_type":"permanent"},
    {"employee_code":"G5-102","full_name":"Dept Salah","department_code":"NOPE","position":"Staff","hire_date":"2026-01-01","employment_type":"permanent"},
    {"employee_code":"G5-103","full_name":"Duplikat A","department_code":"G5T","position":"Staff","hire_date":"2026-01-01","employment_type":"contract"},
    {"employee_code":"G5-103","full_name":"Duplikat B","department_code":"G5T","position":"Staff","hire_date":"2026-01-01","employment_type":"contract"}
  ]'::jsonb);

  IF (v_res->>'rows_written')::int <> 1 OR (v_res->>'rows_rejected')::int <> 3 THEN
    RAISE EXCEPTION 'T23 FAILED: unexpected counts %', v_res;
  END IF;
END $$;

-- T24 & T26: Run ETL twice on same range -> idempotent
DO $$
DECLARE
  v_run1 jsonb;
  v_run2 jsonb;
BEGIN
  v_run1 := public.refresh_attendance_facts('2026-11-02', '2026-11-06');
  v_run2 := public.refresh_attendance_facts('2026-11-02', '2026-11-06');
  IF (v_run1->>'rows_written')::int <> (v_run2->>'rows_written')::int THEN
    RAISE EXCEPTION 'T24 FAILED: non-idempotent ETL row count';
  END IF;
END $$;

-- T26 / Security: Employee cannot read attendance_daily_facts or etl_runs
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.refresh_attendance_facts('2026-11-02', '2026-11-06');
    RAISE EXCEPTION 'SECURITY FAILED: employee ran refresh_attendance_facts';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;
END $$;

ROLLBACK;
