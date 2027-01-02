import * as React from 'react';
import { Calculator, Download, Eye, Layers, Lock, ShieldCheck } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  formatCalcModeLabel,
  formatCategoryLabel,
  parseNonNegativeInt,
  toPayslipView,
} from '@/features/payroll/components/payrollHelpers';
import type { NetSalaryVariance } from '@/features/payroll/components/payrollReadinessHelpers';
import * as payrollService from '@/features/payroll/payrollService';
import { downloadPayslipPdf } from '@/features/payroll/payslipPdf';
import { formatCurrency, formatDateID } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type {
  PayrollPeriod,
  PayrollRecord,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

interface PayrollRecordInspectorProps {
  activeCompanyId?: string | null;
  selectedPeriod: PayrollPeriod;
  selectedRecord: PayrollRecord;
  selectedBreakdown: PayrollStatutoryBreakdown | null;
  selectedVariance?: NetSalaryVariance | null;
  activeCurrency: string;
  canManagePayroll: boolean;
  canApprovePayroll: boolean;
  onDraftUpdated: (updated: PayrollRecord) => Promise<void>;
  onMarkPaid: (rec: PayrollRecord) => Promise<void>;
  onOpenPreview: (lineItems?: PayrollRecordLineItem[]) => void;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function PayrollRecordInspector({
  activeCompanyId = null,
  selectedPeriod,
  selectedRecord,
  selectedBreakdown,
  selectedVariance = null,
  activeCurrency,
  canManagePayroll,
  canApprovePayroll,
  onDraftUpdated,
  onMarkPaid,
  onOpenPreview,
  onError,
  onToast,
}: PayrollRecordInspectorProps) {
  const [adjOvertime, setAdjOvertime] = React.useState(String(selectedRecord.overtime));
  const [adjBonus, setAdjBonus] = React.useState(String(selectedRecord.bonus));
  const [adjDeduction, setAdjDeduction] = React.useState(String(selectedRecord.deduction));
  const [savingDraft, setSavingDraft] = React.useState(false);
  const [lineItems, setLineItems] = React.useState<PayrollRecordLineItem[]>([]);

  React.useEffect(() => {
    setAdjOvertime(String(selectedRecord.overtime));
    setAdjBonus(String(selectedRecord.bonus));
    setAdjDeduction(String(selectedRecord.deduction));
  }, [selectedRecord]);

  React.useEffect(() => {
    let active = true;
    setLineItems([]);
    if (
      activeCompanyId &&
      selectedPeriod.company_id &&
      selectedPeriod.company_id !== activeCompanyId
    ) {
      return () => {
        active = false;
      };
    }
    async function loadLineItems() {
      try {
        const fn = payrollService.getPayrollRecordLineItems;
        if (typeof fn !== 'function') {
          if (active) setLineItems([]);
          return;
        }
        const items = await fn(selectedRecord.id);
        if (active) setLineItems(items);
      } catch {
        if (active) setLineItems([]);
      }
    }
    void loadLineItems();
    return () => {
      active = false;
    };
  }, [activeCompanyId, selectedPeriod.company_id, selectedRecord.id]);

  const handleSaveDraftAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    onToast(null);

    const otParsed = parseNonNegativeInt(adjOvertime, 'Lembur');
    const bonusParsed = parseNonNegativeInt(adjBonus, 'Bonus');
    const dedParsed = parseNonNegativeInt(adjDeduction, 'Potongan');
    const firstErr = otParsed.error ?? bonusParsed.error ?? dedParsed.error;
    if (firstErr) {
      onError(firstErr);
      return;
    }

    const minOtAuto = selectedRecord.overtime_auto ?? 0;
    if (otParsed.value < minOtAuto) {
      onError(
        `Total lembur tidak boleh lebih kecil dari lembur otomatis terverifikasi (${formatCurrency(minOtAuto, activeCurrency)}).`,
      );
      return;
    }

    const previewGross =
      selectedRecord.base_salary +
      selectedRecord.fixed_allowance +
      selectedRecord.meal_total +
      otParsed.value +
      bonusParsed.value;
    if (dedParsed.value > previewGross) {
      onError('Potongan tidak boleh melebihi total gross (gaji bersih tidak boleh negatif).');
      return;
    }

    setSavingDraft(true);
    try {
      const updated = await payrollService.updatePayrollDraft({
        recordId: selectedRecord.id,
        overtime: otParsed.value,
        bonus: bonusParsed.value,
        deduction: dedParsed.value,
      });
      onToast(`Draft ${updated.name_snapshot} berhasil diperbarui.`);
      await onDraftUpdated(updated);
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal menyimpan penyesuaian draft.'));
    } finally {
      setSavingDraft(false);
    }
  };

  return (
    <aside className="lg:col-span-5 rounded-[10px] border border-border bg-card p-5 space-y-4 h-fit">
      <div className="flex items-start justify-between border-b border-border pb-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {selectedRecord.name_snapshot}
          </h2>
          <p className="text-xs text-muted-foreground">
            {selectedRecord.employee_code_snapshot} · {formatDateID(selectedPeriod.period_start)} –{' '}
            {formatDateID(selectedPeriod.period_end)}
          </p>
        </div>
        <StatusChip
          label={selectedPeriod.status === 'finalized' ? 'Final' : 'Draft'}
          tone={selectedPeriod.status === 'finalized' ? 'info' : 'neutral'}
        />
      </div>

      <dl className="space-y-2 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Gaji pokok</dt>
          <dd className="tabular-nums">
            {formatCurrency(selectedRecord.base_salary, activeCurrency)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Tunjangan tetap</dt>
          <dd className="tabular-nums">
            {formatCurrency(selectedRecord.fixed_allowance, activeCurrency)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">
            Uang makan ({selectedRecord.present_days} ×{' '}
            {formatCurrency(selectedRecord.meal_rate, activeCurrency)})
          </dt>
          <dd className="tabular-nums">
            {formatCurrency(selectedRecord.meal_total, activeCurrency)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Lembur total</dt>
          <dd className="tabular-nums">
            {formatCurrency(selectedRecord.overtime, activeCurrency)}
          </dd>
        </div>
        {(selectedRecord.overtime_auto ?? 0) > 0 ? (
          <div className="flex justify-between pl-3 text-xs text-muted-foreground">
            <dt>• Lembur terverifikasi</dt>
            <dd className="tabular-nums">
              {formatCurrency(selectedRecord.overtime_auto ?? 0, activeCurrency)}
            </dd>
          </div>
        ) : null}
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Bonus</dt>
          <dd className="tabular-nums">{formatCurrency(selectedRecord.bonus, activeCurrency)}</dd>
        </div>
        <div className="flex justify-between border-t border-border pt-2 font-medium">
          <dt>Total gross</dt>
          <dd className="tabular-nums">{formatCurrency(selectedRecord.gross, activeCurrency)}</dd>
        </div>
        <div className="flex justify-between text-[var(--danger-text)]">
          <dt>Potongan</dt>
          <dd className="tabular-nums">
            -{formatCurrency(selectedRecord.deduction, activeCurrency)}
          </dd>
        </div>
        <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
          <dt>Gaji bersih (Net)</dt>
          <dd className="tabular-nums">{formatCurrency(selectedRecord.net, activeCurrency)}</dd>
        </div>
        {selectedVariance ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/30 px-2.5 py-1.5 text-xs">
            <span className="text-muted-foreground">
              Δ vs Periode Lalu ({selectedVariance.previousPeriodMonth})
            </span>
            <div className="flex items-center gap-1.5 tabular-nums">
              <span className="text-[11px] text-muted-foreground">
                {selectedVariance.deltaAmount >= 0 ? '+' : '-'}
                {formatCurrency(Math.abs(selectedVariance.deltaAmount), activeCurrency)}
              </span>
              <StatusChip
                variant={selectedVariance.isAnomaly ? 'badge' : 'subtle'}
                tone={selectedVariance.isAnomaly ? 'warning' : 'neutral'}
                label={
                  selectedVariance.isAnomaly
                    ? `Δ ${selectedVariance.signedPctLabel} · Anomali >20%`
                    : `Δ ${selectedVariance.signedPctLabel}`
                }
              />
            </div>
          </div>
        ) : null}
      </dl>

      {lineItems.length > 0 ? (
        <div className="rounded-lg border border-border bg-secondary/35 p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Rincian Komponen Kustom ({lineItems.length})
            </span>
          </div>
          <ul className="space-y-2">
            {lineItems.map((item) => {
              const isDeduction = item.category === 'deduction';
              return (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-2"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium text-foreground truncate">{item.name}</p>
                    <div className="flex flex-wrap items-center gap-1">
                      <StatusChip
                        label={formatCategoryLabel(item.category)}
                        tone={isDeduction ? 'danger' : 'success'}
                      />
                      <StatusChip
                        label={
                          item.calc_mode === 'per_attendance'
                            ? `${formatCalcModeLabel(item.calc_mode)} (${Number(item.quantity)}×)`
                            : formatCalcModeLabel(item.calc_mode)
                        }
                        tone="neutral"
                      />
                      {item.category === 'earning' ? (
                        <StatusChip
                          label={item.is_taxable ? 'Objek PPh 21' : 'Non-Pajak'}
                          tone={item.is_taxable ? 'info' : 'neutral'}
                        />
                      ) : null}
                      {item.category === 'earning' && item.is_bpjs_basis ? (
                        <StatusChip label="Basis BPJS" tone="info" />
                      ) : null}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-semibold tabular-nums whitespace-nowrap ${
                      isDeduction ? 'text-[var(--danger-text)]' : 'text-foreground'
                    }`}
                  >
                    {isDeduction ? '-' : '+'}
                    {formatCurrency(item.total_amount, activeCurrency)}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Potongan kustom dicatat terpisah dari potongan wajib (
              {activeCurrency === 'IDR' ? 'PPh 21 TER / BPJS' : 'statutory'}) sehingga tidak saling
              menimpa saat perhitungan ulang.
            </span>
          </p>
        </div>
      ) : null}

      {selectedBreakdown ? (
        <div className="rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/50 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--info-text)] flex items-center gap-1.5">
              <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
              {selectedBreakdown.country_code === 'SG'
                ? 'SG Statutory Sim (CPF)'
                : 'PPh 21 TER & BPJS (Simulasi)'}
            </span>
            <span className="text-muted-foreground tabular-nums">
              Prorata {selectedBreakdown.active_contract_days}/{selectedBreakdown.total_period_days}{' '}
              hr ({(Number(selectedBreakdown.prorata_factor) * 100).toFixed(1)}%)
            </span>
          </div>
          {selectedBreakdown.attendance_locked_period_id ? (
            <p className="flex items-center gap-1 text-[11px] text-[var(--info-text)]">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Terkoneksi Attendance Locked Period · Antrean pasca-kunci:{' '}
              {selectedBreakdown.post_lock_adjustments_applied}
            </p>
          ) : null}
          <dl className="space-y-1">
            {selectedBreakdown.country_code === 'SG' ? (
              <>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">CPF Karyawan (Sim)</dt>
                  <dd className="tabular-nums text-[var(--danger-text)]">
                    -{formatCurrency(selectedBreakdown.sg_cpf_employee, activeCurrency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">CPF Perusahaan (Info)</dt>
                  <dd className="tabular-nums">
                    {formatCurrency(selectedBreakdown.sg_cpf_employer, activeCurrency)}
                  </dd>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">
                    PPh 21 TER {selectedBreakdown.ter_category ?? 'A'} (
                    {Number(selectedBreakdown.tax_rate_pct).toFixed(2)}%)
                  </dt>
                  <dd className="tabular-nums text-[var(--danger-text)]">
                    -{formatCurrency(selectedBreakdown.pph21_amount, activeCurrency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">BPJS Kesehatan (1%)</dt>
                  <dd className="tabular-nums text-[var(--danger-text)]">
                    -{formatCurrency(selectedBreakdown.bpjs_kes_employee, activeCurrency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">BPJS TK JHT + JP</dt>
                  <dd className="tabular-nums text-[var(--danger-text)]">
                    -
                    {formatCurrency(
                      selectedBreakdown.bpjs_tk_jht_employee +
                        selectedBreakdown.bpjs_tk_jp_employee,
                      activeCurrency,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-border/70 pt-1">
                  <dt className="text-muted-foreground">Kontribusi Perusahaan</dt>
                  <dd className="tabular-nums font-medium">
                    {formatCurrency(selectedBreakdown.total_employer_statutory, activeCurrency)}
                  </dd>
                </div>
              </>
            )}
          </dl>
        </div>
      ) : null}

      {selectedPeriod.status === 'draft' ? (
        canManagePayroll ? (
          <form
            onSubmit={handleSaveDraftAdjustment}
            className="space-y-3 border-t border-border pt-4"
          >
            <p className="text-xs font-semibold text-foreground">
              Penyesuaian draft ({activeCurrency})
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="adj-ot" className="text-[11px] text-muted-foreground">
                  Lembur
                </label>
                <Input
                  id="adj-ot"
                  type="number"
                  min={0}
                  value={adjOvertime}
                  onChange={(e) => setAdjOvertime(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="adj-bonus" className="text-[11px] text-muted-foreground">
                  Bonus
                </label>
                <Input
                  id="adj-bonus"
                  type="number"
                  min={0}
                  value={adjBonus}
                  onChange={(e) => setAdjBonus(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="adj-ded" className="text-[11px] text-muted-foreground">
                  Potongan
                </label>
                <Input
                  id="adj-ded"
                  type="number"
                  min={0}
                  value={adjDeduction}
                  onChange={(e) => setAdjDeduction(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" size="sm" className="w-full" disabled={savingDraft}>
              {savingDraft ? 'Menghitung…' : 'Simpan penyesuaian'}
            </Button>
          </form>
        ) : null
      ) : (
        <div className="space-y-2.5 border-t border-border pt-4">
          <p
            id="payroll-finalized-lock-hint"
            data-testid="payroll-finalized-lock-hint"
            className="flex items-start gap-1.5 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-[11px] text-muted-foreground"
          >
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Periode berstatus <strong className="font-medium text-foreground">Terkunci (Final)</strong>. Angka slip tidak dapat diedit langsung; gunakan tab Revisi Terkontrol bila perlu koreksi.
            </span>
          </p>
          {selectedRecord.payment_status === 'unpaid' && canApprovePayroll ? (
            <Button
              size="sm"
              className="w-full"
              onClick={() => void onMarkPaid(selectedRecord)}
            >
              Tandai dibayar (simulasi)
            </Button>
          ) : selectedRecord.payment_status === 'paid' && canApprovePayroll ? (
            <div className="space-y-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                disabled
                title="Pembayaran slip gaji ini sudah tercatat Dibayar pada periode Terkunci (Final)."
                aria-describedby="payroll-paid-locked-hint"
              >
                <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                Terkunci (Sudah Dibayar)
              </Button>
              <p
                id="payroll-paid-locked-hint"
                className="text-[11px] text-muted-foreground text-center"
              >
                Status pembayaran sudah final dan tidak dapat diubah kembali.
              </p>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenPreview(lineItems)}>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Pratinjau Slip
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const slip = toPayslipView(selectedRecord, selectedPeriod);
                if (lineItems.length > 0) {
                  downloadPayslipPdf(slip, activeCurrency, selectedBreakdown, lineItems);
                } else if (selectedBreakdown) {
                  downloadPayslipPdf(slip, activeCurrency, selectedBreakdown);
                } else {
                  downloadPayslipPdf(slip, activeCurrency);
                }
              }}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Unduh PDF
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}
