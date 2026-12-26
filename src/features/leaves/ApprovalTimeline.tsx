import { useActiveTimezone } from '@/features/auth/useActiveTimezone';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { LeaveApprovalAction, LeaveApprovalLog } from '@/types/domain';

const ROLE_LABEL: Record<LeaveApprovalLog['actor_role_label'], string> = {
  employee: 'Karyawan',
  manager: 'Atasan',
  hr: 'HR Admin',
};

const ACTION_LABEL: Record<LeaveApprovalAction, string> = {
  submitted: 'Mengajukan izin',
  resubmitted: 'Mengirim ulang revisi',
  approved: 'Menyetujui',
  returned: 'Mengembalikan untuk revisi',
  rejected: 'Menolak',
  cancelled: 'Membatalkan pengajuan',
  escalated: 'Mengeskalasi ke HR',
};

interface ApprovalTimelineProps {
  logs: LeaveApprovalLog[];
  loading?: boolean;
  timeZone?: string;
}

export function ApprovalTimeline({
  logs,
  loading = false,
  timeZone,
}: ApprovalTimelineProps) {
  const activeTimezone = useActiveTimezone(timeZone);

  if (loading) {
    return (
      <p className="text-xs text-muted-foreground" aria-busy="true">
        Memuat riwayat keputusan…
      </p>
    );
  }

  if (logs.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        Belum ada catatan riwayat keputusan.
      </p>
    );
  }

  return (
    <ol className="space-y-3 border-l-2 border-border pl-3.5" aria-label="Linimasa persetujuan">
      {logs.map((log) => (
        <li key={log.id} className="relative space-y-0.5 text-xs">
          <span
            aria-hidden="true"
            className="absolute -left-[19px] top-1 h-2.5 w-2.5 rounded-full border border-border bg-primary"
          />
          <p className="font-medium text-foreground">
            {ROLE_LABEL[log.actor_role_label]} · {ACTION_LABEL[log.action]}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {formatDateID(log.created_at)} · {formatTimeInTimezone(log.created_at, activeTimezone)}
          </p>
          {log.note ? (
            <p className="mt-1 rounded bg-secondary/70 px-2.5 py-1.5 text-foreground">
              {log.note}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
