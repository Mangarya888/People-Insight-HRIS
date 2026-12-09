import * as React from 'react';
import { ExternalLink, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import {
  createLeaveEvidenceSignedUrl,
  listAdminLeaves,
  reviewLeaveRequest,
} from '@/features/leaves/leaveService';
import { formatDateID } from '@/lib/format';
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

export function AdminLeavesPage() {
  const [tab, setTab] = React.useState<'pending' | 'history'>('pending');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [leaves, setLeaves] = React.useState<LeaveRequest[]>([]);

  const [selected, setSelected] = React.useState<LeaveRequest | null>(null);
  const [evidenceUrl, setEvidenceUrl] = React.useState<string | null>(null);
  const [rejectNote, setRejectNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const loadLeaves = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await listAdminLeaves();
      setLeaves(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat pengajuan izin.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadLeaves();
  }, [loadLeaves]);

  const visibleLeaves = React.useMemo(() => {
    return leaves.filter((l) =>
      tab === 'pending' ? l.status === 'pending' : l.status !== 'pending',
    );
  }, [leaves, tab]);

  const openDetail = async (lv: LeaveRequest) => {
    setSelected(lv);
    setEvidenceUrl(null);
    setRejectNote('');
    setReviewError(null);
    if (lv.evidence_path) {
      try {
        const url = await createLeaveEvidenceSignedUrl(lv.evidence_path);
        setEvidenceUrl(url);
      } catch {
        // Ignore preview error
      }
    }
  };

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    if (!selected) return;
    setReviewError(null);

    if (decision === 'rejected' && rejectNote.trim().length < 3) {
      setReviewError('Alasan penolakan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await reviewLeaveRequest({
        leaveId: selected.id,
        decision,
        note: decision === 'rejected' ? rejectNote : undefined,
      });
      setToastMsg(
        decision === 'approved'
          ? 'Pengajuan izin disetujui.'
          : 'Pengajuan izin ditolak.',
      );
      setSelected(null);
      await loadLeaves();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Gagal memproses keputusan izin.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Pengajuan Izin">
      <div className="space-y-5">
        <PageHeader
          title="Pengajuan izin"
          description="Tinjau permohonan izin, sakit, atau cuti karyawan."
        />

        {toastMsg ? (
          <div
            role="status"
            className="flex items-center justify-between rounded-lg border border-[#BBF7D0] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
          >
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="rounded p-1 hover:bg-black/5"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            <span>{errorMsg}</span>
            <Button variant="outline" size="sm" onClick={() => void loadLeaves()}>
              Coba lagi
            </Button>
          </div>
        ) : null}

        <div className="border-b border-border flex gap-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'pending'}
            onClick={() => setTab('pending')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'pending'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Menunggu ({leaves.filter((l) => l.status === 'pending').length})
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
            Riwayat
          </button>
        </div>

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat pengajuan izin…
          </div>
        ) : (
          <div className="rounded-[10px] border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                    <th className="h-11 px-4">Karyawan</th>
                    <th className="h-11 px-4">Jenis</th>
                    <th className="h-11 px-4">Rentang tanggal</th>
                    <th className="h-11 px-4">Status</th>
                    <th className="h-11 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleLeaves.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-muted-foreground">
                        Tidak ada pengajuan izin pada tab ini.
                      </td>
                    </tr>
                  ) : (
                    visibleLeaves.map((lv) => {
                      const st = LEAVE_STATUS_MAP[lv.status];
                      return (
                        <tr key={lv.id} className="hover:bg-secondary/40">
                          <td className="px-4 py-3 font-medium">
                            {lv.employee?.full_name ?? '—'}{' '}
                            <span className="text-xs text-muted-foreground">
                              ({lv.employee?.employee_code ?? '—'})
                            </span>
                          </td>
                          <td className="px-4 py-3">{LEAVE_TYPE_LABEL[lv.leave_type]}</td>
                          <td className="px-4 py-3 tabular-nums">
                            {formatDateID(lv.start_date)} – {formatDateID(lv.end_date)}
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip label={st.label} tone={st.tone} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void openDetail(lv)}
                            >
                              Detail
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Leave Review Drawer */}
        {selected ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Detail pengajuan izin"
            className="fixed inset-0 z-50 flex justify-end bg-black/40"
          >
            <div className="h-full w-full max-w-md overflow-y-auto bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-start justify-between border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">
                    {selected.employee?.full_name ?? 'Karyawan'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {LEAVE_TYPE_LABEL[selected.leave_type]} · {formatDateID(selected.start_date)} –{' '}
                    {formatDateID(selected.end_date)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup detail izin"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2 text-sm">
                <p className="text-xs font-medium text-muted-foreground">Alasan pengajuan</p>
                <p className="rounded-lg border border-border bg-secondary/50 p-3 text-foreground">
                  {selected.reason}
                </p>
              </div>

              {selected.evidence_path && evidenceUrl ? (
                <div>
                  <a
                    href={evidenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Lihat bukti lampiran (60 detik)
                  </a>
                </div>
              ) : null}

              {selected.status === 'pending' ? (
                <div className="space-y-3 border-t border-border pt-4">
                  <p className="text-xs text-muted-foreground">
                    Menyetujui izin akan memblokir check-in absensi pada hari kerja dalam rentang
                    tanggal ini.
                  </p>

                  {reviewError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                    >
                      {reviewError}
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <label htmlFor="leave-reject-note" className="text-xs font-medium text-foreground">
                      Alasan penolakan (wajib jika ditolak)
                    </label>
                    <textarea
                      id="leave-reject-note"
                      rows={3}
                      value={rejectNote}
                      onChange={(e) => setRejectNote(e.target.value)}
                      className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
                    />
                  </div>

                  <div className="flex gap-2">
                    <Button
                      className="flex-1"
                      onClick={() => void handleDecision('approved')}
                      disabled={submitting}
                    >
                      Setujui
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
              ) : (
                <div className="border-t border-border pt-4 text-xs text-muted-foreground space-y-1">
                  <p>
                    Status: <strong>{LEAVE_STATUS_MAP[selected.status].label}</strong>
                  </p>
                  {selected.review_note ? <p>Catatan: {selected.review_note}</p> : null}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
