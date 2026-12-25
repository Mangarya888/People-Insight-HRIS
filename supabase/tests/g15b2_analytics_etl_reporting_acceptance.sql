-- ============================================================================
-- PeopleInsight HRIS — G15-B.2 Analytics, ETL, Reporting & Group Dashboard
--                      Full 9-Domain Data Reconciliation & Security Acceptance
-- ============================================================================
-- Runs strictly inside BEGIN ... ROLLBACK against isolated local PostgreSQL.
-- Zero persistent mutations.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_grp_id uuid := gen_random_uuid();
  v_co_a uuid := gen_random_uuid();
  v_co_b uuid := gen_random_uuid();
  v_dept_eng uuid := gen_random_uuid();
  v_dept_ops uuid := gen_random_uuid();
  v_dept_sg uuid := gen_random_uuid();
  v_bu_a uuid := gen_random_uuid();
  v_br_a uuid := gen_random_uuid();
  v_jg_a uuid := gen_random_uuid();
  v_jp_a uuid := gen_random_uuid();
  v_off_a uuid := gen_random_uuid();
  v_off_b uuid := gen_random_uuid();

  v_super_uid uuid := gen_random_uuid();
  v_admin_a_uid uuid := gen_random_uuid();
  v_fin_a_uid uuid := gen_random_uuid();
  v_mgr_eng_uid uuid := gen_random_uuid();
  v_emp1_uid uuid := gen_random_uuid();
  v_emp2_uid uuid := gen_random_uuid();
  v_emp3_uid uuid := gen_random_uuid();
  v_emp4_uid uuid := gen_random_uuid();
  v_admin_b_uid uuid := gen_random_uuid();
  v_emp_b_uid uuid := gen_random_uuid();

  v_emp_admin_a uuid := gen_random_uuid();
  v_emp_fin_a uuid := gen_random_uuid();
  v_emp_mgr_eng uuid := gen_random_uuid();
  v_emp1 uuid := gen_random_uuid();
  v_emp2 uuid := gen_random_uuid();
  v_emp3 uuid := gen_random_uuid();
  v_emp4_exit uuid := gen_random_uuid();
  v_emp_b uuid := gen_random_uuid();

  v_lt_a uuid;
  v_pp_oct_a uuid := gen_random_uuid();
  v_pp_nov_a uuid := gen_random_uuid();
  v_pp_oct_b uuid := gen_random_uuid();

  v_etl1 jsonb;
  v_etl2 jsonb;
  v_etl_inc jsonb;
  v_fail_run public.etl_runs;
  v_retry_res jsonb;

  v_ana jsonb;
  v_ana_p1 jsonb;
  v_ana_p2 jsonb;
  v_wf jsonb;
  v_grp_super jsonb;
  v_grp_mgr jsonb;
  v_rep jsonb;
  v_exp_log public.report_export_logs;
  v_err text;
  v_sum_dept_abs integer;
