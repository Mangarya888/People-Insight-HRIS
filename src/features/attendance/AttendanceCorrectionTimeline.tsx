import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { useActiveTimezone } from '@/features/auth/useActiveTimezone';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { AttendanceCorrectionLog } from '@/types/domain';

interface AttendanceCorrectionTimelineProps {
  logs: AttendanceCorrectionLog[];
  loading?: boolean;
  timeZone?: string;
}

const ACTION_META: Record<AttendanceCorrectionLog['action'], { label: string; tone: StatusTone }> = {
  submitted: { label: 'Diajukan', tone: 'info' },
  resubmitted: { label: 'Dikirim Ulang', tone: 'info' },
  approved: { label: 'Disetujui', tone: 'success' },
  applied: { label: 'Diterapkan ke Absensi', tone: 'success' },
  returned: { label: 'Dikembalikan', tone: 'warning' },
  rejected: { label: 'Ditolak', tone: 'danger' },
  cancelled: { label: 'Dibatalkan', tone: 'neutral' },
  escalated: { label: 'Dieskalasi', tone: 'info' },
};

const ROLE_LABEL: Record<AttendanceCorrectionLog['actor_role_label'], string> = {
  employee: 'Karyawan',
  manager: 'Atasan Langsung',
  hr: 'HR Admin',
};

export function AttendanceCorrectionTimeline({
  logs,
  loading = false,
  timeZone,
}: AttendanceCorrectionTimelineProps) {
  const activeTimezone = useActiveTimezone(timeZone);

  if (loading) {
    return <p className="text-xs text-muted-foreground">Memuat linimasa koreksi…</p>;
  }

  if (logs.length === 0) {
    return <p className="text-xs text-muted-foreground">Belum ada catatan perubahan.</p>;
  }

  return (
    <ol className="space-y-2.5 border-l-2 border-border pl-4">
      {logs.map((log) => {
        const meta = ACTION_META[log.action];
        return (
          <li key={log.id} className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">
                  {ROLE_LABEL[log.actor_role_label]}
                </span>
                <StatusChip label={meta.label} tone={meta.tone} />
              </div>
              <span className="text-muted-foreground">{formatDateID(log.created_at)}</span>
            </div>
            {(log.before_check_in_at || log.after_check_in_at || log.after_check_out_at) ? (
              <p className="text-muted-foreground tabular-nums">
                Sebelum: {formatTimeInTimezone(log.before_check_in_at, activeTimezone)}–
                {formatTimeInTimezone(log.before_check_out_at, activeTimezone)} → Sesudah:{' '}
                {formatTimeInTimezone(log.after_check_in_at, activeTimezone)}–
                {formatTimeInTimezone(log.after_check_out_at, activeTimezone)}
              </p>
            ) : null}
            {log.note ? (
              <p className="rounded bg-secondary/40 px-2.5 py-1.5 text-foreground">{log.note}</p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
