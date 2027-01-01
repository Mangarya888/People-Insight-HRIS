import * as React from 'react';
import { History, Hourglass, Search } from 'lucide-react';
import { BulkApprovalBar } from '@/components/common/BulkApprovalBar';
import { EmptyState } from '@/components/common/EmptyState';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { processApprovalAction } from '@/features/approvals/approvalEngineService';
import { useActiveTimezone } from '@/features/auth/useActiveTimezone';
import { getLeaveDisplayStatus } from '@/features/leaves/leaveService';
import {
  getOvertimeApprovalLogs,
  reviewOvertimeRequest,
} from '@/features/overtime/overtimeService';
import {
  makeBulkApprovalIdempotencyKey,
  runBulkApprovalByEmployee,
} from '@/lib/bulkApproval';
import { isOptimisticLockConflictError } from '@/lib/friendlyErrors';
import { formatDateID, formatIDR } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { OvertimeApprovalLog, OvertimeRequest } from '@/types/domain';

export type OvertimeApprovalTab = 'pending_hr' | 'pending_manager' | 'history';

interface OvertimeApprovalPanelProps {
  requests: OvertimeRequest[];
  loading: boolean;
  timeZone?: string;
  activeTab?: OvertimeApprovalTab;
  onTabChange?: (nextTab: OvertimeApprovalTab) => void;
  canApprove?: boolean;
  onRefresh: () => Promise<void>;
}

