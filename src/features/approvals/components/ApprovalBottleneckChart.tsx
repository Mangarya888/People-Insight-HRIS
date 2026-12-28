import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartCard } from '@/components/common/ChartCard';
import type { ApprovalBottleneckDatum } from '@/features/approvals/approvalMonitoringHelpers';

interface ApprovalBottleneckChartProps {
  data: ApprovalBottleneckDatum[];
}

export function ApprovalBottleneckChart({ data }: ApprovalBottleneckChartProps) {
  const isEmpty =
    data.length === 0 || data.every((item) => item.menunggu === 0 && item.melewatiSla === 0);
  const canRenderChart = typeof ResizeObserver !== 'undefined';

  const tableContent = (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="py-2 font-medium">Modul</th>
            <th className="py-2 text-right font-medium">Menunggu</th>
            <th className="py-2 text-right font-medium">Melewati SLA</th>
            <th className="py-2 text-right font-medium">Total Instance</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {data.map((item) => (
            <tr key={item.moduleType}>
              <td className="py-2 font-medium text-foreground">{item.moduleLabel}</td>
              <td className="py-2 text-right tabular-nums">{item.menunggu}</td>
              <td className="py-2 text-right tabular-nums font-medium text-[var(--danger-text)]">
                {item.melewatiSla}
              </td>
              <td className="py-2 text-right tabular-nums">{item.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Distribusi Bottleneck Persetujuan per Modul"
      subtitle="Perbandingan antrean menunggu vs melewati batas SLA pada filter aktif"
      isEmpty={isEmpty}
      emptyMessage="Tidak ada antrean menunggu atau pelanggaran SLA pada filter ini."
      tableView={tableContent}
    >
      {canRenderChart ? (
        <div className="h-[210px] w-full min-w-0 overflow-hidden">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="moduleLabel"
                tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                axisLine={{ stroke: 'var(--border)' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--card)',
                  borderColor: 'var(--border)',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar
                dataKey="menunggu"
                name="Menunggu"
                fill="var(--chart-1)"
                radius={[4, 4, 0, 0]}
                maxBarSize={48}
              />
              <Bar
                dataKey="melewatiSla"
                name="Melewati SLA"
                fill="var(--destructive)"
                radius={[4, 4, 0, 0]}
                maxBarSize={48}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        tableContent
      )}
    </ChartCard>
  );
}
