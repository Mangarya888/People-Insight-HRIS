import * as React from 'react';
import { BookOpenCheck, Download, RefreshCw, Settings2 } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { PayrollGlMappingModal } from '@/components/payroll/PayrollGlMappingModal';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/format';
import {
  downloadPayrollGlCsv,
  getPayrollGlJournal,
  type PayrollGlJournalResponse,
} from '@/services/payrollGlService';
import type { PayrollPeriod } from '@/types/domain';

export interface PayrollGlJournalTabProps {
  companyId: string | null;
  period: PayrollPeriod;
  currency: string;
  canManagePayroll: boolean;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function PayrollGlJournalTab({
  companyId,
  period,
  currency,
  canManagePayroll,
  onError,
  onToast,
}: PayrollGlJournalTabProps) {
  const [journal, setJournal] = React.useState<PayrollGlJournalResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [costCenterFilter, setCostCenterFilter] = React.useState('all');
  const [mappingModalOpen, setMappingModalOpen] = React.useState(false);

  const loadJournal = React.useCallback(async () => {
    setLoading(true);
    setLocalError(null);
    try {
      const res = await getPayrollGlJournal(period.id);
      setJournal(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat jurnal akuntansi GL.';
      setLocalError(msg);
      onError(msg);
    } finally {
      setLoading(false);
    }
  }, [period.id, onError]);

  React.useEffect(() => {
    setCostCenterFilter('all');
    void loadJournal();
  }, [loadJournal, period.updated_at]);

  const costCenterOptions = React.useMemo(() => {
    if (!journal) return [];
    return Array.from(new Set(journal.lines.map((line) => line.cost_center))).sort();
  }, [journal]);

  const visibleLines = React.useMemo(() => {
    if (!journal) return [];
    if (costCenterFilter === 'all') return journal.lines;
    return journal.lines.filter((line) => line.cost_center === costCenterFilter);
  }, [journal, costCenterFilter]);

  const visibleTotals = React.useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const line of visibleLines) {
      debit += line.debit;
      credit += line.credit;
    }
    return {
      debit: Math.round(debit * 100) / 100,
      credit: Math.round(credit * 100) / 100,
    };
  }, [visibleLines]);

  const activeCurrency = journal?.currency || currency || 'IDR';

  const handleExportCsv = () => {
    if (!journal || journal.lines.length === 0) return;
    try {
      const exportPayload: PayrollGlJournalResponse =
        costCenterFilter === 'all'
          ? journal
          : {
              ...journal,
              lines: visibleLines,
              total_debit: visibleTotals.debit,
              total_credit: visibleTotals.credit,
              imbalance: Math.round(Math.abs(visibleTotals.debit - visibleTotals.credit) * 100) / 100,
              is_balanced: Math.abs(visibleTotals.debit - visibleTotals.credit) <= 0.01,
              line_count: visibleLines.length,
            };
      const filename = downloadPayrollGlCsv(exportPayload);
      onToast(`Jurnal akuntansi GL diekspor ke ${filename}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengekspor jurnal CSV.';
      setLocalError(msg);
      onError(msg);
    }
  };

  return (
    <section
      aria-label="Jurnal Akuntansi GL"
      className="space-y-4"
      data-testid="payroll-gl-journal-panel"
    >
      <div className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpenCheck className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">
              Jurnal Akuntansi (GL) · {journal?.period_code || period.period_start.slice(0, 7)}
            </h2>
            {journal ? (
              <StatusChip
                variant="badge"
                tone={journal.is_balanced ? 'success' : 'danger'}
                label={
                  journal.is_balanced
                    ? 'Seimbang (Selisih 0)'
                    : `Tidak Seimbang (Selisih ${formatCurrency(journal.imbalance, activeCurrency)})`
                }
              />
            ) : null}
            {journal?.is_preview ? (
              <StatusChip variant="badge" tone="warning" label="Pratinjau Draft" />
            ) : journal ? (
              <StatusChip variant="subtle" tone="neutral" label="Final" />
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Agregasi beban gaji, tunjangan, lembur, statutory, dan utang gaji per Cost Center
            efektif pada tanggal akhir periode ({period.period_end}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {costCenterOptions.length > 1 ? (
            <select
              id="gl-cost-center-filter"
              name="gl_cost_center_filter"
              aria-label="Filter Cost Center Jurnal GL"
              value={costCenterFilter}
              onChange={(e) => setCostCenterFilter(e.target.value)}
              className="min-h-[44px] md:min-h-[36px] rounded-lg border border-input bg-card px-3 text-[16px] md:text-xs text-foreground"
            >
              <option value="all">Semua Cost Center ({costCenterOptions.length})</option>
              {costCenterOptions.map((cc) => (
                <option key={cc} value={cc}>
                  {cc}
                </option>
              ))}
            </select>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadJournal()}
            disabled={loading}
            aria-label="Muat ulang jurnal GL"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Segarkan
          </Button>

          {canManagePayroll ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMappingModalOpen(true)}
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              Atur Pemetaan Akun
            </Button>
          ) : null}

          <Button
            type="button"
            size="sm"
            onClick={handleExportCsv}
            disabled={loading || !journal || visibleLines.length === 0}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Ekspor Jurnal CSV
          </Button>
        </div>
      </div>

      {localError ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
        >
          {localError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[10px] border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Total Debit</p>
          <p
            className="mt-1 text-lg font-semibold text-foreground tabular-nums"
            data-testid="gl-total-debit"
          >
            {loading || !journal ? '…' : formatCurrency(journal.total_debit, activeCurrency)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
            {journal ? `${journal.cost_center_count} Cost Center · ${journal.employee_count} karyawan` : 'Memuat ringkasan…'}
          </p>
        </div>

        <div className="rounded-[10px] border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Total Kredit</p>
          <p
            className="mt-1 text-lg font-semibold text-foreground tabular-nums"
            data-testid="gl-total-credit"
          >
            {loading || !journal ? '…' : formatCurrency(journal.total_credit, activeCurrency)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
            {journal ? `${journal.line_count} baris entri jurnal` : 'Memuat ringkasan…'}
          </p>
        </div>

        <div className="rounded-[10px] border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Status Keseimbangan</p>
          <p className="mt-1 text-lg font-semibold text-foreground tabular-nums">
            {loading || !journal
              ? '…'
              : journal.is_balanced
                ? 'Seimbang'
                : 'Perlu Pemeriksaan'}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
            {journal
              ? `Selisih ${formatCurrency(journal.imbalance, activeCurrency)} · ${activeCurrency}`
              : 'Memverifikasi debit vs kredit…'}
          </p>
        </div>
      </div>

      <div className="rounded-[10px] border border-border bg-card overflow-hidden">
        {loading ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground" aria-busy="true">
            Menyusun jurnal akuntansi GL per Cost Center…
          </div>
        ) : visibleLines.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            Belum ada baris jurnal akuntansi untuk periode ini. Pastikan draft payroll telah
            dihitung.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                  <th className="h-11 px-4">Cost Center</th>
                  <th className="h-11 px-4">Kode Akun</th>
                  <th className="h-11 px-4">Nama Akun</th>
                  <th className="h-11 px-4 text-right">Debit</th>
                  <th className="h-11 px-4 text-right">Kredit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleLines.map((line, index) => (
                  <tr
                    key={`${line.cost_center}-${line.account_code}-${line.normal_side}-${index}`}
                    className="hover:bg-secondary/35"
                  >
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center rounded bg-secondary px-2 py-0.5 font-mono text-xs font-medium text-foreground">
                        {line.cost_center}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-foreground whitespace-nowrap">
                      {line.account_code}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-foreground">{line.account_name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {line.employee_count} karyawan · {line.description}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums whitespace-nowrap text-foreground">
                      {line.debit > 0 ? formatCurrency(line.debit, activeCurrency) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums whitespace-nowrap text-foreground">
                      {line.credit > 0 ? formatCurrency(line.credit, activeCurrency) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border bg-secondary/40 text-xs font-semibold text-foreground">
                  <td colSpan={3} className="px-4 py-3">
                    Total Jurnal {costCenterFilter === 'all' ? 'Periode' : `(${costCenterFilter})`}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatCurrency(visibleTotals.debit, activeCurrency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatCurrency(visibleTotals.credit, activeCurrency)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      <PayrollGlMappingModal
        open={mappingModalOpen}
        companyId={companyId}
        currency={activeCurrency}
        onClose={() => setMappingModalOpen(false)}
        onSaved={() => {
          onToast('Pemetaan akun GL berhasil disimpan. Jurnal diperbarui otomatis.');
          void loadJournal();
        }}
      />
    </section>
  );
}
