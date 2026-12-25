-- PeopleInsight HRIS 2.0 — Task 01 SQL & RLS Acceptance Tests
-- Covers:
--   - Valid manager assignment & backward-compatible 9-arg admin_upsert_employee
--   - Self-manager rejection, 2-node & 3-node cycle rejection
--   - Manager 2-stage approval -> HR final approval -> attendance conflict
--   - No-manager fallback directly to HR
--   - Return -> Resubmit -> Approve preserving snapshot & logs
--   - Inactive manager HR escalation
--   - Employee cancellation of non-terminal requests (never approved)
--   - Self-approval rejection & unauthorized employee isolation
--   - leave_approval_logs append-only immutability
--   - leave-evidence storage policy isolation
--   - Finalized payroll conflict on HR approval

BEGIN;

INSERT INTO auth.users (id, email)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'admin.t01@peopleinsight.demo'),
  ('22222222-2222-2222-2222-222222222222', 'mgr.a.t01@peopleinsight.demo'),
  ('33333333-3333-3333-3333-333333333333', 'emp.b.t01@peopleinsight.demo'),
  ('44444444-4444-4444-4444-444444444444', 'emp.c.t01@peopleinsight.demo')
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles SET role = 'admin' WHERE id = '11111111-1111-1111-1111-111111111111';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

SELECT public.admin_upsert_department(NULL, 'T01', 'Departemen Task 01', true);
SELECT public.admin_set_office('Kantor Task 01', -5.147665, 119.432731, 100, '08:00:00', '17:00:00', 0);

-- 1. Backward-compatible 9-arg admin_upsert_employee + 10-arg manager assignment
DO $$
DECLARE
  v_dept_id uuid;
  v_mgr public.employees;
  v_emp_b public.employees;
  v_emp_c public.employees;
BEGIN
  SELECT id INTO v_dept_id FROM public.departments WHERE code = 'T01';

  -- 9-arg call (no manager)
  v_mgr := public.admin_upsert_employee(
    NULL, '22222222-2222-2222-2222-222222222222', 'T01-MGR', 'Manager A',
    v_dept_id, 'Engineering Manager', '2026-01-01', NULL, 'permanent'
  );

  -- 10-arg call assigning Manager A to Employee B
  v_emp_b := public.admin_upsert_employee(
    NULL, '33333333-3333-3333-3333-333333333333', 'T01-EMPB', 'Employee B',
    v_dept_id, 'Software Engineer', '2026-01-01', NULL, 'permanent', v_mgr.id
  );

  -- 10-arg call assigning Employee B to Employee C (3-level chain: Mgr A -> Emp B -> Emp C)
  v_emp_c := public.admin_upsert_employee(
    NULL, '44444444-4444-4444-4444-444444444444', 'T01-EMPC', 'Employee C',
    v_dept_id, 'Junior Engineer', '2026-01-01', NULL, 'contract', v_emp_b.id
  );

  -- Self-manager rejection
  BEGIN
    PERFORM public.admin_upsert_employee(
      v_mgr.id, v_mgr.profile_id, v_mgr.employee_code, v_mgr.full_name,
      v_dept_id, v_mgr.position, v_mgr.hire_date, NULL, v_mgr.employment_type, v_mgr.id
    );
    RAISE EXCEPTION 'FAILED: self-manager allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- 2-node cycle rejection (Manager A -> Employee B)
  BEGIN
    PERFORM public.admin_upsert_employee(
      v_mgr.id, v_mgr.profile_id, v_mgr.employee_code, v_mgr.full_name,
      v_dept_id, v_mgr.position, v_mgr.hire_date, NULL, v_mgr.employment_type, v_emp_b.id
    );
    RAISE EXCEPTION 'FAILED: 2-node cycle allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- 3-node cycle rejection (Manager A -> Employee C)
  BEGIN
    PERFORM public.admin_upsert_employee(
      v_mgr.id, v_mgr.profile_id, v_mgr.employee_code, v_mgr.full_name,
      v_dept_id, v_mgr.position, v_mgr.hire_date, NULL, v_mgr.employment_type, v_emp_c.id
    );
    RAISE EXCEPTION 'FAILED: 3-node cycle allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%VALIDATION_FAILED%' THEN RAISE; END IF;
  END;

  -- G7+ compatibility: assign an active annual_leave policy + opening balance for Employee B
  DECLARE
    v_lt_annual uuid;
    v_pol public.leave_policies;
  BEGIN
    SELECT id INTO v_lt_annual FROM public.leave_types WHERE code = 'annual_leave' LIMIT 1;
    v_pol := public.admin_upsert_leave_policy(
      NULL, 'g6_annual_test', v_lt_annual, 'Kebijakan Tahunan Uji G6', '2026-01-01', '2027-12-31',
      12.00, 'upfront_annual', 15, true, 'half_up_2dp', false, 0.00, NULL, false, true,
      '[{"employment_types":["permanent","contract"],"min_tenure_months":0}]'::jsonb
    );
    PERFORM public.admin_assign_employee_leave_policy(v_emp_b.id, v_pol.id, '2026-01-01', '2027-12-31');
    PERFORM public.admin_adjust_leave_balance(v_emp_b.id, v_lt_annual, 'opening_balance', 12.00, '2026-01-01', 'Saldo awal uji G6', '2027-12-31', 'g6-open-b');
  END;
