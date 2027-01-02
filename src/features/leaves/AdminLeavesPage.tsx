import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarDays, ExternalLink, Loader2, Paperclip, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { AdminPaginationFooter } from '@/components/common/AdminPaginationFooter';
import { BulkApprovalBar } from '@/components/common/BulkApprovalBar';
import { PageHeader } from '@/components/common/PageHeader';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { processApprovalAction } from '@/features/approvals/approvalEngineService';
import { useAuth } from '@/features/auth/useAuth';
import { AdminLeaveManagementPage } from '@/features/leaves/AdminLeaveManagementPage';
import { ApprovalTimeline } from '@/features/leaves/ApprovalTimeline';
import { computeLeaveTeamOverlapMap } from '@/features/leaves/leaveOverlapHelpers';
import {
  adminEscalateLeaveToHr,
  createLeaveEvidenceSignedUrl,
  getLeaveApprovalLogs,
  getLeaveDisplayStatus,
  listAdminLeaves,
  reviewLeaveRequest,
} from '@/features/leaves/leaveService';
import { usePermission } from '@/features/rbac/usePermission';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import {
  makeBulkApprovalIdempotencyKey,
  runBulkApprovalByEmployee,
} from '@/lib/bulkApproval';
import { isOptimisticLockConflictError, mapFriendlyError } from '@/lib/friendlyErrors';
import { formatDateID } from '@/lib/format';
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  getPaginationMeta,
  mergeUniqueById,
  type PaginationMeta,
} from '@/lib/pagination';
import type { LeaveApprovalLog, LeaveRequest, LeaveType } from '@/types/domain';

const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  permission: 'Izin pribadi',
  sick: 'Sakit',
  annual_leave: 'Cuti tahunan',
};

type LeaveStatusFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'cancelled';
type LeaveStageTab = 'pending_hr' | 'pending_manager' | 'history';