export function OvertimeApprovalPanel({
  requests,
  loading,
  timeZone,
  activeTab,
  onTabChange,
  canApprove = true,
  onRefresh,
}: OvertimeApprovalPanelProps) {
  const activeTimezone = useActiveTimezone(timeZone);
  const [internalTab, setInternalTab] = React.useState<OvertimeApprovalTab>('pending_hr');
  const tab = activeTab ?? internalTab;
  const setTab = React.useCallback(
    (next: OvertimeApprovalTab) => {
      if (onTabChange) {
        onTabChange(next);
      } else {
        setInternalTab(next);
      }
    },
    [onTabChange],
  );
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [selected, setSelected] = React.useState<OvertimeRequest | null>(null);
  const [logs, setLogs] = React.useState<OvertimeApprovalLog[]>([]);
  const [logsLoading, setLogsLoading] = React.useState(false);
  const [note, setNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const pendingHr = React.useMemo(
    () => requests.filter((r) => r.status === 'pending' && r.approval_stage === 'hr'),
    [requests],
  );
  const pendingMgr = React.useMemo(
    () =>
      requests.filter(
        (r) => r.status === 'pending' && (r.approval_stage === 'manager' || r.approval_stage === 'returned'),
      ),
    [requests],
  );
  const historyList = React.useMemo(
    () => requests.filter((r) => r.status !== 'pending'),
    [requests],
  );

  const tabItems =
    tab === 'pending_hr' ? pendingHr : tab === 'pending_manager' ? pendingMgr : historyList;

  const visible = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tabItems;
    return tabItems.filter((req) => {
      const name = (req.employee?.full_name ?? '').toLowerCase();
      const code = (req.employee?.employee_code ?? '').toLowerCase();
      const reason = (req.reason ?? '').toLowerCase();
      return name.includes(q) || code.includes(q) || reason.includes(q);
    });
  }, [tabItems, searchQuery]);

  const showBulkSelection = tab === 'pending_hr' && canApprove;

  React.useEffect(() => {
    setSelectedIds(new Set());
  }, [tab]);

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

  const openDetail = async (req: OvertimeRequest) => {
    setSelected(req);
    setNote('');
    setReviewError(null);
    setLogs([]);
    setLogsLoading(true);
    try {
      const res = await getOvertimeApprovalLogs(req.id);
      setLogs(res);
    } catch {
      setLogs([]);
    } finally {
      setLogsLoading(false);
    }
  };

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    if (!selected) return;
    setReviewError(null);
    if (decision === 'rejected' && note.trim().length < 3) {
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
          note: note.trim() || undefined,
          ...opt,
        });
        setToastMsg(
          decision === 'approved'
            ? 'Pengajuan lembur disetujui melalui Enterprise Approval Engine.'
            : 'Pengajuan lembur ditolak.',
        );
      } else {
        const updated = await reviewOvertimeRequest({
          overtimeId: selected.id,
          decision,
          note: note.trim() || undefined,
          ...opt,
        });
        setToastMsg(
          decision === 'approved'
            ? `Lembur disetujui (${updated.approved_minutes ?? 0} mnt · ${formatIDR(updated.calculated_amount)}).`
            : 'Pengajuan lembur ditolak.',
        );
      }
      setSelected(null);
      await onRefresh();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Gagal memproses persetujuan lembur.');
      if (isOptimisticLockConflictError(err)) {
        await onRefresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {toastMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
        >
          {toastMsg}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
          role="tablist"
          aria-label="Filter tahap persetujuan lembur"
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
            Menunggu HR ({pendingHr.length})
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
            Menunggu Atasan ({pendingMgr.length})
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
            Riwayat ({historyList.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64 sm:flex-none">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="ot-search"
              type="search"
              aria-label="Cari karyawan lembur"
              placeholder="Cari nama, kode, atau alasan…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
          {searchQuery.trim() ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setSearchQuery('')}>
              Reset pencarian
            </Button>
          ) : null}
        </div>
      </div>

      {showBulkSelection ? (
        <BulkApprovalBar
          selectedCount={selectedIds.size}
          itemLabel="pengajuan lembur"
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
                      'overtime',
                      decision,
                      row.id,
                      batchNonce,
                    ),
                    ...opt,
                  });
                } else {
                  await reviewOvertimeRequest({
                    overtimeId: row.id,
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
              await onRefresh();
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
                    aria-label="Pilih semua pengajuan lembur menunggu HR"
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                </th>
              ) : null}
              <th className="px-4 py-3">Karyawan</th>
              <th className="px-4 py-3">Tanggal &amp; Jam Ajuan</th>
              <th className="px-4 py-3">Estimasi / Disetujui</th>
              <th className="px-4 py-3">Nominal IDR</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={showBulkSelection ? 7 : 6} className="px-4 py-8 text-center text-muted-foreground">
                  Memuat daftar pengajuan lembur…
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={showBulkSelection ? 7 : 6} className="px-4 py-4">
                  <EmptyState
                    compact
                    icon={Hourglass}
                    title="Tidak ada pengajuan lembur"
                    description="Belum ada pengajuan lembur yang perlu ditinjau pada tab ini."
                  />
                </td>
              </tr>
            ) : (
              visible.map((req) => {
                const st = getLeaveDisplayStatus(req.status, req.approval_stage);
                return (
                  <tr key={req.id} className="hover:bg-secondary/20">
                    {showBulkSelection ? (
                      <td className="w-10 px-3 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(req.id)}
                          onChange={() => toggleSelectOne(req.id)}
                          aria-label={`Pilih lembur ${req.employee?.full_name ?? req.id}`}
                          className="h-4 w-4 rounded border-input accent-primary"
                        />
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">
                        {req.employee?.full_name ?? req.employee_id}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {req.employee?.employee_code}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-foreground">
                      <div>{formatDateID(req.work_date)}</div>
                      <div className="text-muted-foreground tabular-nums">
                        {formatTimeInTimezone(req.requested_start_at, activeTimezone)} –{' '}
                        {formatTimeInTimezone(req.requested_end_at, activeTimezone)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                      Ajuan: {req.estimated_minutes} mnt
                      {req.approved_minutes !== null ? (
                        <div className="font-medium text-foreground">
                          Disetujui: {req.approved_minutes} mnt
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-medium tabular-nums text-foreground">
                      {req.status === 'approved' ? formatIDR(req.calculated_amount) : '—'}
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
            ? `${formatDateID(selected.work_date)} · ${formatTimeInTimezone(selected.requested_start_at, activeTimezone)} – ${formatTimeInTimezone(selected.requested_end_at, activeTimezone)}`
            : undefined
        }
        ariaLabel="Detail persetujuan lembur"
        closeButtonLabel="Tutup detail lembur"
        closeOnBackdrop={!submitting}
        closeOnEscape={!submitting}
        closeDisabled={submitting}
        bodyClassName="space-y-4"
      >
        {selected ? (
          <>
            <div className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-1">
              <p className="text-muted-foreground">Alasan:</p>
              <p className="text-foreground">{selected.reason}</p>
              {selected.manager_note ? (
                <p className="text-muted-foreground pt-1">
                  Catatan atasan: <span className="text-foreground">{selected.manager_note}</span>
                </p>
              ) : null}
            </div>

            {selected.status === 'approved' ? (
              <dl className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 text-xs">
                <div>
                  <dt className="text-muted-foreground">Aktual Terverifikasi</dt>
                  <dd className="font-medium text-foreground">{selected.actual_verified_minutes ?? 0} mnt</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Disetujui (Dibulatkan)</dt>
                  <dd className="font-medium text-foreground">{selected.approved_minutes ?? 0} mnt</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Tarif / Jam</dt>
                  <dd className="font-medium text-foreground">{formatIDR(selected.hourly_rate_snapshot ?? 0)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Total Nominal</dt>
                  <dd className="font-semibold text-foreground">{formatIDR(selected.calculated_amount)}</dd>
                </div>
              </dl>
            ) : null}

            <div className="space-y-2 border-t border-border pt-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                Linimasa Persetujuan
              </p>
              {logsLoading ? (
                <p className="text-xs text-muted-foreground">Memuat linimasa…</p>
              ) : logs.length === 0 ? (
                <p className="text-xs text-muted-foreground">Belum ada catatan.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {logs.map((l) => (
                    <li key={l.id} className="rounded border border-border px-2.5 py-1.5">
                      <span className="font-semibold uppercase">{l.actor_role_label}</span> ·{' '}
                      <span>{l.action}</span>
                      {l.note ? <p className="text-muted-foreground">{l.note}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {selected.status === 'pending' && selected.approval_stage === 'hr' ? (
              <div className="space-y-3 border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">
                  Persetujuan final akan memverifikasi realisasi check-in/out karyawan dan menghitung
                  nominal lembur otomatis untuk draft payroll.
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
                  <label htmlFor="ot-hr-note" className="text-xs font-medium text-foreground">
                    Catatan HR (wajib minimal 3 karakter jika ditolak)
                  </label>
                  <textarea
                    id="ot-hr-note"
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full rounded-lg border border-input bg-card p-2 text-sm text-foreground"
                  />
                </div>

                <div className="flex gap-2">
                  <Button
                    className="flex-1"
                    onClick={() => void handleDecision('approved')}
                    disabled={submitting}
                  >
                    {submitting ? 'Memproses…' : 'Verifikasi & Setujui Final'}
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
              </div>
            ) : null}
          </>
        ) : null}
      </Modal>
    </div>
  );
}
