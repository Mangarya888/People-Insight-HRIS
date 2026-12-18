import * as React from 'react';
import { ExternalLink, History, RotateCcw, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { validateDocumentFile } from '@/features/ess/essSchemas';
import { ApprovalTimeline } from '@/features/leaves/ApprovalTimeline';
import {
  cancelLeaveRequest,
  createLeaveEvidenceSignedUrl,
  createLeaveRequest,
  getLeaveApprovalLogs,
  getLeaveDisplayStatus,
  getLeaveDurationDays,
  getLeaveTypeLabel,
  getManagerLeaveRequests,
  listMyLeaves,
  managerReviewLeaveRequest,
  resubmitLeaveRequest,
} from '@/features/leaves/leaveService';
import { listLeaveTypes } from '@/features/leaves/leaveTypeService';
import { formatDateID } from '@/lib/format';
import { getTodayWitaISO } from '@/lib/geo';
import type {
  LeaveApprovalLog,
  LeaveRequest,
  LeaveType,
  LeaveTypeConfig,
  ManagerLeaveRequest,
} from '@/types/domain';

export function EmployeeLeavesPage() {
  const [tab, setTab] = React.useState<'apply' | 'history' | 'team'>('apply');
  const [leaves, setLeaves] = React.useState<LeaveRequest[]>([]);
  const [teamLeaves, setTeamLeaves] = React.useState<ManagerLeaveRequest[]>([]);
  const [leaveTypes, setLeaveTypes] = React.useState<LeaveTypeConfig[]>([]);
  const [leaveTypeError, setLeaveTypeError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const todayWita = getTodayWitaISO();
  const [leaveType, setLeaveType] = React.useState<LeaveType>('permission');
  const [startDate, setStartDate] = React.useState(todayWita);
  const [endDate, setEndDate] = React.useState(todayWita);
  const [reason, setReason] = React.useState('');
  const [evidenceFile, setEvidenceFile] = React.useState<File | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Timeline drawer state
  const [timelineLeaveId, setTimelineLeaveId] = React.useState<string | null>(null);
  const [timelineLogs, setTimelineLogs] = React.useState<LeaveApprovalLog[]>([]);
  const [timelineLoading, setTimelineLoading] = React.useState(false);

  // Resubmit modal state
  const [resubmittingLeave, setResubmittingLeave] = React.useState<LeaveRequest | null>(null);
  const [revType, setRevType] = React.useState<LeaveType>('permission');
  const [revStart, setRevStart] = React.useState(todayWita);
  const [revEnd, setRevEnd] = React.useState(todayWita);
  const [revReason, setRevReason] = React.useState('');
  const [revFile, setRevFile] = React.useState<File | null>(null);
  const [revError, setRevError] = React.useState<string | null>(null);

  // Cancel confirmation state
  const [cancellingId, setCancellingId] = React.useState<string | null>(null);

  // Manager review modal state
  const [reviewTarget, setReviewTarget] = React.useState<ManagerLeaveRequest | null>(null);
  const [reviewDecision, setReviewDecision] = React.useState<'approved' | 'returned' | 'rejected'>('approved');
  const [reviewNote, setReviewNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [reviewEvidenceUrl, setReviewEvidenceUrl] = React.useState<string | null>(null);

  const loadLeaves = React.useCallback(async () => {
    setLoading(true);
    try {
      const [myData, teamData] = await Promise.all([
        listMyLeaves(),
        getManagerLeaveRequests().catch(() => [] as ManagerLeaveRequest[]),
      ]);
      setLeaves(myData);
      setTeamLeaves(teamData);
      try {
        setLeaveTypes((await listLeaveTypes()).filter((type) => type.is_active));
        setLeaveTypeError(null);
      } catch (err) {
        setLeaveTypes([]);
        setLeaveTypeError(
          err instanceof Error ? err.message : 'Gagal memuat jenis izin aktif.',
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat riwayat izin.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadLeaves();
  }, [loadLeaves]);

  React.useEffect(() => {
    if (leaveTypes.length && !leaveTypes.some((type) => type.code === leaveType)) {
      setLeaveType(leaveTypes[0].code);
    }
    if (leaveTypes.length && !leaveTypes.some((type) => type.code === revType)) {
      setRevType(leaveTypes[0].code);
    }
  }, [leaveType, leaveTypes, revType]);

  const openTimeline = async (leaveId: string) => {
    setTimelineLeaveId(leaveId);
    setTimelineLogs([]);
    setTimelineLoading(true);
    try {
      const logs = await getLeaveApprovalLogs(leaveId);
      setTimelineLogs(logs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat linimasa persetujuan.');
      setTimelineLeaveId(null);
    } finally {
      setTimelineLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!leaveTypes.some((type) => type.code === leaveType)) {
      setErrorMsg('Tidak ada jenis izin aktif yang dapat diajukan saat ini.');
      return;
    }
    if (!startDate || !endDate || startDate < todayWita || endDate < startDate) {
      setErrorMsg('Rentang tanggal tidak valid (minimal hari ini WITA).');
      return;
    }
    if (reason.trim().length < 5 || reason.trim().length > 500) {
      setErrorMsg('Alasan izin harus 5–500 karakter.');
      return;
    }
    if (evidenceFile) {
      const fileErr = validateDocumentFile(evidenceFile);
      if (fileErr) {
        setErrorMsg(fileErr);
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await createLeaveRequest({
        leaveType,
        startDate,
        endDate,
        reason: reason.trim(),
        evidenceFile,
      });
      setReason('');
      setEvidenceFile(null);
      setSuccessMsg(
        created.approval_stage === 'manager'
          ? 'Pengajuan izin dikirim dan menunggu persetujuan atasan langsung.'
          : 'Pengajuan izin dikirim dan menunggu persetujuan HR.',
      );
      setTab('history');
      await loadLeaves();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengajukan izin.');
    } finally {
      setSubmitting(false);
    }
  };

  const openResubmitModal = (lv: LeaveRequest) => {
    setResubmittingLeave(lv);
    setRevType(lv.leave_type);
    setRevStart(lv.start_date < todayWita ? todayWita : lv.start_date);
    setRevEnd(lv.end_date < todayWita ? todayWita : lv.end_date);
    setRevReason(lv.reason);
    setRevFile(null);
    setRevError(null);
  };

  const handleResubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmittingLeave) return;
    setRevError(null);

    if (!revStart || !revEnd || revStart < todayWita || revEnd < revStart) {
      setRevError('Rentang tanggal tidak valid (minimal hari ini WITA).');
      return;
    }
    if (revReason.trim().length < 5 || revReason.trim().length > 500) {
      setRevError('Alasan izin harus 5–500 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await resubmitLeaveRequest({
        leaveId: resubmittingLeave.id,
        leaveType: revType,
        startDate: revStart,
        endDate: revEnd,
        reason: revReason.trim(),
        existingEvidencePath: resubmittingLeave.evidence_path,
        newEvidenceFile: revFile,
      });
      const updatedId = resubmittingLeave.id;
      setResubmittingLeave(null);
      setSuccessMsg('Revisi pengajuan izin berhasil dikirim ulang.');
      await loadLeaves();
      if (timelineLeaveId === updatedId) {
        void openTimeline(updatedId);
      }
    } catch (err) {
      setRevError(err instanceof Error ? err.message : 'Gagal mengirim ulang revisi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancellingId) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await cancelLeaveRequest(cancellingId);
      setCancellingId(null);
      setSuccessMsg('Pengajuan izin dibatalkan.');
      await loadLeaves();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan izin.');
    } finally {
      setSubmitting(false);
    }
  };

  const openManagerDecision = async (
    item: ManagerLeaveRequest,
    decision: 'approved' | 'returned' | 'rejected',
  ) => {
    setReviewTarget(item);
    setReviewDecision(decision);
    setReviewNote('');
    setReviewError(null);
    setReviewEvidenceUrl(null);
    if (item.evidence_path) {
      try {
        const url = await createLeaveEvidenceSignedUrl(item.evidence_path);
        setReviewEvidenceUrl(url);
      } catch {
        // Ignore signed url error
      }
    }
  };

  const handleManagerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewError(null);

    if (
      (reviewDecision === 'returned' || reviewDecision === 'rejected') &&
      reviewNote.trim().length < 3
    ) {
      setReviewError('Catatan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await managerReviewLeaveRequest({
        leaveId: reviewTarget.id,
        decision: reviewDecision,
        note: reviewNote,
      });
      setReviewTarget(null);
      setSuccessMsg(
        reviewDecision === 'approved'
          ? 'Pengajuan disetujui dan diteruskan ke HR.'
          : reviewDecision === 'returned'
            ? 'Pengajuan dikembalikan ke karyawan untuk revisi.'
            : 'Pengajuan izin ditolak.',
      );
      await loadLeaves();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Gagal memproses keputusan atasan.');
    } finally {
      setSubmitting(false);
    }
  };

  const pendingTeamCount = teamLeaves.filter(
    (item) => item.status === 'pending' && item.approval_stage === 'manager',
  ).length;
  const selectedLeaveType = leaveTypes.find((type) => type.code === leaveType);

  return (
    <AppShell role="employee" pageTitle="Pengajuan Izin">
      <div className="space-y-5">
        <PageHeader
          title="Pengajuan izin"
          description="Ajukan izin, pantau tahap persetujuan, dan tinjau pengajuan tim (untuk atasan)."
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

        <div className="border-b border-border flex flex-wrap gap-6" role="tablist">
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
            Ajukan izin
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
            Riwayat ({leaves.length})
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
          <form
            onSubmit={handleSubmit}
            className="max-w-xl rounded-[10px] border border-border bg-card p-5 space-y-4"
          >
            <div className="space-y-1">
              <label htmlFor="lv-type" className="text-xs font-medium text-foreground">
                Jenis izin *
              </label>
              <select
                id="lv-type"
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                disabled={leaveTypes.length === 0 || Boolean(leaveTypeError)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                {leaveTypes.map((type) => (
                  <option key={type.id} value={type.code}>
                    {type.name}
                  </option>
                ))}
              </select>
              {leaveTypeError ? (
                <p role="alert" className="text-xs text-[var(--danger-text)]">
                  Jenis izin gagal dimuat: {leaveTypeError}
                </p>
              ) : leaveTypes.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Belum ada jenis izin aktif yang dikonfigurasi.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Maksimal {selectedLeaveType?.max_days_per_request} hari kalender.{' '}
                  {selectedLeaveType?.requires_evidence
                    ? 'Bukti wajib untuk jenis izin ini.'
                    : selectedLeaveType?.evidence_required_after_days
                      ? `Bukti wajib mulai ${selectedLeaveType.evidence_required_after_days} hari kerja.`
                      : 'Bukti tidak diwajibkan.'}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="lv-start" className="text-xs font-medium text-foreground">
                  Tanggal mulai *
                </label>
                <Input
                  id="lv-start"
                  type="date"
                  min={todayWita}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lv-end" className="text-xs font-medium text-foreground">
                  Tanggal selesai *
                </label>
                <Input
                  id="lv-end"
                  type="date"
                  min={startDate || todayWita}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <label htmlFor="lv-reason" className="text-xs font-medium text-foreground">
                  Alasan (5–500 karakter) *
                </label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {reason.trim().length}/500
                </span>
              </div>
              <textarea
                id="lv-reason"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Jelaskan keperluan izin secara singkat."
                className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="lv-file" className="text-xs font-medium text-foreground">
                Bukti pendukung opsional (JPG, PNG, PDF · maks 1 MB · data sintetis)
              </label>
              <input
                id="lv-file"
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
              />
            </div>

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={submitting || leaveTypes.length === 0 || Boolean(leaveTypeError)}
            >
              {submitting ? 'Mengirim…' : 'Ajukan izin'}
            </Button>
          </form>
        ) : loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat data izin…
          </div>
        ) : tab === 'history' ? (
          leaves.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Belum ada pengajuan izin.
            </div>
          ) : (
            <div className="space-y-3">
              {leaves.map((lv) => {
                const st = getLeaveDisplayStatus(lv.status, lv.approval_stage);
                const duration = getLeaveDurationDays(lv.start_date, lv.end_date);
                return (
                  <div
                    key={lv.id}
                    className="rounded-[10px] border border-border bg-card p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          {getLeaveTypeLabel(lv.leave_type, leaveTypes)} · {formatDateID(lv.start_date)} –{' '}
                          {formatDateID(lv.end_date)} ({duration} hari)
                        </p>
                        <p className="text-xs text-muted-foreground">{lv.reason}</p>
                        {lv.manager_note ? (
                          <p className="text-xs text-muted-foreground">
                            Catatan atasan: <span className="text-foreground">{lv.manager_note}</span>
                          </p>
                        ) : null}
                        {lv.review_note ? (
                          <p className="text-xs text-[var(--danger-text)]">
                            Catatan HR: {lv.review_note}
                          </p>
                        ) : null}
                      </div>
                      <StatusChip label={st.label} tone={st.tone} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void openTimeline(lv.id)}
                      >
                        <History className="h-3.5 w-3.5" aria-hidden="true" />
                        Linimasa
                      </Button>

                      {lv.status === 'pending' && lv.approval_stage === 'returned' ? (
                        <Button
                          size="sm"
                          onClick={() => openResubmitModal(lv)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Revisi &amp; Kirim Ulang
                        </Button>
                      ) : null}

                      {lv.status === 'pending' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCancellingId(lv.id)}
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
        ) : teamLeaves.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Tidak ada pengajuan izin yang perlu ditinjau dari tim Anda.
          </div>
        ) : (
          <div className="space-y-3">
            {teamLeaves.map((item) => {
              const st = getLeaveDisplayStatus(item.status, item.approval_stage);
              const duration = getLeaveDurationDays(item.start_date, item.end_date);
              const actionable = item.status === 'pending' && item.approval_stage === 'manager';
              return (
                <div
                  key={item.id}
                  className="rounded-[10px] border border-border bg-card p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {item.full_name}{' '}
                        <span className="text-xs font-normal text-muted-foreground">
                          ({item.employee_code})
                        </span>
                      </p>
                      <p className="text-xs text-foreground">
                        {getLeaveTypeLabel(item.leave_type, leaveTypes)} · {formatDateID(item.start_date)} –{' '}
                        {formatDateID(item.end_date)} ({duration} hari)
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Diajukan: {formatDateID(item.created_at)} · Alasan: {item.reason}
                      </p>
                    </div>
                    <StatusChip label={st.label} tone={st.tone} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void openTimeline(item.id)}
                    >
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      Linimasa
                    </Button>

                    {actionable ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() => void openManagerDecision(item, 'approved')}
                        >
                          Setujui
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void openManagerDecision(item, 'returned')}
                        >
                          Kembalikan
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => void openManagerDecision(item, 'rejected')}
                        >
                          Tolak
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Timeline Modal */}
        {timelineLeaveId ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Linimasa persetujuan izin"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h2 className="text-base font-semibold text-foreground">
                  Linimasa Persetujuan
                </h2>
                <button
                  type="button"
                  onClick={() => setTimelineLeaveId(null)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup linimasa"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ApprovalTimeline logs={timelineLogs} loading={timelineLoading} />
            </div>
          </div>
        ) : null}

        {/* Resubmit Modal */}
        {resubmittingLeave ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Revisi dan kirim ulang izin"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h2 className="text-base font-semibold text-foreground">
                  Revisi &amp; Kirim Ulang Izin
                </h2>
                <button
                  type="button"
                  onClick={() => setResubmittingLeave(null)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup form revisi"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {resubmittingLeave.manager_note ? (
                <div className="rounded-lg border border-[#FDE68A] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
                  Catatan revisi atasan: <strong>{resubmittingLeave.manager_note}</strong>
                </div>
              ) : null}

              {revError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]"
                >
                  {revError}
                </div>
              ) : null}

              <form onSubmit={handleResubmit} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="rev-type" className="text-xs font-medium text-foreground">
                    Jenis izin
                  </label>
                  <select
                    id="rev-type"
                    value={revType}
                    onChange={(e) => setRevType(e.target.value as LeaveType)}
                    disabled={leaveTypes.length === 0 || Boolean(leaveTypeError)}
                    className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    {leaveTypes.map((type) => (
                      <option key={type.id} value={type.code}>
                        {type.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="rev-start" className="text-xs font-medium text-foreground">
                      Tanggal mulai
                    </label>
                    <Input
                      id="rev-start"
                      type="date"
                      min={todayWita}
                      value={revStart}
                      onChange={(e) => setRevStart(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="rev-end" className="text-xs font-medium text-foreground">
                      Tanggal selesai
                    </label>
                    <Input
                      id="rev-end"
                      type="date"
                      min={revStart || todayWita}
                      value={revEnd}
                      onChange={(e) => setRevEnd(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="rev-reason" className="text-xs font-medium text-foreground">
                    Alasan (5–500 karakter)
                  </label>
                  <textarea
                    id="rev-reason"
                    rows={3}
                    maxLength={500}
                    value={revReason}
                    onChange={(e) => setRevReason(e.target.value)}
                    className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="rev-file" className="text-xs font-medium text-foreground">
                    Ganti bukti lampiran (opsional)
                  </label>
                  <input
                    id="rev-file"
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                    onChange={(e) => setRevFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-border pt-3">
                  <Button
                    variant="outline"
                    onClick={() => setResubmittingLeave(null)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Mengirim…' : 'Kirim Ulang'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {/* Cancel Confirmation Dialog */}
        {cancellingId ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi pembatalan izin"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <h2 className="text-base font-semibold text-foreground">
                Batalkan pengajuan izin?
              </h2>
              <p className="text-xs text-muted-foreground">
                Pengajuan yang dibatalkan tidak dapat diaktifkan kembali.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setCancellingId(null)}
                  disabled={submitting}
                >
                  Kembali
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => void handleConfirmCancel()}
                  disabled={submitting}
                >
                  {submitting ? 'Membatalkan…' : 'Ya, batalkan'}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Manager Decision Confirmation Modal */}
        {reviewTarget ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi keputusan atasan"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-start justify-between border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    {reviewDecision === 'approved'
                      ? 'Setujui & teruskan ke HR?'
                      : reviewDecision === 'returned'
                        ? 'Kembalikan untuk revisi?'
                        : 'Tolak pengajuan izin?'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {reviewTarget.full_name} ({reviewTarget.employee_code}) ·{' '}
                    {formatDateID(reviewTarget.start_date)} – {formatDateID(reviewTarget.end_date)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup dialog keputusan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {reviewEvidenceUrl ? (
                <a
                  href={reviewEvidenceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Lihat bukti lampiran (60 detik)
                </a>
              ) : null}

              <form onSubmit={handleManagerSubmit} className="space-y-3">
                {reviewError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] p-2.5 text-xs text-[var(--danger-text)]"
                  >
                    {reviewError}
                  </div>
                ) : null}

                <div className="space-y-1">
                  <label htmlFor="mgr-note" className="text-xs font-medium text-foreground">
                    {reviewDecision === 'approved'
                      ? 'Catatan atasan (opsional)'
                      : 'Catatan / alasan (wajib minimal 3 karakter) *'}
                  </label>
                  <textarea
                    id="mgr-note"
                    rows={3}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder={
                      reviewDecision === 'returned'
                        ? 'Contoh: Mohon lampirkan bukti atau perjelas alasan.'
                        : 'Tambahkan catatan keputusan…'
                    }
                    className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-border pt-3">
                  <Button
                    variant="outline"
                    onClick={() => setReviewTarget(null)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    variant={reviewDecision === 'rejected' ? 'destructive' : 'default'}
                    disabled={submitting}
                  >
                    {submitting ? 'Memproses…' : 'Konfirmasi'}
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
