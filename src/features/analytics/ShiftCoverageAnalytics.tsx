import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartCard } from '@/components/common/ChartCard';
import { MetricCard } from '@/components/common/MetricCard';
import {
  formatOptionalCoverage,
  formatOptionalHours,
  type WorkforceAnalyticsSummary,
  type WorkforceDepartmentMetric,
} from '@/features/analytics/workforceAnalyticsService';
import { formatPercent } from '@/lib/format';

interface ShiftCoverageAnalyticsProps {
  summary: WorkforceAnalyticsSummary;
  departments: WorkforceDepartmentMetric[];
}

export function ShiftCoverageAnalytics({
  summary,
  departments,
}: ShiftCoverageAnalyticsProps) {
  const shiftCoverageRate = formatOptionalCoverage(
    summary.filled_shifts,
    summary.scheduled_shifts,
  );

  const deptChartRows = departments.map((d) => ({
    ...d,
    scheduled_hours_num: d.scheduled_hours ?? 0,
    actual_hours_num: d.actual_hours ?? 0,
  }));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <MetricCard
          label="Total shift terjadwal"
          value={summary.scheduled_shifts > 0 ? String(summary.scheduled_shifts) : '—'}
        />
        <MetricCard label="Shift terisi" value={String(summary.filled_shifts)} />
        <MetricCard label="Shift belum terisi" value={String(summary.unfilled_shifts)} />
        <MetricCard label="Tingkat cakupan shift" value={shiftCoverageRate} />
        <MetricCard
          label="Konflik jadwal & izin"
          value={String(summary.schedule_conflicts)}
          helper="Shift aktif bertepatan izin disetujui"
        />
        <MetricCard
          label="Jam terjadwal / aktual"
          value={formatOptionalHours(summary.scheduled_hours)}
          helper={`Aktual: ${formatOptionalHours(summary.actual_hours)}`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Cakupan shift per departemen"
          subtitle="Shift terjadwal vs terisi (hari libur/off dikecualikan)"
          isEmpty={
            departments.length === 0 ||
            departments.every((d) => d.scheduled_shifts === 0 && d.filled_shifts === 0)
          }
          emptyMessage="Belum ada jadwal shift pada rentang ini."
          tableView={
            departments.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">Belum ada data departemen.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-1.5 pr-3">Departemen</th>
                      <th className="py-1.5 pr-3">Terjadwal</th>
                      <th className="py-1.5 pr-3">Terisi</th>
                      <th className="py-1.5">Cakupan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) => (
                      <tr key={d.department_id} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-medium">{d.department_name}</td>
                        <td className="py-1.5 pr-3">{d.scheduled_shifts}</td>
                        <td className="py-1.5 pr-3">{d.filled_shifts}</td>
                        <td className="py-1.5">
                          {d.scheduled_shifts > 0
                            ? formatPercent(d.filled_shifts, d.scheduled_shifts, 1)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        >
          {departments.length === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-sm text-[var(--muted-foreground)]">
              Belum ada jadwal shift pada rentang ini.
            </div>
          ) : (
            <div className="h-[280px] w-full min-w-0 overflow-hidden">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={departments}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="department_name" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                  <Bar dataKey="scheduled_shifts" name="Shift terjadwal" fill="var(--chart-6)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="filled_shifts" name="Shift terisi" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Jam terjadwal vs jam aktual"
          subtitle="Indikator beban kerja operasional per departemen (jam)"
          isEmpty={
            deptChartRows.length === 0 ||
            deptChartRows.every((d) => d.scheduled_hours_num === 0 && d.actual_hours_num === 0)
          }
          emptyMessage="Belum ada data jam terjadwal maupun jam aktual."
          tableView={
            departments.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">Belum ada data departemen.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-1.5 pr-3">Departemen</th>
                      <th className="py-1.5 pr-3">Jam Terjadwal</th>
                      <th className="py-1.5">Jam Aktual</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) => (
                      <tr key={d.department_id} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-medium">{d.department_name}</td>
                        <td className="py-1.5 pr-3">{formatOptionalHours(d.scheduled_hours)}</td>
                        <td className="py-1.5">{formatOptionalHours(d.actual_hours)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        >
          {departments.length === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-sm text-[var(--muted-foreground)]">
              Belum ada data departemen.
            </div>
          ) : (
            <div className="h-[280px] w-full min-w-0 overflow-hidden">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deptChartRows}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="department_name" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                  <Bar dataKey="scheduled_hours_num" name="Jam terjadwal" fill="var(--chart-6)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="actual_hours_num" name="Jam aktual" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>
    </div>
  );
}
