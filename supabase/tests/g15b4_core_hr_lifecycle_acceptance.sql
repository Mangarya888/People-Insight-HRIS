-- =============================================================================
-- G15-B.4 Batch 1 SQL Acceptance Test (M01-M04 + EXP-1..3)
-- Runs entirely inside a transaction and rolls back cleanly (zero DB pollution).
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
  v_emp2 record;
  v_sg_emp record;
  v_sg_dept uuid;
  v_hq_dept uuid;
  v_sg_branch uuid;
  v_sg_pos uuid;
  v_sg_grade uuid;
  v_hq_pos uuid;
  v_new_emp_id uuid;
  v_new_person_id uuid;
  v_res jsonb;
  v_inv1 uuid;
  v_inv2 uuid;
  v_doc_count_before bigint;
  v_doc_count_after bigint;
  v_err boolean;
  v_msg text;
  v_batch_count bigint;
  v_row_count bigint;
  v_hc record;
BEGIN
  SELECT id INTO v_super_uid FROM auth.users WHERE email = 'super.e2e@peopleinsight.local';
  SELECT * INTO v_emp1 FROM public.employees WHERE employee_code = 'PI-001' AND company_id = v_hq;
  SELECT * INTO v_emp2 FROM public.employees WHERE employee_code = 'PI-002' AND company_id = v_hq;
  SELECT * INTO v_sg_emp FROM public.employees WHERE employee_code = 'SG-001' AND company_id = v_sg;
  SELECT id INTO v_hq_dept FROM public.departments WHERE company_id = v_hq AND is_active = true LIMIT 1;
  SELECT id INTO v_sg_dept FROM public.departments WHERE company_id = v_sg AND is_active = true LIMIT 1;

  -- Ensure test fixture SG branch/pos/grade exist inside transaction
  INSERT INTO public.branches (company_id, code, name, timezone, is_headquarters, is_active)
  VALUES (v_sg, 'SG-TEST-BR', 'SG Test Branch', 'Asia/Singapore', false, true)
  RETURNING id INTO v_sg_branch;

  INSERT INTO public.job_grades (company_id, code, name, grade_level, is_active)
  VALUES (v_sg, 'SG-TEST-G1', 'SG Test Grade', 1, true)
  RETURNING id INTO v_sg_grade;

  INSERT INTO public.job_positions (company_id, code, title, department_id, job_grade_id, employment_classification, is_active)
  VALUES (v_sg, 'SG-TEST-P1', 'SG Test Position', v_sg_dept, v_sg_grade, 'staff', true)
  RETURNING id INTO v_sg_pos;

  INSERT INTO public.job_positions (company_id, code, title, department_id, employment_classification, is_active)
  VALUES (v_hq, 'HQ-TEST-P1', 'HQ Test Position', v_hq_dept, 'staff', true)
  RETURNING id INTO v_hq_pos;

  -- T1: Cross-company home_branch_id on employees
  v_err := false;
  BEGIN
    UPDATE public.employees SET home_branch_id = v_sg_branch WHERE id = v_emp1.id;
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T01_EMP_CROSS_BRANCH', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T2: Cross-company job_position_id on employees
  v_err := false; v_msg := NULL;
  BEGIN
    UPDATE public.employees SET job_position_id = v_sg_pos WHERE id = v_emp1.id;
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T02_EMP_CROSS_POS', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T3: Cross-company job_grade_id on employees
  v_err := false; v_msg := NULL;
  BEGIN
    UPDATE public.employees SET job_grade_id = v_sg_grade WHERE id = v_emp1.id;
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T03_EMP_CROSS_GRADE', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T4: Cross-company job_position_id on employee_assignments
  v_err := false; v_msg := NULL;
  BEGIN
    INSERT INTO public.employee_assignments (
      company_id, employee_id, assignment_type, department_id, job_position_id, position_title_snapshot, effective_from
    ) VALUES (
      v_hq, v_emp1.id, 'secondary', v_hq_dept, v_sg_pos, 'Cross Pos', '2026-12-01'
    );
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T04_ASSIGN_CROSS_POS', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T5: Cross-company job_grade_id on employee_assignments
  v_err := false; v_msg := NULL;
  BEGIN
    INSERT INTO public.employee_assignments (
      company_id, employee_id, assignment_type, department_id, job_grade_id, position_title_snapshot, effective_from
    ) VALUES (
      v_hq, v_emp1.id, 'secondary', v_hq_dept, v_sg_grade, 'Cross Grade', '2026-12-01'
    );
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%CROSS_COMPANY_FORBIDDEN%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T05_ASSIGN_CROSS_GRADE', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T6: EXP-1 Overlapping active contract rejected by GiST exclusion constraint
  v_err := false; v_msg := NULL;
  BEGIN
    INSERT INTO public.employee_contracts (
      company_id, person_id, employee_id, contract_number, contract_type, status, valid_from
    ) VALUES (
      v_hq, v_emp1.person_id, v_emp1.id, 'CTR-OVERLAP-TEST', 'contract', 'active', '2026-06-01'
    );
  EXCEPTION WHEN exclusion_violation THEN
    v_err := true;
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T06_CONTRACT_OVERLAP_REJECTED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T7: EXP-1 Adjacent half-open [valid_from, valid_to) contract & rehire history preserved
  INSERT INTO public.persons (company_id, group_id, person_code, full_name, is_active)
  SELECT v_hq, group_id, 'PER-REHIRE-TEST', 'Rehire Test Person', true
  FROM public.companies WHERE id = v_hq
  RETURNING id INTO v_new_person_id;

  INSERT INTO public.employees (
    company_id, person_id, employee_code, full_name, department_id, position, hire_date, employment_type, status
  ) VALUES (
    v_hq, v_new_person_id, 'PI-RH-01', 'Rehire Test Person', v_hq_dept, 'Staff', '2024-01-01', 'contract', 'active'
  ) RETURNING id INTO v_new_emp_id;

  INSERT INTO public.employee_contracts (
    company_id, person_id, employee_id, contract_number, contract_type, status, valid_from, valid_to
  ) VALUES (
    v_hq, v_new_person_id, v_new_emp_id, 'CTR-RH-01', 'contract', 'active', '2024-01-01', '2025-01-01'
  );
  INSERT INTO public.employee_contracts (
    company_id, person_id, employee_id, contract_number, contract_type, status, valid_from, valid_to, is_rehire
  ) VALUES (
    v_hq, v_new_person_id, v_new_emp_id, 'CTR-RH-02', 'permanent', 'active', '2025-01-01', NULL, true
  );
  INSERT INTO test_results VALUES ('T07_HALF_OPEN_ADJACENT_REHIRE', 'PASS', 'Adjacent [2024-01-01,2025-01-01) and [2025-01-01,inf) accepted');

  -- Set JWT context as Super Admin P0 for RPC tests
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_uid, 'role', 'authenticated')::text, true);

  -- T8: EXP-1 Group headcount RPC separates unique individuals vs total contracts
  SELECT * INTO v_hc FROM public.get_group_workforce_headcount('2026-12-25'::date) WHERE company_code = 'PI-HQ';
  INSERT INTO test_results VALUES (
    'T08_GROUP_HEADCOUNT_RPC',
    CASE WHEN v_hc.unique_active_individuals >= 5 AND v_hc.total_active_contracts >= v_hc.unique_active_individuals THEN 'PASS' ELSE 'FAIL' END,
    format('unique=%s contracts=%s emp_records=%s rehire=%s', v_hc.unique_active_individuals, v_hc.total_active_contracts, v_hc.active_employee_records, v_hc.rehire_contract_count)
  );

  -- T9: EXP-2 Preview detects circular manager hierarchy (emp1 -> emp2 -> emp1)
  v_res := public.preview_bulk_employee_transfer(
    v_hq, '2027-01-01'::date,
    jsonb_build_array(
      jsonb_build_object('employee_id', v_emp1.id, 'target_manager_id', v_emp2.id),
      jsonb_build_object('employee_id', v_emp2.id, 'target_manager_id', v_emp1.id)
    ),
    'cycle test'
  );
  INSERT INTO test_results VALUES (
    'T09_BULK_CYCLE_DETECTED',
    CASE WHEN (v_res->>'has_errors')::boolean = true AND v_res::text LIKE '%MANAGER_HIERARCHY_CYCLE%' THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T10: EXP-2 Preview detects cross-company department
  v_res := public.preview_bulk_employee_transfer(
    v_hq, '2027-01-01'::date,
    jsonb_build_array(
      jsonb_build_object('employee_id', v_emp1.id, 'target_department_id', v_sg_dept)
    ),
    'cross co dept test'
  );
  INSERT INTO test_results VALUES (
    'T10_BULK_CROSS_CO_DETECTED',
    CASE WHEN (v_res->>'has_errors')::boolean = true AND v_res::text LIKE '%CROSS_COMPANY_DEPT%' THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T11: EXP-2 Commit + idempotent replay (0 duplicates)
  v_res := public.commit_bulk_employee_transfer(
    v_hq, 'IDEM-B4-TEST-001', '2027-01-01'::date,
    jsonb_build_array(
      jsonb_build_object('employee_id', v_new_emp_id, 'target_job_position_id', v_hq_pos)
    ),
    NULL, 'valid commit'
  );
  v_err := COALESCE((v_res->>'replayed')::boolean, true) = false;
  v_res := public.commit_bulk_employee_transfer(
    v_hq, 'IDEM-B4-TEST-001', '2027-01-01'::date,
    jsonb_build_array(
      jsonb_build_object('employee_id', v_new_emp_id, 'target_job_position_id', v_hq_pos)
    ),
    NULL, 'valid commit replay'
  );
  SELECT count(*) INTO v_batch_count FROM public.employee_transfer_batches WHERE idempotency_key = 'IDEM-B4-TEST-001';
  INSERT INTO test_results VALUES (
    'T11_BULK_COMMIT_IDEMPOTENT',
    CASE WHEN v_err AND (v_res->>'replayed')::boolean = true AND v_batch_count = 1 THEN 'PASS' ELSE 'FAIL' END,
    format('replayed=%s batch_count=%s', v_res->>'replayed', v_batch_count)
  );

  -- T12: EXP-3 Invitation state machine (create -> send -> resend supersedes atomically)
  v_res := public.manage_employee_invitation('create', v_hq, v_new_emp_id, 'rehire.test@peopleinsight.local');
  v_inv1 := (v_res->>'invitation_id')::uuid;
  v_res := public.manage_employee_invitation('send', v_hq, v_new_emp_id, NULL, v_inv1);
  v_res := public.manage_employee_invitation('resend', v_hq, v_new_emp_id, 'rehire.test@peopleinsight.local');
  v_inv2 := (v_res->>'invitation_id')::uuid;
  SELECT count(*) INTO v_row_count FROM public.employee_invitations WHERE id = v_inv1 AND status = 'superseded' AND superseded_by_id = v_inv2;
  INSERT INTO test_results VALUES (
    'T12_INVITATION_RESEND_SUPERSEDES',
    CASE WHEN v_row_count = 1 AND (v_res->>'version')::int = 2 THEN 'PASS' ELSE 'FAIL' END,
    v_res::text
  );

  -- T13: EXP-3 Duplicate profile linking blocked
  v_err := false; v_msg := NULL;
  BEGIN
    PERFORM public.manage_employee_invitation('link', v_hq, v_new_emp_id, NULL, v_inv2, v_emp1.profile_id);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%DUPLICATE_PROFILE_LINK%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T13_INVITATION_DUP_PROFILE_BLOCKED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T14: EXP-3 Offboarding preserves documents & history
  SELECT count(*) INTO v_doc_count_before FROM public.employee_documents WHERE employee_id = v_emp1.id;
  v_res := public.offboard_employee_effective(v_hq, v_emp1.id, '2026-12-31'::date, 'Demo resignation test');
  SELECT count(*) INTO v_doc_count_after FROM public.employee_documents WHERE employee_id = v_emp1.id;
  INSERT INTO test_results VALUES (
    'T14_OFFBOARD_PRESERVES_HISTORY',
    CASE WHEN (v_res->>'status') = 'inactive' AND (v_res->>'revoked_memberships_count')::int >= 1 AND v_doc_count_before = v_doc_count_after THEN 'PASS' ELSE 'FAIL' END,
    format('res=%s docs_before=%s docs_after=%s', v_res::text, v_doc_count_before, v_doc_count_after)
  );

  -- Reset to postgres context for direct trigger integrity tests (M04)
  -- T15: M04 Reject path traversal
  v_err := false; v_msg := NULL;
  BEGIN
    INSERT INTO public.employee_documents (company_id, employee_id, document_type, version, storage_path, mime_type, size_bytes)
    VALUES (v_hq, v_emp2.id, 'cv', 99, v_emp2.profile_id::text || '/../evil.pdf', 'application/pdf', 1024);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%INVALID_DOCUMENT_PATH%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T15_DOC_TRAVERSAL_BLOCKED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T16: M04 Reject MIME/extension mismatch
  v_err := false; v_msg := NULL;
  BEGIN
    INSERT INTO public.employee_documents (company_id, employee_id, document_type, version, storage_path, mime_type, size_bytes)
    VALUES (v_hq, v_emp2.id, 'cv', 98, v_emp2.profile_id::text || '/fake.jpg', 'application/pdf', 1024);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%MIME_EXTENSION_MISMATCH%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T16_DOC_MIME_EXT_BLOCKED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T17: M04 Reject cross-employee storage_path folder spoofing
  v_err := false; v_msg := NULL;
  BEGIN
    INSERT INTO public.employee_documents (company_id, employee_id, document_type, version, storage_path, mime_type, size_bytes)
    VALUES (v_hq, v_emp2.id, 'cv', 97, v_emp1.profile_id::text || '/spoofed.pdf', 'application/pdf', 1024);
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%DOCUMENT_OWNER_MISMATCH%');
    v_msg := SQLERRM;
  END;
  INSERT INTO test_results VALUES ('T17_DOC_OWNER_SPOOF_BLOCKED', CASE WHEN v_err THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_msg, 'no error'));

  -- T18: M04 Valid private document passes
  INSERT INTO public.employee_documents (company_id, employee_id, document_type, version, storage_path, mime_type, size_bytes)
  VALUES (v_hq, v_emp2.id, 'cv', 96, v_emp2.profile_id::text || '/valid_sample.pdf', 'application/pdf', 1024);
  INSERT INTO test_results VALUES ('T18_DOC_VALID_ACCEPTED', 'PASS', 'Valid owner prefix + matching .pdf extension accepted');
END;
$$;

SELECT test_id, status, detail FROM test_results ORDER BY test_id;
SELECT count(*) FILTER (WHERE status = 'PASS') AS passed, count(*) AS total FROM test_results;

ROLLBACK;
