import * as React from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { PageTabs } from '@/components/common/PageTabs';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { adminGetOrganizationTree } from '@/features/organization/organizationService';
import { RbacAssignmentDelegationPanels } from '@/features/rbac/RbacAssignmentDelegationPanels';
import { RbacMatrixPanels } from '@/features/rbac/RbacMatrixPanels';
import { adminListRbacOverview } from '@/features/rbac/rbacService';
import { usePermission } from '@/features/rbac/usePermission';
import type { OrganizationTreeResponse, RbacOverviewResponse } from '@/types/domain';

type RbacTab = 'dashboard' | 'roles' | 'permissions' | 'assignments' | 'delegations' | 'audit';

const RBAC_TABS: { id: RbacTab; label: string }[] = [
  { id: 'dashboard', label: 'Ringkasan Akses' },
  { id: 'roles', label: 'Role & Matriks' },
  { id: 'permissions', label: 'Katalog Izin' },
  { id: 'assignments', label: 'Penugasan Role' },
  { id: 'delegations', label: 'Delegasi' },
  { id: 'audit', label: 'Audit Log RBAC' },
];

const RBAC_ACTION_LABEL: Record<string, string> = {
  role_upserted: 'Peran Diperbarui',
  permission_updated: 'Izin Diperbarui',
  role_assigned: 'Peran Ditugaskan',
  role_assignment_updated: 'Penugasan Diperbarui',
  scope_changed: 'Cakupan Diubah',
  delegation_created: 'Delegasi Dibuat',
  delegation_updated: 'Delegasi Diperbarui',
  delegation_revoked: 'Delegasi Dicabut',
};

const RBAC_SCOPE_LABEL: Record<string, string> = {
  global: 'Global',
  group: 'Grup',
  company: 'Perusahaan',
  department: 'Departemen',
  branch: 'Cabang',
  business_unit: 'Unit Bisnis',
  self: 'Pribadi',
};

const RBAC_DETAIL_KEY_LABEL: Record<string, string> = {
  role_code: 'Peran',
  role_name: 'Nama peran',
  scope_type: 'Cakupan',
  permission_code: 'Izin',
  permissions_count: 'Jumlah izin',
  is_active: 'Aktif',
  reason: 'Alasan',
  delegatee_name: 'Penerima',
  expires_at: 'Berlaku s.d.',
  company_code: 'Perusahaan',
};

function formatRbacActionLabel(action: string): string {
  return RBAC_ACTION_LABEL[action] ?? action.replace(/_/g, ' ');
}

function formatRbacScopeLabel(scopeType: string | null | undefined): string {
  const key = (scopeType ?? 'global').toLowerCase();
  return RBAC_SCOPE_LABEL[key] ?? scopeType ?? 'Global';
}

function extractAuditDetailEntries(details: unknown): Array<{ label: string; value: string }> {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return [];
  const entries: Array<{ label: string; value: string }> = [];
  for (const [rawKey, rawVal] of Object.entries(details as Record<string, unknown>)) {
    if (rawVal === null || rawVal === undefined || rawVal === '') continue;
    const label = RBAC_DETAIL_KEY_LABEL[rawKey] ?? rawKey.replace(/_/g, ' ');
    let value: string;
    if (typeof rawVal === 'boolean') {
      value = rawVal ? 'Ya' : 'Tidak';
    } else if (Array.isArray(rawVal)) {
      value = rawVal.length > 3 ? `${rawVal.slice(0, 3).join(', ')} (+${rawVal.length - 3})` : rawVal.join(', ');
    } else if (typeof rawVal === 'object') {
      value = `${Object.keys(rawVal).length} bidang`;
    } else {
      value = String(rawVal);
    }
    entries.push({ label, value });
    if (entries.length >= 4) break;
  }
  return entries;
}

