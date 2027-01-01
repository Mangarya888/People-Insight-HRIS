import * as React from 'react';
import {
  Activity,
  Check,
  Copy,
  Eye,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { KpiStrip, MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/useAuth';
import * as integrationService from '@/features/integrations/integrationService';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone, getTodayInTimezoneISO } from '@/lib/geo';
import type {
  IntegrationApiKey,
  IntegrationDeliveryAttempt,
  IntegrationOutboxEvent,
  IntegrationWebhookEndpoint,
  IssuedSyntheticApiKey,
  OutboxEventStatus,
  SystemReliabilityAudit,
} from '@/types/domain';

function reliabilityTone(status: SystemReliabilityAudit['overall_status'] | undefined) {
  if (status === 'healthy') return 'success' as const;
  if (status === 'degraded') return 'warning' as const;
  if (status === 'critical') return 'danger' as const;
  return 'neutral' as const;
}

function outboxTone(status: OutboxEventStatus) {
  if (status === 'delivered') return 'success' as const;
  if (status === 'dead_letter') return 'danger' as const;
  if (status === 'retrying' || status === 'processing') return 'warning' as const;
  return 'info' as const;
}

function apiKeyTone(status: IntegrationApiKey['status']) {
  if (status === 'active') return 'success' as const;
  if (status === 'revoked') return 'danger' as const;
  return 'warning' as const;
}

export function AdminIntegrationsPage() {
  const { activeCompanyId, companies } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const companyId = activeCompanyId ?? activeCompany?.id ?? null;

  const [tab, setTab] = React.useState<'outbox' | 'webhooks' | 'apikeys'>('outbox');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [audits, setAudits] = React.useState<SystemReliabilityAudit[]>([]);
  const [runningAudit, setRunningAudit] = React.useState(false);

  const [events, setEvents] = React.useState<IntegrationOutboxEvent[]>([]);
  const [statusFilter, setStatusFilter] = React.useState<OutboxEventStatus | 'all'>('all');
  const [selectedEvent, setSelectedEvent] = React.useState<IntegrationOutboxEvent | null>(null);
  const [attempts, setAttempts] = React.useState<IntegrationDeliveryAttempt[]>([]);
  const [replayReason, setReplayReason] = React.useState('');
  const [replaying, setReplaying] = React.useState(false);

  // Enqueue synthetic event form
  const [emitEventType, setEmitEventType] = React.useState('payroll.finalized');
  const [emitIdemKey, setEmitIdemKey] = React.useState(
    () => `EVT-${getTodayInTimezoneISO(activeTimezone)}`,
  );
  const [emitting, setEmitting] = React.useState(false);
  const [emitModalOpen, setEmitModalOpen] = React.useState(false);

  // Webhook endpoints
  const [endpoints, setEndpoints] = React.useState<IntegrationWebhookEndpoint[]>([]);
  const [epName, setEpName] = React.useState('');
  const [epUrl, setEpUrl] = React.useState('https://hooks.demo.local/hris');
  const [epEvents, setEpEvents] = React.useState('payroll.finalized,employee.offboarded');
  const [epRetries, setEpRetries] = React.useState('3');
  const [savingEndpoint, setSavingEndpoint] = React.useState(false);
  const [webhookModalOpen, setWebhookModalOpen] = React.useState(false);

  // Synthetic API keys
  const [apiKeys, setApiKeys] = React.useState<IntegrationApiKey[]>([]);
  const [keyName, setKeyName] = React.useState('');
  const [keyScopes, setKeyScopes] = React.useState('payroll.read,outbox.consume');
  const [keyRateLimit, setKeyRateLimit] = React.useState('60');
  const [keyExpireDays, setKeyExpireDays] = React.useState('90');
  const [issuingKey, setIssuingKey] = React.useState(false);
  const [apiKeyModalOpen, setApiKeyModalOpen] = React.useState(false);
  const [revealedKey, setRevealedKey] = React.useState<IssuedSyntheticApiKey | null>(null);
  const [copied, setCopied] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [auditRes, evtRes, epRes, keyRes] = await Promise.all([
        integrationService.listReliabilityAudits(companyId),
        integrationService.listOutboxEvents(companyId, 'all'),
        integrationService.listWebhookEndpoints(companyId),
        integrationService.listApiKeys(companyId),
      ]);
      setAudits(auditRes);
      setEvents(evtRes);
      setEndpoints(epRes);
      setApiKeys(keyRes);
      setSelectedEvent((prev) => (prev ? evtRes.find((e) => e.id === prev.id) ?? null : null));
    } catch (err) {
      setErrorMsg(
        mapFriendlyError(err, 'Gagal memuat konsol integrasi & reliabilitas.'),
      );
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  React.useEffect(() => {
    setRevealedKey(null);
    setSelectedEvent(null);
    void loadAll();
  }, [loadAll]);

  React.useEffect(() => {
    let active = true;
    async function loadAttempts() {
      if (!selectedEvent) {
        setAttempts([]);
        return;
      }
      try {
        const res = await integrationService.listDeliveryAttempts(selectedEvent.id);
        if (active) setAttempts(res);
      } catch {
        if (active) setAttempts([]);
      }
    }
    void loadAttempts();
    return () => {
      active = false;
    };
  }, [selectedEvent]);

  const latestAudit = audits[0] ?? null;

  const filteredEvents = React.useMemo(
    () =>
      statusFilter === 'all' ? events : events.filter((e) => e.status === statusFilter),
    [events, statusFilter],
  );

  const pendingCount = React.useMemo(
    () =>
      events.filter(
        (e) => e.status === 'pending' || e.status === 'retrying' || e.status === 'processing',
      ).length,
    [events],
  );
  const dlqCount = React.useMemo(
    () => events.filter((e) => e.status === 'dead_letter').length,
    [events],
  );

  const handleRunAudit = async () => {
    if (!companyId) return;
    setErrorMsg(null);
    setToastMsg(null);
    setRunningAudit(true);
    try {
      const res = await integrationService.runSystemReliabilityAudit(companyId);
      setToastMsg(
        `Audit reliabilitas selesai: Status ${res.overall_status.toUpperCase()} · RLS ${res.rls_coverage_pct}% · SECURITY DEFINER ${res.secdef_safe_pct}%.`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menjalankan audit reliabilitas.'));
    } finally {
      setRunningAudit(false);
    }
  };

  const handleEmitEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId) return;
    setErrorMsg(null);
    setToastMsg(null);
    if (emitIdemKey.trim().length < 4) {
      setErrorMsg('Idempotency key minimal 4 karakter.');
      return;
    }
    setEmitting(true);
    try {
      const res = await integrationService.emitIntegrationEvent({
        companyId,
        eventType: emitEventType,
        aggregateType: 'company',
        aggregateId: companyId,
        payload: {
          company_code: activeCompany?.code ?? 'PI',
          simulated_at: new Date().toISOString(),
          mode: 'SIMULATION_ONLY',
        },
        idempotencyKey: emitIdemKey.trim(),
      });
      setToastMsg(
        res.replayed
          ? `Replay idempoten: Event ${res.event_type} sudah tercatat (0 duplikat).`
          : `Event ${res.event_type} masuk antrean outbox (SHA-256: ${res.signature_sha256.slice(0, 12)}…).`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim event outbox.');
    } finally {
      setEmitting(false);
    }
  };

  const handleReplayDeadLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent) return;
    if (replayReason.trim().length < 5) {
      setErrorMsg('Alasan replay dead-letter minimal 5 karakter.');
      return;
    }
    setErrorMsg(null);
    setToastMsg(null);
    setReplaying(true);
    try {
      const updated = await integrationService.replayDeadLetterEvent(
        selectedEvent.id,
        replayReason.trim(),
      );
      setReplayReason('');
      setSelectedEvent(updated);
      setToastMsg(
        `Event ${updated.idempotency_key} berhasil di-replay ke status pending (attempt direset ke 0).`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal me-replay dead-letter event.');
    } finally {
      setReplaying(false);
    }
  };

  const handleSaveEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId) return;
    const subscribed = epEvents
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (epName.trim().length < 2) {
      setErrorMsg('Nama webhook endpoint minimal 2 karakter.');
      return;
    }
    if (subscribed.length === 0) {
      setErrorMsg('Minimal 1 event langganan wajib diisi.');
      return;
    }
    setErrorMsg(null);
    setToastMsg(null);
    setSavingEndpoint(true);
    try {
      await integrationService.upsertWebhookEndpoint({
        companyId,
        name: epName.trim(),
        targetUrl: epUrl.trim(),
        subscribedEvents: subscribed,
        maxRetries: Math.min(10, Math.max(1, Number(epRetries) || 3)),
        isActive: true,
      });
      setEpName('');
      setWebhookModalOpen(false);
      setToastMsg('Webhook endpoint sintetis berhasil disimpan.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan webhook endpoint.');
    } finally {
      setSavingEndpoint(false);
    }
  };

  const handleToggleEndpoint = async (ep: IntegrationWebhookEndpoint) => {
    if (!companyId) return;
    setErrorMsg(null);
    setToastMsg(null);
    try {
      await integrationService.upsertWebhookEndpoint({
        companyId,
        endpointId: ep.id,
        name: ep.name,
        targetUrl: ep.target_url,
        subscribedEvents: ep.subscribed_events,
        maxRetries: ep.max_retries,
        isActive: !ep.is_active,
      });
      setToastMsg(
        `Endpoint ${ep.name} ${ep.is_active ? 'dinonaktifkan' : 'diaktifkan kembali'}.`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status endpoint.');
    }
  };

  const handleIssueKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId) return;
    const scopes = keyScopes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (keyName.trim().length < 2) {
      setErrorMsg('Nama API key minimal 2 karakter.');
      return;
    }
    if (scopes.length === 0) {
      setErrorMsg('Minimal 1 scope API key wajib diisi.');
      return;
    }
    setErrorMsg(null);
    setToastMsg(null);
    setIssuingKey(true);
    try {
      const issued = await integrationService.issueSyntheticApiKey({
        companyId,
        keyName: keyName.trim(),
        scopes,
        rateLimitPerMin: Math.min(1000, Math.max(1, Number(keyRateLimit) || 60)),
        expiresDays: Math.min(365, Math.max(1, Number(keyExpireDays) || 90)),
      });
      setRevealedKey(issued);
      setCopied(false);
      setKeyName('');
      setApiKeyModalOpen(false);
      setToastMsg(
        `Synthetic API key ${issued.key_prefix}… diterbitkan (hanya ditampilkan sekali; DB menyimpan hash SHA-256).`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menerbitkan API key integrasi.');
    } finally {
      setIssuingKey(false);
    }
  };

  const handleRevokeKey = async (key: IntegrationApiKey) => {
    setErrorMsg(null);
    setToastMsg(null);
    try {
      await integrationService.revokeSyntheticApiKey(key.id);
      if (revealedKey?.id === key.id) setRevealedKey(null);
      setToastMsg(`API key ${key.key_name} (${key.key_prefix}…) telah dicabut.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal mencabut API key.'));
    }
  };

  const handleCopyRevealedKey = async () => {
    if (!revealedKey) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(revealedKey.synthetic_key);
      }
      setCopied(true);
      setToastMsg('Synthetic API key disalin ke clipboard.');
    } catch {
      setCopied(true);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Integrasi & Reliabilitas">
      <div className="space-y-5">
        <PageHeader
          title="Integrasi & Reliabilitas"
          description={`Transactional outbox, dead-letter queue, API key integrasi, dan audit invarian PostgreSQL (${activeCompany?.code ?? 'Entitas Aktif'} · ${activeTimezone}).`}
          action={
            <Button onClick={() => void handleRunAudit()} disabled={runningAudit || !companyId}>
              <RefreshCw
                className={`h-4 w-4 ${runningAudit ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {runningAudit ? 'Mengaudit…' : 'Jalankan Audit Reliabilitas'}
            </Button>
          }
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {toastMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {toastMsg}
          </div>
        ) : null}

        {/* System Health & Reliability KPI Row */}
        <KpiStrip columns={4} ariaLabel="Ringkasan kesehatan dan reliabilitas sistem">
          <MetricCard
            variant="strip"
            label="Status reliabilitas"
            value={
              latestAudit
                ? latestAudit.overall_status === 'healthy'
                  ? 'Sehat'
                  : latestAudit.overall_status === 'degraded'
                    ? 'Peringatan'
                    : 'Kritis'
                : 'Belum diaudit'
            }
            helper={
              latestAudit
                ? `Audit terakhir: ${formatDateID(latestAudit.created_at)}, ${formatTimeInTimezone(
                    latestAudit.created_at,
                    activeTimezone,
                  )}`
                : 'Klik Jalankan Audit Reliabilitas'
            }
            loading={loading}
          />
          <MetricCard
            variant="strip"
            label="Cakupan RLS"
            value={latestAudit ? `${Number(latestAudit.rls_coverage_pct).toFixed(2)}%` : '—'}
            helper={
              latestAudit?.details?.rls_enabled_tables != null
                ? `${latestAudit.details.rls_enabled_tables}/${latestAudit.details.public_tables_total} tabel public`
                : 'Target invarian: 100%'
            }
            loading={loading}
          />
          <MetricCard
            variant="strip"
            label="SECURITY DEFINER aman"
            value={latestAudit ? `${Number(latestAudit.secdef_safe_pct).toFixed(2)}%` : '—'}
            helper={
              latestAudit?.details?.secdef_safe != null
                ? `${latestAudit.details.secdef_safe}/${latestAudit.details.secdef_total} fungsi · ${latestAudit.private_buckets_count} penyimpanan aman`
                : 'search_path aman & 0 unvalidated'
            }
            loading={loading}
          />
          <MetricCard
            variant="strip"
            label="Outbox / Dead-Letter"
            value={`${pendingCount} / ${dlqCount}`}
            helper={`Pending/Retry: ${pendingCount} · Dead-Letter: ${dlqCount}`}
            loading={loading}
          />
        </KpiStrip>

        {latestAudit ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <Activity className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <StatusChip
                label={latestAudit.overall_status.toUpperCase()}
                tone={reliabilityTone(latestAudit.overall_status)}
              />
              <span className="tabular-nums">
                Unvalidated constraints: <strong>{latestAudit.unvalidated_constraints_count}</strong>{' '}
                · Penyimpanan aman: <strong>{latestAudit.private_buckets_count}</strong>
              </span>
            </div>
            <span className="tabular-nums">
              {activeCompany?.code ?? 'Entitas'} · {activeTimezone}
            </span>
          </div>
        ) : null}

        {/* Module Tabs */}
        <div
          className="border-b border-border flex gap-5 overflow-x-auto whitespace-nowrap"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'outbox'}
            onClick={() => setTab('outbox')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'outbox'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Outbox &amp; Dead-Letter ({loading && events.length === 0 ? '…' : events.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'webhooks'}
            onClick={() => setTab('webhooks')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'webhooks'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Webhook Endpoints ({loading && endpoints.length === 0 ? '…' : endpoints.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'apikeys'}
            onClick={() => setTab('apikeys')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'apikeys'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            API Keys Integrasi ({loading && apiKeys.length === 0 ? '…' : apiKeys.length})
          </button>
        </div>

        {loading ? (
          <div
            className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground"
            aria-busy="true"
          >
            Memuat data integrasi &amp; reliabilitas…
          </div>
        ) : tab === 'outbox' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {(['all', 'pending', 'retrying', 'dead_letter', 'delivered'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      statusFilter === st
                        ? 'border-primary bg-accent text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {st === 'all' ? 'Semua' : st}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setErrorMsg(null);
                  setEmitModalOpen(true);
                }}
                disabled={!companyId}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Emit Event Simulasi
              </Button>
            </div>

            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
                      <th className="h-10 px-4">Event &amp; Idempotency Key</th>
                      <th className="h-10 px-4">Status</th>
                      <th className="h-10 px-4 text-right">Attempt</th>
                      <th className="h-10 px-4">Signature SHA-256</th>
                      <th className="h-10 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredEvents.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-4">
                          <EmptyState
                            compact
                            icon={Activity}
                            title="Belum ada event outbox"
                            description="Emit event sintetis atau ubah filter status untuk meninjau antrean pengiriman."
                          />
                        </td>
                      </tr>
                    ) : (
                      filteredEvents.map((ev) => (
                        <tr key={ev.id} className="hover:bg-secondary/30">
                          <td className="px-4 py-3">
                            <p className="font-medium text-foreground">{ev.event_type}</p>
                            <p className="text-xs text-muted-foreground">{ev.idempotency_key}</p>
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip label={ev.status} tone={outboxTone(ev.status)} />
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {ev.attempt_count}/{ev.max_attempts}
                          </td>
                          <td
                            className="px-4 py-3 font-mono text-xs text-muted-foreground"
                            title={ev.signature_sha256}
                          >
                            {ev.signature_sha256.slice(0, 14)}…
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedEvent(ev);
                                setReplayReason('');
                              }}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              Detail
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : tab === 'webhooks' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                <strong className="font-medium text-foreground">Webhook Endpoints:</strong>{' '}
                Alamat tujuan notifikasi event otomatis melalui HTTPS (SSRF-hardened).
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setErrorMsg(null);
                  setWebhookModalOpen(true);
                }}
                disabled={!companyId}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Tambah Webhook
              </Button>
            </div>

            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
                      <th className="h-10 px-4">Endpoint &amp; URL</th>
                      <th className="h-10 px-4">Event Langganan</th>
                      <th className="h-10 px-4 text-right">Max Retry</th>
                      <th className="h-10 px-4">Status</th>
                      <th className="h-10 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {endpoints.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-sm text-muted-foreground"
                        >
                          Belum ada webhook endpoint terdaftar.
                        </td>
                      </tr>
                    ) : (
                      endpoints.map((ep) => (
                        <tr key={ep.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium text-foreground">{ep.name}</p>
                            <p className="text-xs font-mono text-muted-foreground">
                              {ep.target_url}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {ep.subscribed_events.join(', ')}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">{ep.max_retries}</td>
                          <td className="px-4 py-3">
                            <StatusChip
                              label={ep.is_active ? 'Aktif' : 'Nonaktif'}
                              tone={ep.is_active ? 'success' : 'neutral'}
                            />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleToggleEndpoint(ep)}
                            >
                              {ep.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                <strong className="font-medium text-foreground">API Keys Integrasi:</strong> Kunci
                akses berbatas izin yang hanya ditampilkan sekali saat diterbitkan (disimpan sebagai
                hash SHA-256).
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setErrorMsg(null);
                  setApiKeyModalOpen(true);
                }}
                disabled={!companyId}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Terbitkan API Key
              </Button>
            </div>
            {revealedKey ? (
              <div
                role="status"
                className="rounded-[10px] border border-[var(--warning-border)] bg-[var(--warning-bg)] p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--warning-text)]">
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Synthetic API Key Tampil Sekali ({revealedKey.key_name} · SIMULATION_ONLY)
                    </span>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => void handleCopyRevealedKey()}>
                    {copied ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {copied ? 'Tersalin' : 'Salin Key'}
                  </Button>
                </div>
                <code className="block break-all rounded-md border border-border bg-card px-3 py-2 text-xs font-mono text-foreground">
                  {revealedKey.synthetic_key}
                </code>
                <p className="text-[11px] text-[var(--warning-text)]">
                  Database hanya menyimpan prefix (<code>{revealedKey.key_prefix}</code>) dan hash
                  SHA-256 (0 plaintext). Key ini tidak dapat dilihat kembali setelah panel ditutup.
                </p>
              </div>
            ) : null}

            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
                      <th className="h-10 px-4">Nama &amp; Prefix</th>
                      <th className="h-10 px-4">Scopes</th>
                      <th className="h-10 px-4 text-right">Rate Limit</th>
                      <th className="h-10 px-4">Status</th>
                      <th className="h-10 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {apiKeys.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-sm text-muted-foreground"
                        >
                          Belum ada API key integrasi yang diterbitkan.
                        </td>
                      </tr>
                    ) : (
                      apiKeys.map((k) => (
                        <tr key={k.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium text-foreground">{k.key_name}</p>
                            <p className="text-xs font-mono text-muted-foreground">
                              {k.key_prefix}… · SHA256:{k.key_hash_sha256.slice(0, 10)}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {k.scopes.join(', ')}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {k.rate_limit_per_min}/mnt
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip label={k.status} tone={apiKeyTone(k.status)} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            {k.status === 'active' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void handleRevokeKey(k)}
                              >
                                Cabut Key
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Emit Outbox Event Modal */}
        <Modal
          open={emitModalOpen}
          onClose={() => {
            if (!emitting) setEmitModalOpen(false);
          }}
          title="Emit Event Outbox Simulasi"
          subtitle="Catat event simulasi ke antrean outbox transaksional dengan idempotency key."
          size="md"
          closeButtonLabel="Tutup form emit event"
          closeOnBackdrop={!emitting}
          closeOnEscape={!emitting}
          closeDisabled={emitting}
        >
          <form
            onSubmit={async (e) => {
              await handleEmitEvent(e);
              setEmitModalOpen(false);
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <label htmlFor="emit-type" className="text-xs font-medium text-foreground">
                Jenis Event Outbox
              </label>
              <select
                id="emit-type"
                name="emit_type"
                value={emitEventType}
                onChange={(e) => setEmitEventType(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="payroll.finalized">payroll.finalized</option>
                <option value="employee.offboarded">employee.offboarded</option>
                <option value="attendance.period_locked">attendance.period_locked</option>
                <option value="reliability.audit_completed">reliability.audit_completed</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="emit-idem" className="text-xs font-medium text-foreground">
                Idempotency Key
              </label>
              <Input
                id="emit-idem"
                value={emitIdemKey}
                onChange={(e) => setEmitIdemKey(e.target.value)}
                placeholder="EVT-2026-01"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEmitModalOpen(false)}
                disabled={emitting}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={emitting || !companyId}>
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {emitting ? 'Mengirim…' : 'Enqueue Event Simulasi'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* Webhook Endpoint Modal */}
        <Modal
          open={webhookModalOpen}
          onClose={() => {
            if (!savingEndpoint) setWebhookModalOpen(false);
          }}
          title="Daftarkan Webhook Endpoint (SSRF-Hardened)"
          subtitle="Hanya menerima https:// atau http://127.0.0.1; secret disimpan sebagai hash SHA-256."
          size="lg"
          closeButtonLabel="Tutup form tambah webhook"
          closeOnBackdrop={!savingEndpoint}
          closeOnEscape={!savingEndpoint}
          closeDisabled={savingEndpoint}
        >
          <form onSubmit={handleSaveEndpoint} className="space-y-3">
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {errorMsg}
              </div>
            ) : null}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Webhook className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <span>Alamat metadata cloud (<code>169.254.169.254</code>) diblokir PostgreSQL.</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="ep-name" className="text-xs font-medium text-foreground">
                  Nama Endpoint
                </label>
                <Input
                  id="ep-name"
                  value={epName}
                  onChange={(e) => setEpName(e.target.value)}
                  placeholder="ERP Payroll Listener"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ep-url" className="text-xs font-medium text-foreground">
                  Target URL
                </label>
                <Input id="ep-url" value={epUrl} onChange={(e) => setEpUrl(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label htmlFor="ep-events" className="text-xs font-medium text-foreground">
                  Event (pisah koma)
                </label>
                <Input
                  id="ep-events"
                  value={epEvents}
                  onChange={(e) => setEpEvents(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ep-retries" className="text-xs font-medium text-foreground">
                  Max Retries (1–10)
                </label>
                <Input
                  id="ep-retries"
                  type="number"
                  min={1}
                  max={10}
                  value={epRetries}
                  onChange={(e) => setEpRetries(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setWebhookModalOpen(false)}
                disabled={savingEndpoint}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={savingEndpoint || !companyId}>
                {savingEndpoint ? 'Menyimpan…' : 'Simpan Webhook Endpoint'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* Issue API Key Modal */}
        <Modal
          open={apiKeyModalOpen}
          onClose={() => {
            if (!issuingKey) setApiKeyModalOpen(false);
          }}
          title="Terbitkan Synthetic API Key (Zero Plaintext Storage)"
          subtitle="Key hanya tampil satu kali setelah diterbitkan dan disimpan sebagai hash SHA-256."
          size="lg"
          closeButtonLabel="Tutup form terbitkan API key"
          closeOnBackdrop={!issuingKey}
          closeOnEscape={!issuingKey}
          closeDisabled={issuingKey}
        >
          <form onSubmit={handleIssueKey} className="space-y-3">
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {errorMsg}
              </div>
            ) : null}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <KeyRound className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <span>Gunakan scope minimal sesuai kebutuhan integrasi.</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="key-name" className="text-xs font-medium text-foreground">
                  Nama API Key
                </label>
                <Input
                  id="key-name"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="ERP Reporting Read-Only"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="key-scopes" className="text-xs font-medium text-foreground">
                  Scopes (pisah koma)
                </label>
                <Input
                  id="key-scopes"
                  value={keyScopes}
                  onChange={(e) => setKeyScopes(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="key-rate" className="text-xs font-medium text-foreground">
                  Rate Limit / Menit
                </label>
                <Input
                  id="key-rate"
                  type="number"
                  min={1}
                  max={1000}
                  value={keyRateLimit}
                  onChange={(e) => setKeyRateLimit(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="key-days" className="text-xs font-medium text-foreground">
                  Masa Berlaku (Hari)
                </label>
                <Input
                  id="key-days"
                  type="number"
                  min={1}
                  max={365}
                  value={keyExpireDays}
                  onChange={(e) => setKeyExpireDays(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setApiKeyModalOpen(false)}
                disabled={issuingKey}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={issuingKey || !companyId}>
                {issuingKey ? 'Menerbitkan…' : 'Terbitkan API Key Integrasi'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* Slide-Over Detail Drawer for Outbox Event Payload, Delivery Attempts & DLQ Replay */}
        <Modal
          open={Boolean(selectedEvent)}
          onClose={() => {
            if (!replaying) setSelectedEvent(null);
          }}
          variant="drawer"
          size="lg"
          title={selectedEvent?.event_type ?? ''}
          subtitle={selectedEvent ? `Key: ${selectedEvent.idempotency_key}` : undefined}
          ariaLabel="Detail Outbox Event"
          closeButtonLabel="Tutup detail event"
          closeOnBackdrop={!replaying}
          closeOnEscape={!replaying}
          closeDisabled={replaying}
          bodyClassName="space-y-4"
        >
          {selectedEvent ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusChip
                    label={selectedEvent.status}
                    tone={outboxTone(selectedEvent.status)}
                  />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Attempt {selectedEvent.attempt_count}/{selectedEvent.max_attempts}
                  </span>
                </div>

                {selectedEvent.last_error ? (
                  <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
                    <strong>Catatan terakhir:</strong> {selectedEvent.last_error}
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Payload JSON
                  </p>
                  <pre className="overflow-x-auto rounded-lg border border-border bg-secondary/40 p-3 text-xs font-mono text-foreground">
                    {JSON.stringify(selectedEvent.payload, null, 2)}
                  </pre>
                </div>

                {selectedEvent.status === 'dead_letter' ? (
                  <form
                    onSubmit={handleReplayDeadLetter}
                    className="rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/50 p-4 space-y-2.5"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--info-text)]">
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>Replay Dead-Letter Event</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Mengembalikan event gagal ke antrean aktif (<code>pending</code>) setelah
                      sistem tujuan kembali normal, tanpa membuat duplikasi transaksi.
                    </p>
                    <div className="space-y-1">
                      <label htmlFor="replay-reason" className="text-xs text-foreground">
                        Alasan replay (min. 5 karakter)
                      </label>
                      <Input
                        id="replay-reason"
                        value={replayReason}
                        onChange={(e) => setReplayReason(e.target.value)}
                        placeholder="Endpoint tujuan pulih setelah perbaikan jaringan"
                      />
                    </div>
                    <Button type="submit" size="sm" disabled={replaying}>
                      {replaying ? 'Memproses…' : 'Replay Dead-Letter'}
                    </Button>
                  </form>
                ) : null}

                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span>Riwayat Delivery Attempts (Append-Only · {attempts.length})</span>
                  </div>
                  {attempts.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Belum ada percobaan pengiriman tercatat.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {attempts.map((a) => (
                        <li
                          key={a.id}
                          className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-foreground tabular-nums">
                              Attempt #{a.attempt_no} · HTTP {a.http_status ?? '—'} ·{' '}
                              {a.latency_ms} ms
                            </span>
                            <StatusChip
                              label={a.outcome}
                              tone={a.outcome === 'success' ? 'success' : 'danger'}
                            />
                          </div>
                          {a.error_message ? (
                            <p className="text-[var(--danger-text)]">{a.error_message}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
            </>
          ) : null}
        </Modal>
      </div>
    </AppShell>
  );
}
