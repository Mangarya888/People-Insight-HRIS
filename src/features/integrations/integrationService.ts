import { mapFriendlyError } from '@/lib/friendlyErrors';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  ApiKeyVerifyResult,
  EmitIntegrationEventResult,
  IntegrationApiKey,
  IntegrationDeliveryAttempt,
  IntegrationOutboxEvent,
  IntegrationWebhookEndpoint,
  IssuedSyntheticApiKey,
  OutboxEventStatus,
  SystemReliabilityAudit,
} from '@/types/domain';


export async function listWebhookEndpoints(
  companyId?: string | null,
): Promise<IntegrationWebhookEndpoint[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('integration_webhook_endpoints')
    .select('*')
    .order('created_at', { ascending: false });
  if (companyId) query = query.eq('company_id', companyId);
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as IntegrationWebhookEndpoint[];
}

export async function upsertWebhookEndpoint(input: {
  companyId: string;
  name: string;
  targetUrl: string;
  subscribedEvents: string[];
  maxRetries?: number;
  isActive?: boolean;
  endpointId?: string | null;
}): Promise<IntegrationWebhookEndpoint> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('upsert_webhook_endpoint', {
    p_company_id: input.companyId,
    p_name: input.name,
    p_target_url: input.targetUrl,
    p_subscribed_events: input.subscribedEvents,
    p_max_retries: input.maxRetries ?? 3,
    p_is_active: input.isActive ?? true,
    p_endpoint_id: input.endpointId ?? null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as IntegrationWebhookEndpoint;
}

export async function listOutboxEvents(
  companyId?: string | null,
  status?: OutboxEventStatus | 'all',
): Promise<IntegrationOutboxEvent[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('integration_outbox_events')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (companyId) query = query.eq('company_id', companyId);
  if (status && status !== 'all') query = query.eq('status', status);
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as IntegrationOutboxEvent[];
}

export async function listDeliveryAttempts(
  eventId: string,
): Promise<IntegrationDeliveryAttempt[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('integration_delivery_attempts')
    .select('*')
    .eq('event_id', eventId)
    .order('attempt_no', { ascending: false });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as IntegrationDeliveryAttempt[];
}

export async function emitIntegrationEvent(input: {
  companyId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
}): Promise<EmitIntegrationEventResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('emit_integration_event', {
    p_company_id: input.companyId,
    p_event_type: input.eventType,
    p_aggregate_type: input.aggregateType,
    p_aggregate_id: input.aggregateId,
    p_payload: input.payload,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as EmitIntegrationEventResult;
}

export async function claimOutboxEventsForDelivery(
  companyId: string,
  batchSize = 10,
): Promise<IntegrationOutboxEvent[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('claim_outbox_events_for_delivery', {
    p_company_id: companyId,
    p_batch_size: batchSize,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as IntegrationOutboxEvent[];
}

export async function recordOutboxDeliveryResult(input: {
  eventId: string;
  endpointId?: string | null;
  success: boolean;
  httpStatus: number;
  latencyMs: number;
  error?: string | null;
}): Promise<IntegrationOutboxEvent> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('record_outbox_delivery_result', {
    p_event_id: input.eventId,
    p_endpoint_id: input.endpointId ?? null,
    p_success: input.success,
    p_http_status: input.httpStatus,
    p_latency_ms: input.latencyMs,
    p_error: input.error ?? null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as IntegrationOutboxEvent;
}

export async function replayDeadLetterEvent(
  eventId: string,
  reason: string,
): Promise<IntegrationOutboxEvent> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('replay_dead_letter_event', {
    p_event_id: eventId,
    p_reason: reason,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as IntegrationOutboxEvent;
}

export async function listApiKeys(
  companyId?: string | null,
): Promise<IntegrationApiKey[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('integration_api_keys')
    .select('*')
    .order('created_at', { ascending: false });
  if (companyId) query = query.eq('company_id', companyId);
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as IntegrationApiKey[];
}

export async function issueSyntheticApiKey(input: {
  companyId: string;
  keyName: string;
  scopes: string[];
  rateLimitPerMin?: number;
  expiresDays?: number;
}): Promise<IssuedSyntheticApiKey> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('issue_synthetic_api_key', {
    p_company_id: input.companyId,
    p_key_name: input.keyName,
    p_scopes: input.scopes,
    p_rate_limit_per_min: input.rateLimitPerMin ?? 60,
    p_expires_days: input.expiresDays ?? 90,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as IssuedSyntheticApiKey;
}

export async function revokeSyntheticApiKey(keyId: string): Promise<IntegrationApiKey> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('revoke_synthetic_api_key', {
    p_key_id: keyId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as IntegrationApiKey;
}

export async function verifySyntheticApiKey(input: {
  keyPrefix: string;
  keyHashSha256: string;
  requiredScope: string;
}): Promise<ApiKeyVerifyResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('verify_synthetic_api_key', {
    p_key_prefix: input.keyPrefix,
    p_key_hash_sha256: input.keyHashSha256,
    p_required_scope: input.requiredScope,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as ApiKeyVerifyResult;
}

export async function listReliabilityAudits(
  companyId?: string | null,
): Promise<SystemReliabilityAudit[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('system_reliability_audits')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20);
  if (companyId) query = query.eq('company_id', companyId);
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as SystemReliabilityAudit[];
}

export async function runSystemReliabilityAudit(
  companyId: string,
): Promise<SystemReliabilityAudit> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('run_system_reliability_audit', {
    p_company_id: companyId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as SystemReliabilityAudit;
}
