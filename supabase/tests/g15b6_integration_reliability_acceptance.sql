-- =============================================================================
-- G15-B.6 Phase A — SQL Acceptance Suite (0034 Enterprise Integration & Reliability)
-- Runs cleanly inside BEGIN ... ROLLBACK (zero persistent mutation).
-- =============================================================================
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_hq uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_sg uuid := '535ee645-5f93-4c1c-9d59-d2975fbd4f8f'::uuid;
  v_p1 uuid := '4f1a514a-0d15-4178-93b1-d16df61efae4'::uuid;
  v_p7 uuid := '55cb434b-3133-491a-82e1-96f1577c9e1e'::uuid;
  v_ep_hq public.integration_webhook_endpoints;
  v_ep_sg public.integration_webhook_endpoints;
  v_emit1 jsonb;
  v_emit2 jsonb;
  v_evt_id uuid;
  v_claimed public.integration_outbox_events;
  v_res public.integration_outbox_events;
  v_attempts integer;
  v_key_res jsonb;
  v_raw_key text;
  v_key_id uuid;
  v_key_prefix text;
  v_key_hash text;
  v_ver jsonb;
  v_audit public.system_reliability_audits;
  v_err text;
  v_cnt integer;
BEGIN
  -- Impersonate P1 (PI-HQ Admin)
  PERFORM set_config('request.jwt.claim.sub', v_p1::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_p1::text, 'role', 'authenticated')::text, true);

  -- ---------------------------------------------------------------------------
  -- T01: SSRF Protection & Webhook Endpoint Validation
  -- ---------------------------------------------------------------------------
  BEGIN
    PERFORM public.upsert_webhook_endpoint(v_hq, 'Bad SSRF', 'http://169.254.169.254/latest/meta-data/', ARRAY['payroll.finalized']);
    RAISE EXCEPTION 'T01 FAILED: SSRF metadata URL should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    IF v_err NOT LIKE '%SSRF_BLOCKED%' THEN
      RAISE EXCEPTION 'T01 FAILED: Unexpected error on SSRF URL: %', v_err;
    END IF;
  END;

  BEGIN
    PERFORM public.upsert_webhook_endpoint(v_hq, 'Plain HTTP', 'http://external.example.com/hook', ARRAY['payroll.finalized']);
    RAISE EXCEPTION 'T01 FAILED: Non-HTTPS non-loopback URL should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    IF v_err NOT LIKE '%INVALID_WEBHOOK_URL%' THEN
      RAISE EXCEPTION 'T01 FAILED: Unexpected error on non-HTTPS URL: %', v_err;
    END IF;
  END;

  v_ep_hq := public.upsert_webhook_endpoint(v_hq, 'HQ Local Sim Hook', 'http://127.0.0.1:9999/webhook-sim', ARRAY['payroll.finalized', 'employee.offboarded'], 3, true, NULL);
  IF v_ep_hq.id IS NULL OR char_length(v_ep_hq.secret_sha256) <> 64 THEN
    RAISE EXCEPTION 'T01 FAILED: Valid webhook endpoint creation failed';
  END IF;
  RAISE NOTICE 'PASS T01_SSRF_AND_WEBHOOK_VALIDATION';

  -- ---------------------------------------------------------------------------
  -- T02: Idempotent Enqueue (emit_integration_event)
  -- ---------------------------------------------------------------------------
  v_emit1 := public.emit_integration_event(
    v_hq, 'payroll.finalized', 'payroll_period', '0a761850-810c-4588-a9d4-dfd7d24098f8'::uuid,
    jsonb_build_object('period', '2026-11', 'net', 28250000), 'SQL-T02-IDEM-01'
  );
  v_emit2 := public.emit_integration_event(
    v_hq, 'payroll.finalized', 'payroll_period', '0a761850-810c-4588-a9d4-dfd7d24098f8'::uuid,
    jsonb_build_object('period', '2026-11', 'net', 28250000), 'SQL-T02-IDEM-01'
  );
  v_evt_id := (v_emit1->>'event_id')::uuid;
  SELECT COUNT(*) INTO v_cnt FROM public.integration_outbox_events WHERE company_id = v_hq AND idempotency_key = 'SQL-T02-IDEM-01';
  IF (v_emit1->>'replayed')::boolean <> false OR (v_emit2->>'replayed')::boolean <> true OR v_cnt <> 1 OR char_length(v_emit1->>'signature_sha256') <> 64 THEN
    RAISE EXCEPTION 'T02 FAILED: Idempotent enqueue mismatch (% / % / cnt=%)', v_emit1, v_emit2, v_cnt;
  END IF;
  RAISE NOTICE 'PASS T02_IDEMPOTENT_ENQUEUE';

  -- ---------------------------------------------------------------------------
  -- T03: Claim -> Fail x3 -> Dead-Letter Escalation + Immutable Delivery Log
  -- ---------------------------------------------------------------------------
  SELECT * INTO v_claimed FROM public.claim_outbox_events_for_delivery(v_hq, 5) WHERE id = v_evt_id;
  IF v_claimed.id IS NULL OR v_claimed.status <> 'processing' THEN
    RAISE EXCEPTION 'T03 FAILED: Claim did not return processing event';
  END IF;

  -- Fail 1 -> retrying (backoff)
  v_res := public.record_outbox_delivery_result(v_evt_id, v_ep_hq.id, false, 502, 120, 'Bad Gateway 1');
  IF v_res.status <> 'retrying' OR v_res.attempt_count <> 1 OR v_res.next_attempt_at <= now() THEN
    RAISE EXCEPTION 'T03 FAILED: Attempt 1 expected retrying with future backoff, got %', v_res.status;
  END IF;

  -- Fail 2 -> retrying (longer backoff)
  v_res := public.record_outbox_delivery_result(v_evt_id, v_ep_hq.id, false, 503, 140, 'Service Unavailable 2');
  IF v_res.status <> 'retrying' OR v_res.attempt_count <> 2 THEN
    RAISE EXCEPTION 'T03 FAILED: Attempt 2 expected retrying, got %', v_res.status;
  END IF;

  -- Fail 3 -> dead_letter
  v_res := public.record_outbox_delivery_result(v_evt_id, v_ep_hq.id, false, 504, 250, 'Gateway Timeout 3');
  IF v_res.status <> 'dead_letter' OR v_res.attempt_count <> 3 THEN
    RAISE EXCEPTION 'T03 FAILED: Attempt 3 expected dead_letter, got % (attempt=%)', v_res.status, v_res.attempt_count;
  END IF;

  SELECT COUNT(*) INTO v_attempts FROM public.integration_delivery_attempts WHERE event_id = v_evt_id;
  IF v_attempts <> 3 THEN
    RAISE EXCEPTION 'T03 FAILED: Expected 3 immutable delivery attempts, got %', v_attempts;
  END IF;

  -- Verify delivery attempts log is append-only immutable
  BEGIN
    UPDATE public.integration_delivery_attempts SET http_status = 200 WHERE event_id = v_evt_id;
    RAISE EXCEPTION 'T03 FAILED: Delivery attempt UPDATE should be blocked';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%DELIVERY_LOG_IMMUTABLE%' THEN
      RAISE EXCEPTION 'T03 FAILED: Unexpected immutability error: %', SQLERRM;
    END IF;
  END;
  RAISE NOTICE 'PASS T03_CLAIM_RETRY_DEAD_LETTER_AND_IMMUTABLE_LOG';

  -- ---------------------------------------------------------------------------
  -- T04: Reliability Audit detects degraded when dead-letter > 0, then healthy after replay & delivery
  -- ---------------------------------------------------------------------------
  v_audit := public.run_system_reliability_audit(v_hq);
  IF v_audit.overall_status <> 'degraded' OR v_audit.dead_letter_count < 1 OR v_audit.rls_coverage_pct <> 100.00 OR v_audit.secdef_safe_pct <> 100.00 THEN
    RAISE EXCEPTION 'T04 FAILED: Expected degraded audit with 100%% RLS/SECDEF, got status=%, dlq=%, rls=%, secdef=%',
      v_audit.overall_status, v_audit.dead_letter_count, v_audit.rls_coverage_pct, v_audit.secdef_safe_pct;
  END IF;
  RAISE NOTICE 'PASS T04_RELIABILITY_AUDIT_DEGRADED_ON_DLQ';

  -- ---------------------------------------------------------------------------
  -- T05: Dead-Letter Replay Validation -> Reclaim -> Delivered
  -- ---------------------------------------------------------------------------
  BEGIN
    PERFORM public.replay_dead_letter_event(v_evt_id, 'abc');
    RAISE EXCEPTION 'T05 FAILED: Short replay reason should be rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%INVALID_REPLAY_REASON%' THEN
      RAISE EXCEPTION 'T05 FAILED: Unexpected error on short reason: %', SQLERRM;
    END IF;
  END;

  v_res := public.replay_dead_letter_event(v_evt_id, 'Endpoint pulih pasca perbaikan timeout');
  IF v_res.status <> 'pending' OR v_res.attempt_count <> 0 THEN
    RAISE EXCEPTION 'T05 FAILED: Replay expected pending & attempt_count=0, got % / %', v_res.status, v_res.attempt_count;
  END IF;

  SELECT * INTO v_claimed FROM public.claim_outbox_events_for_delivery(v_hq, 5) WHERE id = v_evt_id;
  v_res := public.record_outbox_delivery_result(v_evt_id, v_ep_hq.id, true, 200, 42, NULL);
  IF v_res.status <> 'delivered' THEN
    RAISE EXCEPTION 'T05 FAILED: Expected delivered after replay, got %', v_res.status;
  END IF;

  v_audit := public.run_system_reliability_audit(v_hq);
  IF v_audit.overall_status <> 'healthy' OR v_audit.dead_letter_count <> 0 THEN
    RAISE EXCEPTION 'T05 FAILED: Expected healthy audit after DLQ resolved, got % (dlq=%)', v_audit.overall_status, v_audit.dead_letter_count;
  END IF;
  RAISE NOTICE 'PASS T05_REPLAY_AND_RELIABILITY_HEALTHY';

  -- ---------------------------------------------------------------------------
  -- T06: Synthetic API Key Issue / Zero Plaintext / Verify Scope / Revoke
  -- ---------------------------------------------------------------------------
  v_key_res := public.issue_synthetic_api_key(v_hq, 'ERP Payroll Sync Sim', ARRAY['payroll.read', 'outbox.consume'], 120, 30);
  v_raw_key := v_key_res->>'synthetic_key';
  v_key_id := (v_key_res->>'id')::uuid;
  v_key_prefix := v_key_res->>'key_prefix';
  v_key_hash := v_key_res->>'key_hash_sha256';

  IF v_raw_key NOT LIKE 'pi_sim_%' OR char_length(v_key_hash) <> 64 OR v_key_prefix = v_raw_key THEN
    RAISE EXCEPTION 'T06 FAILED: Synthetic key format or prefix invalid';
  END IF;

  -- Verify ZERO plaintext stored in integration_api_keys
  SELECT COUNT(*) INTO v_cnt
  FROM public.integration_api_keys
  WHERE id = v_key_id AND (key_prefix = v_raw_key OR key_name = v_raw_key OR key_hash_sha256 = v_raw_key);
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'T06 FAILED: Plaintext key leaked into DB table';
  END IF;

  -- Verify valid scope
  v_ver := public.verify_synthetic_api_key(v_key_prefix, v_key_hash, 'payroll.read');
  IF (v_ver->>'valid')::boolean <> true THEN
    RAISE EXCEPTION 'T06 FAILED: Valid API key verification failed: %', v_ver;
  END IF;

  -- Verify insufficient scope rejected
  v_ver := public.verify_synthetic_api_key(v_key_prefix, v_key_hash, 'admin.delete');
  IF (v_ver->>'valid')::boolean <> false OR (v_ver->>'reason') <> 'INSUFFICIENT_SCOPE' THEN
    RAISE EXCEPTION 'T06 FAILED: Insufficient scope not rejected: %', v_ver;
  END IF;

  -- Revoke & verify KEY_REVOKED
  PERFORM public.revoke_synthetic_api_key(v_key_id);
  v_ver := public.verify_synthetic_api_key(v_key_prefix, v_key_hash, 'payroll.read');
  IF (v_ver->>'valid')::boolean <> false OR (v_ver->>'reason') <> 'KEY_REVOKED' THEN
    RAISE EXCEPTION 'T06 FAILED: Revoked key not rejected: %', v_ver;
  END IF;
  RAISE NOTICE 'PASS T06_API_KEY_ZERO_PLAINTEXT_SCOPE_REVOKE';

  -- ---------------------------------------------------------------------------
  -- T07: Cross-Company Endpoint Reference Blocked in record_outbox_delivery_result
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_p7::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_p7::text, 'role', 'authenticated')::text, true);
  v_ep_sg := public.upsert_webhook_endpoint(v_sg, 'SG Hook', 'https://hooks.sg.demo.local/hris', ARRAY['payroll.finalized'], 3, true, NULL);

  PERFORM set_config('request.jwt.claim.sub', v_p1::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_p1::text, 'role', 'authenticated')::text, true);
  v_emit1 := public.emit_integration_event(v_hq, 'payroll.finalized', 'payroll_period', '0a761850-810c-4588-a9d4-dfd7d24098f8'::uuid, '{}'::jsonb, 'SQL-T07-CROSS');
  BEGIN
    PERFORM public.record_outbox_delivery_result((v_emit1->>'event_id')::uuid, v_ep_sg.id, true, 200, 10, NULL);
    RAISE EXCEPTION 'T07 FAILED: Cross-company webhook endpoint reference should have been blocked';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%CROSS_COMPANY_FORBIDDEN%' THEN
      RAISE EXCEPTION 'T07 FAILED: Unexpected cross-company error: %', SQLERRM;
    END IF;
  END;
  RAISE NOTICE 'PASS T07_CROSS_COMPANY_ENDPOINT_BLOCKED';

  -- ---------------------------------------------------------------------------
  -- T08: Catalog Invariants (RLS 100%, SECDEF safe 100%, Private Buckets 4, Unvalidated 0)
  -- ---------------------------------------------------------------------------
  IF v_audit.rls_coverage_pct <> 100.00
     OR v_audit.secdef_safe_pct <> 100.00
     OR v_audit.private_buckets_count <> 4
     OR v_audit.unvalidated_constraints_count <> 0 THEN
    RAISE EXCEPTION 'T08 FAILED: Catalog invariant regression: %', v_audit;
  END IF;
  RAISE NOTICE 'PASS T08_CATALOG_INVARIANTS_100PCT';
END;
$$;

ROLLBACK;
