import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartCard } from '@/components/common/ChartCard';
import { StatusChip } from '@/components/common/StatusChip';
import { formatDecimalPercent } from '@/lib/format';
import type { GroupDashboardCompanyRow } from '@/types/domain';

interface GroupAttendanceComparisonChartProps {
  companies: GroupDashboardCompanyRow[];
  avgExpectedPerEmployee: number;
  activePeriodLabel: string;
  onSelectCompany?: (companyId: string) => void;
}

interface CompanyAttendanceDatum {
  companyId: string;
  companyCode: string;
  displayName: string;
  label: string;
  activeEmployees: number;
  presentDays: number;
  presencePct: number;
}

export function GroupAttendanceComparisonChart({
  companies,
  avgExpectedPerEmployee,
  activePeriodLabel,
  onSelectCompany,
}: GroupAttendanceComparisonChartProps) {
  const chartData = React.useMemo<CompanyAttendanceDatum[]>(() => {
    return companies
      .map((row) => {
        const trackedDenom =
          typeof row.absent_days_30d === 'number' &&
          row.present_days_30d + row.absent_days_30d > 0
            ? row.present_days_30d + row.absent_days_30d
            : Math.max(
                row.present_days_30d,
                Math.round(row.active_employees * avgExpectedPerEmployee),
              );
        const presencePct =
          trackedDenom > 0
            ? Number(((row.present_days_30d / trackedDenom) * 100).toFixed(1))
            : 0;
        return {
          companyId: row.company_id,
          companyCode: row.company_code,
          displayName: row.display_name,
          label: `${row.company_code} · ${row.display_name}`,
          activeEmployees: row.active_employees,
          presentDays: row.present_days_30d,
          presencePct,
        };
      })
      .sort((a, b) => {
        if (b.presencePct !== a.presencePct) return b.presencePct - a.presencePct;
        return a.displayName.localeCompare(b.displayName, 'id-ID');
      });
  }, [companies, avgExpectedPerEmployee]);

  const chartHeight = Math.max(200, chartData.length * 48 + 44);
  const canRenderChart = typeof ResizeObserver !== 'undefined';

  const tableContent = (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="py-2 font-medium">Perusahaan</th>
            <th className="py-2 text-right font-medium">Karyawan Aktif</th>
            <th className="py-2 text-right font-medium">Hadir</th>
            <th className="py-2 text-right font-medium">Kehadiran (%)</th>
            <th className="py-2 text-right font-medium">Status SLA</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {chartData.map((item) => (
            <tr key={item.companyId}>
              <td className="py-2 font-medium text-foreground">
                {item.displayName}{' '}
                <span className="text-muted-foreground">({item.companyCode})</span>
              </td>
              <td className="py-2 text-right tabular-nums">{item.activeEmployees}</td>
              <td className="py-2 text-right tabular-nums">{item.presentDays} hr</td>
              <td className="py-2 text-right font-semibold tabular-nums">
                {formatDecimalPercent(item.presencePct, 1)}
              </td>
              <td className="py-2 text-right">
                <StatusChip
                  label={item.presencePct >= 95 ? 'Memenuhi SLA' : 'Di bawah 95%'}
                  tone={
                    item.presencePct >= 95
                      ? 'success'
                      : item.presencePct >= 85
                        ? 'warning'
                        : 'danger'
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Komparasi Kehadiran Antar Perusahaan"
      subtitle={`Persentase kehadiran (%) terurut terhadap target SLA 95% · ${activePeriodLabel}`}
      isEmpty={chartData.length === 0}
      emptyMessage="Belum ada data kehadiran perusahaan untuk dibandingkan."
      tableView={tableContent}
    >
      {canRenderChart ? (
        <div style={{ height: `${chartHeight}px` }} className="w-full min-w-0 overflow-hidden">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              layout="vertical"
              data={chartData}
              margin={{ top: 16, right: 28, left: 8, bottom: 4 }}
            >
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false} />
              <XAxis
                type="number"
                domain={[0, 100]}
                unit="%"
                tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                axisLine={{ stroke: 'var(--border)' }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={168}
                tick={{ fill: 'var(--foreground)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                formatter={(value: number) => [formatDecimalPercent(value, 1), 'Kehadiran']}
                contentStyle={{
                  backgroundColor: 'var(--card)',
                  borderColor: 'var(--border)',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              />
              <ReferenceLine
                x={95}
                stroke="var(--chart-2)"
                strokeDasharray="4 4"
                label={{
                  value: 'Target 95%',
                  position: 'top',
                  offset: 8,
                  fontSize: 11,
                  fill: 'var(--muted-foreground)',
                }}
              />
              <Bar
                dataKey="presencePct"
                name="Kehadiran (%)"
                radius={[0, 4, 4, 0]}
                barSize={24}
                cursor={onSelectCompany ? 'pointer' : undefined}
                onClick={(entry: unknown) => {
                  if (!onSelectCompany) return;
                  const item = entry as
                    | { companyId?: string; payload?: { companyId?: string } }
                    | undefined;
                  const id = item?.companyId ?? item?.payload?.companyId;
                  if (id) onSelectCompany(id);
                }}
              >
                {chartData.map((item) => (
                  <Cell
                    key={item.companyId}
                    fill={
                      item.presencePct >= 95
                        ? 'var(--chart-1)'
                        : item.presencePct >= 85
                          ? 'var(--chart-5)'
                          : 'var(--destructive)'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        tableContent
      )}
    </ChartCard>
  );
}
