import * as React from 'react';
import { AlertTriangle, CheckCircle2, CheckSquare, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import {
  formatBulkApprovalSummary,
  type BulkApprovalProgress,
  type BulkApprovalResult,
} from '@/lib/bulkApproval';

export interface BulkApprovalBarProps {
  selectedCount: number;
  itemLabel?: string;
  disabled?: boolean;
  showWhenEmpty?: boolean;
  disabledReason?: string;
  onClearSelection: () => void;
  onConfirmBulk: (input: {
    decision: 'approved' | 'rejected';
    note?: string;
    onProgress: (progress: BulkApprovalProgress) => void;
  }) => Promise<BulkApprovalResult<unknown>>;
  onDone?: (
    result: BulkApprovalResult<unknown>,
    decision: 'approved' | 'rejected',
  ) => Promise<void> | void;
}

export function BulkApprovalBar({
  selectedCount,
  itemLabel = 'pengajuan',
  disabled = false,
  showWhenEmpty = false,
  disabledReason,
  onClearSelection,
  onConfirmBulk,
  onDone,
}: BulkApprovalBarProps) {
  const disabledHintId = React.useId();
  const [modalDecision, setModalDecision] = React.useState<'approved' | 'rejected' | null>(null);
  const [note, setNote] = React.useState('');
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [progress, setProgress] = React.useState<BulkApprovalProgress | null>(null);
  const [result, setResult] = React.useState<BulkApprovalResult<unknown> | null>(null);
  const [snapshotCount, setSnapshotCount] = React.useState(0);

  const openModal = (decision: 'approved' | 'rejected') => {
    if (selectedCount <= 0 || disabled) return;
    setModalDecision(decision);
    setSnapshotCount(selectedCount);
    setNote('');
    setValidationError(null);
    setProgress(null);
    setResult(null);
  };

  const handleCloseModal = () => {
    if (submitting) return;
    const hadResult = result !== null;
    setModalDecision(null);
    setNote('');
    setValidationError(null);
    setProgress(null);
    setResult(null);
    if (hadResult) {
      onClearSelection();
    }
  };

  const handleExecute = async () => {
    if (!modalDecision || submitting) return;
    const trimmed = note.trim();
    if (modalDecision === 'rejected' && trimmed.length < 3) {
      setValidationError('Alasan penolakan wajib diisi minimal 3 karakter.');
      return;
    }

    setValidationError(null);
    setSubmitting(true);
    setProgress({ completed: 0, total: snapshotCount, succeeded: 0, failed: 0 });

    try {
      const bulkResult = await onConfirmBulk({
        decision: modalDecision,
        note: trimmed || undefined,
        onProgress: (next) => setProgress(next),
      });
      setResult(bulkResult);
      if (onDone) {
        await onDone(bulkResult, modalDecision);
      }
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : 'Gagal menjalankan proses persetujuan massal.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (selectedCount <= 0 && !showWhenEmpty && modalDecision === null) {
    return null;
  }

  const actionsDisabled = selectedCount <= 0 || disabled || submitting;
  const actionDisabledReason = submitting
    ? 'Sedang memproses persetujuan massal…'
    : selectedCount <= 0
      ? (disabledReason ?? `Pilih minimal 1 ${itemLabel} terlebih dahulu untuk menjalankan aksi massal.`)
      : disabled
        ? (disabledReason ?? 'Aksi massal sementara dinonaktifkan karena proses lain sedang berjalan atau item tidak valid.')
        : null;

  const isReject = modalDecision === 'rejected';
  const progressPct =
    progress && progress.total > 0
      ? Math.round((progress.completed / progress.total) * 100)
      : 0;

  return (
    <>
      {selectedCount > 0 || showWhenEmpty ? (
        <div
          role="region"
          aria-label="Aksi persetujuan massal"
          className={`sticky top-2 z-20 flex flex-col gap-2 rounded-[10px] border px-4 py-3 shadow-sm backdrop-blur-[2px] ${
            selectedCount > 0
              ? 'border-primary/35 bg-accent/85'
              : 'border-border bg-secondary/45'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-accent-foreground">
              <CheckSquare className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="tabular-nums">
                {selectedCount} {itemLabel} dipilih
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={actionsDisabled}
                title={actionDisabledReason ?? undefined}
                aria-describedby={actionDisabledReason ? disabledHintId : undefined}
                onClick={() => openModal('approved')}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Setujui Terpilih ({selectedCount})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={actionsDisabled}
                title={actionDisabledReason ?? undefined}
                aria-describedby={actionDisabledReason ? disabledHintId : undefined}
                onClick={() => openModal('rejected')}
              >
                <XCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Tolak Terpilih ({selectedCount})
              </Button>
              {selectedCount > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={submitting}
                  onClick={onClearSelection}
                >
                  Batal pilih
                </Button>
              ) : null}
            </div>
          </div>

          {actionDisabledReason ? (
            <p
              id={disabledHintId}
              data-testid="bulk-approval-disabled-hint"
              className="text-[11px] text-muted-foreground"
            >
              {actionDisabledReason}
            </p>
          ) : null}
        </div>
      ) : null}

      <Modal
        open={modalDecision !== null}
        onClose={handleCloseModal}
        title={
          result
            ? 'Ringkasan Persetujuan Massal'
            : isReject
              ? `Tolak ${snapshotCount} ${itemLabel}?`
              : `Setujui ${snapshotCount} ${itemLabel}?`
        }
        subtitle={
          result
            ? 'Setiap pengajuan diproses terpisah sehingga kegagalan parsial tidak membatalkan item yang valid.'
            : isReject
              ? 'Satu alasan penolakan akan dicatat pada seluruh pengajuan yang dipilih.'
              : 'Pengajuan dari karyawan yang sama diproses berurutan agar saldo dan validasi tetap konsisten.'
        }
        size="md"
        showCloseButton={!submitting}
        closeButtonLabel="Tutup dialog persetujuan massal"
      >
        {result ? (
          <div className="space-y-4">
            {(() => {
              const conflictList = result.conflicts ?? [];
              const hasIssues = result.failed.length > 0 || conflictList.length > 0;
              const summaryText = formatBulkApprovalSummary(
                result,
                modalDecision ?? 'approved',
                itemLabel,
              );
              return (
                <>
                  <div
                    role="status"
                    className={`rounded-lg border px-3.5 py-3 text-sm ${
                      !hasIssues
                        ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
                        : 'border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)]'
                    }`}
                  >
                    <p className="font-medium tabular-nums">{summaryText}</p>
                    {result.failed.length > 0 && conflictList.length === 0 ? (
                      <p className="mt-1 text-xs">
                        {result.failed.length} {itemLabel} tidak dapat diproses (rincian di bawah).
                      </p>
                    ) : null}
                  </div>

                  {conflictList.length > 0 ? (
                    <div
                      data-testid="bulk-approval-conflicts"
                      className="space-y-2 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)]/70 p-3"
                    >
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning-text)]">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Dilewati — Sudah Diproses Pengguna Lain ({conflictList.length})
                      </p>
                      <ul className="max-h-44 space-y-1.5 overflow-y-auto text-xs">
                        {conflictList.map((entry, idx) => (
                          <li
                            key={`${entry.label}-${idx}`}
                            className="rounded border border-[var(--warning-border)]/70 bg-card px-2.5 py-1.5"
                          >
                            <p className="font-medium text-foreground">{entry.label}</p>
                            <p className="text-[var(--warning-text)]">{entry.reason}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {result.failed.length > 0 ? (
                    <div
                      role="alert"
                      className="space-y-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)]/60 p-3"
                    >
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--danger-text)]">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Daftar Gagal ({result.failed.length})
                      </p>
                      <ul className="max-h-52 space-y-1.5 overflow-y-auto text-xs">
                        {result.failed.map((entry, idx) => (
                          <li
                            key={`${entry.label}-${idx}`}
                            className="rounded border border-[var(--danger-border)]/70 bg-card px-2.5 py-1.5"
                          >
                            <p className="font-medium text-foreground">{entry.label}</p>
                            <p className="text-[var(--danger-text)]">{entry.reason}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              );
            })()}

            <div className="flex justify-end border-t border-border pt-3">
              <Button type="button" onClick={handleCloseModal}>
                Selesai &amp; Tutup
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {validationError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {validationError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="bulk-approval-note"
                className="block text-xs font-medium text-foreground"
              >
                {isReject
                  ? 'Alasan penolakan (wajib minimal 3 karakter)'
                  : 'Catatan persetujuan (opsional)'}
              </label>
              <textarea
                id="bulk-approval-note"
                rows={3}
                disabled={submitting}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  isReject
                    ? 'Jelaskan alasan penolakan yang berlaku untuk pengajuan terpilih…'
                    : 'Catatan tambahan HR jika diperlukan…'
                }
                className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
              />
            </div>

            {submitting && progress ? (
              <div
                role="status"
                aria-live="polite"
                className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3"
              >
                <div className="flex items-center justify-between text-xs font-medium text-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
                    Memproses {progress.completed} dari {progress.total}…
                  </span>
                  <span className="tabular-nums text-muted-foreground">{progressPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={handleCloseModal}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant={isReject ? 'destructive' : 'default'}
                disabled={submitting}
                onClick={() => void handleExecute()}
              >
                {submitting
                  ? 'Memproses…'
                  : isReject
                    ? `Konfirmasi Tolak (${snapshotCount})`
                    : `Konfirmasi Setujui (${snapshotCount})`}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