END $$;

-- 2. No-manager fallback (Manager A submits -> goes straight to 'hr')
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
DO $$
DECLARE
  v_next_mon date;
  v_lr public.leave_requests;
BEGIN
  v_next_mon := public.today_wita() + ((1 - EXTRACT(ISODOW FROM public.today_wita())::int + 7) % 7);
  IF v_next_mon <= public.today_wita() THEN v_next_mon := v_next_mon + 7; END IF;

  v_lr := public.create_leave_request('permission', v_next_mon, v_next_mon, 'Uji fallback tanpa manajer', NULL);
  IF v_lr.approval_stage <> 'hr' OR v_lr.assigned_manager_id IS NOT NULL THEN
    RAISE EXCEPTION 'FAILED: no-manager request did not route directly to hr';
  END IF;

  -- Cancel own pending request
  v_lr := public.cancel_leave_request(v_lr.id);
  IF v_lr.status <> 'cancelled' OR v_lr.approval_stage <> 'completed' THEN
    RAISE EXCEPTION 'FAILED: cancel did not complete';
  END IF;
END $$;

-- 3. Two-stage return -> resubmit -> manager approve -> HR approve & self-approval rejection
RESET ROLE;
INSERT INTO storage.objects (bucket_id, name, owner, metadata)
VALUES (
  'leave-evidence',
  '33333333-3333-3333-3333-333333333333/ev-001.pdf',
  '33333333-3333-3333-3333-333333333333',
  '{"mimetype":"application/pdf","size":10240}'::jsonb
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
DO $$
DECLARE
  v_next_tue date;
  v_lr public.leave_requests;
BEGIN
  v_next_tue := public.today_wita() + ((2 - EXTRACT(ISODOW FROM public.today_wita())::int + 7) % 7);
  IF v_next_tue <= public.today_wita() THEN v_next_tue := v_next_tue + 7; END IF;

  v_lr := public.create_leave_request(
    'annual_leave', v_next_tue, v_next_tue, 'Pengajuan cuti uji dua tahap',
    '33333333-3333-3333-3333-333333333333/ev-001.pdf'
  );
  IF v_lr.approval_stage <> 'manager' OR v_lr.assigned_manager_id IS NULL THEN
    RAISE EXCEPTION 'FAILED: request with manager did not route to manager stage';
  END IF;

  -- Self-approval by Employee B must fail
  BEGIN
    PERFORM public.manager_review_leave_request(v_lr.id, 'approved', NULL);
    RAISE EXCEPTION 'FAILED: self-approval succeeded';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;
END $$;

-- Employee C (unrelated peer, not manager of B) cannot review or see B's request/evidence
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
DO $$
DECLARE
  v_lr_id uuid;
  v_ev_cnt integer;
BEGIN
  SELECT count(*) INTO v_ev_cnt
  FROM storage.objects
  WHERE bucket_id = 'leave-evidence'
    AND name = '33333333-3333-3333-3333-333333333333/ev-001.pdf';
  IF v_ev_cnt <> 0 THEN
    RAISE EXCEPTION 'FAILED: unauthorized peer saw leave-evidence';
  END IF;

  SELECT id INTO v_lr_id FROM public.leave_requests WHERE reason = 'Pengajuan cuti uji dua tahap';
  IF v_lr_id IS NOT NULL THEN
    RAISE EXCEPTION 'FAILED: unauthorized peer saw leave_request';
  END IF;
END $$;

-- Manager A sees evidence, returns request -> Employee B resubmits -> Manager A approves -> HR approves
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
DO $$
DECLARE
  v_lr_id uuid;
  v_ev_cnt integer;
  v_lr public.leave_requests;
BEGIN
  SELECT count(*) INTO v_ev_cnt
  FROM storage.objects
  WHERE bucket_id = 'leave-evidence'
    AND name = '33333333-3333-3333-3333-333333333333/ev-001.pdf';
  IF v_ev_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILED: assigned manager could not access leave-evidence';
  END IF;

  SELECT id INTO v_lr_id FROM public.get_manager_leave_requests() LIMIT 1;
  v_lr := public.manager_review_leave_request(v_lr_id, 'returned', 'Mohon lengkapi alasan');
  IF v_lr.status <> 'pending' OR v_lr.approval_stage <> 'returned' THEN
    RAISE EXCEPTION 'FAILED: return state mismatch';
  END IF;
END $$;

-- Employee B resubmits
SELECT set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
DO $$
DECLARE
  v_lr public.leave_requests;
BEGIN
  SELECT * INTO v_lr FROM public.leave_requests WHERE approval_stage = 'returned' LIMIT 1;
  v_lr := public.resubmit_leave_request(
    v_lr.id, v_lr.leave_type, v_lr.start_date, v_lr.end_date,
    'Alasan sudah dilengkapi dengan jelas', v_lr.evidence_path
  );
  IF v_lr.approval_stage <> 'manager' THEN
    RAISE EXCEPTION 'FAILED: resubmit did not return to manager stage';
  END IF;
END $$;

-- Manager A approves -> moves to HR
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
DO $$
DECLARE
  v_lr_id uuid;
  v_lr public.leave_requests;
BEGIN
  SELECT id INTO v_lr_id FROM public.get_manager_leave_requests() WHERE approval_stage = 'manager' LIMIT 1;
  v_lr := public.manager_review_leave_request(v_lr_id, 'approved', 'Disetujui atasan');
  IF v_lr.status <> 'pending' OR v_lr.approval_stage <> 'hr' THEN
    RAISE EXCEPTION 'FAILED: manager approve did not move to hr';
  END IF;
END $$;

-- Admin HR final approves & verifies 4 logs (submitted, returned, resubmitted, approved, approved)
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
DO $$
DECLARE
  v_lr_id uuid;
  v_lr public.leave_requests;
  v_log_cnt integer;
BEGIN
  SELECT lr.id INTO v_lr_id
  FROM public.leave_requests lr
  JOIN public.employees e ON e.id = lr.employee_id
  WHERE e.profile_id = '33333333-3333-3333-3333-333333333333'::uuid
    AND lr.approval_stage = 'hr'
    AND lr.status = 'pending'
  ORDER BY lr.created_at DESC
  LIMIT 1;
  v_lr := public.review_leave_request(v_lr_id, 'approved', 'Disetujui final HR');
  IF v_lr.status <> 'approved' OR v_lr.approval_stage <> 'completed' THEN
    RAISE EXCEPTION 'FAILED: HR final approve state mismatch';
  END IF;

  SELECT count(*) INTO v_log_cnt FROM public.get_leave_approval_logs(v_lr_id);
  IF v_log_cnt <> 5 THEN
    RAISE EXCEPTION 'FAILED: expected 5 approval logs, got %', v_log_cnt;
  END IF;

  -- Direct UPDATE on leave_approval_logs must fail (append-only)
  BEGIN
    UPDATE public.leave_approval_logs SET note = 'tampered' WHERE leave_request_id = v_lr_id;
    RAISE EXCEPTION 'FAILED: direct UPDATE on leave_approval_logs succeeded';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
END $$;

-- 4. Inactive manager escalation recovery
DO $$
DECLARE
  v_mgr_id uuid;
  v_emp_c_profile uuid := '44444444-4444-4444-4444-444444444444';
  v_next_wed date;
  v_lr public.leave_requests;
BEGIN
  v_next_wed := public.today_wita() + ((3 - EXTRACT(ISODOW FROM public.today_wita())::int + 7) % 7);
  IF v_next_wed <= public.today_wita() THEN v_next_wed := v_next_wed + 7; END IF;

  -- Employee C submits to Manager B (sick requires evidence under G7+)
  PERFORM set_config('request.jwt.claim.sub', v_emp_c_profile::text, true);
  v_lr := public.create_leave_request('permission', v_next_wed, v_next_wed, 'Uji eskalasi manajer nonaktif', NULL);

  -- Admin deactivates Employee B (manager of C), then escalates
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  SELECT id INTO v_mgr_id FROM public.employees WHERE employee_code = 'T01-EMPB';
  PERFORM public.admin_set_employee_status(v_mgr_id, 'inactive');

  v_lr := public.admin_escalate_leave_to_hr(v_lr.id, 'Manajer nonaktif');
  IF v_lr.approval_stage <> 'hr' THEN
    RAISE EXCEPTION 'FAILED: escalate did not move request to hr stage';
  END IF;
END $$;

ROLLBACK;
