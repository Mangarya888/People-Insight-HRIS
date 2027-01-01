import * as React from 'react';
import { Download, ExternalLink, FileCheck2, Loader2, Paperclip, ShieldAlert } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { AdminPaginationFooter } from '@/components/common/AdminPaginationFooter';
import { BulkApprovalBar } from '@/components/common/BulkApprovalBar';
import { EmptyState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { processApprovalAction } from '@/features/approvals/approvalEngineService';
import { AttendanceCorrectionTimeline } from '@/features/attendance/AttendanceCorrectionTimeline';
import {
  createCorrectionEvidenceSignedUrl,
  getAttendanceCorrectionLogs,
  listAdminAttendanceCorrections,
  reviewAttendanceCorrection,
} from '@/features/attendance/attendanceCorrectionService';
import { useAuth } from '@/features/auth/useAuth';
import { getLeaveDisplayStatus } from '@/features/leaves/leaveService';
import { usePermission } from '@/features/rbac/usePermission';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import {
  makeBulkApprovalIdempotencyKey,
  runBulkApprovalByEmployee,
} from '@/lib/bulkApproval';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import { formatDateID } from '@/lib/format';
import { isOptimisticLockConflictError } from '@/lib/friendlyErrors';
import { formatTimeInTimezone, getTodayInTimezoneISO } from '@/lib/geo';
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  getPaginationMeta,
  mergeUniqueById,
  type PaginationMeta,
} from '@/lib/pagination';
import type {
  AttendanceCorrectionLog,
  AttendanceCorrectionRequest,
  CorrectionType,
} from '@/types/domain';

const TYPE_LABEL: Record<CorrectionType, string> = {
  missing_checkin: 'Lupa Check-in',
  missing_checkout: 'Lupa Check-out',
  incorrect_checkin: 'Koreksi Jam Masuk',
  incorrect_checkout: 'Koreksi Jam Pulang',
  both_times: 'Koreksi Masuk & Pulang',
};

