import { Link } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface YearHolidayReminderBannerProps {
  year: number;
}

export function YearHolidayReminderBanner({ year }: YearHolidayReminderBannerProps) {
  return (
    <div
      role="status"
      data-testid="year-holiday-reminder-banner"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-2.5 text-xs text-[var(--info-text)]"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Hari libur tahun {year} belum dikonfigurasi.</strong> Muat preset hari libur
          nasional agar tanggal merah tidak ditandai sebagai Belum Hadir atau memotong kuota cuti.
        </p>
      </div>
      <Link to="/admin/workforce-scheduling?tab=holidays" className="shrink-0">
        <Button type="button" variant="outline" size="sm">
          Atur Hari Libur
        </Button>
      </Link>
    </div>
  );
}