export function AdminRbacPage() {
  const { refreshPermissions, activeCompanyId, companySwitchNonce } = useAuth();
  const canManage = usePermission('access_control.manage');

  const [activeTab, setActiveTab] = React.useState<RbacTab>('dashboard');
  const [overview, setOverview] = React.useState<RbacOverviewResponse | null>(null);
  const [orgTree, setOrgTree] = React.useState<OrganizationTreeResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  // Audit log filter
  const [logSearch, setLogSearch] = React.useState('');
  const [logActionFilter, setLogActionFilter] = React.useState('all');

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rbacRes, treeRes] = await Promise.all([
        adminListRbacOverview(150),
        adminGetOrganizationTree(false).catch(() => null),
      ]);
      setOverview(rbacRes);
      setOrgTree(treeRes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat data kontrol akses.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData, activeCompanyId, companySwitchNonce]);

  const handleChanged = async (msg: string) => {
    setNotice(msg);
    setError(null);
    await loadData();
    if (refreshPermissions) {
      await refreshPermissions();
    }
  };

  const handleError = (msg: string) => {
    setNotice(null);
    setError(msg);
  };

  const filteredLogs = (overview?.audit_logs ?? []).filter((l) => {
    const q = logSearch.trim().toLowerCase();
    const readableAction = formatRbacActionLabel(l.action).toLowerCase();
    const matchesQ =
      !q ||
      l.actor_name.toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q) ||
      readableAction.includes(q) ||
      l.target_id.toLowerCase().includes(q);
    const matchesAction = logActionFilter === 'all' || l.action === logActionFilter;
    return matchesQ && matchesAction;
  });

  return (
    <AppShell role="admin" pageTitle="Hak Akses">
      <div className="space-y-6">
        <PageHeader
          title="Hak Akses"
          description="Kelola role dinamis, katalog permission modular, penugasan scope organisasi, delegasi sementara, serta log audit keamanan."
          action={
            <div className="flex flex-wrap items-center gap-2">
              {canManage.isLegacyFallback && (
                <StatusChip label="Mode Transisi: Admin Perusahaan" tone="info" />
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadData()}
                disabled={loading}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Muat ulang
              </Button>
            </div>
          }
        />

        {notice && (
          <div
            role="status"
            className="rounded-[12px] border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-sm text-[var(--success-text)]"
          >
            {notice}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            {error}
          </div>
        )}

        <PageTabs
          items={RBAC_TABS}
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="Tab hak akses dan delegasi"
        />

        {loading && !overview ? (
          <div className="rounded-[12px] border border-border bg-card p-8 text-center text-sm text-[var(--muted-foreground)]">
            Memuat data kontrol akses…
          </div>
        ) : overview ? (
          activeTab === 'dashboard' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <MetricCard label="Total peran aktif" value={String(overview.summary.total_roles)} />
                <MetricCard label="Total izin" value={String(overview.summary.total_permissions)} />
                <MetricCard label="Penugasan peran aktif" value={String(overview.summary.active_assignments)} />
                <MetricCard label="Delegasi aktif" value={String(overview.summary.active_delegations)} />
              </div>

              <div className="rounded-[12px] border border-border bg-card p-4">
                <h3 className="text-sm font-semibold text-foreground">
                  Aktivitas Keamanan Hak Akses Terbaru
                </h3>
                {overview.audit_logs.length === 0 ? (
                  <EmptyState
                    compact
                    icon={ShieldCheck}
                    title="Belum ada aktivitas perubahan hak akses"
                    description="Setiap perubahan peran, izin, cakupan, atau delegasi akan tercatat otomatis di sini."
                  />
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-[var(--muted-foreground)]">
                          <th className="py-2 pr-3">Waktu</th>
                          <th className="py-2 pr-3">Aktor</th>
                          <th className="py-2 pr-3">Aksi</th>
                          <th className="py-2 pr-3">Target</th>
                          <th className="py-2">Cakupan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.audit_logs.slice(0, 10).map((log) => (
                          <tr key={log.id} className="border-b border-border/60">
                            <td className="py-2 pr-3 tabular-nums text-muted-foreground">
                              {log.created_at.slice(0, 19).replace('T', ' ')}
                            </td>
                            <td className="py-2 pr-3 font-medium text-foreground">{log.actor_name}</td>
                            <td className="py-2 pr-3">
                              <StatusChip label={formatRbacActionLabel(log.action)} tone="info" />
                            </td>
                            <td className="py-2 pr-3 font-mono text-muted-foreground">
                              {log.target_type}:{log.target_id.slice(0, 8)}
                            </td>
                            <td className="py-2 text-foreground">
                              {formatRbacScopeLabel(log.scope_type)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : activeTab === 'roles' || activeTab === 'permissions' ? (
            <RbacMatrixPanels
              mode={activeTab}
              overview={overview}
              onChanged={handleChanged}
              onError={handleError}
            />
          ) : activeTab === 'assignments' || activeTab === 'delegations' ? (
            <RbacAssignmentDelegationPanels
              mode={activeTab}
              overview={overview}
              orgTree={orgTree}
              onChanged={handleChanged}
              onError={handleError}
            />
          ) : (
            <div className="rounded-[12px] border border-border bg-card p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Log Audit Hak Akses (Permanen)
                  </h3>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    Catatan perubahan peran, izin, cakupan, dan delegasi yang tercatat permanen untuk kebutuhan audit.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Input
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Cari aktor atau aksi…"
                    className="h-8 w-44 text-xs"
                  />
                  <select
                    id="rbac-log-action-filter"
                    name="rbac_log_action_filter"
                    aria-label="Filter aksi audit RBAC"
                    value={logActionFilter}
                    onChange={(e) => setLogActionFilter(e.target.value)}
                    className="h-8 rounded-[8px] border border-border bg-card px-2 text-xs text-foreground"
                  >
                    <option value="all">Semua aksi</option>
                    {Object.entries(RBAC_ACTION_LABEL).map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredLogs.length === 0 ? (
                <EmptyState
                  compact
                  icon={ShieldCheck}
                  title="Tidak ada log audit yang cocok"
                  description="Ubah kata kunci pencarian atau filter jenis aksi untuk melihat riwayat audit hak akses."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[var(--muted-foreground)]">
                        <th className="py-2 pr-3">Waktu</th>
                        <th className="py-2 pr-3">Aktor</th>
                        <th className="py-2 pr-3">Aksi</th>
                        <th className="py-2 pr-3">Target</th>
                        <th className="py-2 pr-3">Cakupan</th>
                        <th className="py-2">Ringkasan Perubahan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLogs.map((l) => {
                        const detailEntries = extractAuditDetailEntries(l.details);
                        return (
                          <tr key={l.id} className="border-b border-border/60">
                            <td className="py-2 pr-3 tabular-nums text-muted-foreground whitespace-nowrap">
                              {l.created_at.slice(0, 19).replace('T', ' ')}
                            </td>
                            <td className="py-2 pr-3 font-medium text-foreground">{l.actor_name}</td>
                            <td className="py-2 pr-3">
                              <StatusChip label={formatRbacActionLabel(l.action)} tone="info" />
                            </td>
                            <td className="py-2 pr-3 font-mono text-muted-foreground whitespace-nowrap">
                              {l.target_type}:{l.target_id.slice(0, 8)}
                            </td>
                            <td className="py-2 pr-3 text-foreground">
                              {formatRbacScopeLabel(l.scope_type)}
                            </td>
                            <td className="py-2">
                              {detailEntries.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {detailEntries.map((entry) => (
                                    <span
                                      key={entry.label}
                                      className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/50 px-1.5 py-0.5 text-[11px] text-foreground"
                                    >
                                      <span className="text-muted-foreground">{entry.label}:</span>
                                      <span className="font-medium">{entry.value}</span>
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )
        ) : null}
      </div>
    </AppShell>
  );
}
