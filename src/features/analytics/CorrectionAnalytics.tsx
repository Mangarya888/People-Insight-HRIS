import { MetricCard } from '@/components/common/MetricCard';
import { StatusChip } from '@/components/common/StatusChip';
import type {
  WorkforceAnalyticsSummary,
  WorkforceCorrectionPatternRow,
} from '@/features/analytics/workforceAnalyticsService';

interface CorrectionAnalyticsProps {
  summary: WorkforceAnalyticsSummary;
  patterns: WorkforceCorrectionPatternRow[];
}

export function CorrectionAnalytics({ summary, patterns }: CorrectionAnalyticsProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <MetricCard label="Total koreksi" value={String(summary.total_corrections)} />
        <MetricCard label="Disetujui" value={String(summary.approved_corrections)} />
        <MetricCard label="Ditolak" value={String(summary.rejected_corrections)} />
        <MetricCard
          label="Pending (belum diterapkan)"
          value={String(summary.pending_corrections)}
        />
        <MetricCard label="Lupa check-in" value={String(summary.missing_checkin_count)} />
        <MetricCard label="Lupa check-out" value={String(summary.missing_checkout_count)} />
      </div>

      <div className="rounded-[12px] border border-border bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Pola pengajuan koreksi per karyawan
            </h3>
            <p className="text-xs text-[var(--muted-foreground)]">
              Membantu HR memantau frekuensi lupa check-in/out dan pengajuan berulang (&ge;3 dalam periode).
            </p>
          </div>
        </div>

        {patterns.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--muted-foreground)]">
            {summary.total_corrections > 0
              ? `Terdapat ${summary.total_corrections} pengajuan koreksi pada periode ini, namun belum ada karyawan dengan pola koreksi berulang (≥2 kali).`
              : 'Belum ada pengajuan koreksi absensi pada rentang tanggal ini.'}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[var(--muted-foreground)]">
                  <th className="py-2 pr-3">Kode</th>
                  <th className="py-2 pr-3">Nama Karyawan</th>
                  <th className="py-2 pr-3">Total</th>
                  <th className="py-2 pr-3">Lupa Check-in</th>
                  <th className="py-2 pr-3">Lupa Check-out</th>
                  <th className="py-2 pr-3">Disetujui</th>
                  <th className="py-2 pr-3">Ditolak</th>
                  <th className="py-2 pr-3">Pending</th>
                  <th className="py-2">Indikator</th>
                </tr>
              </thead>
              <tbody>
                {patterns.map((row) => (
                  <tr key={row.employee_code} className="border-b border-border/60">
                    <td className="py-2 pr-3 font-mono">{row.employee_code}</td>
                    <td className="py-2 pr-3 font-medium">{row.full_name}</td>
                    <td className="py-2 pr-3">{row.total_requests}</td>
                    <td className="py-2 pr-3">{row.missing_checkin}</td>
                    <td className="py-2 pr-3">{row.missing_checkout}</td>
                    <td className="py-2 pr-3">{row.approved}</td>
                    <td className="py-2 pr-3">{row.rejected}</td>
                    <td className="py-2 pr-3">{row.pending}</td>
                    <td className="py-2">
                      {row.total_requests >= 3 ? (
                        <StatusChip label="Berulang" tone="warning" />
                      ) : (
                        <StatusChip label="Normal" tone="neutral" />
                      )}
                    </td>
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
