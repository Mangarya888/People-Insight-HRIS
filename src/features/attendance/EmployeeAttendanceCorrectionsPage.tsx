import * as React from 'react';
import { ExternalLink, History, RotateCcw, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { AttendanceCorrectionForm } from '@/features/attendance/AttendanceCorrectionForm';
import { AttendanceCorrectionTimeline } from '@/features/attendance/AttendanceCorrectionTimeline';
import {
  cancelAttendanceCorrectionRequest,
  createAttendanceCorrectionRequest,
  createCorrectionEvidenceSignedUrl,
  getAttendanceCorrectionLogs,
  getManagerAttendanceCorrections,
  listMyAttendanceCorrections,
  managerReviewAttendanceCorrection,
  resubmitAttendanceCorrectionRequest,
} from '@/features/attendance/attendanceCorrectionService';
import { useAuth } from '@/features/auth/useAuth';
import { getLeaveDisplayStatus } from '@/features/leaves/leaveService';
import { formatDateID } from '@/lib/format';
import { formatTimeWita } from '@/lib/geo';
import type {
  AttendanceCorrectionLog,
  AttendanceCorrectionRequest,
  CorrectionType,
  ManagerAttendanceCorrection,
} from '@/types/domain';

const TYPE_LABEL: Record<CorrectionType, string> = {
  missing_checkin: 'Lupa Check-in',
  missing_checkout: 'Lupa Check-out',
  incorrect_checkin: 'Koreksi Jam Masuk',
  incorrect_checkout: 'Koreksi Jam Pulang',
  both_times: 'Koreksi Masuk & Pulang',
};

export function EmployeeAttendanceCorrectionsPage() {
  const { context } = useAuth();
  const employeeId = context?.employee_id ?? null;
  const [tab, setTab] = React.useState<'apply' | 'history' | 'team'>('apply');
  const [requests, setRequests] = React.useState<AttendanceCorrectionRequest[]>([]);
  const [teamRequests, setTeamRequests] = React.useState<ManagerAttendanceCorrection[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const [timelineId, setTimelineId] = React.useState<string | null>(null);
  const [timelineLogs, setTimelineLogs] = React.useState<AttendanceCorrectionLog[]>([]);
  const [timelineLoading, setTimelineLoading] = React.useState(false);

  const [resubmitting, setResubmitting] = React.useState<AttendanceCorrectionRequest | null>(null);

  const [reviewTarget, setReviewTarget] = React.useState<ManagerAttendanceCorrection | null>(null);
  const [reviewDecision, setReviewDecision] = React.useState<'approved' | 'returned' | 'rejected'>('approved');
  const [reviewNote, setReviewNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [reviewEvidenceUrl, setReviewEvidenceUrl] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    try {
      const [myData, teamData] = await Promise.all([
        listMyAttendanceCorrections(employeeId),
        getManagerAttendanceCorrections().catch(() => [] as ManagerAttendanceCorrection[]),
      ]);
      setRequests(myData);
      setTeamRequests(teamData);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data koreksi absensi.');
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openTimeline = async (id: string) => {
    setTimelineId(id);
    setTimelineLogs([]);
    setTimelineLoading(true);
    try {
      const logs = await getAttendanceCorrectionLogs(id);
      setTimelineLogs(logs);
    } catch {
      setTimelineLogs([]);
    } finally {
      setTimelineLoading(false);
    }
  };

  const handleCreate = async (input: {
    workDate: string;
    correctionType: CorrectionType;
    proposedCheckInAt: string | null;
    proposedCheckOutAt: string | null;
    reason: string;
    evidenceFile: File | null;
  }) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const created = await createAttendanceCorrectionRequest(input);
      setSuccessMsg(
        created.approval_stage === 'manager'
          ? 'Pengajuan koreksi dikirim dan menunggu persetujuan atasan langsung.'
          : 'Pengajuan koreksi dikirim dan menunggu persetujuan HR.',
      );
      setTab('history');
      await loadAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleResubmit = async (input: {
    workDate: string;
    correctionType: CorrectionType;
    proposedCheckInAt: string | null;
    proposedCheckOutAt: string | null;
    reason: string;
    evidenceFile: File | null;
  }) => {
    if (!resubmitting) return;
    setSubmitting(true);
    try {
      await resubmitAttendanceCorrectionRequest({
        correctionId: resubmitting.id,
        correctionType: input.correctionType,
        proposedCheckInAt: input.proposedCheckInAt,
        proposedCheckOutAt: input.proposedCheckOutAt,
        reason: input.reason,
        existingEvidencePath: resubmitting.evidence_path,
        newEvidenceFile: input.evidenceFile,
      });
      setResubmitting(null);
      setSuccessMsg('Revisi koreksi absensi berhasil dikirim ulang.');
      await loadAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: string) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await cancelAttendanceCorrectionRequest(id);
      setSuccessMsg('Pengajuan koreksi dibatalkan.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan koreksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const openManagerModal = async (
    item: ManagerAttendanceCorrection,
    decision: 'approved' | 'returned' | 'rejected',
  ) => {
    setReviewTarget(item);
    setReviewDecision(decision);
    setReviewNote('');
    setReviewError(null);
    setReviewEvidenceUrl(null);
    if (item.evidence_path) {
      try {
        const url = await createCorrectionEvidenceSignedUrl(item.evidence_path);
        setReviewEvidenceUrl(url);
      } catch {
        // Ignore signed URL failure
      }
    }
  };

  const handleManagerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewError(null);
    if ((reviewDecision === 'returned' || reviewDecision === 'rejected') && reviewNote.trim().length < 3) {
      setReviewError('Catatan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await managerReviewAttendanceCorrection({
        correctionId: reviewTarget.id,
        decision: reviewDecision,
        note: reviewNote,
      });
      setReviewTarget(null);
      setSuccessMsg('Keputusan atasan berhasil dicatat.');
      await loadAll();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Gagal memproses keputusan atasan.');
    } finally {
      setSubmitting(false);
    }
  };

  const pendingTeamCount = teamRequests.filter(
    (t) => t.status === 'pending' && t.approval_stage === 'manager',
  ).length;

  return (
    <AppShell role="employee" pageTitle="Koreksi Absensi">
      <div className="space-y-5">
        <PageHeader
          title="Koreksi absensi"
          description="Ajukan perbaikan lupa check-in/check-out atau jam absensi beserta bukti pendukung."
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}
        {successMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[#BBF7D0] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {successMsg}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-6 border-b border-border" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'apply'}
            onClick={() => setTab('apply')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'apply'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Ajukan koreksi
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            onClick={() => setTab('history')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'history'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Riwayat ({requests.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'team'}
            onClick={() => setTab('team')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'team'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Persetujuan Tim ({pendingTeamCount})
          </button>
        </div>

        {tab === 'apply' ? (
          <div className="max-w-xl rounded-[10px] border border-border bg-card p-5">
            <AttendanceCorrectionForm submitting={submitting} onSubmit={handleCreate} />
          </div>
        ) : loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Memuat data koreksi absensi…
          </div>
        ) : tab === 'history' ? (
          requests.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Belum ada pengajuan koreksi absensi.
            </div>
          ) : (
            <div className="space-y-3">
              {requests.map((req) => {
                const st = getLeaveDisplayStatus(req.status, req.approval_stage);
                return (
                  <div
                    key={req.id}
                    className="rounded-[10px] border border-border bg-card p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          {TYPE_LABEL[req.correction_type]} · {formatDateID(req.work_date)}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Asal: {formatTimeWita(req.original_check_in_at)}–
                          {formatTimeWita(req.original_check_out_at)} · Usulan:{' '}
                          {formatTimeWita(req.proposed_check_in_at)}–
                          {formatTimeWita(req.proposed_check_out_at)}
                        </p>
                        <p className="text-xs text-muted-foreground">{req.reason}</p>
                        {req.manager_note ? (
                          <p className="text-xs text-muted-foreground">
                            Catatan atasan: <span className="text-foreground">{req.manager_note}</span>
                          </p>
                        ) : null}
                        {req.review_note ? (
                          <p className="text-xs text-muted-foreground">
                            Catatan HR: <span className="text-foreground">{req.review_note}</span>
                          </p>
                        ) : null}
                      </div>
                      <StatusChip label={st.label} tone={st.tone} />
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                      <Button variant="outline" size="sm" onClick={() => void openTimeline(req.id)}>
                        <History className="h-3.5 w-3.5" aria-hidden="true" />
                        Linimasa
                      </Button>
                      {req.status === 'pending' && req.approval_stage === 'returned' ? (
                        <Button size="sm" onClick={() => setResubmitting(req)}>
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Revisi &amp; Kirim Ulang
                        </Button>
                      ) : null}
                      {req.status === 'pending' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleCancel(req.id)}
                          disabled={submitting}
                        >
                          Batalkan
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : teamRequests.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Tidak ada pengajuan koreksi absensi tim yang perlu ditinjau.
          </div>
        ) : (
          <div className="space-y-3">
            {teamRequests.map((item) => {
              const st = getLeaveDisplayStatus(item.status, item.approval_stage);
              const actionable = item.status === 'pending' && item.approval_stage === 'manager';
              return (
                <div
                  key={item.id}
                  className="rounded-[10px] border border-border bg-card p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {item.full_name} ({item.employee_code})
                      </p>
                      <p className="text-xs text-foreground">
                        {TYPE_LABEL[item.correction_type]} · {formatDateID(item.work_date)}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Asal: {formatTimeWita(item.original_check_in_at)}–
                        {formatTimeWita(item.original_check_out_at)} · Usulan:{' '}
                        {formatTimeWita(item.proposed_check_in_at)}–
                        {formatTimeWita(item.proposed_check_out_at)}
                      </p>
                      <p className="text-xs text-muted-foreground">{item.reason}</p>
                    </div>
                    <StatusChip label={st.label} tone={st.tone} />
                  </div>
                  {actionable ? (
                    <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                      <Button size="sm" onClick={() => void openManagerModal(item, 'approved')}>
                        Setujui
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void openManagerModal(item, 'returned')}
                      >
                        Kembalikan
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => void openManagerModal(item, 'rejected')}
                      >
                        Tolak
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {timelineId ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Linimasa koreksi absensi"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h2 className="text-base font-semibold text-foreground">Linimasa Koreksi</h2>
                <button
                  type="button"
                  onClick={() => setTimelineId(null)}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup linimasa"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <AttendanceCorrectionTimeline logs={timelineLogs} loading={timelineLoading} />
            </div>
          </div>
        ) : null}

        {resubmitting ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Revisi koreksi absensi"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h2 className="text-base font-semibold text-foreground">Revisi &amp; Kirim Ulang</h2>
                <button
                  type="button"
                  onClick={() => setResubmitting(null)}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup revisi"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <AttendanceCorrectionForm
                initialWorkDate={resubmitting.work_date}
                initialType={resubmitting.correction_type}
                initialReason={resubmitting.reason}
                submitLabel="Kirim Ulang Koreksi"
                submitting={submitting}
                onSubmit={handleResubmit}
              />
            </div>
          </div>
        ) : null}

        {reviewTarget ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Keputusan atasan koreksi absensi"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-3">
              <h2 className="text-base font-semibold text-foreground">
                Keputusan Atasan ({reviewDecision})
              </h2>
              {reviewEvidenceUrl ? (
                <a
                  href={reviewEvidenceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Lihat bukti koreksi (60 detik)
                </a>
              ) : null}
              {reviewError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] p-2 text-xs text-[var(--danger-text)]"
                >
                  {reviewError}
                </div>
              ) : null}
              <form onSubmit={handleManagerSubmit} className="space-y-3">
                <textarea
                  rows={3}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Catatan atasan…"
                  className="w-full rounded-lg border border-input bg-card p-2 text-sm text-foreground"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setReviewTarget(null)}>
                    Batal
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    Konfirmasi
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
