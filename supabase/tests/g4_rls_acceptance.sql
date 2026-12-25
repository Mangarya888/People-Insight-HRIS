-- PeopleInsight — Gate G4 SQL & RLS Acceptance Tests (T18 - T22)
-- Jalankan di environment uji PostgreSQL dengan transaksi rollback di akhir.

BEGIN;

-- Isolate rolled-back test transaction from pre-existing PI-HQ finalized payroll
UPDATE public.overtime_requests SET payroll_period_id = NULL, is_locked_in_payroll = false
WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND payroll_period_id IS NOT NULL;
DELETE FROM public.payroll_records WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;
DELETE FROM public.payroll_periods WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid;

INSERT INTO auth.users (id, email)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'admin.g4@peopleinsight.demo'),
  ('22222222-2222-2222-2222-222222222222', 'emp.a.g4@peopleinsight.demo'),
  ('33333333-3333-3333-3333-333333333333', 'emp.b.g4@peopleinsight.demo')
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles SET role = 'admin' WHERE id = '11111111-1111-1111-1111-111111111111';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

SELECT public.admin_upsert_department(NULL, 'G4T', 'Departemen G4', true);
SELECT public.admin_set_office('Kantor Uji G4', -5.147665, 119.432731, 100, '08:00:00', '17:00:00', 0);

WITH d AS (SELECT id FROM public.departments WHERE code = 'G4T')
SELECT public.admin_upsert_employee(
  NULL, '22222222-2222-2222-2222-222222222222', 'G4-001', 'Karyawan G4 A', d.id, 'Engineer', '2026-01-01', NULL, 'permanent'
) FROM d;

-- T18 & T19: Set salary component & generate closed month payroll
DO $$
DECLARE
  v_emp_id uuid;
  v_other_emp record;
  v_period public.payroll_periods;
  v_rec public.payroll_records;
BEGIN
  SELECT id INTO v_emp_id FROM public.employees WHERE employee_code = 'G4-001';
  PERFORM public.admin_set_salary_component(v_emp_id, '2026-10-01', 4000000, 300000, 25000);

  -- Ensure any pre-seeded active demo employees in PI-HQ also have a synthetic salary component within this rolled-back test tx
  FOR v_other_emp IN
    SELECT e.id
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.status = 'active'
      AND e.id <> v_emp_id
      AND COALESCE(p.role, 'employee') = 'employee'
      AND NOT EXISTS (
        SELECT 1 FROM public.salary_components sc
        WHERE sc.employee_id = e.id AND sc.effective_from <= '2026-10-31'::date
      )
  LOOP
    PERFORM public.admin_set_salary_component(v_other_emp.id, '2026-10-01', 5000000, 500000, 25000);
  END LOOP;

  v_period := public.generate_payroll('2026-10-01');
  SELECT * INTO v_rec FROM public.payroll_records WHERE period_id = v_period.id AND employee_id = v_emp_id;

  -- Update draft with overtime 250.000, bonus 500.000, deduction 150.000 (with 0 present_days in empty test: net = 4.900.000)
  v_rec := public.update_payroll_draft(v_rec.id, 250000, 500000, 150000);
  IF v_rec.net <> 4900000 THEN
    RAISE EXCEPTION 'T18 FAILED: expected 4900000, got %', v_rec.net;
  END IF;

  -- Finalize
  v_period := public.finalize_payroll(v_period.id);
  IF v_period.status <> 'finalized' THEN
    RAISE EXCEPTION 'T20 FAILED: period not finalized';
  END IF;

  -- Mutation after finalize must fail
  BEGIN
    PERFORM public.update_payroll_draft(v_rec.id, 0, 0, 0);
    RAISE EXCEPTION 'T20 FAILED: update_payroll_draft succeeded after finalize';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%PERIOD_FINALIZED%' THEN RAISE; END IF;
  END;

  -- Mark paid (T22)
  v_rec := public.mark_payroll_paid(v_rec.id);
  IF v_rec.payment_status <> 'paid' OR v_rec.net <> 4900000 THEN
    RAISE EXCEPTION 'T22 FAILED: payment_status or net mismatch';
  END IF;
END $$;

-- T21: Employee B cannot read Employee A's payslip
SELECT set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
DO $$
DECLARE
  v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.payroll_records;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'T21 FAILED: Employee B saw % payroll_records', v_cnt;
  END IF;
END $$;

ROLLBACK;
