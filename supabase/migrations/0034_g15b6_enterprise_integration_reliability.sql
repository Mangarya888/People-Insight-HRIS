-- =============================================================================
-- Migration 0034: G15-B.6 — Enterprise Integration & System Reliability
--                 (Transactional Outbox + DLQ, Scoped Synthetic API Keys,
--                  System Reliability & Invariant Audit)
-- =============================================================================
-- Scope:
--   - Pillar 1: integration_webhook_endpoints (SSRF-hardened URL validation),
--     integration_outbox_events (idempotent enqueue + SKIP LOCKED claiming +
--     exponential backoff + dead-letter escalation), integration_delivery_attempts
--     (append-only immutable audit log), and lifecycle RPCs.
--   - Pillar 2: integration_api_keys (zero plaintext storage — prefix + SHA-256
--     hash only) and issue/verify/revoke RPCs.
--   - Pillar 3: system_reliability_audits & run_system_reliability_audit RPC
--     computing live PostgreSQL security/catalog & outbox invariants.
--
-- Backward compatibility:
--   - Strictly additive; does not alter 0001-0033 or mutate existing data.
--   - All SECURITY DEFINER functions set search_path = ''.
--   - All new tables enable RLS + company_id + composite FKs; direct writes blocked.
--
-- Rollback notes (manual, non-destructive order if ever needed):
--   1. DROP FUNCTION: run_system_reliability_audit, verify_synthetic_api_key,
--      revoke_synthetic_api_key, issue_synthetic_api_key,
--      replay_dead_letter_event, record_outbox_delivery_result,
--      claim_outbox_events_for_delivery, emit_integration_event,
--      upsert_webhook_endpoint, prevent_delivery_attempt_mutation.
--   2. DROP TABLE: system_reliability_audits, integration_api_keys,
--      integration_delivery_attempts, integration_outbox_events,
--      integration_webhook_endpoints.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Pillar 1: Webhook Endpoints, Transactional Outbox & Delivery Attempts Log
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.integration_webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  target_url text NOT NULL
    CHECK (
      target_url ~* '^(https://[a-z0-9.-]+(:[0-9]+)?(/.*)?|http://127\.0\.0\.1(:[0-9]+)?(/.*)?)$'
      AND target_url !~* '(169\.254\.169\.254|169\.254\.|metadata\.google\.internal|100\.100\.100\.200)'
    ),
  secret_sha256 text NOT NULL CHECK (char_length(secret_sha256) = 64),
  subscribed_events text[] NOT NULL CHECK (cardinality(subscribed_events) >= 1),
  is_active boolean NOT NULL DEFAULT true,
  max_retries integer NOT NULL DEFAULT 3 CHECK (max_retries BETWEEN 1 AND 10),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_webhook_endpoints_id_company UNIQUE (id, company_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_company_active
  ON public.integration_webhook_endpoints (company_id, is_active, created_at DESC);

DROP TRIGGER IF EXISTS trg_webhook_endpoints_updated_at ON public.integration_webhook_endpoints;
CREATE TRIGGER trg_webhook_endpoints_updated_at
  BEFORE UPDATE ON public.integration_webhook_endpoints
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.integration_webhook_endpoints ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS webhook_endpoints_select_scoped ON public.integration_webhook_endpoints;
CREATE POLICY webhook_endpoints_select_scoped ON public.integration_webhook_endpoints
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('access_control.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

CREATE TABLE IF NOT EXISTS public.integration_outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (char_length(btrim(event_type)) BETWEEN 3 AND 100),
  aggregate_type text NOT NULL CHECK (char_length(btrim(aggregate_type)) BETWEEN 2 AND 60),
  aggregate_id uuid NOT NULL,
  idempotency_key text NOT NULL CHECK (char_length(btrim(idempotency_key)) BETWEEN 4 AND 120),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'delivered', 'retrying', 'dead_letter')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  signature_sha256 text NOT NULL CHECK (char_length(signature_sha256) = 64),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_outbox_events_id_company UNIQUE (id, company_id),
  CONSTRAINT uq_outbox_events_company_idem UNIQUE (company_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_outbox_events_company_status_next
  ON public.integration_outbox_events (company_id, status, next_attempt_at ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_outbox_events_company_created
  ON public.integration_outbox_events (company_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_outbox_events_updated_at ON public.integration_outbox_events;
CREATE TRIGGER trg_outbox_events_updated_at
  BEFORE UPDATE ON public.integration_outbox_events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.integration_outbox_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS outbox_events_select_scoped ON public.integration_outbox_events;
CREATE POLICY outbox_events_select_scoped ON public.integration_outbox_events
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('access_control.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

CREATE TABLE IF NOT EXISTS public.integration_delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  event_id uuid NOT NULL,
  endpoint_id uuid,
  attempt_no integer NOT NULL CHECK (attempt_no >= 1),
  http_status integer CHECK (http_status IS NULL OR (http_status BETWEEN 100 AND 599)),
  latency_ms integer NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
  outcome text NOT NULL CHECK (outcome IN ('success', 'failed')),
  error_message text CHECK (error_message IS NULL OR char_length(error_message) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_delivery_attempts_event_company
    FOREIGN KEY (event_id, company_id) REFERENCES public.integration_outbox_events(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_delivery_attempts_endpoint_company
    FOREIGN KEY (endpoint_id, company_id) REFERENCES public.integration_webhook_endpoints(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_delivery_attempts_event
  ON public.integration_delivery_attempts (company_id, event_id, attempt_no DESC);

CREATE OR REPLACE FUNCTION public.prevent_delivery_attempt_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'DELIVERY_LOG_IMMUTABLE: Log percobaan pengiriman webhook bersifat append-only.';
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_attempts_append_only ON public.integration_delivery_attempts;
CREATE TRIGGER trg_delivery_attempts_append_only
  BEFORE UPDATE OR DELETE ON public.integration_delivery_attempts
  FOR EACH ROW EXECUTE FUNCTION public.prevent_delivery_attempt_mutation();

ALTER TABLE public.integration_delivery_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS delivery_attempts_select_scoped ON public.integration_delivery_attempts;
CREATE POLICY delivery_attempts_select_scoped ON public.integration_delivery_attempts
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('access_control.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Pillar 2: Scoped Synthetic API Keys (Zero Plaintext Storage)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.integration_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  key_name text NOT NULL CHECK (char_length(btrim(key_name)) BETWEEN 2 AND 100),
  key_prefix text NOT NULL CHECK (char_length(btrim(key_prefix)) BETWEEN 8 AND 24),
  key_hash_sha256 text NOT NULL UNIQUE CHECK (char_length(key_hash_sha256) = 64),
  scopes text[] NOT NULL CHECK (cardinality(scopes) >= 1),
  rate_limit_per_min integer NOT NULL DEFAULT 60 CHECK (rate_limit_per_min BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_company_status
  ON public.integration_api_keys (company_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_api_keys_updated_at ON public.integration_api_keys;
CREATE TRIGGER trg_api_keys_updated_at
  BEFORE UPDATE ON public.integration_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.integration_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS api_keys_select_scoped ON public.integration_api_keys;
CREATE POLICY api_keys_select_scoped ON public.integration_api_keys
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('access_control.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

-- -----------------------------------------------------------------------------
-- 3. Pillar 3: System Reliability & Invariant Audits
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_reliability_audits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  executed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  rls_coverage_pct numeric(5,2) NOT NULL CHECK (rls_coverage_pct >= 0 AND rls_coverage_pct <= 100),
  secdef_safe_pct numeric(5,2) NOT NULL CHECK (secdef_safe_pct >= 0 AND secdef_safe_pct <= 100),
  private_buckets_count integer NOT NULL DEFAULT 0 CHECK (private_buckets_count >= 0),
  unvalidated_constraints_count integer NOT NULL DEFAULT 0 CHECK (unvalidated_constraints_count >= 0),
  pending_outbox_count integer NOT NULL DEFAULT 0 CHECK (pending_outbox_count >= 0),
  dead_letter_count integer NOT NULL DEFAULT 0 CHECK (dead_letter_count >= 0),
  overall_status text NOT NULL CHECK (overall_status IN ('healthy', 'degraded', 'critical')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reliability_audits_company_created
  ON public.system_reliability_audits (company_id, created_at DESC);

ALTER TABLE public.system_reliability_audits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reliability_audits_select_scoped ON public.system_reliability_audits;
CREATE POLICY reliability_audits_select_scoped ON public.system_reliability_audits
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('access_control.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

-- -----------------------------------------------------------------------------
-- 4. RPCs — Webhook Endpoints, Outbox Lifecycle & Dead-Letter Replay
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_webhook_endpoint(
  p_company_id uuid,
  p_name text,
  p_target_url text,
  p_subscribed_events text[],
  p_max_retries integer DEFAULT 3,
  p_is_active boolean DEFAULT true,
  p_endpoint_id uuid DEFAULT NULL
)
RETURNS public.integration_webhook_endpoints
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text := btrim(COALESCE(p_target_url, ''));
  v_secret_hash text;
  v_row public.integration_webhook_endpoints;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('access_control.manage', 'company', p_company_id)
       OR public.has_operational_permission('organization.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mengelola webhook endpoint perusahaan ini.';
  END IF;

  IF v_url ~* '(169\.254\.169\.254|169\.254\.|metadata\.google\.internal|100\.100\.100\.200)' THEN
    RAISE EXCEPTION 'SSRF_BLOCKED: URL tujuan metadata atau link-local diblokir.';
  END IF;
  IF v_url !~* '^(https://[a-z0-9.-]+(:[0-9]+)?(/.*)?|http://127\.0\.0\.1(:[0-9]+)?(/.*)?)$' THEN
    RAISE EXCEPTION 'INVALID_WEBHOOK_URL: URL webhook wajib menggunakan https:// atau http://127.0.0.1.';
  END IF;

  IF p_endpoint_id IS NOT NULL THEN
    UPDATE public.integration_webhook_endpoints
    SET
      name = btrim(p_name),
      target_url = v_url,
      subscribed_events = p_subscribed_events,
      max_retries = p_max_retries,
      is_active = p_is_active
    WHERE id = p_endpoint_id AND company_id = p_company_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Webhook endpoint tidak ditemukan pada perusahaan ini.';
    END IF;
    RETURN v_row;
  END IF;

  v_secret_hash := encode(extensions.digest(extensions.gen_random_bytes(32), 'sha256'), 'hex');

  INSERT INTO public.integration_webhook_endpoints (
    company_id, name, target_url, secret_sha256, subscribed_events, is_active, max_retries, created_by
  ) VALUES (
    p_company_id, btrim(p_name), v_url, v_secret_hash, p_subscribed_events, p_is_active, p_max_retries, auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.emit_integration_event(
  p_company_id uuid,
  p_event_type text,
  p_aggregate_type text,
  p_aggregate_id uuid,
  p_payload jsonb,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_idem text := btrim(COALESCE(p_idempotency_key, ''));
  v_existing public.integration_outbox_events;
  v_sig text;
  v_created public.integration_outbox_events;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('access_control.manage', 'company', p_company_id)
       OR public.has_operational_permission('organization.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mengirim event integrasi perusahaan ini.';
  END IF;

  IF char_length(v_idem) < 4 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: idempotency_key minimal 4 karakter.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('outbox_emit:' || p_company_id::text || ':' || v_idem));

  SELECT * INTO v_existing
  FROM public.integration_outbox_events
  WHERE company_id = p_company_id AND idempotency_key = v_idem;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'replayed', true,
      'event_id', v_existing.id,
      'event_type', v_existing.event_type,
      'status', v_existing.status,
      'signature_sha256', v_existing.signature_sha256
    );
  END IF;

  v_sig := encode(
    extensions.digest(
      p_company_id::text || ':' || btrim(p_event_type) || ':' || p_aggregate_id::text || ':' || COALESCE(p_payload, '{}'::jsonb)::text,
      'sha256'
    ),
    'hex'
  );

  INSERT INTO public.integration_outbox_events (
    company_id, event_type, aggregate_type, aggregate_id, idempotency_key,
    payload, status, attempt_count, max_attempts, next_attempt_at, signature_sha256, created_by
  ) VALUES (
    p_company_id, btrim(p_event_type), btrim(p_aggregate_type), p_aggregate_id, v_idem,
    COALESCE(p_payload, '{}'::jsonb), 'pending', 0, 3, now(), v_sig, auth.uid()
  )
  RETURNING * INTO v_created;

  RETURN jsonb_build_object(
    'replayed', false,
    'event_id', v_created.id,
    'event_type', v_created.event_type,
    'status', v_created.status,
    'signature_sha256', v_created.signature_sha256
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_outbox_events_for_delivery(
  p_company_id uuid,
  p_batch_size integer DEFAULT 10
)
RETURNS SETOF public.integration_outbox_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_batch_size, 10), 1), 100);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('access_control.manage', 'company', p_company_id)
       OR public.has_operational_permission('organization.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mengambil batch outbox perusahaan ini.';
  END IF;

  RETURN QUERY
  WITH claimed AS (
    SELECT e.id
    FROM public.integration_outbox_events e
    WHERE e.company_id = p_company_id
      AND e.status IN ('pending', 'retrying')
      AND e.next_attempt_at <= now()
    ORDER BY e.next_attempt_at ASC, e.created_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.integration_outbox_events tgt
  SET status = 'processing', updated_at = now()
  FROM claimed
  WHERE tgt.id = claimed.id
  RETURNING tgt.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_outbox_delivery_result(
  p_event_id uuid,
  p_endpoint_id uuid,
  p_success boolean,
  p_http_status integer,
  p_latency_ms integer,
  p_error text DEFAULT NULL
)
RETURNS public.integration_outbox_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_evt public.integration_outbox_events;
  v_attempt integer;
  v_backoff_sec integer;
  v_updated public.integration_outbox_events;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_evt FROM public.integration_outbox_events WHERE id = p_event_id FOR UPDATE;
  IF v_evt.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Event outbox tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_evt.company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('access_control.manage', 'company', v_evt.company_id)
       OR public.has_operational_permission('organization.manage', 'company', v_evt.company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mencatat hasil pengiriman event perusahaan ini.';
  END IF;

  IF p_endpoint_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.integration_webhook_endpoints ep
    WHERE ep.id = p_endpoint_id AND ep.company_id = v_evt.company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Webhook endpoint tidak berada pada perusahaan yang sama.';
  END IF;

  IF v_evt.status = 'delivered' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Event outbox sudah berstatus delivered.';
  END IF;

  v_attempt := v_evt.attempt_count + 1;

  INSERT INTO public.integration_delivery_attempts (
    company_id, event_id, endpoint_id, attempt_no, http_status, latency_ms, outcome, error_message
  ) VALUES (
    v_evt.company_id,
    v_evt.id,
    p_endpoint_id,
    v_attempt,
    p_http_status,
    GREATEST(COALESCE(p_latency_ms, 0), 0),
    CASE WHEN p_success THEN 'success' ELSE 'failed' END,
    CASE WHEN p_success THEN NULL ELSE left(COALESCE(p_error, 'Delivery failed'), 500) END
  );

  IF p_success THEN
    UPDATE public.integration_outbox_events
    SET
      status = 'delivered',
      attempt_count = v_attempt,
      last_error = NULL
    WHERE id = v_evt.id
    RETURNING * INTO v_updated;
  ELSIF v_attempt >= v_evt.max_attempts THEN
    UPDATE public.integration_outbox_events
    SET
      status = 'dead_letter',
      attempt_count = v_attempt,
      last_error = left(COALESCE(p_error, 'Max retry attempts reached'), 500)
    WHERE id = v_evt.id
    RETURNING * INTO v_updated;
  ELSE
    v_backoff_sec := LEAST(3600, (30 * power(2, GREATEST(v_attempt - 1, 0)))::integer);
    UPDATE public.integration_outbox_events
    SET
      status = 'retrying',
      attempt_count = v_attempt,
      next_attempt_at = now() + make_interval(secs => v_backoff_sec),
      last_error = left(COALESCE(p_error, 'Transient delivery failure'), 500)
    WHERE id = v_evt.id
    RETURNING * INTO v_updated;
  END IF;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.replay_dead_letter_event(
  p_event_id uuid,
  p_reason text
)
RETURNS public.integration_outbox_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_company_id uuid;
  v_evt public.integration_outbox_events;
  v_updated public.integration_outbox_events;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF char_length(v_reason) < 5 THEN
    RAISE EXCEPTION 'INVALID_REPLAY_REASON: Alasan replay dead-letter minimal 5 karakter.';
  END IF;

  SELECT company_id INTO v_company_id FROM public.integration_outbox_events WHERE id = p_event_id;
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Event outbox tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('access_control.manage', 'company', v_company_id)
       OR public.has_operational_permission('organization.manage', 'company', v_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin melakukan replay dead-letter pada perusahaan ini.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('outbox_replay:' || v_company_id::text || ':' || p_event_id::text));

  SELECT * INTO v_evt FROM public.integration_outbox_events WHERE id = p_event_id FOR UPDATE;
  IF v_evt.status <> 'dead_letter' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Hanya event berstatus dead_letter yang dapat di-replay (status saat ini: %).', v_evt.status;
  END IF;

  UPDATE public.integration_outbox_events
  SET
    status = 'pending',
    attempt_count = 0,
    next_attempt_at = now(),
    last_error = left('Replayed: ' || v_reason, 500)
  WHERE id = v_evt.id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPCs — Scoped Synthetic API Keys (Issue / Revoke / Verify)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_synthetic_api_key(
  p_company_id uuid,
  p_key_name text,
  p_scopes text[],
  p_rate_limit_per_min integer DEFAULT 60,
  p_expires_days integer DEFAULT 90
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_key text;
  v_prefix text;
  v_hash text;
  v_days integer := LEAST(GREATEST(COALESCE(p_expires_days, 90), 1), 365);
  v_row public.integration_api_keys;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('access_control.manage', 'company', p_company_id)
       OR public.has_operational_permission('organization.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin menerbitkan API key sintetis perusahaan ini.';
  END IF;

  IF char_length(btrim(COALESCE(p_key_name, ''))) < 2 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama API key minimal 2 karakter.';
  END IF;
  IF p_scopes IS NULL OR cardinality(p_scopes) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Minimal 1 scope izin wajib dipilih.';
  END IF;

  -- Synthetic key format: pi_sim_<48-hex>; NEVER persisted in plaintext
  v_raw_key := 'pi_sim_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_prefix := left(v_raw_key, 15);
  v_hash := encode(extensions.digest(v_raw_key, 'sha256'), 'hex');

  INSERT INTO public.integration_api_keys (
    company_id, key_name, key_prefix, key_hash_sha256, scopes,
    rate_limit_per_min, status, expires_at, created_by
  ) VALUES (
    p_company_id, btrim(p_key_name), v_prefix, v_hash, p_scopes,
    COALESCE(p_rate_limit_per_min, 60), 'active', now() + make_interval(days => v_days), auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'company_id', v_row.company_id,
    'key_name', v_row.key_name,
    'key_prefix', v_row.key_prefix,
    'key_hash_sha256', v_row.key_hash_sha256,
    'synthetic_key', v_raw_key,
    'scopes', v_row.scopes,
    'rate_limit_per_min', v_row.rate_limit_per_min,
    'status', v_row.status,
    'expires_at', v_row.expires_at,
    'simulation_only', true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_synthetic_api_key(p_key_id uuid)
RETURNS public.integration_api_keys
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key public.integration_api_keys;
  v_updated public.integration_api_keys;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_key FROM public.integration_api_keys WHERE id = p_key_id FOR UPDATE;
  IF v_key.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: API key tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_key.company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('access_control.manage', 'company', v_key.company_id)
       OR public.has_operational_permission('organization.manage', 'company', v_key.company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mencabut API key perusahaan ini.';
  END IF;

  IF v_key.status = 'revoked' THEN
    RETURN v_key;
  END IF;

  UPDATE public.integration_api_keys
  SET status = 'revoked', revoked_at = now(), revoked_by = auth.uid()
  WHERE id = v_key.id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_synthetic_api_key(
  p_key_prefix text,
  p_key_hash_sha256 text,
  p_required_scope text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key public.integration_api_keys;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_key
  FROM public.integration_api_keys
  WHERE key_prefix = btrim(COALESCE(p_key_prefix, ''))
    AND key_hash_sha256 = lower(btrim(COALESCE(p_key_hash_sha256, '')))
  FOR UPDATE;

  IF v_key.id IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'KEY_NOT_FOUND');
  END IF;

  IF NOT public.can_access_company(v_key.company_id) THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'CROSS_COMPANY_FORBIDDEN');
  END IF;

  IF v_key.status = 'revoked' THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'KEY_REVOKED');
  END IF;

  IF v_key.expires_at <= now() THEN
    IF v_key.status = 'active' THEN
      UPDATE public.integration_api_keys SET status = 'expired' WHERE id = v_key.id;
    END IF;
    RETURN jsonb_build_object('valid', false, 'reason', 'KEY_EXPIRED');
  END IF;

  IF p_required_scope IS NOT NULL
     AND NOT (p_required_scope = ANY(v_key.scopes) OR '*' = ANY(v_key.scopes)) THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'INSUFFICIENT_SCOPE');
  END IF;

  UPDATE public.integration_api_keys SET last_used_at = now() WHERE id = v_key.id;

  RETURN jsonb_build_object(
    'valid', true,
    'key_id', v_key.id,
    'company_id', v_key.company_id,
    'key_name', v_key.key_name,
    'scopes', v_key.scopes,
    'rate_limit_per_min', v_key.rate_limit_per_min
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. RPC — System Reliability & Invariant Audit
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_system_reliability_audit(p_company_id uuid)
RETURNS public.system_reliability_audits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total_tables integer;
  v_rls_tables integer;
  v_rls_pct numeric(5,2);
  v_total_secdef integer;
  v_safe_secdef integer;
  v_secdef_pct numeric(5,2);
  v_private_buckets integer;
  v_public_buckets integer;
  v_unvalidated integer;
  v_pending_outbox integer;
  v_dead_letter integer;
  v_active_keys integer;
  v_active_endpoints integer;
  v_status text;
  v_row public.system_reliability_audits;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('access_control.manage', 'company', p_company_id)
       OR public.has_operational_permission('organization.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin menjalankan audit reliabilitas perusahaan ini.';
  END IF;

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE rowsecurity)::integer
  INTO v_total_tables, v_rls_tables
  FROM pg_catalog.pg_tables
  WHERE schemaname = 'public';

  v_rls_pct := CASE WHEN v_total_tables > 0 THEN ROUND((v_rls_tables::numeric / v_total_tables::numeric) * 100.0, 2) ELSE 100.00 END;

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (
      WHERE EXISTS (
        SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg LIKE 'search_path=%'
      )
    )::integer
  INTO v_total_secdef, v_safe_secdef
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef = true;

  v_secdef_pct := CASE WHEN v_total_secdef > 0 THEN ROUND((v_safe_secdef::numeric / v_total_secdef::numeric) * 100.0, 2) ELSE 100.00 END;

  SELECT
    COUNT(*) FILTER (WHERE public = false)::integer,
    COUNT(*) FILTER (WHERE public = true)::integer
  INTO v_private_buckets, v_public_buckets
  FROM storage.buckets;

  SELECT COUNT(*)::integer INTO v_unvalidated
  FROM pg_catalog.pg_constraint c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
  WHERE n.nspname = 'public' AND NOT c.convalidated;

  SELECT
    COUNT(*) FILTER (WHERE status IN ('pending', 'retrying', 'processing'))::integer,
    COUNT(*) FILTER (WHERE status = 'dead_letter')::integer
  INTO v_pending_outbox, v_dead_letter
  FROM public.integration_outbox_events
  WHERE company_id = p_company_id;

  SELECT COUNT(*)::integer INTO v_active_keys
  FROM public.integration_api_keys
  WHERE company_id = p_company_id AND status = 'active' AND expires_at > now();

  SELECT COUNT(*)::integer INTO v_active_endpoints
  FROM public.integration_webhook_endpoints
  WHERE company_id = p_company_id AND is_active = true;

  IF v_rls_pct < 100 OR v_secdef_pct < 100 OR v_unvalidated > 0 OR v_public_buckets > 0 THEN
    v_status := 'critical';
  ELSIF v_dead_letter > 0 THEN
    v_status := 'degraded';
  ELSE
    v_status := 'healthy';
  END IF;

  INSERT INTO public.system_reliability_audits (
    company_id, executed_by,
    rls_coverage_pct, secdef_safe_pct,
    private_buckets_count, unvalidated_constraints_count,
    pending_outbox_count, dead_letter_count,
    overall_status, details
  ) VALUES (
    p_company_id, auth.uid(),
    v_rls_pct, v_secdef_pct,
    v_private_buckets, v_unvalidated,
    v_pending_outbox, v_dead_letter,
    v_status,
    jsonb_build_object(
      'public_tables_total', v_total_tables,
      'rls_enabled_tables', v_rls_tables,
      'secdef_total', v_total_secdef,
      'secdef_safe', v_safe_secdef,
      'public_buckets_count', v_public_buckets,
      'active_api_keys', v_active_keys,
      'active_webhook_endpoints', v_active_endpoints
    )
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Explicit execute grants (least privilege)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.upsert_webhook_endpoint(uuid, text, text, text[], integer, boolean, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.emit_integration_event(uuid, text, text, uuid, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_outbox_events_for_delivery(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_outbox_delivery_result(uuid, uuid, boolean, integer, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.replay_dead_letter_event(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_synthetic_api_key(uuid, text, text[], integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_synthetic_api_key(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_synthetic_api_key(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.run_system_reliability_audit(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.upsert_webhook_endpoint(uuid, text, text, text[], integer, boolean, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.emit_integration_event(uuid, text, text, uuid, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_outbox_events_for_delivery(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_outbox_delivery_result(uuid, uuid, boolean, integer, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.replay_dead_letter_event(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_synthetic_api_key(uuid, text, text[], integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_synthetic_api_key(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_synthetic_api_key(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.run_system_reliability_audit(uuid) TO authenticated;
