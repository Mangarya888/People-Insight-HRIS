import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { validateDocumentFile } from '@/features/ess/essSchemas';
import {
  cancelLeaveRequest,
  createLeaveRequest,
  listMyLeaves,
} from '@/features/leaves/leaveService';
import { formatDateID } from '@/lib/format';
import { getTodayWitaISO } from '@/lib/geo';
import type { LeaveRequest, LeaveStatus, LeaveType } from '@/types/domain';

const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  permission: 'Izin pribadi',
  sick: 'Sakit',
  annual_leave: 'Cuti tahunan',
};

const LEAVE_STATUS_MAP: Record<LeaveStatus, { label: string; tone: StatusTone }> = {
  pending: { label: 'Menunggu', tone: 'warning' },
  approved: { label: 'Disetujui', tone: 'success' },
  rejected: { label: 'Ditolak', tone: 'danger' },
  cancelled: { label: 'Dibatalkan', tone: 'neutral' },
};

export function EmployeeLeavesPage() {
  const [tab, setTab] = React.useState<'apply' | 'history'>('apply');
  const [leaves, setLeaves] = React.useState<LeaveRequest[]>([]);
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

  const loadLeaves = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await listMyLeaves();
      setLeaves(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat riwayat izin.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadLeaves();
  }, [loadLeaves]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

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
      await createLeaveRequest({
        leaveType,
        startDate,
        endDate,
        reason: reason.trim(),
        evidenceFile,
      });
      setReason('');
      setEvidenceFile(null);
      setSuccessMsg('Pengajuan izin berhasil dikirim dan menunggu persetujuan HR.');
      setTab('history');
      await loadLeaves();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengajukan izin.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (leaveId: string) => {
    setErrorMsg(null);
    try {
      await cancelLeaveRequest(leaveId);
      setSuccessMsg('Pengajuan izin dibatalkan.');
      await loadLeaves();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan izin.');
    }
  };

  return (
    <AppShell role="employee" pageTitle="Pengajuan Izin">
      <div className="space-y-5">
        <PageHeader
          title="Pengajuan izin"
          description="Ajukan izin pribadi, sakit, atau cuti untuk hari kerja."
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

        <div className="border-b border-border flex gap-6" role="tablist">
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
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                <option value="permission">Izin pribadi</option>
                <option value="sick">Sakit</option>
                <option value="annual_leave">Cuti tahunan</option>
              </select>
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

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Mengirim…' : 'Ajukan izin'}
            </Button>
          </form>
        ) : loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Memuat riwayat izin…
          </div>
        ) : leaves.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Belum ada pengajuan izin.
          </div>
        ) : (
          <div className="space-y-3">
            {leaves.map((lv) => {
              const st = LEAVE_STATUS_MAP[lv.status];
              return (
                <div
                  key={lv.id}
                  className="rounded-[10px] border border-border bg-card p-4 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">
                      {LEAVE_TYPE_LABEL[lv.leave_type]} · {formatDateID(lv.start_date)} –{' '}
                      {formatDateID(lv.end_date)}
                    </p>
                    <p className="text-xs text-muted-foreground">{lv.reason}</p>
                    {lv.review_note ? (
                      <p className="text-xs text-[var(--danger-text)]">
                        Catatan HR: {lv.review_note}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusChip label={st.label} tone={st.tone} />
                    {lv.status === 'pending' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCancel(lv.id)}
                      >
                        Batalkan
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
