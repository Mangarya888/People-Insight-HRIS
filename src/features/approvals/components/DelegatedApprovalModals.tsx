import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import type {
  QueueDomain,
  ReviewModalState,
} from '@/features/approvals/components/delegatedApprovalsTypes';
import { AttendanceCorrectionTimeline } from '@/features/attendance/AttendanceCorrectionTimeline';
import { ApprovalTimeline } from '@/features/leaves/ApprovalTimeline';
import type {
  ApprovalStepDecisionRow,
  AttendanceCorrectionLog,
  LeaveApprovalLog,
  OvertimeApprovalLog,
} from '@/types/domain';

interface DelegatedApprovalModalsProps {
  reviewModal: ReviewModalState | null;
  reviewNote: string;
  reviewError: string | null;
  submitting: boolean;
  onChangeReviewNote: (note: string) => void;
  onCloseReview: () => void;
  onSubmitReview: (e: React.FormEvent) => void;
  timelineDomain: QueueDomain | null;
  timelineLoading: boolean;
  engineLogs: ApprovalStepDecisionRow[];
  leaveLogs: LeaveApprovalLog[];
  overtimeLogs: OvertimeApprovalLog[];
  correctionLogs: AttendanceCorrectionLog[];
  onCloseTimeline: () => void;
}

export function DelegatedApprovalModals({
  reviewModal,
  reviewNote,
  reviewError,
  submitting,
  onChangeReviewNote,
  onCloseReview,
  onSubmitReview,
  timelineDomain,
  timelineLoading,
  engineLogs,
  leaveLogs,
  overtimeLogs,
  correctionLogs,
  onCloseTimeline,
}: DelegatedApprovalModalsProps) {
  return (
    <>
      <Modal
        open={Boolean(reviewModal)}
        onClose={() => {
          if (!submitting) onCloseReview();
        }}
        title={
          reviewModal ? `Konfirmasi (${reviewModal.decision}) — ${reviewModal.employeeName}` : ''
        }
        ariaLabel="Konfirmasi keputusan atasan"
        size="md"
        closeButtonLabel="Tutup dialog"
        closeOnBackdrop={!submitting}
        closeOnEscape={!submitting}
        closeDisabled={submitting}
        bodyClassName="space-y-3"
      >
        {reviewError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2 text-xs text-[var(--danger-text)]"
          >
            {reviewError}
          </div>
        ) : null}
        <form onSubmit={onSubmitReview} className="space-y-3">
          <textarea
            rows={3}
            value={reviewNote}
            onChange={(e) => onChangeReviewNote(e.target.value)}
            placeholder="Catatan persetujuan / alasan pengembalian atau penolakan…"
            className="w-full rounded-lg border border-input bg-card p-2 text-sm text-foreground"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCloseReview} disabled={submitting}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Memproses…' : 'Konfirmasi'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(timelineDomain)}
        onClose={onCloseTimeline}
        title="Linimasa Persetujuan"
        ariaLabel="Linimasa persetujuan"
        size="md"
        closeButtonLabel="Tutup linimasa"
        bodyClassName="space-y-3"
      >
        {timelineDomain === 'engine' ? (
          timelineLoading ? (
            <p className="text-xs text-muted-foreground">Memuat linimasa…</p>
          ) : engineLogs.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada catatan riwayat.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {engineLogs.map((l) => (
                <li key={l.id} className="rounded border border-border p-2 space-y-0.5">
                  <span className="font-semibold">
                    Tahap {l.step_order} · {l.step_name} ({l.action})
                  </span>
                  <p className="text-[11px] text-muted-foreground">
                    Aktor: {l.actor_name ?? l.actor_profile_id.slice(0, 8)}
                    {l.previous_status || l.new_status
                      ? ` · ${l.previous_status ?? '—'} → ${l.new_status ?? '—'}`
                      : ''}
                  </p>
                  {l.note ? <p className="text-muted-foreground">{l.note}</p> : null}
                </li>
              ))}
            </ul>
          )
        ) : timelineDomain === 'leave' ? (
          <ApprovalTimeline logs={leaveLogs} loading={timelineLoading} />
        ) : timelineDomain === 'correction' ? (
          <AttendanceCorrectionTimeline logs={correctionLogs} loading={timelineLoading} />
        ) : timelineLoading ? (
          <p className="text-xs text-muted-foreground">Memuat linimasa…</p>
        ) : overtimeLogs.length === 0 ? (
          <p className="text-xs text-muted-foreground">Belum ada catatan riwayat.</p>
        ) : (
          <ul className="space-y-2 text-xs">
            {overtimeLogs.map((l) => (
              <li key={l.id} className="rounded border border-border p-2">
                <span className="font-semibold uppercase">{l.actor_role_label}</span> ·{' '}
                {l.action}
                {l.note ? <p className="text-muted-foreground">{l.note}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
