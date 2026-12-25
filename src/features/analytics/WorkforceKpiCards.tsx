import { MetricCard } from '@/components/common/MetricCard';
import {
  formatOptionalCoverage,
  formatOptionalHours,
  type WorkforceAnalyticsSummary,
} from '@/features/analytics/workforceAnalyticsService';
import { formatCurrencyCompact, formatPercent } from '@/lib/format';

interface WorkforceKpiCardsProps {
  summary: WorkforceAnalyticsSummary;
  currency?: string;
}

export function WorkforceKpiCards({ summary, currency = 'IDR' }: WorkforceKpiCardsProps) {
  const complianceRate =
    summary.scheduled_working_days > 0
      ? formatPercent(summary.present_count, summary.scheduled_working_days, 1)
      : 'Tidak tersedia';

  const shiftCoverage = formatOptionalCoverage(
    summary.filled_shifts,
    summary.scheduled_shifts,
  );

  const hasRatioHours =
    summary.scheduled_hours !== null &&
    summary.scheduled_hours > 0 &&
    summary.actual_hours !== null;

  const hoursUtilization = hasRatioHours
    ? formatPercent(summary.actual_hours as number, summary.scheduled_hours as number, 1)
    : 'Tidak tersedia';

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <MetricCard
          label="Kepatuhan kehadiran"
          value={complianceRate}
          helper={`${summary.present_count} hadir / ${summary.scheduled_working_days} hari kerja`}
        />
        <MetricCard
          label="Cakupan shift terjadwal"
          value={shiftCoverage}
          helper={
            summary.scheduled_shifts > 0
              ? `${summary.filled_shifts} terisi dari ${summary.scheduled_shifts} shift`
              : 'Belum ada jadwal shift pada periode ini'
          }
        />
        <MetricCard
          label="Jam aktual vs terjadwal"
          value={hoursUtilization}
          helper={`Aktual: ${formatOptionalHours(summary.actual_hours)} · Jadwal: ${formatOptionalHours(summary.scheduled_hours)}`}
        />
        <MetricCard
          label="Lembur disetujui"
          value={`${summary.total_overtime_hours.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`}
          helper={`Biaya estimasi ${formatCurrencyCompact(summary.total_overtime_cost, currency)}`}
        />
        <MetricCard
          label="Koreksi absensi"
          value={String(summary.total_corrections)}
          helper={`${summary.approved_corrections} disetujui · ${summary.pending_corrections} pending`}
        />
      </div>
      <p className="text-xs text-[var(--muted-foreground)]">
        Catatan integritas metrik: Cakupan shift, jam terjadwal, dan rasio pemanfaatan adalah
        indikator operasional kehadiran & kapasitas — bukan penilaian kinerja formal karyawan.
      </p>
    </div>
  );
}
