import { FileCheck2, ShieldCheck } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import {
  formatCalcModeLabel,
  formatCategoryLabel,
} from '@/features/payroll/components/payrollHelpers';
import { formatCurrency, formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type {
  EmployeePayslip,
  PayrollPeriodGovernanceMeta,
  PayrollPeriodStatus,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

interface PayslipMobilePreviewProps {
  slip: EmployeePayslip;
  currency: string;
  entityName?: string;
  breakdown?: PayrollStatutoryBreakdown | null;
  lineItems?: PayrollRecordLineItem[];
  periodStatus?: PayrollPeriodStatus;
  governanceMeta?: PayrollPeriodGovernanceMeta | null;
  activeTimezone?: string;
  blobUrl?: string | null;
}

function formatAuditStamp(iso: string | null | undefined, tz: string): string | null {
  if (!iso) return null;
  const d = formatDateID(iso);
  const t = formatTimeInTimezone(iso, tz);
  return t && t !== '—' ? `${d} ${t}` : d;
}

export function PayslipMobilePreview({
  slip,
  currency,
  entityName,
  breakdown = null,
  lineItems = [],
  periodStatus,
  governanceMeta = null,
  activeTimezone = 'Asia/Makassar',
  blobUrl: _blobUrl = null,
}: PayslipMobilePreviewProps) {
  void _blobUrl;
  const iso = (currency || 'IDR').toUpperCase();
  const isSg = breakdown ? breakdown.country_code === 'SG' : iso === 'SGD';
  const periodCode = slip.period_start.slice(0, 7);
  const resolvedStatus: PayrollPeriodStatus =
    periodStatus ?? governanceMeta?.status ?? (slip.finalized_at ? 'finalized' : 'draft');
  const isFinalized = resolvedStatus === 'finalized';

  const customEarnings = lineItems.filter((item) => item.category === 'earning');
  const customDeductions = lineItems.filter((item) => item.category === 'deduction');

  const customEarnSum = customEarnings.reduce((sum, item) => sum + item.total_amount, 0);
  const otherBonus = Math.max(0, slip.bonus - customEarnSum);

  const customDedSum = customDeductions.reduce((sum, item) => sum + item.total_amount, 0);
  const statutorySum = breakdown ? breakdown.total_employee_statutory : 0;
  const manualDeduction = Math.max(0, slip.deduction - statutorySum - customDedSum);

  const isProrated = Boolean(breakdown && Number(breakdown.prorata_factor) < 0.9999);
  const prorataPctLabel = breakdown
    ? (Number(breakdown.prorata_factor) * 100).toFixed(1).replace('.', ',')
    : null;

  const baseSalarySubtext = breakdown
    ? isProrated
      ? `Prorata ${breakdown.active_contract_days}/${breakdown.total_period_days} hari kerja (${prorataPctLabel}%)`
      : `Periode penuh (${breakdown.active_contract_days}/${breakdown.total_period_days} hari)`
    : 'Komponen gaji pokok aktif';

  const fixedAllowanceSubtext =
    slip.fixed_allowance > 0
      ? isProrated && breakdown
        ? `Mengikuti prorata ${breakdown.active_contract_days}/${breakdown.total_period_days} hari`
        : 'Tunjangan tetap bulanan'
      : null;

  const overtimeAuto = slip.overtime_auto ?? 0;
  const overtimeManual = slip.overtime_manual_adjustment ?? 0;
  const overtimeSubtext =
    overtimeAuto > 0 && overtimeManual > 0
      ? `Lembur disetujui ${formatCurrency(overtimeAuto, iso)} + penyesuaian ${formatCurrency(overtimeManual, iso)}`
      : overtimeAuto > 0
        ? 'Sumber: lembur disetujui & terverifikasi absensi'
        : slip.overtime > 0
          ? `Lembur disetujui periode ${periodCode}`
          : 'Tidak ada lembur tercatat';

  const statutoryRuleBadge = isSg ? 'CPF Statutory' : 'PMK 168/2023 + BPJS';

  const makerName = governanceMeta?.calculated_by_name ?? null;
  const checkerName = governanceMeta?.approved_by_name ?? null;
  const approvedAtLabel = formatAuditStamp(
    governanceMeta?.approved_at ?? slip.finalized_at,
    activeTimezone,
  );
  const calculatedAtLabel = formatAuditStamp(governanceMeta?.calculated_at, activeTimezone);

  return (
    <div
      data-testid="mobile-payslip-preview"
      className="h-full w-full overflow-y-auto overflow-x-hidden bg-background p-4 md:p-6"
    >
      <div className="mx-auto max-w-2xl space-y-4">
        {/* Header Snapshot */}
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="h-1.5 w-full bg-sidebar" aria-hidden="true" />
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                {entityName ? (
                  <p className="text-xs font-semibold text-foreground break-words">
                    {entityName}
                  </p>
                ) : null}
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary tabular-nums">
                  Periode {periodCode} · {iso}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDateID(slip.period_start)} – {formatDateID(slip.period_end)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusChip
                  label={isFinalized ? 'Final' : 'Simulasi'}
                  tone={isFinalized ? 'info' : 'warning'}
                />
                <StatusChip
                  label={slip.payment_status === 'paid' ? 'Dibayar' : 'Belum dibayar'}
                  tone={slip.payment_status === 'paid' ? 'success' : 'neutral'}
                />
              </div>
            </div>

            <div className="border-t border-border pt-3 space-y-0.5">
              <h3 className="text-base font-semibold text-foreground break-words">
                {slip.name_snapshot}
              </h3>
              <p className="text-xs text-muted-foreground break-words">
                {slip.employee_code_snapshot} · {slip.department_name_snapshot}
              </p>
              {breakdown ? (
                <p className="pt-1 text-xs font-medium text-primary tabular-nums">
                  Prorata {breakdown.active_contract_days}/{breakdown.total_period_days} hari (
                  {prorataPctLabel}%) · {breakdown.country_code}
                </p>
              ) : null}
            </div>
          </div>
        </section>

        {/* Take Home Pay / Gaji Bersih Summary Box */}
        <section className="rounded-xl border border-sidebar-border bg-sidebar p-4 text-primary-foreground space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-celadon">
            Gaji Bersih Diterima ({iso})
          </p>
          <p className="text-2xl font-bold tracking-tight tabular-nums break-words">
            {formatCurrency(slip.net, iso)}
          </p>
          <p className="text-[11px] text-sidebar-muted">
            Total kotor {formatCurrency(slip.gross, iso)} − Potongan{' '}
            {formatCurrency(slip.deduction, iso)}
          </p>
        </section>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
          {/* Earnings (Pendapatan) */}
          <section className="rounded-xl border border-border bg-card p-4 space-y-3 min-w-0">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-primary">
              Pendapatan
            </h4>
            <dl className="divide-y divide-border text-sm">
              <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
                <dt className="min-w-0 text-muted-foreground break-words">
                  <span className="text-foreground">Gaji Pokok</span>
                  <span className="block text-[11px] text-muted-foreground tabular-nums">
                    {baseSalarySubtext}
                  </span>
                </dt>
                <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
                  {formatCurrency(slip.base_salary, iso)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-2">
                <dt className="min-w-0 text-muted-foreground break-words">
                  <span className="text-foreground">Tunjangan Tetap</span>
                  {fixedAllowanceSubtext ? (
                    <span className="block text-[11px] text-muted-foreground tabular-nums">
                      {fixedAllowanceSubtext}
                    </span>
                  ) : null}
                </dt>
                <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
                  {formatCurrency(slip.fixed_allowance, iso)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-2">
                <dt className="min-w-0 text-muted-foreground break-words">
                  <span className="text-foreground">Uang Makan</span>
                  <span className="block text-[11px] text-muted-foreground tabular-nums">
                    {slip.present_days} hari hadir × {formatCurrency(slip.meal_rate, iso)}
                  </span>
                </dt>
                <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
                  {formatCurrency(slip.meal_total, iso)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-2">
                <dt className="min-w-0 text-muted-foreground break-words">
                  <span className="text-foreground">Lembur</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {overtimeSubtext}
                  </span>
                </dt>
                <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
                  {formatCurrency(slip.overtime, iso)}
                </dd>
              </div>

              {customEarnings.length > 0 ? (
                <>
                  {customEarnings.map((item) => (
                    <div key={item.id} className="flex items-start justify-between gap-3 py-2">
                      <dt className="min-w-0 text-muted-foreground break-words">
                        <span className="text-foreground">{item.name}</span>
                        <span className="block text-[11px] text-muted-foreground tabular-nums">
                          {formatCategoryLabel(item.category)} · {formatCalcModeLabel(item.calc_mode)}
                          {item.calc_mode === 'per_attendance' || Number(item.quantity) > 1
                            ? ` (${Number(item.quantity)}× ${formatCurrency(item.unit_amount, iso)})`
                            : ''}
                          {!item.is_taxable ? ' · Non-Pajak' : isSg ? '' : ' · Objek PPh 21'}
                          {item.is_bpjs_basis && !isSg ? ' · Basis BPJS' : ''}
                        </span>
                      </dt>
                      <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
                        {formatCurrency(item.total_amount, iso)}
                      </dd>
                    </div>
                  ))}
                  {otherBonus > 0 ? (
                    <div className="flex items-start justify-between gap-3 py-2">
                      <dt className="min-w-0 text-muted-foreground break-words">
                        <span className="text-foreground">Bonus / Tunjangan Tambahan</span>
                        <span className="block text-[11px] text-muted-foreground">
                          Penyesuaian tambahan periode {periodCode}
                        </span>
                      </dt>
                      <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
                        {formatCurrency(otherBonus, iso)}
                      </dd>
                    </div>
                  ) : null}
                </>
              ) : slip.bonus > 0 ? (
                <div className="flex items-start justify-between gap-3 py-2">
                  <dt className="min-w-0 text-muted-foreground break-words">
                    <span className="text-foreground">Bonus / Tunjangan Tambahan</span>
                    <span className="block text-[11px] text-muted-foreground">
                      Tambahan periode {periodCode}
                    </span>
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
                    {formatCurrency(slip.bonus, iso)}
                  </dd>
                </div>
              ) : null}

              <div className="flex items-start justify-between gap-3 pt-3 font-semibold text-foreground">
                <dt>Total Pendapatan</dt>
                <dd className="shrink-0 whitespace-nowrap tabular-nums">
                  {formatCurrency(slip.gross, iso)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Deductions (Potongan) */}
          <section className="rounded-xl border border-border bg-card p-4 space-y-3 min-w-0">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-primary">
              Potongan
            </h4>
            <dl className="divide-y divide-border text-sm">
              {breakdown ? (
                breakdown.country_code === 'SG' ? (
                  <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
                    <dt className="min-w-0 text-muted-foreground break-words">
                      <span className="text-foreground">CPF Statutory (Karyawan)</span>
                      <span className="block text-[11px] text-muted-foreground tabular-nums">
                        Aturan: CPF Statutory · Kontribusi perusahaan{' '}
                        {formatCurrency(breakdown.sg_cpf_employer, iso)}
                      </span>
                    </dt>
                    <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                      -{formatCurrency(breakdown.sg_cpf_employee, iso)}
                    </dd>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
                      <dt className="min-w-0 text-muted-foreground break-words">
                        <span className="text-foreground">PPh 21 TER (PMK 168/2023)</span>
                        <span className="block text-[11px] text-muted-foreground tabular-nums">
                          Kategori TER {breakdown.ter_category ?? 'A'} · Tarif efektif{' '}
                          {Number(breakdown.tax_rate_pct).toFixed(2).replace('.', ',')}%
                        </span>
                      </dt>
                      <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                        -{formatCurrency(breakdown.pph21_amount, iso)}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3 py-2">
                      <dt className="min-w-0 text-muted-foreground break-words">
                        <span className="text-foreground">BPJS Kesehatan (1%)</span>
                        <span className="block text-[11px] text-muted-foreground tabular-nums">
                          Aturan: BPJS · Kontribusi perusahaan{' '}
                          {formatCurrency(breakdown.bpjs_kes_employer, iso)}
                        </span>
                      </dt>
                      <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                        -{formatCurrency(breakdown.bpjs_kes_employee, iso)}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3 py-2">
                      <dt className="min-w-0 text-muted-foreground break-words">
                        <span className="text-foreground">BPJS TK JHT (2%)</span>
                        <span className="block text-[11px] text-muted-foreground">
                          Aturan: BPJS Ketenagakerjaan JHT
                        </span>
                      </dt>
                      <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                        -{formatCurrency(breakdown.bpjs_tk_jht_employee, iso)}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3 py-2">
                      <dt className="min-w-0 text-muted-foreground break-words">
                        <span className="text-foreground">BPJS TK JP (1%)</span>
                        <span className="block text-[11px] text-muted-foreground">
                          Aturan: BPJS Ketenagakerjaan JP
                        </span>
                      </dt>
                      <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                        -{formatCurrency(breakdown.bpjs_tk_jp_employee, iso)}
                      </dd>
                    </div>
                  </>
                )
              ) : null}

              {customDeductions.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-3 py-2 first:pt-0">
                  <dt className="min-w-0 text-muted-foreground break-words">
                    <span className="text-foreground">{item.name}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      Komponen kustom ({item.code}) · {formatCategoryLabel(item.category)} ·{' '}
                      {formatCalcModeLabel(item.calc_mode)}
                    </span>
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                    -{formatCurrency(item.total_amount, iso)}
                  </dd>
                </div>
              ))}

              {manualDeduction > 0 ? (
                <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
                  <dt className="min-w-0 text-muted-foreground break-words">
                    <span className="text-foreground">Potongan Lainnya</span>
                    <span className="block text-[11px] text-muted-foreground">
                      Penyesuaian potongan periode {periodCode}
                    </span>
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                    -{formatCurrency(manualDeduction, iso)}
                  </dd>
                </div>
              ) : null}

              {!breakdown && customDeductions.length === 0 && manualDeduction === 0 ? (
                <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
                  <dt className="min-w-0 text-muted-foreground break-words">
                    Tidak ada rincian potongan terpisah
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                    -{formatCurrency(slip.deduction, iso)}
                  </dd>
                </div>
              ) : null}

              <div className="flex items-start justify-between gap-3 pt-3 font-semibold text-[var(--danger-text)]">
                <dt>Total Potongan</dt>
                <dd className="shrink-0 whitespace-nowrap tabular-nums">
                  -{formatCurrency(slip.deduction, iso)}
                </dd>
              </div>
            </dl>
          </section>
        </div>

        {/* Audit Trace Footer */}
        <section
          data-testid="payslip-audit-footer"
          className="rounded-xl border border-border bg-secondary/35 p-3.5 text-xs space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <FileCheck2 className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
              Jejak Audit &amp; Aturan Perhitungan
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">{statutoryRuleBadge}</span>
          </div>
          <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="min-w-0 space-y-0.5">
              <dt className="text-[11px] text-muted-foreground">Kode Periode</dt>
              <dd className="font-mono font-medium text-foreground tabular-nums break-words">
                {periodCode} · {iso}
              </dd>
            </div>
            <div className="min-w-0 space-y-0.5">
              <dt className="text-[11px] text-muted-foreground">Status Dokumen</dt>
              <dd className="font-medium text-foreground break-words">
                {isFinalized ? 'Final (Terkunci)' : 'Simulasi Draft'}
                {isFinalized && approvedAtLabel ? (
                  <span className="block text-[11px] font-normal text-muted-foreground tabular-nums">
                    {approvedAtLabel}
                  </span>
                ) : null}
              </dd>
            </div>
            <div className="min-w-0 space-y-0.5">
              <dt className="text-[11px] text-muted-foreground">Verifikasi Maker / Checker</dt>
              <dd className="font-medium text-foreground break-words">
                {makerName || checkerName ? (
                  <span className="space-y-0.5 block">
                    {makerName ? (
                      <span className="block">
                        Maker: {makerName}
                        {calculatedAtLabel ? ` (${calculatedAtLabel})` : ''}
                      </span>
                    ) : null}
                    {checkerName ? (
                      <span className="block">Checker: {checkerName}</span>
                    ) : null}
                  </span>
                ) : isFinalized ? (
                  'Finalisasi Terverifikasi'
                ) : (
                  'Menunggu Verifikasi Checker'
                )}
              </dd>
            </div>
          </dl>
        </section>

        <p className="flex items-start gap-1.5 pb-2 text-[11px] leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Simulasi — bukan dokumen pajak atau bukti transfer bank resmi. Gunakan tombol{' '}
            <strong className="font-medium text-foreground">Unduh PDF</strong> untuk menyimpan
            berkas A4 lengkap.
          </span>
        </p>
      </div>
    </div>
  );
}
