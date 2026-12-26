import { History, Hourglass, RotateCcw } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { useActiveTimezone } from '@/features/auth/useActiveTimezone';
import { getLeaveDisplayStatus } from '@/features/leaves/leaveService';
import { formatDateID, formatIDR } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { OvertimeRequest } from '@/types/domain';

interface OvertimeHistoryProps {
  requests: OvertimeRequest[];
  loading: boolean;
  timeZone?: string;
  onOpenTimeline?: (overtimeId: string) => void;
  onResubmit?: (req: OvertimeRequest) => void;
  onCancel?: (overtimeId: string) => void;
}

export function OvertimeHistory({
  requests,
  loading,
  timeZone,
  onOpenTimeline,
  onResubmit,
  onCancel,
}: OvertimeHistoryProps) {
  const activeTimezone = useActiveTimezone(timeZone);
  if (loading) {
    return (
      <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Memuat riwayat pengajuan lembur…
      </div>
    );
  }

  if (requests.length === 0) {
    return (
      <EmptyState
        icon={Hourglass}
        title="Belum ada riwayat pengajuan lembur"
        description="Pengajuan lembur yang Anda kirim beserta status verifikasinya akan tampil di sini."
      />
    );
  }

  return (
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
                  {formatDateID(req.work_date)} ·{' '}
                  {formatTimeInTimezone(req.requested_start_at, activeTimezone)} –{' '}
                  {formatTimeInTimezone(req.requested_end_at, activeTimezone)} (Estimasi{' '}
                  {req.estimated_minutes} mnt)
                </p>
                <p className="text-xs text-muted-foreground">{req.reason}</p>
                {req.status === 'approved' ? (
                  <p className="text-xs font-medium text-[var(--success-text)]">
                    Terverifikasi: {req.actual_verified_minutes ?? 0} mnt · Disetujui:{' '}
                    {req.approved_minutes ?? 0} mnt · Nominal: {formatIDR(req.calculated_amount)}
                  </p>
                ) : null}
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

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              {onOpenTimeline ? (
                <Button variant="outline" size="sm" onClick={() => onOpenTimeline(req.id)}>
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  Linimasa
                </Button>
              ) : null}
              {onResubmit && req.status === 'pending' && req.approval_stage === 'returned' ? (
                <Button size="sm" onClick={() => onResubmit(req)}>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Revisi &amp; Kirim Ulang
                </Button>
              ) : null}
              {onCancel && req.status === 'pending' ? (
                <Button variant="outline" size="sm" onClick={() => onCancel(req.id)}>
                  Batalkan
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
