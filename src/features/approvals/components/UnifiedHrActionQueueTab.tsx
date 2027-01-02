import * as React from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck } from 'lucide-react';
import { BulkApprovalBar } from '@/components/common/BulkApprovalBar';
import { EmptyState } from '@/components/common/EmptyState';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import {
  executeUnifiedHrItemDecision,
  type UnifiedHrModule,
  type UnifiedHrQueueItem,
} from '@/features/approvals/components/unifiedHrQueueHelpers';
import {
  formatBulkApprovalSummary,
  makeBulkApprovalIdempotencyKey,
  runBulkApprovalByEmployee,
  type BulkApprovalProgress,
} from '@/lib/bulkApproval';
import { isOptimisticLockConflictError, mapFriendlyError } from '@/lib/friendlyErrors';

interface UnifiedHrActionQueueTabProps {
  items: UnifiedHrQueueItem[];
  loading: boolean;
  searchParams?: URLSearchParams;
  onSearchParamsChange?: (next: URLSearchParams) => void;
  onChanged: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

function parseQueueModuleParam(raw: string | null): 'all' | UnifiedHrModule {
  if (raw === 'leave' || raw === 'overtime' || raw === 'attendance_correction') return raw;
  return 'all';
}

const MODULE_TONE: Record<UnifiedHrModule, 'info' | 'warning' | 'neutral'> = {
  leave: 'info',
  overtime: 'warning',
  attendance_correction: 'neutral',
};

export function UnifiedHrActionQueueTab({
  items,
  loading,
  searchParams,
  onSearchParamsChange,
  onChanged,
  onError,
  onToast,
}: UnifiedHrActionQueueTabProps) {
  const urlQueueModule = parseQueueModuleParam(searchParams?.get('queue_module') ?? null);
  const [moduleFilter, setModuleFilterState] = React.useState<'all' | UnifiedHrModule>(
    () => urlQueueModule,
  );
  const [selectedKeys, setSelectedKeys] = React.useState<Set<string>>(new Set());
  const [busyKey, setBusyKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!searchParams) return;
    setModuleFilterState(urlQueueModule);
  }, [searchParams, urlQueueModule]);

  const setModuleFilter = (next: 'all' | UnifiedHrModule) => {
    setModuleFilterState(next);
    if (!searchParams || !onSearchParamsChange) return;
    const updated = new URLSearchParams(searchParams);
    if (next === 'all') updated.delete('queue_module');
    else updated.set('queue_module', next);
    onSearchParamsChange(updated);
  };

  const [rejectTarget, setRejectTarget] = React.useState<UnifiedHrQueueItem | null>(null);
  const [rejectNote, setRejectNote] = React.useState('');
  const [rejectError, setRejectError] = React.useState<string | null>(null);

  const filteredItems = React.useMemo(
    () => (moduleFilter === 'all' ? items : items.filter((it) => it.module === moduleFilter)),
    [items, moduleFilter],
  );

  React.useEffect(() => {
    const valid = new Set(items.map((it) => it.key));
    setSelectedKeys((prev) => {
      const next = new Set<string>();
      for (const k of prev) {
        if (valid.has(k)) next.add(k);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [items]);

  const selectedItems = React.useMemo(
    () => filteredItems.filter((it) => selectedKeys.has(it.key)),
    [filteredItems, selectedKeys],
  );

  const allVisibleSelected =
    filteredItems.length > 0 && filteredItems.every((it) => selectedKeys.has(it.key));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(filteredItems.map((it) => it.key)));
    }
  };

  const toggleRow = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSingleApprove = async (item: UnifiedHrQueueItem) => {
    onError(null);
    onToast(null);
    setBusyKey(item.key);
    try {
      const prefix =
        item.module === 'attendance_correction' ? 'correction' : item.module;
      await executeUnifiedHrItemDecision({
        item,
        decision: 'approved',
        idempotencyKey: makeBulkApprovalIdempotencyKey(
          prefix,
          'approved',
          item.id,
          String(Date.now()),
        ),
      });
      onToast(`${item.moduleLabel} milik ${item.employeeName} berhasil disetujui.`);
      await onChanged();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal menyetujui pengajuan.'));
      if (isOptimisticLockConflictError(err)) {
        await onChanged();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmSingleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setRejectError(null);
    const trimmed = rejectNote.trim();
    if (trimmed.length < 3) {
      setRejectError('Alasan penolakan wajib diisi minimal 3 karakter.');
      return;
    }
    setBusyKey(rejectTarget.key);
    try {
      const prefix =
        rejectTarget.module === 'attendance_correction' ? 'correction' : rejectTarget.module;
      await executeUnifiedHrItemDecision({
        item: rejectTarget,
        decision: 'rejected',
        note: trimmed,
        idempotencyKey: makeBulkApprovalIdempotencyKey(
          prefix,
          'rejected',
          rejectTarget.id,
          String(Date.now()),
        ),
      });
      const name = rejectTarget.employeeName;
      const mod = rejectTarget.moduleLabel;
      setRejectTarget(null);
      setRejectNote('');
      onToast(`${mod} milik ${name} berhasil ditolak.`);
      await onChanged();
    } catch (err) {
      setRejectError(mapFriendlyError(err, 'Gagal menolak pengajuan.'));
      if (isOptimisticLockConflictError(err)) {
        await onChanged();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleBulkConfirm = async (input: {
    decision: 'approved' | 'rejected';
    note?: string;
    onProgress: (progress: BulkApprovalProgress) => void;
  }) => {
    const batchNonce = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return runBulkApprovalByEmployee(
      selectedItems,
      (it) => it.employeeId,
      (it) => `${it.moduleLabel} · ${it.employeeName} (${it.dateLabel})`,
      (it) => {
        const prefix = it.module === 'attendance_correction' ? 'correction' : it.module;
        return executeUnifiedHrItemDecision({
          item: it,
          decision: input.decision,
          note: input.note,
          idempotencyKey: makeBulkApprovalIdempotencyKey(
            prefix,
            input.decision,
            it.id,
            batchNonce,
          ),
        });
      },
      input.onProgress,
    );
  };

  const counts = React.useMemo(
    () => ({
      all: items.length,
      leave: items.filter((i) => i.module === 'leave').length,
      overtime: items.filter((i) => i.module === 'overtime').length,
      attendance_correction: items.filter((i) => i.module === 'attendance_correction').length,
    }),
    [items],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Filter modul Antrean Tindakan HR"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              { id: 'all', label: `Semua (${loading && counts.all === 0 ? '…' : counts.all})` },
              {
                id: 'leave',
                label: `Izin & Cuti (${loading && counts.all === 0 ? '…' : counts.leave})`,
              },
              {
                id: 'overtime',
                label: `Lembur (${loading && counts.all === 0 ? '…' : counts.overtime})`,
              },
              {
                id: 'attendance_correction',
                label: `Koreksi Absensi (${loading && counts.all === 0 ? '…' : counts.attendance_correction})`,
              },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={moduleFilter === f.id}
              onClick={() => setModuleFilter(f.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                moduleFilter === f.id
                  ? 'border-primary bg-accent text-foreground font-semibold'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {filteredItems.length > 0 ? (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground select-none">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 rounded border-input accent-[var(--primary)]"
            />
            <span>Pilih semua ({filteredItems.length})</span>
          </label>
        ) : null}
      </div>

      <BulkApprovalBar
        selectedCount={selectedItems.length}
        itemLabel="pengajuan"
        showWhenEmpty={filteredItems.length > 0}
        disabled={Boolean(busyKey)}
        disabledReason={
          busyKey
            ? 'Sedang memproses aksi persetujuan lain. Tunggu hingga selesai.'
            : 'Pilih minimal 1 pengajuan pada daftar di bawah untuk mengaktifkan aksi massal.'
        }
        onClearSelection={() => setSelectedKeys(new Set())}
        onConfirmBulk={handleBulkConfirm}
        onDone={async (res, decision) => {
          onToast(formatBulkApprovalSummary(res, decision, 'pengajuan'));
          await onChanged();
        }}
      />

      {loading ? (
        <div
          className="space-y-2.5 rounded-[10px] border border-border bg-card p-4"
          aria-busy="true"
          aria-label="Memuat antrean tindakan HR lintas modul"
        >
          <div className="skeleton-shimmer h-16 w-full rounded-lg" />
          <div className="skeleton-shimmer h-16 w-full rounded-lg" />
          <div className="skeleton-shimmer h-16 w-full rounded-lg" />
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card p-6">
          <EmptyState
            compact
            icon={ClipboardCheck}
            title="Antrean tindakan HR bersih"
            description="Tidak ada pengajuan izin, lembur, atau koreksi absensi tahap HR yang menunggu keputusan saat ini."
          />
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((item) => {
            const isSelected = selectedKeys.has(item.key);
            const isRowBusy = busyKey === item.key;
            return (
              <article
                key={item.key}
                className={`rounded-[10px] border p-4 transition-colors flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between ${
                  isSelected ? 'border-primary bg-accent/35' : 'border-border bg-card'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    aria-label={`Pilih ${item.moduleLabel} ${item.employeeName}`}
                    checked={isSelected}
                    onChange={() => toggleRow(item.key)}
                    className="mt-1 h-4 w-4 shrink-0 rounded border-input accent-[var(--primary)]"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip label={item.moduleLabel} tone={MODULE_TONE[item.module]} />
                      <span className="text-sm font-semibold text-foreground">
                        {item.employeeName}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {item.employeeCode}
                        {item.departmentName ? ` · ${item.departmentName}` : ''}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-foreground tabular-nums">
                      {item.dateLabel} · {item.durationLabel}
                    </p>
                    <p className="text-xs text-muted-foreground break-words">{item.reason}</p>
                    {item.collisionCount > 0 ? (
                      <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          Bentrok Tim: {item.collisionCount} rekan se-departemen juga cuti/mengajukan di tanggal ini
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 pl-7 sm:pl-0">
                  <Button
                    type="button"
                    size="sm"
                    disabled={isRowBusy}
                    onClick={() => void handleSingleApprove(item)}
                  >
                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    {isRowBusy ? 'Memproses…' : 'Setujui'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isRowBusy}
                    onClick={() => {
                      setRejectTarget(item);
                      setRejectNote('');
                      setRejectError(null);
                    }}
                  >
                    Tolak
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => {
          if (!busyKey) setRejectTarget(null);
        }}
        title="Tolak Pengajuan"
        ariaLabel="Tolak pengajuan antrean HR"
        size="md"
        closeButtonLabel="Tutup dialog penolakan"
        closeOnBackdrop={!busyKey}
        closeOnEscape={!busyKey}
        closeDisabled={Boolean(busyKey)}
      >
        {rejectTarget ? (
          <form onSubmit={handleConfirmSingleReject} className="space-y-4">
            <p className="text-xs text-muted-foreground">
              {rejectTarget.moduleLabel} ·{' '}
              <strong className="text-foreground">{rejectTarget.employeeName}</strong> (
              {rejectTarget.dateLabel})
            </p>
            {rejectError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {rejectError}
              </div>
            ) : null}
            <div className="space-y-1">
              <label htmlFor="unified-hr-reject-note" className="text-xs font-medium text-foreground">
                Alasan penolakan (wajib min. 3 karakter) *
              </label>
              <textarea
                id="unified-hr-reject-note"
                rows={3}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground"
                placeholder="Tuliskan alasan penolakan yang jelas untuk karyawan…"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(busyKey)}
                onClick={() => setRejectTarget(null)}
              >
                Batal
              </Button>
              <Button type="submit" variant="destructive" size="sm" disabled={Boolean(busyKey)}>
                {busyKey ? 'Memproses…' : 'Konfirmasi Tolak'}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
