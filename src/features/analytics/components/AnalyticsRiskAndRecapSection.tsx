import { AlertTriangle, CalendarClock, CheckCircle2, Percent, X } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import {
  computeOvertimePayrollRatio,
  computeTopAttendanceRisks,
  filterAttendanceRecapByDepartment,
  type AttendanceRecapRow,
  type ExpiringContractRadarItem,
} from '@/features/analytics/analyticsBiHelpers';
import { formatCurrency, formatDateID } from '@/lib/format';

interface AnalyticsRiskAndRecapSectionProps {
  recapRows: AttendanceRecapRow[];
  recapLoading: boolean;
  crossFilterDept: string | null;
  onClearCrossFilter: () => void;
  overtimeCost: number;
  grossPayroll: number;
  currency: string;
  expiringContracts: ExpiringContractRadarItem[];
}

const CONTRACT_TYPE_LABELS: Record<ExpiringContractRadarItem['contract_type'], string> = {
  probation: 'Probation',
  contract: 'Kontrak',
  intern: 'Magang',
  permanent: 'Tetap',
};

export function AnalyticsRiskAndRecapSection({
  recapRows,
  recapLoading,
  crossFilterDept,
  onClearCrossFilter,
  overtimeCost,
  grossPayroll,
  currency,
  expiringContracts,
}: AnalyticsRiskAndRecapSectionProps) {
  const topRisks = computeTopAttendanceRisks(recapRows, 5);
  const filteredRecap = filterAttendanceRecapByDepartment(recapRows, crossFilterDept);
  const ratio = computeOvertimePayrollRatio(overtimeCost, grossPayroll);

  return (
    <div className="space-y-5">
      {/* Row 1: Top 5 Risk, Contract/Probation Radar <= 60d, Overtime/Payroll Ratio */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section
          aria-label="Top 5 Risiko Keterlambatan dan Alpa"
          className="lg:col-span-5 rounded-[10px] border border-border bg-card p-4 md:p-5 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Top 5 Risiko Keterlambatan &amp; Alpa
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Urutan skor keterlambatan + alpa tertinggi pada periode aktif
              </p>
            </div>
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warning-text)]" aria-hidden="true" />
          </div>

          {topRisks.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)]/60 p-3.5 text-xs text-[var(--success-text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <p>Tidak ada risiko keterlambatan atau alpa tercatat pada periode ini.</p>
            </div>
          ) : (
            <ol className="divide-y divide-border">
              {topRisks.map((item, idx) => (
                <li
                  key={`${item.employee_code}-${item.full_name}`}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      <span className="mr-1.5 text-xs font-semibold text-muted-foreground tabular-nums">
                        #{idx + 1}
                      </span>
                      {item.full_name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.employee_code} · {item.department_name}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
                    <StatusChip label={`${item.late_days} telat`} tone="warning" />
                    <StatusChip
                      label={`${item.absent_days} alpa`}
                      tone={item.absent_days > 0 ? 'danger' : 'neutral'}
                    />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section
          aria-label="Radar Kontrak dan Probation"
          className="lg:col-span-4 rounded-[10px] border border-border bg-card p-4 md:p-5 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Radar Kontrak &amp; Probation (&le; 60 Hari)
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Karyawan aktif dengan masa berlaku berakhir dalam 60 hari ke depan
              </p>
            </div>
            <CalendarClock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          </div>

          {expiringContracts.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-lg border border-border bg-secondary/40 p-3.5 text-xs text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <p>Tidak ada kontrak atau probation berakhir dalam 60 hari ke depan.</p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {expiringContracts.slice(0, 5).map((item) => (
                <li
                  key={`${item.employee_id}-${item.end_date}`}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{item.full_name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.department_name} · {CONTRACT_TYPE_LABELS[item.contract_type]} ·{' '}
                      {formatDateID(item.end_date)}
                    </p>
                  </div>
                  <StatusChip
                    label={`H-${item.days_remaining}`}
                    tone={
                      item.days_remaining <= 14
                        ? 'danger'
                        : item.days_remaining <= 30
                          ? 'warning'
                          : 'info'
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-label="Rasio Biaya Lembur / Payroll"
          className="lg:col-span-3 rounded-[10px] border border-border bg-card p-4 md:p-5 flex flex-col justify-between gap-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Rasio Biaya Lembur / Payroll
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Proporsi biaya lembur terhadap total gaji kotor final periode sama
              </p>
            </div>
            <Percent className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          </div>

          <div className="py-2">
            <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
              {ratio.formatted}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {ratio.pct === null
                ? 'Menunggu data payroll kotor final (> 0) untuk menghitung rasio.'
                : ratio.pct > 10
                  ? 'Perlu evaluasi efisiensi jam lembur (> 10% payroll kotor).'
                  : 'Berada dalam koridor terkendali terhadap total payroll.'}
            </p>
          </div>

          <dl className="space-y-1 border-t border-border pt-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">Biaya lembur</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {formatCurrency(overtimeCost, currency)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">Payroll kotor</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {formatCurrency(grossPayroll, currency)}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Row 2: Cross-Filtered Employee Attendance Recap Table */}
      <section
        aria-label="Rekap Absensi Karyawan"
        className="rounded-[10px] border border-border bg-card overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Rekap Absensi Karyawan</h2>
            <p className="text-xs text-muted-foreground">
              Klik batang departemen pada grafik Keterlambatan per departemen untuk memfilter daftar ini.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {crossFilterDept ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--info-border)] bg-[var(--info-bg)] px-2.5 py-1 text-xs font-medium text-[var(--info-text)]">
                <span>Filter departemen: {crossFilterDept}</span>
                <button
                  type="button"
                  onClick={onClearCrossFilter}
                  aria-label="Hapus filter departemen"
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ) : null}
            <span className="text-xs text-muted-foreground tabular-nums">
              {filteredRecap.length} karyawan
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                <th className="p-3 font-medium">Kode</th>
                <th className="p-3 font-medium">Nama Karyawan</th>
                <th className="p-3 font-medium">Departemen</th>
                <th className="p-3 text-right font-medium">Hadir</th>
                <th className="p-3 text-right font-medium">Telat</th>
                <th className="p-3 text-right font-medium">Menit Telat</th>
                <th className="p-3 text-right font-medium">Izin</th>
                <th className="p-3 text-right font-medium">Alpa</th>
                <th className="p-3 text-right font-medium">Belum Lengkap</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {recapLoading ? (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-muted-foreground">
                    Memuat rekap absensi karyawan…
                  </td>
                </tr>
              ) : filteredRecap.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-muted-foreground">
                    {crossFilterDept
                      ? `Belum ada data rekap absensi untuk departemen ${crossFilterDept}.`
                      : 'Belum ada data rekap absensi karyawan pada rentang tanggal ini.'}
                  </td>
                </tr>
              ) : (
                filteredRecap.map((row) => (
                  <tr key={`${row.employee_code}-${row.full_name}`}>
                    <td className="p-3 font-mono text-muted-foreground">{row.employee_code}</td>
                    <td className="p-3 font-medium text-foreground">{row.full_name}</td>
                    <td className="p-3 text-muted-foreground">{row.department_name}</td>
                    <td className="p-3 text-right tabular-nums">{row.present_days}</td>
                    <td className="p-3 text-right tabular-nums font-medium">{row.late_days}</td>
                    <td className="p-3 text-right tabular-nums">{row.total_late_minutes}</td>
                    <td className="p-3 text-right tabular-nums">{row.leave_days}</td>
                    <td className="p-3 text-right tabular-nums font-medium">{row.absent_days}</td>
                    <td className="p-3 text-right tabular-nums">{row.incomplete_days}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