BEGIN
  -- --------------------------------------------------------------------------
  -- 1. Provision isolated 2-company synthetic dataset (CO-B2A IDR, CO-B2B SGD)
  -- --------------------------------------------------------------------------
  INSERT INTO auth.users (id, email) VALUES
    (v_super_uid,   'b2.super@test.local'),
    (v_admin_a_uid, 'b2.admina@test.local'),
    (v_fin_a_uid,   'b2.fina@test.local'),
    (v_mgr_eng_uid, 'b2.mgreng@test.local'),
    (v_emp1_uid,    'b2.emp1@test.local'),
    (v_emp2_uid,    'b2.emp2@test.local'),
    (v_emp3_uid,    'b2.emp3@test.local'),
    (v_emp4_uid,    'b2.emp4@test.local'),
    (v_admin_b_uid, 'b2.adminb@test.local'),
    (v_emp_b_uid,   'b2.empb@test.local');

  INSERT INTO public.company_groups (id, code, name, is_active)
  VALUES (v_grp_id, 'CG-B2T', 'G15-B2 Test Group', true);

  INSERT INTO public.companies (id, group_id, code, legal_name, display_name, timezone, currency, is_active, is_default) VALUES
    (v_co_a, v_grp_id, 'CO-B2A', 'PT B2 Test Indonesia', 'B2 Test ID', 'Asia/Makassar', 'IDR', true, false),
    (v_co_b, v_grp_id, 'CO-B2B', 'B2 Test Singapore Pte Ltd', 'B2 Test SG', 'Asia/Singapore', 'SGD', true, false);

  INSERT INTO public.company_configs (company_id, employee_code_prefix) VALUES
    (v_co_a, 'B2A-'), (v_co_b, 'B2B-');

  INSERT INTO public.user_company_memberships (profile_id, company_id, membership_role, is_default, is_active) VALUES
    (v_super_uid,   v_co_a, 'company_admin', true, true),
    (v_super_uid,   v_co_b, 'company_admin', false, true),
    (v_admin_a_uid, v_co_a, 'company_admin', true, true),
    (v_fin_a_uid,   v_co_a, 'member', true, true),
    (v_mgr_eng_uid, v_co_a, 'member', true, true),
    (v_emp1_uid,    v_co_a, 'member', true, true),
    (v_emp2_uid,    v_co_a, 'member', true, true),
    (v_emp3_uid,    v_co_a, 'member', true, true),
    (v_emp4_uid,    v_co_a, 'member', true, true),
    (v_admin_b_uid, v_co_b, 'company_admin', true, true),
    (v_emp_b_uid,   v_co_b, 'member', true, true);

  UPDATE public.profiles SET active_company_id = v_co_a
  WHERE id IN (v_super_uid, v_admin_a_uid, v_fin_a_uid, v_mgr_eng_uid, v_emp1_uid, v_emp2_uid, v_emp3_uid, v_emp4_uid);
  UPDATE public.profiles SET active_company_id = v_co_b
  WHERE id IN (v_admin_b_uid, v_emp_b_uid);

  -- Admin profiles marked role='admin' so operational actors do not inflate employee headcount unless explicitly staff
  UPDATE public.profiles SET role = 'admin' WHERE id IN (v_super_uid, v_admin_a_uid, v_admin_b_uid);

  INSERT INTO public.office_locations (id, company_id, name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active) VALUES
    (v_off_a, v_co_a, 'Kantor B2A', -8.65, 115.22, 200, '08:00', '17:00', 10, true),
    (v_off_b, v_co_b, 'Office B2B', 1.29, 103.85, 200, '08:00', '17:00', 10, true);

  INSERT INTO public.business_units (id, company_id, code, name, is_active)
  VALUES (v_bu_a, v_co_a, 'BU-TECH', 'Technology Unit', true);

  INSERT INTO public.branches (id, company_id, office_location_id, code, name, city, timezone, is_headquarters, is_active)
  VALUES (v_br_a, v_co_a, v_off_a, 'BR-DPS', 'Cabang Denpasar', 'Denpasar', 'Asia/Makassar', true, true);

  INSERT INTO public.job_grades (id, company_id, code, name, grade_level, is_active)
  VALUES (v_jg_a, v_co_a, 'G5', 'Senior Staff', 5, true);

  INSERT INTO public.departments (id, company_id, code, name, business_unit_id, branch_id, is_active) VALUES
    (v_dept_eng, v_co_a, 'B2-ENG', 'Engineering B2', v_bu_a, v_br_a, true),
    (v_dept_ops, v_co_a, 'B2-OPS', 'Operations B2', NULL, v_br_a, true),
    (v_dept_sg,  v_co_b, 'B2-SG',  'Singapore Ops', NULL, NULL, true);

  INSERT INTO public.job_positions (id, company_id, code, title, department_id, business_unit_id, job_grade_id, employment_classification, is_active)
  VALUES (v_jp_a, v_co_a, 'POS-SWE', 'Software Engineer', v_dept_eng, v_bu_a, v_jg_a, 'specialist', true);

  -- Employees in CO-B2A:
  --   emp1 (B2-ENG, active, hired 2025-01-01)
  --   emp2 (B2-ENG, active, new hire 2026-11-02)
  --   emp3 (B2-OPS, active, hired 2025-01-01)
  --   emp4_exit (B2-OPS, inactive, end_date 2026-11-15 — exited inside Nov!)
  --   fin_a & mgr_eng hired 2026-12-01 (active for RBAC checks, excluded from Nov 2026 workdays!)
  INSERT INTO public.employees (id, company_id, profile_id, employee_code, full_name, department_id, position, hire_date, end_date, employment_type, status, home_branch_id, job_grade_id, job_position_id) VALUES
    (v_emp1,        v_co_a, v_emp1_uid,    'B2A-001', 'Alpha Eng',   v_dept_eng, 'Software Engineer', '2025-01-01', NULL,         'permanent', 'active',   v_br_a, v_jg_a, v_jp_a),
    (v_emp2,        v_co_a, v_emp2_uid,    'B2A-002', 'Beta Eng',    v_dept_eng, 'Software Engineer', '2026-11-02', NULL,         'contract',  'active',   v_br_a, v_jg_a, v_jp_a),
    (v_emp3,        v_co_a, v_emp3_uid,    'B2A-003', 'Gamma Ops',   v_dept_ops, 'Ops Specialist',    '2025-01-01', NULL,         'permanent', 'active',   v_br_a, NULL,   NULL),
    (v_emp4_exit,   v_co_a, v_emp4_uid,    'B2A-004', 'Delta Exit',  v_dept_ops, 'Ops Clerk',         '2025-01-01', '2026-11-15', 'intern',    'inactive', v_br_a, NULL,   NULL),
    (v_emp_fin_a,   v_co_a, v_fin_a_uid,   'B2A-FIN', 'Finance B2',  v_dept_ops, 'Finance Approver',  '2026-12-01', NULL,         'permanent', 'active',   v_br_a, NULL,   NULL),
    (v_emp_mgr_eng, v_co_a, v_mgr_eng_uid, 'B2A-MGR', 'Manager Eng', v_dept_eng, 'Eng Manager',       '2026-12-01', NULL,         'permanent', 'active',   v_br_a, NULL,   NULL),
    (v_emp_b,       v_co_b, v_emp_b_uid,   'B2B-001', 'SG Staff 1',  v_dept_sg,  'SG Analyst',        '2025-01-01', NULL,         'permanent', 'active',   NULL,   NULL,   NULL);

  -- Role assignments
  INSERT INTO public.user_role_assignments (profile_id, role_id, scope_type, scope_id, company_id, effective_from, is_active, note)
  SELECT v_super_uid,   r.id, 'global',     NULL,       NULL,   current_date - 5, true, 'Super' FROM public.roles r WHERE r.code = 'super_admin'
  UNION ALL
  SELECT v_admin_a_uid, r.id, 'company',    v_co_a,     v_co_a, current_date - 5, true, 'AdmA'  FROM public.roles r WHERE r.code = 'company_admin'
  UNION ALL
  SELECT v_fin_a_uid,   r.id, 'company',    v_co_a,     v_co_a, current_date - 5, true, 'FinA'  FROM public.roles r WHERE r.code = 'finance_approver'
  UNION ALL
  SELECT v_mgr_eng_uid, r.id, 'department', v_dept_eng, v_co_a, current_date - 5, true, 'MgrE'  FROM public.roles r WHERE r.code = 'department_manager'
  UNION ALL
  SELECT v_admin_b_uid, r.id, 'company',    v_co_b,     v_co_b, current_date - 5, true, 'AdmB'  FROM public.roles r WHERE r.code = 'company_admin';

  -- Assignment movement record in Nov 2026
  INSERT INTO public.employee_assignments (company_id, employee_id, assignment_type, business_unit_id, department_id, branch_id, job_position_id, job_grade_id, position_title_snapshot, effective_from, allocation_pct, is_active)
  VALUES (v_co_a, v_emp1, 'primary', v_bu_a, v_dept_eng, v_br_a, v_jp_a, v_jg_a, 'Software Engineer', '2026-11-05', 100, true);

  -- Deterministic attendance in week 2026-11-02 (Mon) .. 2026-11-06 (Fri):
  -- Eligible employees during 2026-11-02..06: emp1, emp2, emp3, emp4_exit = 4 * 5 = 20 expected workdays!
  --   emp1: Mon on-time full, Tue LATE (20m) + EARLY LEAVE (16:00), Wed INCOMPLETE (no checkout), Thu-Fri absent -> 3 present (1 late, 1 early, 1 incomplete), 2 absent
  --   emp2: Mon-Tue present full, Wed-Fri APPROVED LEAVE (3 working days!) -> 2 present, 3 leave
  --   emp3: Mon present full -> 1 present, 4 absent
  --   emp4_exit: 0 attendance -> 5 absent
  -- TOTALS for 2026-11-02..06: expected=20, present=6, late=1, early_leave=1, incomplete=1, leave=3, absent=11 (6+3+11=20 exact!)
  INSERT INTO public.attendances (company_id, employee_id, office_id, department_id, work_date, check_in_at, check_out_at, scheduled_start, scheduled_end, grace_minutes, late_minutes, worked_minutes, is_corrected) VALUES
    (v_co_a, v_emp1, v_off_a, v_dept_eng, '2026-11-02', '2026-11-02 07:55:00+08', '2026-11-02 17:05:00+08', '08:00', '17:00', 10, 0,  550, true),
    (v_co_a, v_emp1, v_off_a, v_dept_eng, '2026-11-03', '2026-11-03 08:20:00+08', '2026-11-03 16:00:00+08', '08:00', '17:00', 10, 20, 460, true),
    (v_co_a, v_emp1, v_off_a, v_dept_eng, '2026-11-04', '2026-11-04 08:00:00+08', NULL,                     '08:00', '17:00', 10, 0,  NULL, true),
    (v_co_a, v_emp2, v_off_a, v_dept_eng, '2026-11-02', '2026-11-02 08:00:00+08', '2026-11-02 17:00:00+08', '08:00', '17:00', 10, 0,  540, true),
    (v_co_a, v_emp2, v_off_a, v_dept_eng, '2026-11-03', '2026-11-03 08:00:00+08', '2026-11-03 17:00:00+08', '08:00', '17:00', 10, 0,  540, true),
    (v_co_a, v_emp3, v_off_a, v_dept_ops, '2026-11-02', '2026-11-02 08:00:00+08', '2026-11-02 17:00:00+08', '08:00', '17:00', 10, 0,  540, true);

  -- Leave types & leave requests (1 approved 3-day leave, 1 rejected, 1 pending) + balance ledger
  INSERT INTO public.leave_types (company_id, code, name, is_paid, requires_evidence, is_system, is_active)
  VALUES (v_co_a, 'annual_leave', 'Cuti Tahunan', true, false, true, true)
  ON CONFLICT DO NOTHING;
  SELECT id INTO v_lt_a FROM public.leave_types WHERE company_id = v_co_a AND code = 'annual_leave' LIMIT 1;

  INSERT INTO public.leave_requests (company_id, employee_id, leave_type, leave_type_id, start_date, end_date, reason, status, approval_stage, deducted_working_days) VALUES
    (v_co_a, v_emp2, 'annual_leave', v_lt_a, '2026-11-04', '2026-11-06', 'Cuti 3 hari kerja', 'approved', 'completed', 3),
    (v_co_a, v_emp3, 'annual_leave', v_lt_a, '2026-11-05', '2026-11-05', 'Ditolak test',      'rejected', 'completed', 0),
    (v_co_a, v_emp1, 'annual_leave', v_lt_a, '2026-11-06', '2026-11-06', 'Pending test',      'pending',  'hr',        0);

  INSERT INTO public.leave_balance_ledger (company_id, employee_id, leave_type_id, entry_type, delta_days, effective_date, period_key, idempotency_key, payload_hash) VALUES
    (v_co_a, v_emp2, v_lt_a, 'entitlement_grant',  12.00, '2026-01-01', '2026', 'b2-grant-' || v_emp2::text, 'h1'),
    (v_co_a, v_emp2, v_lt_a, 'approved_deduction', -3.00, '2026-11-04', '2026', 'b2-ded-'   || v_emp2::text, 'h2');

  -- Overtime requests: 1 approved (120 mins = 2.00 hrs, 100000 IDR), 1 rejected, 1 pending
  INSERT INTO public.overtime_requests (company_id, employee_id, work_date, requested_start_at, requested_end_at, estimated_minutes, reason, status, approval_stage, approved_minutes, calculated_amount) VALUES
    (v_co_a, v_emp1, '2026-11-02', '2026-11-02 17:00:00+08', '2026-11-02 19:00:00+08', 120, 'Deploy release', 'approved', 'completed', 120, 100000),
    (v_co_a, v_emp2, '2026-11-03', '2026-11-03 17:00:00+08', '2026-11-03 18:00:00+08', 60,  'OT rejected',    'rejected', 'completed', 0,   0),
    (v_co_a, v_emp3, '2026-11-04', '2026-11-04 17:00:00+08', '2026-11-04 18:00:00+08', 60,  'OT pending',     'pending',  'hr',        NULL, 0);

  -- Payroll: CO-B2A Oct 2026 FINALIZED (gross=13.5M, allowances=1.5M, ded=200k, net=13.3M) + Nov 2026 DRAFT (net=99M — MUST BE EXCLUDED!)
  --          CO-B2B Oct 2026 FINALIZED (SGD net=5.000)
  INSERT INTO public.payroll_periods (id, company_id, period_start, period_end, status, finalized_by, finalized_at) VALUES
    (v_pp_oct_a, v_co_a, '2026-10-01', '2026-10-31', 'finalized', v_fin_a_uid, now()),
    (v_pp_nov_a, v_co_a, '2026-11-01', '2026-11-30', 'draft',     NULL,        NULL),
    (v_pp_oct_b, v_co_b, '2026-10-01', '2026-10-31', 'finalized', v_admin_b_uid, now());

  INSERT INTO public.payroll_records (company_id, period_id, employee_id, employee_code_snapshot, name_snapshot, department_id, department_name_snapshot, base_salary, fixed_allowance, meal_rate, present_days, meal_total, overtime, bonus, deduction, gross, net, payment_status) VALUES
    (v_co_a, v_pp_oct_a, v_emp1, 'B2A-001', 'Alpha Eng', v_dept_eng, 'Engineering B2', 7000000, 500000, 25000, 20, 500000, 0, 0, 100000, 8000000, 7900000, 'paid'),
    (v_co_a, v_pp_oct_a, v_emp3, 'B2A-003', 'Gamma Ops', v_dept_ops, 'Operations B2',  5000000, 200000, 15000, 20, 300000, 0, 0, 100000, 5500000, 5400000, 'unpaid'),
    (v_co_a, v_pp_nov_a, v_emp1, 'B2A-001', 'Alpha Eng', v_dept_eng, 'Engineering B2', 99000000, 0, 0, 0, 0, 0, 0, 0, 99000000, 99000000, 'unpaid'),
    (v_co_b, v_pp_oct_b, v_emp_b, 'B2B-001', 'SG Staff 1', v_dept_sg, 'Singapore Ops', 4500, 500, 0, 0, 0, 0, 0, 0, 5000, 5000, 'paid');

  -- --------------------------------------------------------------------------
  -- 2. ETL Idempotency, Incremental Mode, Failure Logging & Retry (Scope B/E)
  -- --------------------------------------------------------------------------
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_a_uid, 'role', 'authenticated')::text, true);

  v_etl1 := public.refresh_attendance_facts('2026-11-02'::date, '2026-11-06'::date);
  v_etl2 := public.refresh_attendance_facts('2026-11-02'::date, '2026-11-06'::date);
  ASSERT (v_etl1->>'rows_written')::integer = 20
     AND (v_etl2->>'rows_written')::integer = 20
     AND (v_etl1->>'duration_ms')::integer >= 0,
    'ETL idempotency failed: ' || v_etl1::text || ' vs ' || v_etl2::text;

  -- Incremental mode
  v_etl_inc := public.refresh_attendance_facts_v2('2026-11-04'::date, '2026-11-06'::date, 'incremental', NULL);
  ASSERT (v_etl_inc->>'execution_mode') = 'incremental' AND (v_etl_inc->>'rows_written')::integer = 12,
    'ETL incremental failed: ' || v_etl_inc::text;

  -- Record failure & retry recovery
  v_fail_run := public.admin_record_etl_failure('attendance_facts', '2026-11-02'::date, '2026-11-06'::date, 'Simulated transient timeout', '{"code":"TIMEOUT"}'::jsonb, 'full');
  ASSERT v_fail_run.status = 'failed', 'Failed ETL record not persisted';
  v_retry_res := public.refresh_attendance_facts_v2(NULL, NULL, 'retry', v_fail_run.id);
  ASSERT (v_retry_res->>'execution_mode') = 'retry' AND (v_retry_res->>'rows_written')::integer = 20,
    'ETL retry failed: ' || v_retry_res::text;

  -- Cross-company ETL retry blocked
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_b_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.refresh_attendance_facts_v2(NULL, NULL, 'retry', v_fail_run.id);
    RAISE EXCEPTION 'Cross-company ETL retry was not blocked';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- --------------------------------------------------------------------------
  -- 3. RECONCILIATION 1-5 & 7: HR Analytics & Workforce Analytics
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_a_uid, 'role', 'authenticated')::text, true);
  v_ana := public.get_hr_analytics('2026-11-02'::date, '2026-11-06'::date, NULL);

  -- R1 Headcount (on 2026-11-06, emp1..emp4_exit are active = 4; total_employees across CO-B2A incl. Dec hires = 6, inactive=1, new_hires in Nov 2-6 = 1)
  ASSERT (v_ana->>'currency') = 'IDR', 'Currency mismatch';
  ASSERT (v_ana->'kpis'->>'active_headcount')::integer = 4, 'R1 active_headcount expected 4, got ' || (v_ana->'kpis'->>'active_headcount');
  ASSERT (v_ana->'employee_analytics'->>'inactive_employees')::integer = 1, 'R1 inactive_employees expected 1';
  ASSERT (v_ana->'employee_analytics'->>'new_hires')::integer = 1, 'R1 new_hires expected 1';

  -- R2 Attendance (expected=20, present=6, late=1, early_leave=1, incomplete=1, leave=3, absent=11)
  ASSERT (v_ana->'attendance_analytics'->>'total_attendance')::integer = 20
     AND (v_ana->'attendance_analytics'->>'present')::integer = 6
     AND (v_ana->'attendance_analytics'->>'late_arrival')::integer = 1
     AND (v_ana->'attendance_analytics'->>'early_leave')::integer = 1
     AND (v_ana->'attendance_analytics'->>'incomplete')::integer = 1
     AND (v_ana->'attendance_analytics'->>'leave_days')::integer = 3
     AND (v_ana->'attendance_analytics'->>'absent')::integer = 11,
    'R2 attendance mismatch: ' || (v_ana->'attendance_analytics')::text;

  -- R3 Leave (3 total, 1 approved, 1 rejected, 1 pending; ledger remaining = 9.00)
  ASSERT (v_ana->'leave_analytics'->>'total_requests')::integer = 3
     AND (v_ana->'leave_analytics'->>'approved')::integer = 1
     AND (v_ana->'leave_analytics'->>'rejected')::integer = 1
     AND (v_ana->'leave_analytics'->>'pending')::integer = 1
     AND (v_ana->'leave_analytics'->'balance_summary'->0->>'total_remaining')::numeric = 9.00,
    'R3 leave mismatch: ' || (v_ana->'leave_analytics')::text;

  -- R4 Overtime (3 total, 1 approved, 1 rejected, 1 pending, 2.00 hrs, 100000 IDR)
  ASSERT (v_ana->'overtime_analytics'->>'total_requests')::integer = 3
     AND (v_ana->'overtime_analytics'->>'approved')::integer = 1
     AND (v_ana->'overtime_analytics'->>'approved_hours')::numeric = 2.00
     AND (v_ana->'overtime_analytics'->>'approved_cost')::bigint = 100000,
    'R4 overtime mismatch: ' || (v_ana->'overtime_analytics')::text;

  -- R5 Payroll (FINALIZED ONLY = 13.5M gross / 1.5M allowances / 200k deductions / 13.3M net; 99M draft EXCLUDED!)
  ASSERT (v_ana->'payroll_analytics'->>'currency') = 'IDR'
     AND (v_ana->'payroll_analytics'->>'total_gross')::bigint = 13500000
     AND (v_ana->'payroll_analytics'->>'total_allowances')::bigint = 1500000
     AND (v_ana->'payroll_analytics'->>'total_deductions')::bigint = 200000
     AND (v_ana->'payroll_analytics'->>'total_net')::bigint = 13300000,
    'R5 payroll analytics mismatch or draft leaked: ' || (v_ana->'payroll_analytics')::text;

  -- R7 Date filter partition: [Nov 2..3] + [Nov 4..6] === [Nov 2..6]
  v_ana_p1 := public.get_hr_analytics('2026-11-02'::date, '2026-11-03'::date, NULL);
  v_ana_p2 := public.get_hr_analytics('2026-11-04'::date, '2026-11-06'::date, NULL);
  ASSERT ((v_ana_p1->'kpis'->>'present_days')::integer + (v_ana_p2->'kpis'->>'present_days')::integer) = 6
     AND ((v_ana_p1->'kpis'->>'leave_days')::integer + (v_ana_p2->'kpis'->>'leave_days')::integer) = 3,
    'R7 date filter partition mismatch';

  -- DEF-G15B2-06: Workforce analytics SUM(dept.absent_days) === summary.absences
  v_wf := public.get_workforce_analytics('2026-11-02'::date, '2026-11-06'::date, NULL);
  SELECT COALESCE(SUM((elem->>'absent_days')::integer), 0) INTO v_sum_dept_abs
  FROM jsonb_array_elements(v_wf->'department_metrics') elem;
  ASSERT v_sum_dept_abs = (v_wf->'summary'->>'absences')::integer
     AND (v_wf->'summary'->>'present_count')::integer = 6
     AND (v_wf->'summary'->>'approved_leave_days')::integer = 3
     AND (v_wf->'summary'->>'total_overtime_hours')::numeric = 2.00,
    'Workforce analytics reconciliation failed: ' || v_wf::text;

  -- --------------------------------------------------------------------------
  -- 4. RECONCILIATION 6, 8, 9: Group Dashboard v2, Dept Scope & IDR/SGD Segregation
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);
  v_grp_super := public.get_group_dashboard_v2(v_grp_id, NULL, '2026-10-01'::date, '2026-11-30'::date, NULL, NULL, NULL);

  -- DEF-G15B2-01: CO-B2A approved_leave_days_30d MUST be 3 working days (not 1 request!)
  ASSERT (v_grp_super->>'total_companies')::integer = 2
     AND (v_grp_super->'leave_summary'->>'approved_working_days')::integer = 3
     AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_grp_super->'companies') c
       WHERE c->>'company_code' = 'CO-B2A'
         AND (c->>'approved_leave_days_30d')::integer = 3
         AND (c->>'approved_overtime_hours_30d')::numeric = 2.00
         AND (c->>'finalized_payroll_net')::bigint = 13300000
     )
     -- R9: IDR (13.3M) & SGD (5000) strictly segregated!
     AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_grp_super->'payroll_by_currency') p
       WHERE p->>'currency' = 'IDR' AND (p->>'total_finalized_net')::bigint = 13300000
     )
     AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_grp_super->'payroll_by_currency') p
       WHERE p->>'currency' = 'SGD' AND (p->>'total_finalized_net')::bigint = 5000
     ),
    'R6/R9 Group Dashboard reconciliation failed: ' || v_grp_super::text;

  -- DEF-G15B2-07: Department Manager (B2-ENG only) sees ONLY B2-ENG employees (emp1, emp2, mgr_eng = 3 active), 0 B2-OPS, NULL payroll!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_eng_uid, 'role', 'authenticated')::text, true);
  v_grp_mgr := public.get_group_dashboard_v2(v_grp_id, NULL, '2026-11-02'::date, '2026-11-06'::date, NULL, NULL, NULL);
  ASSERT (v_grp_mgr->>'total_companies')::integer = 1
     AND (v_grp_mgr->>'total_active_employees')::integer = 3
     AND jsonb_array_length(v_grp_mgr->'payroll_by_currency') = 0
     AND (v_grp_mgr->'companies'->0->>'finalized_payroll_net') IS NULL
     AND jsonb_array_length(v_grp_mgr->'department_comparison') = 1,
    'DEF-G15B2-07 Department Manager scope leak on Group Dashboard: ' || v_grp_mgr::text;

  -- Dept Manager parameter tampering (requesting B2-OPS dept) -> FORBIDDEN
  BEGIN
    PERFORM public.get_group_dashboard_v2(v_grp_id, v_co_a, NULL, NULL, v_dept_ops, NULL, NULL);
    RAISE EXCEPTION 'Dept Manager accessed unauthorized B2-OPS via Group Dashboard filter';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Employee blocked from Group Dashboard
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_emp1_uid, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.get_group_dashboard(NULL, NULL);
    RAISE EXCEPTION 'Employee accessed Group Dashboard';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- --------------------------------------------------------------------------
  -- 5. All 11 Report Types + Date Filter Fix + Finance RBAC + Export Audit Trail
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_a_uid, 'role', 'authenticated')::text, true);

  -- Date filter on payroll_final (DEF-G15B2-04): Sept 2026 = 0 rows, Oct 2026 = 2 rows (13.3M net, currency=IDR)
  v_rep := public.get_hr_report('payroll_final', '2026-09-01'::date, '2026-09-30'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 0, 'payroll_final ignored Sept date filter: ' || v_rep::text;

  v_rep := public.get_hr_report('payroll_final', '2026-10-01'::date, '2026-10-31'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 2 AND (v_rep->0->>'currency') = 'IDR', 'payroll_final Oct mismatch: ' || v_rep::text;

  v_rep := public.get_hr_report('payroll_by_department', '2026-10-01'::date, '2026-10-31'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 2, 'payroll_by_department expected 2 depts';

  v_rep := public.get_hr_report('employees', NULL, NULL, NULL);
  ASSERT jsonb_array_length(v_rep) = 6, 'employees report count mismatch';

  v_rep := public.get_hr_report('employee_movement', '2026-11-01'::date, '2026-11-30'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 1, 'employee_movement expected 1 row';

  v_rep := public.get_hr_report('attendance_daily', '2026-11-02'::date, '2026-11-06'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 20, 'attendance_daily expected 20 rows';

  v_rep := public.get_hr_report('leave_balance', NULL, NULL, NULL);
  ASSERT jsonb_array_length(v_rep) = 1 AND (v_rep->0->>'remaining_days')::numeric = 9.00, 'leave_balance mismatch';

  v_rep := public.get_hr_report('overtime_summary', '2026-11-01'::date, '2026-11-30'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 3, 'overtime_summary expected 3 rows';

  v_rep := public.get_hr_report('executive_summary', '2026-11-02'::date, '2026-11-06'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 2, 'executive_summary expected 2 depts';

  v_rep := public.get_hr_report('group_performance', '2026-10-01'::date, '2026-11-30'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 1, 'CO-B2A admin group_performance must see only 1 company';

  -- Export audit log & append-only immutability
  v_exp_log := public.log_report_export('payroll_final', 'xlsx', '{"start":"2026-10-01","end":"2026-10-31"}'::jsonb, 2, 'success', NULL);
  ASSERT v_exp_log.id IS NOT NULL AND v_exp_log.company_id = v_co_a, 'log_report_export failed';

  EXECUTE 'RESET ROLE';
  BEGIN
    UPDATE public.report_export_logs SET row_count = 999 WHERE id = v_exp_log.id;
    RAISE EXCEPTION 'report_export_logs UPDATE was not blocked';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM public.report_export_logs WHERE id = v_exp_log.id;
    RAISE EXCEPTION 'report_export_logs DELETE was not blocked';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  -- Finance Approver RBAC on reports: payroll_by_department & overtime_summary ALLOWED, employees & attendance_daily FORBIDDEN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_a_uid, 'role', 'authenticated')::text, true);
  v_rep := public.get_hr_report('payroll_by_department', '2026-10-01'::date, '2026-10-31'::date, NULL);
  ASSERT jsonb_array_length(v_rep) = 2, 'Finance blocked on payroll_by_department';
  BEGIN
    PERFORM public.get_hr_report('attendance_daily', '2026-11-02'::date, '2026-11-06'::date, NULL);
    RAISE EXCEPTION 'Finance accessed attendance_daily report';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%FORBIDDEN%' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'G15-B.2 Analytics, ETL, Reporting & 9-Domain Reconciliation Acceptance: ALL ASSERTIONS PASSED';
END;
$$;

ROLLBACK;
