import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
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
    const matchesQ =
      !q ||
      l.actor_name.toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q) ||
      l.target_id.toLowerCase().includes(q);
    const matchesAction = logActionFilter === 'all' || l.action === logActionFilter;
    return matchesQ && matchesAction;
  });

  return (
    <AppShell role="admin" pageTitle="Kontrol Akses">
      <div className="space-y-6">
        <PageHeader
          title="Kontrol Akses & Delegasi RBAC (G13C)"
          description="Kelola role dinamis, katalog permission modular, penugasan scope organisasi, delegasi sementara, serta log audit keamanan."
          action={
            <div className="flex flex-wrap items-center gap-2">
              {canManage.isLegacyFallback && (
                <StatusChip label="Mode Transisi: Legacy Admin Fallback" tone="info" />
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

        <div className="flex flex-wrap gap-2 border-b border-border pb-3">
          {RBAC_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={
                activeTab === tab.id
                  ? 'rounded-[8px] bg-primary px-3 py-1.5 text-xs font-medium text-white'
                  : 'rounded-[8px] border border-border bg-white px-3 py-1.5 text-xs font-medium text-[var(--muted-foreground)] hover:text-foreground'
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading && !overview ? (
          <div className="rounded-[12px] border border-border bg-white p-8 text-center text-sm text-[var(--muted-foreground)]">
            Memuat data kontrol akses RBAC...
          </div>
        ) : overview ? (
          activeTab === 'dashboard' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <MetricCard label="Total role aktif" value={String(overview.summary.total_roles)} />
                <MetricCard label="Total permission" value={String(overview.summary.total_permissions)} />
                <MetricCard label="Penugasan role aktif" value={String(overview.summary.active_assignments)} />
                <MetricCard label="Delegasi aktif" value={String(overview.summary.active_delegations)} />
              </div>

              <div className="rounded-[12px] border border-border bg-white p-4">
                <h3 className="text-sm font-semibold text-foreground">
                  Aktivitas Keamanan RBAC Terbaru
                </h3>
                {overview.audit_logs.length === 0 ? (
                  <p className="mt-2 text-xs text-[var(--muted-foreground)]">
                    Belum ada aktivitas perubahan kontrol akses yang tercatat.
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-[var(--muted-foreground)]">
                          <th className="py-2 pr-3">Waktu</th>
                          <th className="py-2 pr-3">Aktor</th>
                          <th className="py-2 pr-3">Aksi</th>
                          <th className="py-2 pr-3">Target</th>
                          <th className="py-2">Scope</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.audit_logs.slice(0, 10).map((log) => (
                          <tr key={log.id} className="border-b border-border/60">
                            <td className="py-2 pr-3 font-mono">{log.created_at.slice(0, 19).replace('T', ' ')}</td>
                            <td className="py-2 pr-3 font-medium">{log.actor_name}</td>
                            <td className="py-2 pr-3"><StatusChip label={log.action} tone="info" /></td>
                            <td className="py-2 pr-3 font-mono">{log.target_type}:{log.target_id.slice(0, 8)}</td>
                            <td className="py-2">{log.scope_type ?? 'global'}</td>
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
            <div className="rounded-[12px] border border-border bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Log Audit RBAC (Append-Only)
                  </h3>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    Catatan perubahan role, permission, scope, dan delegasi yang tidak dapat diubah atau dihapus.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Input
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Cari aktor atau target..."
                    className="h-8 w-44 text-xs"
                  />
                  <select
                    aria-label="Filter aksi audit RBAC"
                    value={logActionFilter}
                    onChange={(e) => setLogActionFilter(e.target.value)}
                    className="h-8 rounded-[8px] border border-border bg-white px-2 text-xs"
                  >
                    <option value="all">Semua aksi</option>
                    <option value="role_upserted">role_upserted</option>
                    <option value="permission_updated">permission_updated</option>
                    <option value="role_assigned">role_assigned</option>
                    <option value="role_assignment_updated">role_assignment_updated</option>
                    <option value="scope_changed">scope_changed</option>
                    <option value="delegation_created">delegation_created</option>
                    <option value="delegation_updated">delegation_updated</option>
                    <option value="delegation_revoked">delegation_revoked</option>
                  </select>
                </div>
              </div>

              {filteredLogs.length === 0 ? (
                <p className="text-xs text-[var(--muted-foreground)]">
                  Tidak ada log audit yang cocok dengan filter.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[var(--muted-foreground)]">
                        <th className="py-2 pr-3">Waktu</th>
                        <th className="py-2 pr-3">Aktor</th>
                        <th className="py-2 pr-3">Aksi</th>
                        <th className="py-2 pr-3">Target</th>
                        <th className="py-2 pr-3">Scope</th>
                        <th className="py-2">Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLogs.map((l) => (
                        <tr key={l.id} className="border-b border-border/60">
                          <td className="py-2 pr-3 font-mono">{l.created_at.slice(0, 19).replace('T', ' ')}</td>
                          <td className="py-2 pr-3 font-medium">{l.actor_name}</td>
                          <td className="py-2 pr-3"><StatusChip label={l.action} tone="info" /></td>
                          <td className="py-2 pr-3 font-mono">{l.target_type}:{l.target_id.slice(0, 8)}</td>
                          <td className="py-2 pr-3">{l.scope_type ?? 'global'}</td>
                          <td className="py-2 font-mono text-[11px] text-[var(--muted-foreground)]">
                            {JSON.stringify(l.details)}
                          </td>
                        </tr>
                      ))}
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
