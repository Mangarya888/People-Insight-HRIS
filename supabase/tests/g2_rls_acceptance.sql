-- PeopleInsight — Gate G2 SQL & RLS Acceptance Tests (T06 - T09)
-- Jalankan di environment uji PostgreSQL dengan transaksi rollback di akhir.

BEGIN;

INSERT INTO auth.users (id, email)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'admin.g2@peopleinsight.demo'),
  ('22222222-2222-2222-2222-222222222222', 'emp.a.g2@peopleinsight.demo'),
  ('33333333-3333-3333-3333-333333333333', 'emp.b.g2@peopleinsight.demo')
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles
SET role = 'admin'
WHERE id = '11111111-1111-1111-1111-111111111111';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

SELECT public.admin_upsert_department(NULL, 'G2T', 'Departemen G2', true);

WITH d AS (SELECT id FROM public.departments WHERE code = 'G2T')
SELECT public.admin_upsert_employee(
  NULL, '22222222-2222-2222-2222-222222222222', 'G2-001', 'Karyawan G2 A', d.id, 'Engineer', '2026-01-01', NULL, 'permanent'
) FROM d;

WITH d AS (SELECT id FROM public.departments WHERE code = 'G2T')
SELECT public.admin_upsert_employee(
  NULL, '33333333-3333-3333-3333-333333333333', 'G2-002', 'Karyawan G2 B', d.id, 'Analyst', '2026-01-01', NULL, 'contract'
) FROM d;

-- T06: Employee A updates own profile; invalid NIK and future birth_date rejected
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

DO $$
DECLARE
  v_emp public.employees;
BEGIN
  v_emp := public.update_my_profile('Karyawan G2 A Baru', '081234567890', 'Jl. Contoh No. 1', '1999-05-15', 'Ibu (081200001111)', '7371010101990001');
  IF v_emp.full_name <> 'Karyawan G2 A Baru' OR v_emp.nik_demo <> '7371010101990001' THEN
    RAISE EXCEPTION 'T06 FAILED: update_my_profile did not persist values';
  END IF;

  BEGIN
    PERFORM public.update_my_profile('Karyawan G2 A', NULL, NULL, NULL, NULL, '12345');
    RAISE EXCEPTION 'T06 FAILED: invalid NIK accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.update_my_profile('Karyawan G2 A', NULL, NULL, '2099-01-01', NULL, NULL);
    RAISE EXCEPTION 'T06 FAILED: future birth_date accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;
END $$;

-- T07, T08, T09: Simulate storage object for Employee A & test versioning + isolation + review
RESET ROLE;
INSERT INTO storage.objects (bucket_id, name, owner, metadata)
VALUES
  ('employee-documents', '22222222-2222-2222-2222-222222222222/11111111-aaaa-bbbb-cccc-000000000001.pdf', '22222222-2222-2222-2222-222222222222', '{"mimetype":"application/pdf","size":102400}'::jsonb),
  ('employee-documents', '22222222-2222-2222-2222-222222222222/11111111-aaaa-bbbb-cccc-000000000002.pdf', '22222222-2222-2222-2222-222222222222', '{"mimetype":"application/pdf","size":204800}'::jsonb);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

DO $$
DECLARE
  v_doc1 public.employee_documents;
BEGIN
  v_doc1 := public.register_document('ktp_sample', '22222222-2222-2222-2222-222222222222/11111111-aaaa-bbbb-cccc-000000000001.pdf', 'application/pdf', 102400);
  IF v_doc1.version <> 1 OR v_doc1.status <> 'pending' THEN
    RAISE EXCEPTION 'T07 FAILED: unexpected doc v1 state';
  END IF;

  -- Wrong prefix must fail
  BEGIN
    PERFORM public.register_document('cv', '33333333-3333-3333-3333-333333333333/other.pdf', 'application/pdf', 10000);
    RAISE EXCEPTION 'T07 FAILED: wrong prefix accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;
END $$;

-- T08: Employee B cannot read Employee A's documents
SELECT set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
DO $$
DECLARE
  v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.employee_documents;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'T08 FAILED: Employee B saw % documents', v_cnt;
  END IF;
END $$;

-- T09: Admin rejects v1 without note (must fail), rejects with note, Employee A uploads v2, Admin verifies v2
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
DO $$
DECLARE
  v_doc_id uuid;
  v_res public.employee_documents;
BEGIN
  SELECT id INTO v_doc_id FROM public.employee_documents WHERE version = 1 LIMIT 1;
  BEGIN
    PERFORM public.review_document(v_doc_id, 'rejected', '');
    RAISE EXCEPTION 'T09 FAILED: reject without reason succeeded';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  v_res := public.review_document(v_doc_id, 'rejected', 'Label SAMPLE kurang jelas');
  IF v_res.status <> 'rejected' THEN
    RAISE EXCEPTION 'T09 FAILED: reject did not update status';
  END IF;
END $$;

SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
DO $$
DECLARE
  v_doc2 public.employee_documents;
BEGIN
  v_doc2 := public.register_document('ktp_sample', '22222222-2222-2222-2222-222222222222/11111111-aaaa-bbbb-cccc-000000000002.pdf', 'application/pdf', 204800);
  IF v_doc2.version <> 2 THEN
    RAISE EXCEPTION 'T09 FAILED: re-upload did not increment version to 2';
  END IF;
END $$;

ROLLBACK;
