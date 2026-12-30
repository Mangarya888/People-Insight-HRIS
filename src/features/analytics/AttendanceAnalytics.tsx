import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartCard } from '@/components/common/ChartCard';
import { MetricCard } from '@/components/common/MetricCard';
import type {
  WorkforceAnalyticsSummary,
  WorkforceAttendanceTrendRow,
  WorkforceDepartmentMetric,
} from '@/features/analytics/workforceAnalyticsService';
import { formatPercent } from '@/lib/format';

interface AttendanceAnalyticsProps {
  summary: WorkforceAnalyticsSummary;
  trends: WorkforceAttendanceTrendRow[];
  departments: WorkforceDepartmentMetric[];
}

export function AttendanceAnalytics({
  summary,
  trends,
  departments,
}: AttendanceAnalyticsProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <MetricCard label="Hari kerja terjadwal" value={String(summary.scheduled_working_days)} />
        <MetricCard label="Hadir tercatat" value={String(summary.present_count)} />
        <MetricCard label="Terlambat" value={String(summary.late_arrivals)} />
        <MetricCard label="Pulang lebih awal" value={String(summary.early_departures)} />
        <MetricCard label="Alpa" value={String(summary.absences)} />
        <MetricCard label="Izin disetujui" value={String(summary.approved_leave_days)} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Tren kehadiran mingguan"
          subtitle="Hadir, terlambat, pulang awal, alpa, dan izin disetujui"
          isEmpty={
            trends.length === 0 ||
            trends.every((r) => r.present === 0 && r.late === 0 && r.absent === 0 && r.leave === 0)
          }
          emptyMessage="Belum ada data kehadiran pada rentang ini."
          tableView={
            trends.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                Belum ada data tren pada rentang tanggal ini.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-1.5 pr-3">Minggu</th>
                      <th className="py-1.5 pr-3">Hadir</th>
                      <th className="py-1.5 pr-3">Telat</th>
                      <th className="py-1.5 pr-3">Pulang Awal</th>
                      <th className="py-1.5 pr-3">Alpa</th>
                      <th className="py-1.5">Izin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trends.map((row) => (
                      <tr key={row.week} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-mono">{row.week}</td>
                        <td className="py-1.5 pr-3">{row.present}</td>
                        <td className="py-1.5 pr-3">{row.late}</td>
                        <td className="py-1.5 pr-3">{row.early_departure}</td>
                        <td className="py-1.5 pr-3">{row.absent}</td>
                        <td className="py-1.5">{row.leave}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        >
          {trends.length === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-sm text-[var(--muted-foreground)]">
              Belum ada data kehadiran pada rentang ini.
            </div>
          ) : (
            <div className="h-[280px] w-full min-w-0 overflow-hidden">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trends} margin={{ top: 8, right: 12, left: 0, bottom: 6 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="week" tickMargin={8} padding={{ left: 8, right: 8 }} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                  <Line type="monotone" dataKey="present" name="Hadir" stroke="var(--chart-1)" strokeWidth={2} />
                  <Line type="monotone" dataKey="late" name="Terlambat" stroke="var(--chart-5)" strokeWidth={2} />
                  <Line type="monotone" dataKey="absent" name="Alpa" stroke="var(--destructive)" strokeWidth={2} />
                  <Line type="monotone" dataKey="leave" name="Izin" stroke="var(--chart-4)" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Perbandingan kehadiran per departemen"
          subtitle="Hadir vs terlambat vs alpa berdasarkan hari kerja aktif"
          isEmpty={
            departments.length === 0 ||
            departments.every(
              (d) => d.present_days === 0 && d.late_days === 0 && d.absent_days === 0,
            )
          }
          emptyMessage="Belum ada data kehadiran departemen pada rentang ini."
          tableView={
            departments.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">Belum ada data departemen.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-1.5 pr-3">Departemen</th>
                      <th className="py-1.5 pr-3">Jadwal</th>
                      <th className="py-1.5 pr-3">Hadir</th>
                      <th className="py-1.5 pr-3">Telat</th>
                      <th className="py-1.5 pr-3">Alpa</th>
                      <th className="py-1.5">Kepatuhan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) => (
                      <tr key={d.department_id} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-medium">{d.department_name}</td>
                        <td className="py-1.5 pr-3">{d.scheduled_days}</td>
                        <td className="py-1.5 pr-3">{d.present_days}</td>
                        <td className="py-1.5 pr-3">{d.late_days}</td>
                        <td className="py-1.5 pr-3">{d.absent_days}</td>
                        <td className="py-1.5">
                          {d.scheduled_days > 0
                            ? formatPercent(d.present_days, d.scheduled_days, 1)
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
              Belum ada data departemen.
            </div>
          ) : (
            <div className="h-[280px] w-full min-w-0 overflow-hidden">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={departments}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="department_name" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                  <Bar dataKey="present_days" name="Hadir" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="late_days" name="Terlambat" fill="var(--chart-5)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="absent_days" name="Alpa" fill="var(--destructive)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>
    </div>
  );
}