function parseLeaveStatusParam(raw: string | null): LeaveStatusFilter | null {
  if (
    raw === 'all' ||
    raw === 'pending' ||
    raw === 'approved' ||
    raw === 'rejected' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return null;
}

function parseLeaveStageParam(raw: string | null): LeaveStageTab | null {
  if (raw === 'pending_hr' || raw === 'pending_manager' || raw === 'history') return raw;
  return null;
}

function parseLeaveTypeParam(raw: string | null): 'all' | LeaveType {
  if (raw === 'annual_leave' || raw === 'sick' || raw === 'permission') return raw;
  return 'all';
}

function parseIsoDateParam(raw: string | null): string | null {
  if (!raw) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

export function AdminLeavesPage() {
  const { activeCompanyId, companySwitchNonce } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlStatusParam = parseLeaveStatusParam(searchParams.get('status'));
  const urlStageParam = parseLeaveStageParam(searchParams.get('stage'));
  const urlTypeParam = parseLeaveTypeParam(searchParams.get('type'));
  const urlQueryParam = searchParams.get('q') ?? '';
  const urlActiveOnParam = parseIsoDateParam(searchParams.get('active_on'));
  const urlTabParam = searchParams.get('tab');
  const canManageLeave = usePermission('leave.manage', 'any').allowed;
  const canFinalApproveLeave =
    usePermission('leave.approve', 'any').allowed && canManageLeave;
  const [modeTab, setModeTab] = React.useState<'approvals' | 'policies'>(() =>
    urlTabParam === 'policies' && canManageLeave ? 'policies' : 'approvals',
  );
  const [tab, setTabState] = React.useState<LeaveStageTab>(() => {
    if (urlStageParam) return urlStageParam;
    if (
      urlStatusParam === 'approved' ||
      urlStatusParam === 'rejected' ||
      urlStatusParam === 'cancelled'
    ) {
      return 'history';
    }
    return 'pending_hr';
  });

  React.useEffect(() => {
    if (urlTabParam === 'policies' && canManageLeave) {
      setModeTab('policies');
    } else if (urlTabParam === 'approvals') {
      setModeTab('approvals');
    }
  }, [urlTabParam, canManageLeave]);

  const syncLeaveParams = React.useCallback(
    (patch: {
      tab?: 'approvals' | 'policies';
      stage?: LeaveStageTab;
      q?: string;
      type?: 'all' | LeaveType;
      status?: LeaveStatusFilter;
      active_on?: string | null;
    }) => {
      const nextParams = new URLSearchParams(searchParams);
      if (patch.tab !== undefined) {
        if (patch.tab === 'approvals') nextParams.delete('tab');
        else nextParams.set('tab', patch.tab);
      }
      if (patch.stage !== undefined) {
        if (patch.stage === 'pending_hr') nextParams.delete('stage');
        else nextParams.set('stage', patch.stage);
      }
      if (patch.q !== undefined) {
        if (patch.q.trim()) nextParams.set('q', patch.q);
        else nextParams.delete('q');
      }
      if (patch.type !== undefined) {
        if (patch.type === 'all') nextParams.delete('type');
        else nextParams.set('type', patch.type);
      }
      if (patch.status !== undefined) {
        if (patch.status === 'all') nextParams.delete('status');
        else nextParams.set('status', patch.status);
      }
      if (patch.active_on !== undefined) {
        if (patch.active_on) nextParams.set('active_on', patch.active_on);
        else nextParams.delete('active_on');
      }
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const handleModeTabChange = (next: 'approvals' | 'policies') => {
    setModeTab(next);
    syncLeaveParams({ tab: next });
  };
  const [searchQuery, setSearchQueryState] = React.useState(() => urlQueryParam);
  const [leaveTypeFilter, setLeaveTypeFilterState] = React.useState<'all' | LeaveType>(
    () => urlTypeParam,
  );
  const [statusFilter, setStatusFilterState] = React.useState<LeaveStatusFilter>(
    () => urlStatusParam ?? 'all',
  );
  const [activeOnFilter, setActiveOnFilterState] = React.useState<string | null>(
    () => urlActiveOnParam,
  );
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [leaves, setLeaves] = React.useState<LeaveRequest[]>([]);
  const [approvedOverlapLeaves, setApprovedOverlapLeaves] = React.useState<LeaveRequest[]>([]);

  const setTab = (next: LeaveStageTab) => {
    setTabState(next);
    syncLeaveParams({
      stage: next,
      ...(next !== 'history' ? { active_on: null } : {}),
    });
    if (next !== 'history') setActiveOnFilterState(null);
  };

  const setSearchQuery = (next: string) => {
    setSearchQueryState(next);
    syncLeaveParams({ q: next });
  };

  const setLeaveTypeFilter = (next: 'all' | LeaveType) => {
    setLeaveTypeFilterState(next);
    syncLeaveParams({ type: next });
  };

  const setStatusFilter = (next: LeaveStatusFilter) => {
    setStatusFilterState(next);
    syncLeaveParams({ status: next });
  };

  const clearActiveOnFilter = () => {
    setActiveOnFilterState(null);
    syncLeaveParams({ active_on: null });
  };

  React.useEffect(() => {
    setSearchQueryState(urlQueryParam);
    setLeaveTypeFilterState(urlTypeParam);
    setActiveOnFilterState(urlActiveOnParam);
    if (urlStageParam) {
      setTabState(urlStageParam);
    }
    if (!urlStatusParam) return;
    setStatusFilterState(urlStatusParam);
    if (
      !urlStageParam &&
      (urlStatusParam === 'approved' ||
        urlStatusParam === 'rejected' ||
        urlStatusParam === 'cancelled')
    ) {
      setTabState('history');
    } else if (!urlStageParam && urlStatusParam === 'pending') {
      setTabState('pending_hr');
    }
  }, [urlStatusParam, urlStageParam, urlTypeParam, urlQueryParam, urlActiveOnParam]);

  const [selected, setSelected] = React.useState<LeaveRequest | null>(null);
  const [evidenceUrl, setEvidenceUrl] = React.useState<string | null>(null);
  const [evidenceLoading, setEvidenceLoading] = React.useState(false);
  const [evidenceError, setEvidenceError] = React.useState<string | null>(null);
  const [logs, setLogs] = React.useState<LeaveApprovalLog[]>([]);
  const [logsLoading, setLogsLoading] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());

  const [rejectNote, setRejectNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [confirmEscalate, setConfirmEscalate] = React.useState(false);
  const [pageMeta, setPageMeta] = React.useState<PaginationMeta>({
    totalCount: 0,
    page: 1,
    pageSize: DEFAULT_ADMIN_PAGE_SIZE,
    hasMore: false,
  });
  const [loadingMore, setLoadingMore] = React.useState(false);

  const queryMode: 'pending' | 'history' = tab === 'history' ? 'history' : 'pending';

  const loadLeaves = React.useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setErrorMsg(null);
      }
      try {
        const [data, approvedRef] = await Promise.all([
          listAdminLeaves(queryMode === 'pending' ? { status: 'pending' } : undefined),
          queryMode === 'pending'
            ? listAdminLeaves({ status: 'approved', page: 1, pageSize: 200 }).catch(
                () => [] as LeaveRequest[],
              )
            : Promise.resolve([] as LeaveRequest[]),
        ]);
        setLeaves(data);
        setApprovedOverlapLeaves(approvedRef);
        setPageMeta(getPaginationMeta(data));
      } catch (err) {
        if (!silent) {
          setErrorMsg(mapFriendlyError(err, 'Gagal memuat pengajuan izin.'));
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
      const nextRows = await listAdminLeaves({
        page: pageMeta.page + 1,
        pageSize: pageMeta.pageSize,
        ...(queryMode === 'pending' ? { status: 'pending' as const } : {}),
      });
      setLeaves((prev) => mergeUniqueById(prev, nextRows));
      setPageMeta(getPaginationMeta(nextRows));
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal memuat halaman pengajuan berikutnya.'));
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, pageMeta, queryMode]);

  React.useEffect(() => {
    void loadLeaves();
  }, [loadLeaves, activeCompanyId, companySwitchNonce]);

  React.useEffect(() => {
    setSelectedIds(new Set());
  }, [tab, activeCompanyId, companySwitchNonce]);

  const realtimeTables = React.useMemo(() => ['leave_requests'] as const, []);
  const handleRealtimeRefresh = React.useCallback(() => {
    void loadLeaves(true);
  }, [loadLeaves]);
  const realtimeStatus = useCompanyRealtimeSync({
    companyId: activeCompanyId,
    tables: realtimeTables,
    onEvent: handleRealtimeRefresh,
    channelKey: 'admin-leaves',
  });

  const pendingHrList = React.useMemo(
    () => leaves.filter((l) => l.status === 'pending' && l.approval_stage === 'hr'),
    [leaves],
  );
  const pendingManagerList = React.useMemo(
    () =>
      leaves.filter(
        (l) =>
          l.status === 'pending' &&
          (l.approval_stage === 'manager' || l.approval_stage === 'returned'),
      ),
    [leaves],
  );
  const historyList = React.useMemo(
    () => leaves.filter((l) => l.status !== 'pending'),
    [leaves],
  );

  const overlapCountByLeaveId = React.useMemo(
    () => computeLeaveTeamOverlapMap(leaves, [...leaves, ...approvedOverlapLeaves]),
    [leaves, approvedOverlapLeaves],
  );

  const tabLeaves =
    tab === 'pending_hr'
      ? pendingHrList
      : tab === 'pending_manager'
        ? pendingManagerList
        : historyList;

  const visibleLeaves = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tabLeaves.filter((lv) => {
      if (q) {
        const name = (lv.employee?.full_name ?? '').toLowerCase();
        const code = (lv.employee?.employee_code ?? '').toLowerCase();
        const reason = (lv.reason ?? '').toLowerCase();
        if (!name.includes(q) && !code.includes(q) && !reason.includes(q)) return false;
      }
      if (leaveTypeFilter !== 'all' && lv.leave_type !== leaveTypeFilter) {
        return false;
      }
      if (tab === 'history' && statusFilter !== 'all' && lv.status !== statusFilter) {
        return false;
      }
      if (activeOnFilter && (lv.start_date > activeOnFilter || lv.end_date < activeOnFilter)) {
        return false;
      }
      return true;
    });
  }, [tab, tabLeaves, searchQuery, leaveTypeFilter, statusFilter, activeOnFilter]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      leaveTypeFilter !== 'all' ||
      (tab === 'history' && statusFilter !== 'all') ||
      activeOnFilter,
  );

  const showBulkSelection = tab === 'pending_hr' && canFinalApproveLeave;

  React.useEffect(() => {
    if (!showBulkSelection) return;
    const validIds = new Set(pendingHrList.map((l) => l.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [pendingHrList, showBulkSelection]);

  const visibleSelectableIds = React.useMemo(
    () => (showBulkSelection ? visibleLeaves.map((l) => l.id) : []),
    [showBulkSelection, visibleLeaves],
  );

  const allVisibleSelected =
    visibleSelectableIds.length > 0 &&
    visibleSelectableIds.every((id) => selectedIds.has(id));

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of visibleSelectableIds) next.delete(id);
      } else {
        for (const id of visibleSelectableIds) next.add(id);
      }
      return next;
    });
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const openDetail = async (lv: LeaveRequest) => {
    setSelected(lv);
    setEvidenceUrl(null);
    setEvidenceLoading(false);
    setEvidenceError(null);
    setRejectNote('');
    setReviewError(null);
    setConfirmEscalate(false);
    setLogs([]);
    setLogsLoading(true);

    try {
      const res = await getLeaveApprovalLogs(lv.id);
      setLogs(res);
    } catch {
      setLogs([]);
    } finally {
      setLogsLoading(false);
    }
  };

  const handleViewEvidence = async () => {
    if (!selected?.evidence_path || evidenceLoading) return;
    setEvidenceLoading(true);
    setEvidenceError(null);
    try {
      const signedUrl = await createLeaveEvidenceSignedUrl(selected.evidence_path);
      setEvidenceUrl(signedUrl);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setEvidenceError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat bukti lampiran. Silakan coba beberapa saat lagi.',
      );
    } finally {
      setEvidenceLoading(false);
    }
  };

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    if (!selected) return;
    setReviewError(null);

    if (decision === 'rejected' && rejectNote.trim().length < 3) {
      setReviewError('Alasan penolakan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      const opt = selected.updated_at ? { expectedUpdatedAt: selected.updated_at } : {};
      if (selected.approval_instance_id) {
        await processApprovalAction({
          instanceId: selected.approval_instance_id,
          action: decision,
          note: decision === 'rejected' ? rejectNote : undefined,
          ...opt,
        });
      } else {
        await reviewLeaveRequest({
          leaveId: selected.id,
          decision,
          note: decision === 'rejected' ? rejectNote : undefined,
          ...opt,
        });
      }
      setToastMsg(
        decision === 'approved'
          ? 'Pengajuan izin disetujui final oleh HR.'
          : 'Pengajuan izin ditolak oleh HR.',
      );
      setSelected(null);
      await loadLeaves();
    } catch (err) {
      setReviewError(mapFriendlyError(err, 'Gagal memproses keputusan izin.'));
      if (isOptimisticLockConflictError(err)) {
        await loadLeaves(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEscalate = async () => {
    if (!selected) return;
    setReviewError(null);
    setSubmitting(true);
    try {
      await adminEscalateLeaveToHr({
        leaveId: selected.id,
        note: 'Dieskalasi ke HR karena atasan langsung tidak aktif.',
      });
      setToastMsg('Pengajuan berhasil dieskalasi ke antrean HR.');
      setSelected(null);
      setConfirmEscalate(false);
      await loadLeaves();
    } catch (err) {
      setReviewError(mapFriendlyError(err, 'Gagal mengeskalasi pengajuan.'));
    } finally {
      setSubmitting(false);
    }
  };

  const canEscalateSelected = Boolean(
    selected &&
      selected.status === 'pending' &&
      selected.approval_stage === 'manager' &&
      (!selected.assigned_manager ||
        selected.assigned_manager.status === 'inactive' ||
        !selected.assigned_manager.profile_id),
  );

  return (
    <AppShell role="admin" pageTitle="Izin & Cuti">
      <div className="space-y-5">
        <PageHeader
          title="Izin & Cuti"
          description="Kelola persetujuan izin & cuti karyawan, kebijakan kuota, dan operasi saldo tahunan."
          action={<RealtimeLiveBadge status={realtimeStatus} />}
        />

        {canManageLeave ? (
          <div className="flex flex-wrap gap-6 border-b border-border" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={modeTab === 'approvals'}
              onClick={() => handleModeTabChange('approvals')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                modeTab === 'approvals'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Persetujuan &amp; Riwayat
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={modeTab === 'policies'}
              onClick={() => handleModeTabChange('policies')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                modeTab === 'policies'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Kebijakan &amp; Saldo
            </button>
          </div>
        ) : null}

        {modeTab === 'policies' && canManageLeave ? (
          <AdminLeaveManagementPage embedded />
        ) : (
        <>

        {toastMsg ? (
          <div
            role="status"
            className="flex items-center justify-between rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
          >
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="rounded p-1 hover:bg-black/5"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            <span>{errorMsg}</span>
            <Button variant="outline" size="sm" onClick={() => void loadLeaves()}>
              Coba lagi
            </Button>
          </div>
        ) : null}

        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
          role="tablist"
          aria-label="Filter tahap persetujuan izin dan cuti"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'pending_hr'}
            onClick={() => setTab('pending_hr')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'pending_hr'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Menunggu HR ({loading && leaves.length === 0 ? '…' : pendingHrList.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'pending_manager'}
            onClick={() => setTab('pending_manager')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'pending_manager'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Menunggu Atasan / Revisi ({loading && leaves.length === 0 ? '…' : pendingManagerList.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            onClick={() => setTab('history')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'history'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Riwayat ({loading && leaves.length === 0 ? '…' : historyList.length})
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label htmlFor="lv-search" className="block text-xs font-medium text-foreground">
              Cari karyawan / alasan
            </label>
            <div className="w-56">
              <Input
                id="lv-search"
                type="search"
                aria-label="Cari karyawan izin"
                placeholder="Nama, kode, atau alasan…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="lv-type-filter" className="block text-xs font-medium text-foreground">
              Jenis izin
            </label>
            <select
              id="lv-type-filter"
              name="lv_type_filter"
              aria-label="Filter jenis izin"
              value={leaveTypeFilter}
              onChange={(e) => setLeaveTypeFilter(e.target.value as 'all' | LeaveType)}
              className="min-h-[44px] md:min-h-[40px] rounded-lg border border-input bg-card pl-3 pr-9 text-base md:text-sm text-foreground"
            >
              <option value="all">Semua jenis</option>
              <option value="annual_leave">Cuti tahunan</option>
              <option value="sick">Sakit</option>
              <option value="permission">Izin pribadi</option>
            </select>
          </div>
          {tab === 'history' ? (
            <div className="space-y-1">
              <label htmlFor="lv-status-filter" className="block text-xs font-medium text-foreground">
                Status
              </label>
              <select
                id="lv-status-filter"
                name="lv_status_filter"
                aria-label="Filter status izin"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'all' | 'pending' | 'approved' | 'rejected' | 'cancelled',
                  )
                }
                className="min-h-[44px] md:min-h-[40px] rounded-lg border border-input bg-card pl-3 pr-9 text-base md:text-sm text-foreground"
              >
                <option value="all">Semua status</option>
                <option value="approved">Disetujui</option>
                <option value="rejected">Ditolak</option>
                <option value="cancelled">Dibatalkan</option>
              </select>
            </div>
          ) : null}
          {activeOnFilter ? (
            <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-primary/30 bg-accent px-3 py-1.5 text-xs font-medium text-foreground">
              <span>Aktif pada {formatDateID(activeOnFilter)}</span>
              <button
                type="button"
                onClick={clearActiveOnFilter}
                aria-label="Hapus filter tanggal aktif"
                className="rounded p-0.5 hover:bg-black/10"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          ) : null}
          {hasActiveFilters ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQueryState('');
                setLeaveTypeFilterState('all');
                setStatusFilterState('all');
                setActiveOnFilterState(null);
                syncLeaveParams({ q: '', type: 'all', status: 'all', active_on: null });
              }}
            >
              Reset filter
            </Button>
          ) : null}
        </div>

        {showBulkSelection ? (
          <BulkApprovalBar
            selectedCount={selectedIds.size}
            itemLabel="pengajuan izin & cuti"
            showWhenEmpty={visibleSelectableIds.length > 0}
            disabledReason="Centang minimal 1 pengajuan izin & cuti menunggu HR untuk menjalankan aksi massal."
            onClearSelection={() => setSelectedIds(new Set())}
            onConfirmBulk={async ({ decision, note, onProgress }) => {
              setToastMsg(null);
              const targetRows = pendingHrList.filter((item) => selectedIds.has(item.id));
              const batchNonce =
                typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                  ? crypto.randomUUID()
                  : String(Date.now());
              return runBulkApprovalByEmployee(
                targetRows,
                (row) => row.employee_id,
                (row) =>
                  `${row.employee?.employee_code ?? ''} · ${row.employee?.full_name ?? row.employee_id} (${formatDateID(row.start_date)})`,
                async (row) => {
                  const opt = row.updated_at ? { expectedUpdatedAt: row.updated_at } : {};
                  if (row.approval_instance_id) {
                    await processApprovalAction({
                      instanceId: row.approval_instance_id,
                      action: decision,
                      note,
                      idempotencyKey: makeBulkApprovalIdempotencyKey(
                        'leave',
                        decision,
                        row.id,
                        batchNonce,
                      ),
                      ...opt,
                    });
                  } else {
                    await reviewLeaveRequest({
                      leaveId: row.id,
                      decision,
                      note,
                      ...opt,
                    });
                  }
                },
                onProgress,
                4,
              );
            }}
            onDone={async (res) => {
              if (res.succeeded > 0 || (res.conflicts?.length ?? 0) > 0) {
                await loadLeaves(true);
              }
            }}
          />
        ) : null}

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat pengajuan izin…
          </div>
        ) : (
          <div className="rounded-[10px] border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                    {showBulkSelection ? (
                      <th className="h-11 w-10 px-3">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAllVisible}
                          disabled={visibleSelectableIds.length === 0}
                          aria-label="Pilih semua pengajuan izin menunggu HR"
                          className="h-4 w-4 rounded border-input accent-primary"
                        />
                      </th>
                    ) : null}
                    <th className="h-11 px-4">Karyawan</th>
                    <th className="h-11 px-4">Jenis</th>
                    <th className="h-11 px-4">Rentang tanggal</th>
                    <th className="h-11 px-4">Atasan</th>
                    <th className="h-11 px-4">Tahap &amp; Status</th>
                    <th className="h-11 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleLeaves.length === 0 ? (
                    <tr>
                      <td colSpan={showBulkSelection ? 7 : 6} className="px-4 py-10 text-center">
                        <div className="mx-auto max-w-md space-y-2.5">
                          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary">
                            <CalendarDays className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <p className="text-sm font-medium text-foreground">
                            Tidak ada pengajuan izin pada tab ini.
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Pengajuan izin, sakit, atau cuti dari karyawan akan otomatis tampil di
                            sini untuk ditinjau sesuai alur persetujuan.
                          </p>
                          {canManageLeave ? (
                            <div className="pt-1">
                              <Link to="/admin/leave-management">
                                <Button variant="outline" size="sm">
                                  Atur kebijakan cuti
                                </Button>
                              </Link>
                            </div>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    visibleLeaves.map((lv) => {
                      const st = getLeaveDisplayStatus(lv.status, lv.approval_stage);
                      const overlapCount = overlapCountByLeaveId.get(lv.id) ?? 0;
                      return (
                        <tr key={lv.id} className="hover:bg-secondary/40">
                          {showBulkSelection ? (
                            <td className="w-10 px-3 py-3">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(lv.id)}
                                onChange={() => toggleSelectOne(lv.id)}
                                aria-label={`Pilih pengajuan ${lv.employee?.full_name ?? lv.id}`}
                                className="h-4 w-4 rounded border-input accent-primary"
                              />
                            </td>
                          ) : null}
                          <td className="px-4 py-3 font-medium">
                            {lv.employee?.full_name ?? '—'}{' '}
                            <span className="text-xs text-muted-foreground">
                              ({lv.employee?.employee_code ?? '—'})
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div>{LEAVE_TYPE_LABEL[lv.leave_type]}</div>
                            {lv.evidence_path ? (
                              <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-border bg-secondary/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                                Ada lampiran
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            <div>
                              {formatDateID(lv.start_date)} – {formatDateID(lv.end_date)}
                            </div>
                            {overlapCount > 0 ? (
                              <div className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>
                                  Bentrok Tim: {overlapCount} rekan se-departemen juga cuti/mengajukan di tanggal ini
                                </span>
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {lv.assigned_manager
                              ? `${lv.assigned_manager.employee_code} · ${lv.assigned_manager.full_name}`
                              : 'Langsung ke HR'}
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip label={st.label} tone={st.tone} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void openDetail(lv)}
                            >
                              Detail
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {visibleLeaves.length > 0 && (leaves.length > 0 || pageMeta.totalCount > 0) ? (
              <div className="border-t border-border p-3">
                <AdminPaginationFooter
                  loadedCount={leaves.length}
                  totalCount={pageMeta.totalCount}
                  hasMore={pageMeta.hasMore}
                  loadingMore={loadingMore}
                  onLoadMore={() => void handleLoadMore()}
                  itemLabel="pengajuan izin & cuti"
                  pageSize={pageMeta.pageSize}
                />
              </div>
            ) : null}
          </div>
        )}

        {/* Leave Review Drawer */}
        <Modal
          open={Boolean(selected)}
          onClose={() => {
            if (!submitting) setSelected(null);
          }}
          variant="drawer"
          size="md"
          title={selected?.employee?.full_name ?? 'Karyawan'}
          subtitle={
            selected
              ? `${LEAVE_TYPE_LABEL[selected.leave_type]} · ${formatDateID(selected.start_date)} – ${formatDateID(selected.end_date)}`
              : undefined
          }
          ariaLabel="Detail pengajuan izin"
          closeButtonLabel="Tutup detail izin"
          closeOnBackdrop={!submitting}
          closeOnEscape={!submitting}
          closeDisabled={submitting}
          bodyClassName="space-y-4"
        >
          {selected ? (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Tahap saat ini:</span>
                <StatusChip
                  label={getLeaveDisplayStatus(selected.status, selected.approval_stage).label}
                  tone={getLeaveDisplayStatus(selected.status, selected.approval_stage).tone}
                />
              </div>

              {(overlapCountByLeaveId.get(selected.id) ?? 0) > 0 ? (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-xs font-medium text-[var(--warning-text)]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Bentrok Tim: {overlapCountByLeaveId.get(selected.id)} rekan se-departemen juga
                    cuti/mengajukan di tanggal ini
                  </span>
                </div>
              ) : null}

              <div className="space-y-1.5 text-sm">
                <p className="text-xs font-medium text-muted-foreground">Alasan pengajuan</p>
                <p className="rounded-lg border border-border bg-secondary/50 p-3 text-foreground">
                  {selected.reason}
                </p>
              </div>

              {selected.assigned_manager ? (
                <div className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-1">
                  <p className="text-muted-foreground">
                    Atasan ditugaskan:{' '}
                    <strong className="text-foreground">
                      {selected.assigned_manager.employee_code} ·{' '}
                      {selected.assigned_manager.full_name}
                    </strong>{' '}
                    ({selected.assigned_manager.status === 'active' ? 'Aktif' : 'Nonaktif'})
                  </p>
                  {selected.manager_note ? (
                    <p className="text-muted-foreground">
                      Catatan atasan: <span className="text-foreground">{selected.manager_note}</span>
                    </p>
                  ) : null}
                </div>
              ) : null}

              {selected.evidence_path ? (
                <div className="space-y-2 rounded-lg border border-border bg-secondary/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                      <Paperclip className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                      Bukti Lampiran
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleViewEvidence()}
                      disabled={evidenceLoading}
                    >
                      {evidenceLoading ? (
                        <>
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          Memuat bukti…
                        </>
                      ) : (
                        <>
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          Lihat Bukti Lampiran
                        </>
                      )}
                    </Button>
                  </div>
                  {evidenceUrl ? (
                    <a
                      href={evidenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      Buka tautan bukti (berlaku 60 detik)
                    </a>
                  ) : null}
                  {evidenceError ? (
                    <div
                      role="alert"
                      className="rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1.5 text-xs text-[var(--danger-text)]"
                    >
                      {evidenceError}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="border-t border-border pt-3 space-y-2">
                <p className="text-xs font-semibold text-foreground">Linimasa Persetujuan</p>
                <ApprovalTimeline logs={logs} loading={logsLoading} />
              </div>

              {selected.status === 'pending' && selected.approval_stage === 'hr' ? (
                <div className="space-y-3 border-t border-border pt-4">
                  {selected.leave_type === 'annual_leave' && !selected.policy_id ? (
                    <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
                      Pengajuan legacy ini belum memiliki snapshot kebijakan cuti. Kaitkan
                      penugasan kebijakan historis melalui menu{' '}
                      <strong className="underline">Kebijakan Cuti → Resolusi Legacy</strong>{' '}
                      sebelum menyetujui final.
                    </div>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    Menyetujui izin akan memblokir check-in absensi pada hari kerja dalam rentang
                    tanggal ini.
                  </p>

                  {reviewError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                    >
                      {reviewError}
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <label htmlFor="leave-reject-note" className="text-xs font-medium text-foreground">
                      Alasan penolakan (wajib jika ditolak)
                    </label>
                    <textarea
                      id="leave-reject-note"
                      rows={3}
                      value={rejectNote}
                      onChange={(e) => setRejectNote(e.target.value)}
                      className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
                    />
                  </div>

                  {canFinalApproveLeave ? (
                    <div className="flex gap-2">
                      <Button
                        className="flex-1"
                        onClick={() => void handleDecision('approved')}
                        disabled={submitting}
                      >
                        Setujui Final
                      </Button>
                      <Button
                        variant="destructive"
                        className="flex-1"
                        onClick={() => void handleDecision('rejected')}
                        disabled={submitting}
                      >
                        Tolak
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Keputusan final HR memerlukan hak akses <code>leave.approve</code> dan <code>leave.manage</code>.
                    </p>
                  )}
                </div>
              ) : selected.status === 'pending' && selected.approval_stage === 'manager' ? (
                <div className="space-y-3 border-t border-border pt-4">
                  <p className="text-xs text-muted-foreground">
                    Pengajuan masih menunggu persetujuan atasan langsung. Keputusan final HR tersedia
                    setelah atasan menyetujui.
                  </p>
                  {reviewError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                    >
                      {reviewError}
                    </div>
                  ) : null}
                  {canManageLeave && canEscalateSelected ? (
                    confirmEscalate ? (
                      <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 space-y-2 text-xs">
                        <p className="font-medium text-[var(--warning-text)]">
                          Konfirmasi eskalasi ke HR? Pengajuan akan dipindahkan ke antrean Menunggu HR.
                        </p>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            onClick={() => void handleEscalate()}
                            disabled={submitting}
                          >
                            {submitting ? 'Memproses…' : 'Ya, eskalasi'}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setConfirmEscalate(false)}
                            disabled={submitting}
                          >
                            Batal
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmEscalate(true)}
                      >
                        Eskalasi ke HR (atasan nonaktif)
                      </Button>
                    )
                  ) : null}
                </div>
              ) : (
                <div className="border-t border-border pt-4 text-xs text-muted-foreground space-y-1">
                  <p>
                    Status:{' '}
                    <strong>
                      {getLeaveDisplayStatus(selected.status, selected.approval_stage).label}
                    </strong>
                  </p>
                  {selected.review_note ? <p>Catatan HR: {selected.review_note}</p> : null}
                </div>
              )}
            </>
          ) : null}
        </Modal>
        </>
        )}
      </div>
    </AppShell>
  );
}
