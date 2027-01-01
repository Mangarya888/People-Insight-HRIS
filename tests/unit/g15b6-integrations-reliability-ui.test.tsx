import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FreshnessBanner } from '@/components/common/FreshnessBanner';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { LoginPage } from '@/features/auth/LoginPage';
import { AdminIntegrationsPage } from '@/features/integrations/AdminIntegrationsPage';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type {
  CompanySummary,
  IntegrationApiKey,
  IntegrationDeliveryAttempt,
  IntegrationOutboxEvent,
  IntegrationWebhookEndpoint,
  MyPermissionsResponse,
  SessionContext,
  SystemReliabilityAudit,
} from '@/types/domain';

const PI_HQ_ID = '00000000-0000-4000-8000-000000000010';
const PI_SG_ID = '535ee645-5f93-4c1c-9d59-d2975fbd4f8f';

const listReliabilityAuditsMock = vi.fn();
const runSystemReliabilityAuditMock = vi.fn();
const listOutboxEventsMock = vi.fn();
const listDeliveryAttemptsMock = vi.fn();
const emitIntegrationEventMock = vi.fn();
const replayDeadLetterEventMock = vi.fn();
const listWebhookEndpointsMock = vi.fn();
const upsertWebhookEndpointMock = vi.fn();
const listApiKeysMock = vi.fn();
const issueSyntheticApiKeyMock = vi.fn();
const revokeSyntheticApiKeyMock = vi.fn();

vi.mock('@/features/integrations/integrationService', () => ({
  listReliabilityAudits: (...args: unknown[]) => listReliabilityAuditsMock(...args),
  runSystemReliabilityAudit: (...args: unknown[]) => runSystemReliabilityAuditMock(...args),
  listOutboxEvents: (...args: unknown[]) => listOutboxEventsMock(...args),
  listDeliveryAttempts: (...args: unknown[]) => listDeliveryAttemptsMock(...args),
  emitIntegrationEvent: (...args: unknown[]) => emitIntegrationEventMock(...args),
  replayDeadLetterEvent: (...args: unknown[]) => replayDeadLetterEventMock(...args),
  listWebhookEndpoints: (...args: unknown[]) => listWebhookEndpointsMock(...args),
  upsertWebhookEndpoint: (...args: unknown[]) => upsertWebhookEndpointMock(...args),
  listApiKeys: (...args: unknown[]) => listApiKeysMock(...args),
  issueSyntheticApiKey: (...args: unknown[]) => issueSyntheticApiKeyMock(...args),
  revokeSyntheticApiKey: (...args: unknown[]) => revokeSyntheticApiKeyMock(...args),
}));

