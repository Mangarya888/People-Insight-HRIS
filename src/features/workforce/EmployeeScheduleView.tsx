import { CalendarDays } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { useActiveTimezone } from '@/features/auth/useActiveTimezone';
import { formatDateID } from '@/lib/format';
import { getTimezoneShortLabel } from '@/lib/geo';
import type { EmployeeSchedule } from '@/types/domain';

interface EmployeeScheduleViewProps {
  schedules: EmployeeSchedule[];
  loading: boolean;
  timeZone?: string;
}

export function EmployeeScheduleView({
  schedules,
  loading,
  timeZone,
}: EmployeeScheduleViewProps) {
  const activeTimezone = useActiveTimezone(timeZone);
  const tzLabel = getTimezoneShortLabel(activeTimezone);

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
        <CalendarDays className="mx-auto mb-2 h-6 w-6 opacity-50" aria-hidden="true" />
        Belum ada jadwal shift khusus. Anda mengikuti jadwal kantor reguler Senin–Jumat.
      </div>
    );
  }

  return (
    <>
      {/* Mobile stacked cards (< sm) — zero horizontal overflow on 390px */}
      <div data-testid="mobile-schedule-cards" className="space-y-3 sm:hidden">
        {schedules.map((row) => (
          <div
            key={row.id}
            className="rounded-[10px] border border-border bg-card p-4 space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-semibold text-foreground tabular-nums">
                {formatDateID(row.work_date)}
              </p>
              {row.is_day_off ? (
                <StatusChip label="Hari Libur (Off)" tone="neutral" />
              ) : (
                <div className="flex flex-wrap justify-end gap-1">
                  {row.shift?.is_overnight ? <StatusChip label="Overnight" tone="info" /> : null}
                  {row.shift?.is_flexible ? <StatusChip label="Fleksibel" tone="warning" /> : null}
                </div>
              )}
            </div>
            {!row.is_day_off ? (
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">{row.shift?.name ?? 'Shift'}</span>
                <span className="tabular-nums text-muted-foreground">
                  {row.shift
                    ? `${row.shift.start_time.slice(0, 5)} – ${row.shift.end_time.slice(0, 5)} ${tzLabel}`
                    : '—'}
                </span>
              </div>
            ) : null}
            {row.note ? (
              <p className="border-t border-border/60 pt-2 text-xs text-muted-foreground">
                {row.note}
              </p>
            ) : null}
          </div>
        ))}
      </div>

      {/* Desktop table (>= sm) */}
      <div className="hidden sm:block overflow-x-auto rounded-[10px] border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Tanggal</th>
              <th className="px-4 py-3">Shift / Status</th>
              <th className="px-4 py-3">Jam Kerja ({tzLabel})</th>
              <th className="px-4 py-3">Keterangan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {schedules.map((row) => (
              <tr key={row.id} className="hover:bg-secondary/20">
                <td className="px-4 py-3 font-medium text-foreground tabular-nums">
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
    </>
  );
}
