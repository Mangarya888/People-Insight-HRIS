import * as React from 'react';
import { X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { TimePicker24h } from '@/components/common/TimePicker24h';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { getLeaveDisplayStatus } from '@/features/leaves/leaveService';
import { OvertimeHistory } from '@/features/overtime/OvertimeHistory';
import {
  buildOvertimeTimestampsWita,
  overtimeRequestSchema,
} from '@/features/overtime/overtimeSchemas';
import {
  cancelOvertimeRequest,
  createOvertimeRequest,
  getManagerOvertimeRequests,
  getOvertimeApprovalLogs,
  listMyOvertimeRequests,
  managerReviewOvertimeRequest,
  resubmitOvertimeRequest,
} from '@/features/overtime/overtimeService';
import { formatDateID } from '@/lib/format';
import { formatTimeWita, getTodayWitaISO } from '@/lib/geo';
import type {
  ManagerOvertimeRequest,
  OvertimeApprovalLog,
  OvertimeRequest,
} from '@/types/domain';

export function EmployeeOvertimePage() {
  const { context, companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const employeeId = context?.employee_id ?? null;
  const [tab, setTab] = React.useState<'apply' | 'history' | 'team'>('apply');
  const [requests, setRequests] = React.useState<OvertimeRequest[]>([]);
  const [teamRequests, setTeamRequests] = React.useState<ManagerOvertimeRequest[]>([]);
  const [loading, setLoading] = React.useState(true);

  const todayWita = getTodayWitaISO();
  const [workDate, setWorkDate] = React.useState(todayWita);
  const [startTime, setStartTime] = React.useState('17:00');
  const [endTime, setEndTime] = React.useState('19:00');
  const [isOvernight, setIsOvernight] = React.useState(false);
  const [reason, setReason] = React.useState('');

  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Timeline modal
  const [timelineId, setTimelineId] = React.useState<string | null>(null);
  const [timelineLogs, setTimelineLogs] = React.useState<OvertimeApprovalLog[]>([]);

  // Resubmit modal
  const [resubmitting, setResubmitting] = React.useState<OvertimeRequest | null>(null);
  const [revDate, setRevDate] = React.useState(todayWita);
  const [revStart, setRevStart] = React.useState('17:00');
  const [revEnd, setRevEnd] = React.useState('19:00');
  const [revReason, setRevReason] = React.useState('');
  const [revError, setRevError] = React.useState<string | null>(null);

  // Manager review modal
  const [reviewTarget, setReviewTarget] = React.useState<ManagerOvertimeRequest | null>(null);
  const [reviewDecision, setReviewDecision] = React.useState<'approved' | 'returned' | 'rejected'>('approved');
  const [reviewNote, setReviewNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    try {
      const [myData, teamData] = await Promise.all([
        listMyOvertimeRequests(employeeId),
        getManagerOvertimeRequests().catch(() => [] as ManagerOvertimeRequest[]),
      ]);
      setRequests(myData);
      setTeamRequests(teamData);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data lembur.');
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const previewWindow = React.useMemo(
    () =>
      buildOvertimeTimestampsWita({
        workDate,
        startTime,
        endTime,
        isOvernight,
        timeZone: activeTimezone,
      }),
    [workDate, startTime, endTime, isOvernight, activeTimezone],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsed = overtimeRequestSchema.safeParse({
      work_date: workDate,
      start_time: startTime,
      end_time: endTime,
      is_overnight: isOvernight || endTime <= startTime,
      reason,
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Data pengajuan lembur tidak valid.');
      return;
    }

    const ts = buildOvertimeTimestampsWita({
      workDate: parsed.data.work_date,
      startTime: parsed.data.start_time,
      endTime: parsed.data.end_time,
      isOvernight: parsed.data.is_overnight,
      timeZone: activeTimezone,
    });

    setSubmitting(true);
    try {
      const created = await createOvertimeRequest({
        workDate: parsed.data.work_date,
        requestedStartAt: ts.startAtIso,
        requestedEndAt: ts.endAtIso,
        reason: parsed.data.reason,
      });
      setReason('');
      setSuccessMsg(
        created.approval_stage === 'manager'
          ? 'Pengajuan lembur dikirim dan menunggu persetujuan atasan langsung.'
          : 'Pengajuan lembur dikirim dan menunggu verifikasi HR.',
      );
      setTab('history');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengajukan lembur.');
    } finally {
      setSubmitting(false);
    }
  };

  const openTimeline = async (id: string) => {
    setTimelineId(id);
    try {
      const logs = await getOvertimeApprovalLogs(id);
      setTimelineLogs(logs);
    } catch {
      setTimelineLogs([]);
    }
  };

  const handleResubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmitting) return;
    setRevError(null);
    const ts = buildOvertimeTimestampsWita({
      workDate: revDate,
      startTime: revStart,
      endTime: revEnd,
      isOvernight: revEnd <= revStart,
      timeZone: activeTimezone,
    });
    if (revReason.trim().length < 5) {
      setRevError('Alasan lembur wajib minimal 5 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await resubmitOvertimeRequest({
        overtimeId: resubmitting.id,
        workDate: revDate,
        requestedStartAt: ts.startAtIso,
        requestedEndAt: ts.endAtIso,
        reason: revReason.trim(),
      });
      setResubmitting(null);
      setSuccessMsg('Revisi lembur berhasil dikirim ulang.');
      await loadAll();
    } catch (err) {
      setRevError(err instanceof Error ? err.message : 'Gagal mengirim ulang revisi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: string) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await cancelOvertimeRequest(id);
      setSuccessMsg('Pengajuan lembur dibatalkan.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan pengajuan.');
    } finally {
      setSubmitting(false);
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
      await managerReviewOvertimeRequest({
        overtimeId: reviewTarget.id,
        decision: reviewDecision,
        note: reviewNote,
      });
      setReviewTarget(null);
      setSuccessMsg('Keputusan atasan atas lembur berhasil dicatat.');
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
    <AppShell role="employee" pageTitle="Lembur">
      <div className="space-y-5">
        <PageHeader
          title="Pengajuan lembur"
          description="Ajukan lembur, pantau status verifikasi, dan tinjau lembur tim (untuk atasan)."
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
            Ajukan lembur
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
          <form
            onSubmit={handleSubmit}
            className="max-w-xl rounded-[10px] border border-border bg-card p-5 space-y-4"
          >
            <div className="space-y-1">
              <label htmlFor="ot-work-date" className="text-xs font-medium text-foreground">
                Tanggal Kerja (WITA) *
              </label>
              <Input
                id="ot-work-date"
                type="date"
                value={workDate}
                onChange={(e) => setWorkDate(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TimePicker24h
                id="ot-start-time"
                label="Jam Mulai Lembur *"
                value={startTime}
                onChange={setStartTime}
              />
              <TimePicker24h
                id="ot-end-time"
                label="Jam Selesai Lembur *"
                value={endTime}
                onChange={setEndTime}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <label className="flex items-center gap-2 text-foreground">
                <input
                  type="checkbox"
                  checked={isOvernight || endTime <= startTime}
                  onChange={(e) => setIsOvernight(e.target.checked)}
                />
                Melewati tengah malam (hari berikutnya)
              </label>
              <span>
                Estimasi pengajuan: <strong className="text-foreground">{previewWindow.estimatedMinutes} menit</strong>
              </span>
            </div>

            <div className="space-y-1">
              <label htmlFor="ot-reason" className="text-xs font-medium text-foreground">
                Alasan &amp; Target Pekerjaan (5–500 karakter) *
              </label>
              <textarea
                id="ot-reason"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Jelaskan tugas yang dikerjakan saat lembur."
                className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
              />
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Mengirim…' : 'Ajukan lembur'}
            </Button>
          </form>
        ) : tab === 'history' ? (
          <OvertimeHistory
            requests={requests}
            loading={loading}
            onOpenTimeline={(id) => void openTimeline(id)}
            onResubmit={(req) => {
              setResubmitting(req);
              setRevDate(req.work_date);
              setRevStart('17:00');
              setRevEnd('19:00');
              setRevReason(req.reason);
              setRevError(null);
            }}
            onCancel={(id) => void handleCancel(id)}
          />
        ) : teamRequests.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Tidak ada pengajuan lembur tim untuk ditinjau.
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
                        {formatDateID(item.work_date)} · {formatTimeWita(item.requested_start_at)} –{' '}
                        {formatTimeWita(item.requested_end_at)} ({item.estimated_minutes} mnt)
                      </p>
                      <p className="text-xs text-muted-foreground">{item.reason}</p>
                    </div>
                    <StatusChip label={st.label} tone={st.tone} />
                  </div>
                  {actionable ? (
                    <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                      <Button
                        size="sm"
                        onClick={() => {
                          setReviewTarget(item);
                          setReviewDecision('approved');
                          setReviewNote('');
                          setReviewError(null);
                        }}
                      >
                        Setujui
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setReviewTarget(item);
                          setReviewDecision('returned');
                          setReviewNote('');
                          setReviewError(null);
                        }}
                      >
                        Kembalikan
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => {
                          setReviewTarget(item);
                          setReviewDecision('rejected');
                          setReviewNote('');
                          setReviewError(null);
                        }}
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
            aria-label="Linimasa persetujuan lembur"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h2 className="text-base font-semibold text-foreground">Linimasa Lembur</h2>
                <button
                  type="button"
                  onClick={() => setTimelineId(null)}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup linimasa"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {timelineLogs.length === 0 ? (
                <p className="text-xs text-muted-foreground">Belum ada catatan.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {timelineLogs.map((l) => (
                    <li key={l.id} className="rounded border border-border p-2">
                      <span className="font-semibold uppercase">{l.actor_role_label}</span> ·{' '}
                      {l.action}
                      {l.note ? <p className="text-muted-foreground">{l.note}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        {resubmitting ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Revisi pengajuan lembur"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h2 className="text-base font-semibold text-foreground">Revisi &amp; Kirim Ulang</h2>
                <button
                  type="button"
                  onClick={() => setResubmitting(null)}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup modal revisi"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {revError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] p-2 text-xs text-[var(--danger-text)]"
                >
                  {revError}
                </div>
              ) : null}
              <form onSubmit={handleResubmit} className="space-y-3">
                <Input type="date" value={revDate} onChange={(e) => setRevDate(e.target.value)} />
                <div className="grid grid-cols-2 gap-2">
                  <TimePicker24h id="ot-rev-s" label="Jam Mulai" value={revStart} onChange={setRevStart} />
                  <TimePicker24h id="ot-rev-e" label="Jam Selesai" value={revEnd} onChange={setRevEnd} />
                </div>
                <textarea
                  rows={3}
                  value={revReason}
                  onChange={(e) => setRevReason(e.target.value)}
                  className="w-full rounded-lg border border-input bg-card p-2 text-sm text-foreground"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setResubmitting(null)}>
                    Batal
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    Kirim Ulang
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {reviewTarget ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Keputusan atasan lembur"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-3">
              <h2 className="text-base font-semibold text-foreground">
                Konfirmasi Keputusan ({reviewDecision})
              </h2>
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
