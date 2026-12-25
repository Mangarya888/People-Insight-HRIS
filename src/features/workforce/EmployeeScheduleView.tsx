import { CalendarDays } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { formatDateID } from '@/lib/format';
import type { EmployeeSchedule } from '@/types/domain';

interface EmployeeScheduleViewProps {
  schedules: EmployeeSchedule[];
  loading: boolean;
}

export function EmployeeScheduleView({ schedules, loading }: EmployeeScheduleViewProps) {
  if (loading) {
    return (
      <div className="rounded-[10px] border border-border bg-card p-6 text-center text-sm text-muted-foreground">
        Memuat jadwal kerja Anda…
      </div>
    );
  }

  if (schedules.length === 0) {
    return (
      <div className="rounded-[10px] border border-border bg-card p-6 text-center text-sm text-muted-foreground">
        <CalendarDays className="mx-auto mb-2 h-6 w-6 opacity-50" />
        Belum ada jadwal shift khusus. Anda mengikuti jadwal kantor reguler Senin–Jumat.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border bg-secondary/40 text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-3">Tanggal</th>
            <th className="px-4 py-3">Shift / Status</th>
            <th className="px-4 py-3">Jam Kerja (WITA)</th>
            <th className="px-4 py-3">Keterangan</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {schedules.map((row) => (
            <tr key={row.id} className="hover:bg-secondary/20">
              <td className="px-4 py-3 font-medium text-foreground">
                {formatDateID(row.work_date)}
              </td>
              <td className="px-4 py-3">
                {row.is_day_off ? (
                  <StatusChip label="Hari Libur (Off)" tone="neutral" />
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-foreground">{row.shift?.name ?? 'Shift'}</span>
                    {row.shift?.is_overnight ? <StatusChip label="Overnight" tone="info" /> : null}
                    {row.shift?.is_flexible ? <StatusChip label="Fleksibel" tone="warning" /> : null}
                  </div>
                )}
              </td>
              <td className="px-4 py-3 tabular-nums text-muted-foreground">
                {row.is_day_off || !row.shift
                  ? '—'
                  : `${row.shift.start_time.slice(0, 5)} – ${row.shift.end_time.slice(0, 5)}`}
              </td>
              <td className="px-4 py-3 text-xs text-muted-foreground">{row.note ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
