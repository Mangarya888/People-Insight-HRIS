import { ExternalLink, ShieldCheck } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import {
  formatCalcModeLabel,
  formatCategoryLabel,
} from '@/features/payroll/components/payrollHelpers';
import { formatCurrency, formatDateID } from '@/lib/format';
import type {
  EmployeePayslip,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

interface PayslipMobilePreviewProps {
  slip: EmployeePayslip;
  currency: string;
  breakdown?: PayrollStatutoryBreakdown | null;
  lineItems?: PayrollRecordLineItem[];
  blobUrl?: string | null;
}

export function PayslipMobilePreview({
  slip,
  currency,
  breakdown = null,
  lineItems = [],
  blobUrl = null,
}: PayslipMobilePreviewProps) {
  const iso = (currency || 'IDR').toUpperCase();
  const periodCode = slip.period_start.slice(0, 7);
  const customEarnings = lineItems.filter((item) => item.category === 'earning');
  const customDeductions = lineItems.filter((item) => item.category === 'deduction');

  const customEarnSum = customEarnings.reduce((sum, item) => sum + item.total_amount, 0);
  const otherBonus = Math.max(0, slip.bonus - customEarnSum);

  const customDedSum = customDeductions.reduce((sum, item) => sum + item.total_amount, 0);
  const statutorySum = breakdown ? breakdown.total_employee_statutory : 0;
  const manualDeduction = Math.max(0, slip.deduction - statutorySum - customDedSum);

  return (
    <div
      data-testid="mobile-payslip-preview"
      className="block md:hidden h-full w-full overflow-y-auto bg-background p-4 space-y-4"
    >
      {/* Header Snapshot */}
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="h-1.5 w-full bg-sidebar" aria-hidden="true" />
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-primary tabular-nums">
                Periode {periodCode} · {iso}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatDateID(slip.period_start)} – {formatDateID(slip.period_end)}
              </p>
            </div>
            <StatusChip
              label={slip.payment_status === 'paid' ? 'Dibayar' : 'Belum dibayar'}
              tone={slip.payment_status === 'paid' ? 'success' : 'neutral'}
            />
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
                {(Number(breakdown.prorata_factor) * 100).toFixed(1).replace('.', ',')}%) ·{' '}
                {breakdown.country_code}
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

      {/* Earnings (Pendapatan) */}
      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-primary">
          Pendapatan
        </h4>
        <dl className="divide-y divide-border text-sm">
          <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
            <dt className="min-w-0 text-muted-foreground break-words">Gaji Pokok</dt>
            <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
              {formatCurrency(slip.base_salary, iso)}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-3 py-2">
            <dt className="min-w-0 text-muted-foreground break-words">Tunjangan Tetap</dt>
            <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
              {formatCurrency(slip.fixed_allowance, iso)}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-3 py-2">
            <dt className="min-w-0 text-muted-foreground break-words">
              Uang Makan
              <span className="block text-[11px] tabular-nums">
                {slip.present_days} hari × {formatCurrency(slip.meal_rate, iso)}
              </span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap font-medium text-foreground tabular-nums">
              {formatCurrency(slip.meal_total, iso)}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-3 py-2">
            <dt className="min-w-0 text-muted-foreground break-words">Lembur</dt>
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
                    <span className="block text-[11px]">
                      {formatCategoryLabel(item.category)} · {formatCalcModeLabel(item.calc_mode)}
                      {!item.is_taxable ? ' · Non-Pajak' : ''}
                      {item.is_bpjs_basis ? ' · Basis BPJS' : ''}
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
                    Bonus / Tunjangan Tambahan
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
                Bonus / Tunjangan Tambahan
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
      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-primary">
          Potongan
        </h4>
        <dl className="divide-y divide-border text-sm">
          {breakdown ? (
            breakdown.country_code === 'SG' ? (
              <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
                <dt className="min-w-0 text-muted-foreground break-words">
                  SG Statutory Sim (CPF Karyawan)
                </dt>
                <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                  -{formatCurrency(breakdown.sg_cpf_employee, iso)}
                </dd>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
                  <dt className="min-w-0 text-muted-foreground break-words">
                    PPh 21 TER ({breakdown.ter_category ?? 'A'} ·{' '}
                    {Number(breakdown.tax_rate_pct).toFixed(2).replace('.', ',')}%)
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                    -{formatCurrency(breakdown.pph21_amount, iso)}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3 py-2">
                  <dt className="min-w-0 text-muted-foreground break-words">
                    BPJS Kesehatan (1%)
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                    -{formatCurrency(breakdown.bpjs_kes_employee, iso)}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3 py-2">
                  <dt className="min-w-0 text-muted-foreground break-words">
                    BPJS TK JHT (2%)
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                    -{formatCurrency(breakdown.bpjs_tk_jht_employee, iso)}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3 py-2">
                  <dt className="min-w-0 text-muted-foreground break-words">
                    BPJS TK JP (1%)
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
                <span className="block text-[11px]">
                  {formatCategoryLabel(item.category)} · {formatCalcModeLabel(item.calc_mode)}
                </span>
              </dt>
              <dd className="shrink-0 whitespace-nowrap font-medium text-[var(--danger-text)] tabular-nums">
                -{formatCurrency(item.total_amount, iso)}
              </dd>
            </div>
          ))}

          {manualDeduction > 0 ? (
            <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
              <dt className="min-w-0 text-muted-foreground break-words">Potongan Lainnya</dt>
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

      {/* Secondary Mobile Action: Open Blob PDF in New Tab */}
      {blobUrl ? (
        <a
          href={blobUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-border-strong bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ExternalLink className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <span>Buka PDF di Tab Baru</span>
        </a>
      ) : null}

      <p className="flex items-start gap-1.5 pb-2 text-[11px] leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>
          Simulasi — bukan dokumen pajak atau bukti transfer bank resmi. Gunakan tombol{' '}
          <strong className="font-medium text-foreground">Unduh PDF</strong> untuk menyimpan berkas
          A4 lengkap.
        </span>
      </p>
    </div>
  );
}
