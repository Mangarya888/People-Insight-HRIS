import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardCheck, ExternalLink, FileCheck2, History, RotateCcw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { PageTabs } from '@/components/common/PageTabs';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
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
import { formatTimeInTimezone } from '@/lib/geo';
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

const VALID_CORRECTION_TYPES: ReadonlySet<CorrectionType> = new Set([
  'missing_checkin',
  'missing_checkout',
  'incorrect_checkin',
  'incorrect_checkout',
  'both_times',
]);

export function EmployeeAttendanceCorrectionsPage() {
  const [searchParams] = useSearchParams();
  const rawDateParam = searchParams.get('date');
  const prefilledWorkDate =
    rawDateParam && /^\d{4}-\d{2}-\d{2}$/.test(rawDateParam) ? rawDateParam : undefined;
  const rawTypeParam = searchParams.get('type');
  const prefilledType: CorrectionType =
    rawTypeParam && VALID_CORRECTION_TYPES.has(rawTypeParam as CorrectionType)
      ? (rawTypeParam as CorrectionType)
      : 'missing_checkout';
  const { context, companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const employeeId = context?.employee_id ?? null;
  const [tab, setTab] = React.useState<'apply' | 'history' | 'team'>('apply');

  React.useEffect(() => {
    if (prefilledWorkDate || rawTypeParam) {
      setTab('apply');
    }
  }, [prefilledWorkDate, rawTypeParam]);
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
          title="Koreksi Absensi"
          description="Ajukan perbaikan lupa check-in/check-out atau jam absensi beserta bukti pendukung."
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}
        {successMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {successMsg}
          </div>
        ) : null}

        <PageTabs<'apply' | 'history' | 'team'>
          items={[
            { id: 'apply', label: 'Ajukan koreksi' },
            { id: 'history', label: 'Riwayat', count: requests.length },
            { id: 'team', label: 'Persetujuan Tim', count: pendingTeamCount },
          ]}
          value={tab}
          onChange={setTab}
          ariaLabel="Tab koreksi absensi"
        />

        {tab === 'apply' ? (
          <div className="max-w-xl rounded-[10px] border border-border bg-card p-5">
            <AttendanceCorrectionForm
              initialWorkDate={prefilledWorkDate}
              initialType={prefilledType}
              submitting={submitting}
              onSubmit={handleCreate}
            />
          </div>
        ) : loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Memuat data koreksi absensi…
          </div>
        ) : tab === 'history' ? (
          requests.length === 0 ? (
            <EmptyState
              icon={FileCheck2}
              title="Belum ada pengajuan koreksi absensi"
              description="Pengajuan perbaikan jam masuk atau pulang yang Anda kirim akan muncul di sini."
            />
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
                          Asal: {formatTimeInTimezone(req.original_check_in_at, activeTimezone)}–
                          {formatTimeInTimezone(req.original_check_out_at, activeTimezone)} · Usulan:{' '}
                          {formatTimeInTimezone(req.proposed_check_in_at, activeTimezone)}–
                          {formatTimeInTimezone(req.proposed_check_out_at, activeTimezone)}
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
          <EmptyState
            icon={ClipboardCheck}
            title="Tidak ada koreksi absensi tim"
            description="Belum ada pengajuan koreksi absensi anggota tim yang menunggu tinjauan Anda."
          />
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
                        Asal: {formatTimeInTimezone(item.original_check_in_at, activeTimezone)}–
                        {formatTimeInTimezone(item.original_check_out_at, activeTimezone)} · Usulan:{' '}
                        {formatTimeInTimezone(item.proposed_check_in_at, activeTimezone)}–
                        {formatTimeInTimezone(item.proposed_check_out_at, activeTimezone)}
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

        <Modal
          open={Boolean(timelineId)}
          onClose={() => setTimelineId(null)}
          title="Linimasa Koreksi"
          size="md"
          closeButtonLabel="Tutup linimasa"
        >
          <AttendanceCorrectionTimeline logs={timelineLogs} loading={timelineLoading} />
        </Modal>

        <Modal
          open={Boolean(resubmitting)}
          onClose={() => setResubmitting(null)}
          title="Revisi & Kirim Ulang"
          size="lg"
          closeButtonLabel="Tutup revisi"
        >
          {resubmitting ? (
            <AttendanceCorrectionForm
              initialWorkDate={resubmitting.work_date}
              initialType={resubmitting.correction_type}
              initialReason={resubmitting.reason}
              submitLabel="Kirim Ulang Koreksi"
              submitting={submitting}
              onSubmit={handleResubmit}
            />
          ) : null}
        </Modal>

        <Modal
          open={Boolean(reviewTarget)}
          onClose={() => setReviewTarget(null)}
          title={`Keputusan Atasan (${reviewDecision})`}
          size="md"
          closeButtonLabel="Tutup keputusan atasan"
        >
          <div className="space-y-3">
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
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2 text-xs text-[var(--danger-text)]"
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
                className="w-full rounded-lg border border-input bg-card p-2 text-[16px] md:text-sm text-foreground"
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
        </Modal>
      </div>
    </AppShell>
  );
}
