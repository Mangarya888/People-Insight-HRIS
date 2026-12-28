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
import type {
  WorkforceAnalyticsSummary,
  WorkforceDepartmentMetric,
  WorkforceOvertimeByEmployeeRow,
  WorkforceOvertimeTrendRow,
} from '@/features/analytics/workforceAnalyticsService';
import { formatCurrency, formatCurrencyCompact } from '@/lib/format';

interface OvertimeAnalyticsProps {
  summary: WorkforceAnalyticsSummary;
  trends: WorkforceOvertimeTrendRow[];
  departments: WorkforceDepartmentMetric[];
  byEmployee: WorkforceOvertimeByEmployeeRow[];
  currency?: string;
}

export function OvertimeAnalytics({
  summary,
  trends,
  departments,
  byEmployee,
  currency = 'IDR',
}: OvertimeAnalyticsProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard
          label="Total jam lembur disetujui"
          value={`${summary.total_overtime_hours.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`}
          helper="Hanya lembur berstatus disetujui"
        />
        <MetricCard
          label="Total biaya lembur"
          value={formatCurrencyCompact(summary.total_overtime_cost, currency)}
          helper={formatCurrency(summary.total_overtime_cost, currency)}
        />
        <MetricCard
          label="Lembur hari kerja"
          value={`${summary.weekday_overtime_hours.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`}
        />
        <MetricCard
          label="Lembur hari libur"
          value={`${summary.holiday_overtime_hours.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Tren lembur bulanan"
          subtitle="Lembur hari kerja vs hari libur (jam disetujui)"
          isEmpty={
            trends.length === 0 ||
            trends.every((r) => r.weekday_hours === 0 && r.holiday_hours === 0)
          }
          emptyMessage="Belum ada lembur disetujui pada periode ini."
          tableView={
            trends.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                Belum ada lembur disetujui pada rentang ini.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-1.5 pr-3">Bulan</th>
                      <th className="py-1.5 pr-3">Hari Kerja (jam)</th>
                      <th className="py-1.5 pr-3">Hari Libur (jam)</th>
                      <th className="py-1.5 pr-3">Total (jam)</th>
                      <th className="py-1.5">Biaya</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trends.map((row) => (
                      <tr key={row.month} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-mono">{row.month}</td>
                        <td className="py-1.5 pr-3">{row.weekday_hours}</td>
                        <td className="py-1.5 pr-3">{row.holiday_hours}</td>
                        <td className="py-1.5 pr-3 font-medium">{row.total_hours}</td>
                        <td className="py-1.5">{formatCurrency(row.total_cost, currency)}</td>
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
              Belum ada lembur disetujui pada periode ini.
            </div>
          ) : (
            <div className="h-[280px] w-full min-w-0 overflow-hidden">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                  <Bar dataKey="weekday_hours" name="Hari kerja (jam)" stackId="ot" fill="var(--chart-1)" />
                  <Bar dataKey="holiday_hours" name="Hari libur (jam)" stackId="ot" fill="var(--chart-6)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Lembur per departemen"
          subtitle="Akumulasi jam lembur disetujui per departemen"
          isEmpty={
            departments.length === 0 ||
            departments.every((d) => d.overtime_hours === 0)
          }
          emptyMessage="Belum ada data lembur departemen pada rentang ini."
          tableView={
            departments.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">Belum ada data departemen.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-1.5 pr-3">Departemen</th>
                      <th className="py-1.5 pr-3">Jam Lembur</th>
                      <th className="py-1.5">Biaya</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) => (
                      <tr key={d.department_id} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-medium">{d.department_name}</td>
                        <td className="py-1.5 pr-3">{d.overtime_hours}</td>
                        <td className="py-1.5">{formatCurrency(d.overtime_cost, currency)}</td>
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
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                  <Bar dataKey="overtime_hours" name="Jam lembur" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      <div className="rounded-[12px] border border-border bg-white p-4">
        <h3 className="text-sm font-semibold text-foreground">
          Rincian lembur disetujui per karyawan
        </h3>
        {byEmployee.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--muted-foreground)]">
            Belum ada lembur disetujui untuk karyawan pada rentang tanggal yang dipilih.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[var(--muted-foreground)]">
                  <th className="py-2 pr-3">Kode</th>
                  <th className="py-2 pr-3">Nama Karyawan</th>
                  <th className="py-2 pr-3">Departemen</th>
                  <th className="py-2 pr-3">Pengajuan</th>
                  <th className="py-2 pr-3">Jam Disetujui</th>
                  <th className="py-2">Biaya</th>
                </tr>
              </thead>
              <tbody>
                {byEmployee.map((row) => (
                  <tr key={row.employee_code} className="border-b border-border/60">
                    <td className="py-2 pr-3 font-mono">{row.employee_code}</td>
                    <td className="py-2 pr-3 font-medium">{row.full_name}</td>
                    <td className="py-2 pr-3">{row.department_name}</td>
                    <td className="py-2 pr-3">{row.request_count}</td>
                    <td className="py-2 pr-3">{row.approved_hours} jam</td>
                    <td className="py-2">{formatCurrency(row.total_cost, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
