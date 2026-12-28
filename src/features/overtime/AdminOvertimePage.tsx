import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { AdminPaginationFooter } from '@/components/common/AdminPaginationFooter';
import { PageHeader } from '@/components/common/PageHeader';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import { useAuth } from '@/features/auth/useAuth';
import {
  OvertimeApprovalPanel,
  type OvertimeApprovalTab,
} from '@/features/overtime/OvertimeApprovalPanel';
import { OvertimePolicyPanel } from '@/features/overtime/OvertimePolicyPanel';
import {
  listAdminOvertimeRequests,
  listOvertimePolicies,
} from '@/features/overtime/overtimeService';
import { usePermission } from '@/features/rbac/usePermission';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  getPaginationMeta,
  mergeUniqueById,
  type PaginationMeta,
} from '@/lib/pagination';
import type { OvertimePolicy, OvertimeRequest } from '@/types/domain';

export function AdminOvertimePage() {
  const { activeCompanyId, companySwitchNonce } = useAuth();
  const canManageOvertimePolicies = usePermission('payroll.manage', 'any').allowed;
  const canApproveOvertime = usePermission('overtime.approve', 'any').allowed;
  const [tab, setTab] = React.useState<'approvals' | 'policies'>('approvals');
  const [approvalTab, setApprovalTab] = React.useState<OvertimeApprovalTab>('pending_hr');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [requests, setRequests] = React.useState<OvertimeRequest[]>([]);
  const [policies, setPolicies] = React.useState<OvertimePolicy[]>([]);
  const [pageMeta, setPageMeta] = React.useState<PaginationMeta>({
    totalCount: 0,
    page: 1,
    pageSize: DEFAULT_ADMIN_PAGE_SIZE,
    hasMore: false,
  });
  const [loadingMore, setLoadingMore] = React.useState(false);

  const queryMode: 'pending' | 'history' = approvalTab === 'history' ? 'history' : 'pending';

  const activeTabCount = React.useMemo(() => {
    if (approvalTab === 'pending_hr') {
      return requests.filter((r) => r.status === 'pending' && r.approval_stage === 'hr').length;
    }
    if (approvalTab === 'pending_manager') {
      return requests.filter(
        (r) =>
          r.status === 'pending' &&
          (r.approval_stage === 'manager' || r.approval_stage === 'returned'),
      ).length;
    }
    return requests.filter((r) => r.status !== 'pending').length;
  }, [requests, approvalTab]);

  const loadAll = React.useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setErrorMsg(null);
      }
      try {
        const [reqs, pols] = await Promise.all([
          listAdminOvertimeRequests(
            queryMode === 'pending' ? { status: 'pending' } : undefined,
          ),
          listOvertimePolicies(),
        ]);
        setRequests(reqs);
        setPageMeta(getPaginationMeta(reqs));
        setPolicies(pols);
      } catch (err) {
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat manajemen lembur.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [queryMode],
  );

  const handleLoadMore = React.useCallback(async () => {
    if (loadingMore || !pageMeta.hasMore) return;
    setLoadingMore(true);
    try {
      const nextRows = await listAdminOvertimeRequests({
        page: pageMeta.page + 1,
        pageSize: pageMeta.pageSize,
        ...(queryMode === 'pending' ? { status: 'pending' } : {}),
      });
      setRequests((prev) => mergeUniqueById(prev, nextRows));
      setPageMeta(getPaginationMeta(nextRows));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat halaman lembur berikutnya.',
      );
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, pageMeta, queryMode]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll, activeCompanyId, companySwitchNonce]);

  const realtimeTables = React.useMemo(() => ['overtime_requests'] as const, []);
  const handleRealtimeRefresh = React.useCallback(() => {
    void loadAll(true);
  }, [loadAll]);
  const realtimeStatus = useCompanyRealtimeSync({
    companyId: activeCompanyId,
    tables: realtimeTables,
    onEvent: handleRealtimeRefresh,
    channelKey: 'admin-overtime',
  });

  return (
    <AppShell role="admin" pageTitle="Lembur">
      <div className="space-y-6">
        <PageHeader
          title="Lembur"
          description="Tinjau pengajuan lembur karyawan, verifikasi realisasi absensi, dan atur tarif perhitungan otomatis ke payroll."
          action={<RealtimeLiveBadge status={realtimeStatus} />}
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="flex gap-4 border-b border-border" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'approvals'}
            onClick={() => setTab('approvals')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'approvals'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Persetujuan &amp; Riwayat
          </button>
          {canManageOvertimePolicies ? (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'policies'}
              onClick={() => setTab('policies')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                tab === 'policies'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Kebijakan &amp; Tarif Lembur
            </button>
          ) : null}
        </div>

        {tab === 'approvals' ? (
          <div className="space-y-3">
            <OvertimeApprovalPanel
              requests={requests}
              loading={loading}
              activeTab={approvalTab}
              onTabChange={setApprovalTab}
              canApprove={canApproveOvertime}
              onRefresh={() => loadAll(true)}
            />
            {!loading && (activeTabCount > 0 || pageMeta.hasMore) ? (
              <AdminPaginationFooter
                loadedCount={activeTabCount}
                totalCount={pageMeta.hasMore ? pageMeta.totalCount : activeTabCount}
                hasMore={pageMeta.hasMore}
                loadingMore={loadingMore}
                onLoadMore={() => void handleLoadMore()}
                itemLabel="pengajuan lembur"
                pageSize={pageMeta.pageSize}
              />
            ) : null}
          </div>
        ) : (
          <OvertimePolicyPanel policies={policies} onRefresh={loadAll} />
        )}
      </div>
    </AppShell>
  );
}