export function AdminAttendanceCorrectionsPage({
  embedded = false,
}: { embedded?: boolean } = {}) {
  const { activeCompanyId, companies } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const canManageAttendance = usePermission('attendance.manage', 'any').allowed;
  const canExportCsv = usePermission('reports.export', 'any').allowed;
  const [tab, setTab] = React.useState<'pending_hr' | 'pending_manager' | 'history'>('pending_hr');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [items, setItems] = React.useState<AttendanceCorrectionRequest[]>([]);
  const [pageMeta, setPageMeta] = React.useState<PaginationMeta>({
    totalCount: 0,
    page: 1,
    pageSize: DEFAULT_ADMIN_PAGE_SIZE,
    hasMore: false,
  });
  const [loadingMore, setLoadingMore] = React.useState(false);

  const [selected, setSelected] = React.useState<AttendanceCorrectionRequest | null>(null);
  const [evidenceUrl, setEvidenceUrl] = React.useState<string | null>(null);
  const [evidenceLoading, setEvidenceLoading] = React.useState(false);
  const [evidenceError, setEvidenceError] = React.useState<string | null>(null);
  const [logs, setLogs] = React.useState<AttendanceCorrectionLog[]>([]);
  const [logsLoading, setLogsLoading] = React.useState(false);
  const [note, setNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());

  const queryMode: 'pending' | 'history' = tab === 'history' ? 'history' : 'pending';

  const loadAll = React.useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setErrorMsg(null);
      }
      try {
        const data = await listAdminAttendanceCorrections(
          queryMode === 'pending' ? { status: 'pending' } : undefined,
        );
        setItems(data);
        setPageMeta(getPaginationMeta(data));
      } catch (err) {
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar koreksi absensi.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [queryMode],
  );

  React.useEffect(() => {
    void loadAll();
  }, [loadAll, activeCompanyId]);

  React.useEffect(() => {
    setSelectedIds(new Set());
  }, [tab, activeCompanyId]);

  const handleLoadMore = React.useCallback(async () => {
    if (loadingMore || !pageMeta.hasMore) return;
    setLoadingMore(true);
    try {
      const nextRows = await listAdminAttendanceCorrections({
        page: pageMeta.page + 1,
        pageSize: pageMeta.pageSize,
        ...(queryMode === 'pending' ? { status: 'pending' } : {}),
      });
      setItems((prev) => mergeUniqueById(prev, nextRows));
      setPageMeta(getPaginationMeta(nextRows));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat halaman koreksi berikutnya.',
      );
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, pageMeta, queryMode]);

  const realtimeTables = React.useMemo(
    () => ['attendance_correction_requests'] as const,
    [],
  );
  const handleRealtimeRefresh = React.useCallback(() => {
    void loadAll(true);
  }, [loadAll]);
  const realtimeStatus = useCompanyRealtimeSync({
    companyId: activeCompanyId,
    tables: realtimeTables,
    onEvent: handleRealtimeRefresh,
    channelKey: 'admin-attendance-corrections',
  });

  // Flag employees with >= 3 correction requests for anomaly awareness
  const countByEmployee = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      if (item.status !== 'cancelled') {
        map.set(item.employee_id, (map.get(item.employee_id) ?? 0) + 1);
      }
    }
    return map;
  }, [items]);

  const pendingHr = React.useMemo(
    () => items.filter((r) => r.status === 'pending' && r.approval_stage === 'hr'),
    [items],
  );
  const pendingMgr = React.useMemo(
    () =>
      items.filter(
        (r) => r.status === 'pending' && (r.approval_stage === 'manager' || r.approval_stage === 'returned'),
      ),
    [items],
  );
  const historyList = React.useMemo(
    () => items.filter((r) => r.status !== 'pending'),
    [items],
  );

  const visible =
    tab === 'pending_hr' ? pendingHr : tab === 'pending_manager' ? pendingMgr : historyList;

  const showBulkSelection = tab === 'pending_hr' && canManageAttendance;

  React.useEffect(() => {
    if (!showBulkSelection) return;
    const validIds = new Set(pendingHr.map((r) => r.id));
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
  }, [pendingHr, showBulkSelection]);

  const allVisibleSelected =
    showBulkSelection &&
    visible.length > 0 &&
    visible.every((r) => selectedIds.has(r.id));

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const r of visible) next.delete(r.id);
      } else {
        for (const r of visible) next.add(r.id);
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

  const openDetail = async (req: AttendanceCorrectionRequest) => {
    setSelected(req);
    setEvidenceUrl(null);
    setEvidenceLoading(false);
    setEvidenceError(null);
    setNote('');
    setReviewError(null);
    setLogs([]);
    setLogsLoading(true);

    try {
      const res = await getAttendanceCorrectionLogs(req.id);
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
      const signedUrl = await createCorrectionEvidenceSignedUrl(selected.evidence_path);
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

  const handleDecision = async (decision: 'approved' | 'returned' | 'rejected') => {
    if (!selected) return;
    setReviewError(null);
    if ((decision === 'returned' || decision === 'rejected') && note.trim().length < 3) {
      setReviewError('Alasan pengembalian atau penolakan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      const opt = selected.updated_at ? { expectedUpdatedAt: selected.updated_at } : {};
      if (selected.approval_instance_id) {
        await processApprovalAction({
          instanceId: selected.approval_instance_id,
          action: decision,
          note: note.trim() || undefined,
          ...opt,
        });
      } else {
        await reviewAttendanceCorrection({
          correctionId: selected.id,
          decision,
          note: note.trim() || undefined,
          ...opt,
        });
      }
      setToastMsg(
        decision === 'approved'
          ? 'Koreksi absensi disetujui dan langsung diperbarui ke catatan absensi.'
          : decision === 'returned'
            ? 'Pengajuan dikembalikan ke karyawan untuk revisi.'
            : 'Pengajuan koreksi ditolak.',
      );
      setSelected(null);
      await loadAll();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Gagal memproses keputusan HR.');
      if (isOptimisticLockConflictError(err)) {
        await loadAll(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildSafeCsv(
      ['employee_code', 'full_name', 'work_date', 'correction_type', 'status', 'approval_stage', 'reason'],
      items.map((r) => ({
        employee_code: r.employee?.employee_code ?? '',
        full_name: r.employee?.full_name ?? '',
        work_date: r.work_date,
        correction_type: r.correction_type,
        status: r.status,
        approval_stage: r.approval_stage,
        reason: r.reason,
      })),
    );
    triggerCsvDownload(
      `laporan-koreksi-absensi-${getTodayInTimezoneISO(activeTimezone)}.csv`,
      csv,
    );
  };

  const content = (
      <div className="space-y-5">
        {!embedded ? (
          <PageHeader
            title="Koreksi Absensi"
            description="Tinjau perbaikan check-in/check-out karyawan beserta bukti lampiran dan riwayat audit."
            action={
              <div className="flex flex-wrap items-center gap-2.5">
                <RealtimeLiveBadge status={realtimeStatus} />
                {canExportCsv ? (
                  <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={items.length === 0}>
                    <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Ekspor CSV
                  </Button>
                ) : null}
              </div>
            }
          />
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}
        {toastMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-sm text-[var(--success-text)]"
          >
            {toastMsg}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className={
              embedded
                ? 'inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1'
                : 'flex flex-wrap gap-4 border-b border-border flex-1'
            }
            role="tablist"
            aria-label="Filter tahap koreksi absensi"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'pending_hr'}
              onClick={() => setTab('pending_hr')}
              className={
                embedded
                  ? `rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      tab === 'pending_hr'
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`
                  : `border-b-2 pb-2 text-sm font-medium ${
                      tab === 'pending_hr'
                        ? 'border-primary text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`
              }
            >
              Menunggu HR ({pendingHr.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'pending_manager'}
              onClick={() => setTab('pending_manager')}
              className={
                embedded
                  ? `rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      tab === 'pending_manager'
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`
                  : `border-b-2 pb-2 text-sm font-medium ${
                      tab === 'pending_manager'
                        ? 'border-primary text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`
              }
            >
              Menunggu Atasan / Revisi ({pendingMgr.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              onClick={() => setTab('history')}
              className={
                embedded
                  ? `rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      tab === 'history'
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`
                  : `border-b-2 pb-2 text-sm font-medium ${
                      tab === 'history'
                        ? 'border-primary text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`
              }
            >
              Riwayat ({historyList.length})
            </button>
          </div>

          {embedded && canExportCsv ? (
            <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={items.length === 0}>
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Ekspor CSV
            </Button>
          ) : null}
        </div>

        {showBulkSelection ? (
          <BulkApprovalBar
            selectedCount={selectedIds.size}
            itemLabel="koreksi absensi"
            onClearSelection={() => setSelectedIds(new Set())}
            onConfirmBulk={async ({ decision, note: bulkNote, onProgress }) => {
              setToastMsg(null);
              const targetRows = pendingHr.filter((item) => selectedIds.has(item.id));
              const batchNonce =
                typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                  ? crypto.randomUUID()
                  : String(Date.now());
              return runBulkApprovalByEmployee(
                targetRows,
                (row) => row.employee_id,
                (row) =>
                  `${row.employee?.employee_code ?? ''} · ${row.employee?.full_name ?? row.employee_id} (${formatDateID(row.work_date)})`,
                async (row) => {
                  const opt = row.updated_at ? { expectedUpdatedAt: row.updated_at } : {};
                  if (row.approval_instance_id) {
                    await processApprovalAction({
                      instanceId: row.approval_instance_id,
                      action: decision,
                      note: bulkNote,
                      idempotencyKey: makeBulkApprovalIdempotencyKey(
                        'correction',
                        decision,
                        row.id,
                        batchNonce,
                      ),
                      ...opt,
                    });
                  } else {
                    await reviewAttendanceCorrection({
                      correctionId: row.id,
                      decision,
                      note: bulkNote,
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
                await loadAll(true);
              }
            }}
          />
        ) : null}

        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
              <tr>
                {showBulkSelection ? (
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      disabled={visible.length === 0}
                      aria-label="Pilih semua pengajuan koreksi menunggu HR"
                      className="h-4 w-4 rounded border-input accent-primary"
                    />
                  </th>
                ) : null}
                <th className="px-4 py-3">Karyawan</th>
                <th className="px-4 py-3">Tanggal &amp; Jenis</th>
                <th className="px-4 py-3">Asal vs Usulan</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={showBulkSelection ? 6 : 5} className="px-4 py-8 text-center text-muted-foreground">
                    Memuat pengajuan koreksi absensi…
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={showBulkSelection ? 6 : 5} className="px-4 py-4">
                    <EmptyState
                      compact
                      icon={FileCheck2}
                      title="Tidak ada pengajuan koreksi"
                      description="Belum ada pengajuan koreksi absensi pada status tab ini."
                    />
                  </td>
                </tr>
              ) : (
                visible.map((req) => {
                  const st = getLeaveDisplayStatus(req.status, req.approval_stage);
                  const repeated = (countByEmployee.get(req.employee_id) ?? 0) >= 3;
                  return (
                    <tr key={req.id} className="hover:bg-secondary/20">
                      {showBulkSelection ? (
                        <td className="w-10 px-3 py-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(req.id)}
                            onChange={() => toggleSelectOne(req.id)}
                            aria-label={`Pilih koreksi ${req.employee?.full_name ?? req.id}`}
                            className="h-4 w-4 rounded border-input accent-primary"
                          />
                        </td>
                      ) : null}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <span>{req.employee?.full_name ?? req.employee_id}</span>
                          {repeated ? (
                            <span title="Frekuensi koreksi >= 3 kali" className="text-[var(--warning-text)]">
                              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {req.employee?.employee_code}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium text-foreground">{TYPE_LABEL[req.correction_type]}</div>
                        <div className="text-muted-foreground">{formatDateID(req.work_date)}</div>
                        {req.evidence_path ? (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-border bg-secondary/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                            <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Ada lampiran
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                        <div>
                          Asal: {formatTimeInTimezone(req.original_check_in_at, activeTimezone)}–
                          {formatTimeInTimezone(req.original_check_out_at, activeTimezone)}
                        </div>
                        <div className="font-medium text-foreground">
                          Usulan: {formatTimeInTimezone(req.proposed_check_in_at, activeTimezone)}–
                          {formatTimeInTimezone(req.proposed_check_out_at, activeTimezone)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusChip label={st.label} tone={st.tone} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button variant="outline" size="sm" onClick={() => void openDetail(req)}>
                          Tinjau
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {!loading && (visible.length > 0 || pageMeta.hasMore) ? (
          <AdminPaginationFooter
            loadedCount={visible.length}
            totalCount={pageMeta.hasMore ? pageMeta.totalCount : visible.length}
            hasMore={pageMeta.hasMore}
            loadingMore={loadingMore}
            onLoadMore={() => void handleLoadMore()}
            itemLabel="pengajuan koreksi absensi"
            pageSize={pageMeta.pageSize}
          />
        ) : null}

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
              ? `${TYPE_LABEL[selected.correction_type]} · ${formatDateID(selected.work_date)}`
              : undefined
          }
          ariaLabel="Detail koreksi absensi"
          closeButtonLabel="Tutup detail koreksi"
          closeOnBackdrop={!submitting}
          closeOnEscape={!submitting}
          closeDisabled={submitting}
          bodyClassName="space-y-4"
        >
          {selected ? (
            <>
              <dl className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-secondary/30 p-3 text-xs tabular-nums">
                <div>
                  <dt className="text-muted-foreground">Jam Asal</dt>
                  <dd className="font-medium text-foreground">
                    {formatTimeInTimezone(selected.original_check_in_at, activeTimezone)}–
                    {formatTimeInTimezone(selected.original_check_out_at, activeTimezone)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Jam Usulan</dt>
                  <dd className="font-semibold text-foreground">
                    {formatTimeInTimezone(selected.proposed_check_in_at, activeTimezone)}–
                    {formatTimeInTimezone(selected.proposed_check_out_at, activeTimezone)}
                  </dd>
                </div>
              </dl>

              <div className="text-xs space-y-1">
                <p className="text-muted-foreground">Alasan:</p>
                <p className="rounded border border-border p-2.5 text-foreground">{selected.reason}</p>
              </div>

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
                <p className="text-xs font-semibold text-foreground">Linimasa Audit</p>
                <AttendanceCorrectionTimeline logs={logs} loading={logsLoading} />
              </div>

              {selected.status === 'pending' && selected.approval_stage === 'hr' ? (
                <div className="space-y-3 border-t border-border pt-4">
                  {reviewError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                    >
                      {reviewError}
                    </div>
                  ) : null}
                  <div className="space-y-1">
                    <label htmlFor="corr-hr-note" className="text-xs font-medium text-foreground">
                      Catatan HR (wajib minimal 3 karakter untuk tolak/kembalikan)
                    </label>
                    <textarea
                      id="corr-hr-note"
                      rows={2}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded-lg border border-input bg-card p-2 text-sm text-foreground"
                    />
                  </div>
                  {canManageAttendance ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        className="flex-1"
                        onClick={() => void handleDecision('approved')}
                        disabled={submitting}
                      >
                        {submitting ? 'Memproses…' : 'Setujui & Terapkan'}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => void handleDecision('returned')}
                        disabled={submitting}
                      >
                        Kembalikan
                      </Button>
                      <Button
                        variant="destructive"
                        onClick={() => void handleDecision('rejected')}
                        disabled={submitting}
                      >
                        Tolak
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Persetujuan akhir koreksi absensi hanya dapat dilakukan oleh admin HR yang berwenang.
                    </p>
                  )}
                </div>
              ) : null}
            </>
          ) : null}
        </Modal>
      </div>
  );

  if (embedded) return content;

  return (
    <AppShell role="admin" pageTitle="Koreksi Absensi">
      {content}
    </AppShell>
  );
}
