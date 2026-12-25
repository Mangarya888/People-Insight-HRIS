import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { AdminPaginationFooter } from '@/components/common/AdminPaginationFooter';
import { PageHeader } from '@/components/common/PageHeader';
import { OvertimeApprovalPanel } from '@/features/overtime/OvertimeApprovalPanel';
import { OvertimePolicyPanel } from '@/features/overtime/OvertimePolicyPanel';
import {
  listAdminOvertimeRequests,
  listOvertimePolicies,
} from '@/features/overtime/overtimeService';
import { usePermission } from '@/features/rbac/usePermission';
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  getPaginationMeta,
  mergeUniqueById,
  type PaginationMeta,
} from '@/lib/pagination';
import type { OvertimePolicy, OvertimeRequest } from '@/types/domain';

export function AdminOvertimePage() {
  const canManageOvertimePolicies = usePermission('payroll.manage', 'any').allowed;
  const [tab, setTab] = React.useState<'approvals' | 'policies'>('approvals');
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

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [reqs, pols] = await Promise.all([
        listAdminOvertimeRequests(),
        listOvertimePolicies(),
      ]);
      setRequests(reqs);
      setPageMeta(getPaginationMeta(reqs));
      setPolicies(pols);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat manajemen lembur.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleLoadMore = React.useCallback(async () => {
    if (loadingMore || !pageMeta.hasMore) return;
    setLoadingMore(true);
    try {
      const nextRows = await listAdminOvertimeRequests({
        page: pageMeta.page + 1,
        pageSize: pageMeta.pageSize,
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
  }, [loadingMore, pageMeta]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <AppShell role="admin" pageTitle="Manajemen Lembur">
      <div className="space-y-6">
        <PageHeader
          title="Manajemen Lembur"
          description="Tinjau pengajuan lembur karyawan, verifikasi realisasi absensi, dan atur tarif perhitungan otomatis ke payroll."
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
            <OvertimeApprovalPanel requests={requests} loading={loading} onRefresh={loadAll} />
            {!loading ? (
              <AdminPaginationFooter
                loadedCount={requests.length}
                totalCount={pageMeta.totalCount}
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