const CO_HQ: CompanySummary = {
  id: PI_HQ_ID,
  group_id: 'grp-1',
  group_name: 'GRP-E2E',
  code: 'PI-HQ',
  legal_name: 'PI-HQ Entity',
  display_name: 'PI-HQ',
  registration_number_demo: 'REG-HQ',
  tax_id_demo: null,
  address: 'Makassar',
  city: 'Makassar',
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'company_admin',
  employee_code_prefix: 'PI-',
  default_work_start: '08:00:00',
  default_work_end: '17:00:00',
  default_late_grace_minutes: 15,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

const CO_SG: CompanySummary = {
  ...CO_HQ,
  id: PI_SG_ID,
  code: 'PI-SG',
  display_name: 'PI-SG',
  timezone: 'Asia/Singapore',
  currency: 'SGD',
  is_default: false,
};

function makeAdminAuth(company: CompanySummary): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-admin',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Admin E2E',
    employee_status: null,
    department_name: null,
  };
  const perms: MyPermissionsResponse = {
    is_legacy_admin_fallback: false,
    max_rank: 90,
    roles: [],
    grants: [
      { permission_code: 'access_control.manage', scope_type: 'company', scope_id: company.id, source: 'role' },
      { permission_code: 'organization.manage', scope_type: 'company', scope_id: company.id, source: 'role' },
    ],
    delegated_grants: [],
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: perms,
    permissionsError: null,
    companies: [CO_HQ, CO_SG],
    activeCompanyId: company.id,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

describe('G15-B.6 Enterprise Integration & Reliability UI + P3 Polish Closure', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listReliabilityAuditsMock.mockResolvedValue([]);
    listOutboxEventsMock.mockResolvedValue([]);
    listDeliveryAttemptsMock.mockResolvedValue([]);
    listWebhookEndpointsMock.mockResolvedValue([]);
    listApiKeysMock.mockResolvedValue([]);
  });

  it('closes DEF-G15B4-UI-MINOR-01: LoginPage & FreshnessBanner have zero akademik label and use dynamic timezone', () => {
    const { unmount } = render(
      <AuthContext.Provider
        value={{
          ...makeAdminAuth(CO_SG),
          context: null,
        }}
      >
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.queryByText(/akademik/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Portal Autentikasi/i)).toBeInTheDocument();
    unmount();

    render(
      <FreshnessBanner
        rangeLabel="1 Des 2026 – 25 Des 2026"
        timezone="Asia/Singapore"
        lastRefreshed="25 Des 2026, 12.00 WITA"
      />,
    );
    expect(screen.getByText('Asia/Singapore')).toBeInTheDocument();
    expect(screen.queryByText(/\bWITA\b/)).not.toBeInTheDocument();
  });

  it('maps 0034 PostgreSQL integration error codes safely', () => {
    expect(mapFriendlyError(new Error('SSRF_BLOCKED: metadata'))).toMatch(/SSRF protection/i);
    expect(mapFriendlyError(new Error('INVALID_WEBHOOK_URL: bad'))).toMatch(/https:\/\//i);
    expect(mapFriendlyError(new Error('INVALID_REPLAY_REASON: short'))).toMatch(/minimal 5 karakter/i);
    expect(mapFriendlyError(new Error('DELIVERY_LOG_IMMUTABLE'))).toMatch(/append-only/i);
  });

  it('renders AdminIntegrationsPage with reliability audit, DLQ replay drawer, webhook SSRF feedback, and one-time synthetic API key reveal & revoke', async () => {
    const audit: SystemReliabilityAudit = {
      id: 'aud-1',
      company_id: PI_HQ_ID,
      executed_by: 'u-admin',
      rls_coverage_pct: 100,
      secdef_safe_pct: 100,
      private_buckets_count: 4,
      unvalidated_constraints_count: 0,
      pending_outbox_count: 0,
      dead_letter_count: 1,
      overall_status: 'degraded',
      details: {
        public_tables_total: 78,
        rls_enabled_tables: 78,
        secdef_total: 202,
        secdef_safe: 202,
      },
      created_at: '2026-12-25T05:00:00Z',
    };
    const dlqEvent: IntegrationOutboxEvent = {
      id: 'evt-dlq-1',
      company_id: PI_HQ_ID,
      event_type: 'payroll.finalized',
      aggregate_type: 'payroll_period',
      aggregate_id: PI_HQ_ID,
      idempotency_key: 'UNIT-DLQ-01',
      payload: { period: '2026-11' },
      status: 'dead_letter',
      attempt_count: 3,
      max_attempts: 3,
      next_attempt_at: '2026-12-25T05:00:00Z',
      last_error: 'Gateway Timeout 3',
      signature_sha256: 'a'.repeat(64),
      created_by: 'u-admin',
      created_at: '2026-12-25T04:55:00Z',
      updated_at: '2026-12-25T05:00:00Z',
    };
    const attempt: IntegrationDeliveryAttempt = {
      id: 'att-1',
      company_id: PI_HQ_ID,
      event_id: 'evt-dlq-1',
      endpoint_id: null,
      attempt_no: 3,
      http_status: 504,
      latency_ms: 250,
      outcome: 'failed',
      error_message: 'Gateway Timeout 3',
      created_at: '2026-12-25T05:00:00Z',
    };
    const endpoint: IntegrationWebhookEndpoint = {
      id: 'ep-1',
      company_id: PI_HQ_ID,
      name: 'Local Sim Listener',
      target_url: 'http://127.0.0.1:9999/hook',
      secret_sha256: 'b'.repeat(64),
      subscribed_events: ['payroll.finalized'],
      is_active: true,
      max_retries: 3,
      created_by: 'u-admin',
      created_at: '2026-12-25T04:00:00Z',
      updated_at: '2026-12-25T04:00:00Z',
    };
    const keyRow: IntegrationApiKey = {
      id: 'key-1',
      company_id: PI_HQ_ID,
      key_name: 'ERP Sync Key',
      key_prefix: 'pi_sim_abcdef12',
      key_hash_sha256: 'c'.repeat(64),
      scopes: ['payroll.read'],
      rate_limit_per_min: 60,
      status: 'active',
      expires_at: '2027-03-25T00:00:00Z',
      last_used_at: null,
      revoked_at: null,
      revoked_by: null,
      created_by: 'u-admin',
      created_at: '2026-12-25T04:00:00Z',
      updated_at: '2026-12-25T04:00:00Z',
    };

    listReliabilityAuditsMock.mockResolvedValue([audit]);
    runSystemReliabilityAuditMock.mockResolvedValue({ ...audit, overall_status: 'healthy', dead_letter_count: 0 });
    listOutboxEventsMock.mockResolvedValue([dlqEvent]);
    listDeliveryAttemptsMock.mockResolvedValue([attempt]);
    replayDeadLetterEventMock.mockResolvedValue({ ...dlqEvent, status: 'pending', attempt_count: 0 });
    listWebhookEndpointsMock.mockResolvedValue([endpoint]);
    listApiKeysMock.mockResolvedValue([keyRow]);
    issueSyntheticApiKeyMock.mockResolvedValue({
      id: 'key-2',
      company_id: PI_HQ_ID,
      key_name: 'BI Warehouse Key',
      key_prefix: 'pi_sim_12345678',
      key_hash_sha256: 'd'.repeat(64),
      synthetic_key: 'pi_sim_1234567890abcdef1234567890abcdef',
      scopes: ['payroll.read'],
      rate_limit_per_min: 60,
      status: 'active',
      expires_at: '2027-03-25T00:00:00Z',
      simulation_only: true,
    });
    revokeSyntheticApiKeyMock.mockResolvedValue({ ...keyRow, status: 'revoked' });

    render(
      <AuthContext.Provider value={makeAdminAuth(CO_HQ)}>
        <MemoryRouter>
          <AdminIntegrationsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('UNIT-DLQ-01')).toBeInTheDocument();
    });
    expect(screen.getByText('78/78 tabel public')).toBeInTheDocument();

    // Run reliability audit button
    fireEvent.click(screen.getByRole('button', { name: /Jalankan Audit Reliabilitas/i }));
    await waitFor(() => {
      expect(runSystemReliabilityAuditMock).toHaveBeenCalledWith(PI_HQ_ID);
    });

    // Open slide-over drawer & replay dead-letter
    fireEvent.click(screen.getByRole('button', { name: /Detail/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Detail Outbox Event' })).toBeInTheDocument();
      expect(screen.getByText(/Attempt #3/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Alasan replay/i), {
      target: { value: 'Endpoint tujuan sudah kembali aktif' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Replay Dead-Letter/i }));
    await waitFor(() => {
      expect(replayDeadLetterEventMock).toHaveBeenCalledWith(
        'evt-dlq-1',
        'Endpoint tujuan sudah kembali aktif',
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tutup detail event' }));

    // Webhook endpoints tab
    fireEvent.click(screen.getByRole('tab', { name: /Webhook Endpoints/i }));
    expect(screen.getByText('Local Sim Listener')).toBeInTheDocument();

    // API Keys tab: open modal, issue one-time key + revoke existing key
    fireEvent.click(screen.getByRole('tab', { name: /API Keys Integrasi/i }));
    fireEvent.click(screen.getByRole('button', { name: /Terbitkan API Key/i }));
    fireEvent.change(screen.getByLabelText('Nama API Key'), {
      target: { value: 'BI Warehouse Key' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Terbitkan API Key Integrasi/i }));
    await waitFor(() => {
      expect(
        screen.getByText('pi_sim_1234567890abcdef1234567890abcdef'),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Cabut Key/i }));
    await waitFor(() => {
      expect(revokeSyntheticApiKeyMock).toHaveBeenCalledWith('key-1');
    });
  });

  it('closes DEF-G15B4-UI-MINOR-02: exposes Integrasi & Reliabilitas in AppShell nav and keeps compact mobile topbar controls', async () => {
    render(
      <AuthContext.Provider value={makeAdminAuth(CO_SG)}>
        <MemoryRouter>
          <AdminIntegrationsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Integrasi & Reliabilitas').length).toBeGreaterThanOrEqual(1);
    });
    const switcher = screen.getByLabelText('Pilih perusahaan aktif');
    expect(switcher.className).toContain('w-full');
    expect(switcher.className).toContain('truncate');
  });
});
