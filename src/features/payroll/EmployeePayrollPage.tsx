import * as React from 'react';
import { Link } from 'react-router-dom';
import { Calculator, Download, ExternalLink, Eye, Layers, ShieldCheck, UserX, Wallet } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/useAuth';
import {
  formatCalcModeLabel,
  formatCategoryLabel,
} from '@/features/payroll/components/payrollHelpers';
import { PayslipMobilePreview } from '@/features/payroll/components/PayslipMobilePreview';
import * as payrollService from '@/features/payroll/payrollService';
import {
  createPayslipPdfPreviewUrl,
  downloadPayslipPdf,
} from '@/features/payroll/payslipPdf';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatCurrency, formatDateID } from '@/lib/format';
import { getTimezoneShortLabel } from '@/lib/geo';
import type {
  EmployeePayslip,
  PayrollPeriodGovernanceMeta,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

export function EmployeePayrollPage() {
  const { context, companies, activeCompanyId } = useAuth();
  const isUnlinkedEmployee = Boolean(context && !context.employee_id);
  const activeCompany =
    (companies ?? []).find((c) => c.id === activeCompanyId) ??
    (companies ?? []).find((c) => c.is_current) ??
    (companies ?? [])[0] ??
    null;
  const activeCurrency = activeCompany?.currency ?? 'IDR';
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(activeTimezone);

  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [slips, setSlips] = React.useState<EmployeePayslip[]>([]);
  const [selected, setSelected] = React.useState<EmployeePayslip | null>(null);
  const [breakdown, setBreakdown] = React.useState<PayrollStatutoryBreakdown | null>(null);
  const [lineItems, setLineItems] = React.useState<PayrollRecordLineItem[]>([]);
  const [governanceMeta, setGovernanceMeta] = React.useState<PayrollPeriodGovernanceMeta | null>(
    null,
  );
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorMsg(null);
      if (isUnlinkedEmployee) {
        if (active) {
          setSlips([]);
          setSelected(null);
          setLoading(false);
        }
        return;
      }
      try {
        const data = await payrollService.getMyPayslips();
        if (active) {
          setSlips(data);
          setSelected(data[0] ?? null);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(mapFriendlyError(err, 'Gagal memuat slip gaji.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [activeCompanyId, isUnlinkedEmployee]);

  React.useEffect(() => {
    let active = true;
    async function loadDetails() {
      if (!selected) {
        setBreakdown(null);
        setLineItems([]);
        setGovernanceMeta(null);
        return;
      }
      const statPromise = (async () => {
        try {
          const fn = payrollService.getMyStatutoryBreakdown;
          if (typeof fn !== 'function') return null;
          return await fn(selected.id);
        } catch {
          return null;
        }
      })();
      const lineItemsPromise = (async () => {
        try {
          const fn = payrollService.getPayrollRecordLineItems;
          if (typeof fn !== 'function') return [] as PayrollRecordLineItem[];
          return await fn(selected.id);
        } catch {
          return [] as PayrollRecordLineItem[];
        }
      })();
      const [statRes, itemsRes] = await Promise.all([statPromise, lineItemsPromise]);
      if (active) {
        setBreakdown(statRes);
        setLineItems(itemsRes);
      }

      // Governance metadata (Maker/Checker audit trace) loads non-blocking so slip
      // breakdown and custom line items render immediately.
      void (async () => {
        try {
          const fn = payrollService.getPayrollPeriodGovernanceMeta;
          if (typeof fn !== 'function') return;
          const rows = await fn([selected.period_id]);
          if (active) {
            setGovernanceMeta(rows.find((r) => r.period_id === selected.period_id) ?? null);
          }
        } catch {
          if (active) {
            setGovernanceMeta(null);
          }
        }
      })();
    }
    void loadDetails();
    return () => {
      active = false;
    };
  }, [selected]);

  React.useEffect(() => {
    return () => {
      if (previewUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const handleOpenPreview = () => {
    if (!selected) return;
    if (previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrl);
    }
    const url =
      lineItems.length > 0
        ? createPayslipPdfPreviewUrl(selected, activeCurrency, breakdown, lineItems)
        : breakdown
          ? createPayslipPdfPreviewUrl(selected, activeCurrency, breakdown)
          : createPayslipPdfPreviewUrl(selected, activeCurrency);
    setPreviewUrl(url);
  };

  const handleDownload = () => {
    if (!selected) return;
    if (lineItems.length > 0) {
      downloadPayslipPdf(selected, activeCurrency, breakdown, lineItems);
    } else if (breakdown) {
      downloadPayslipPdf(selected, activeCurrency, breakdown);
    } else {
      downloadPayslipPdf(selected, activeCurrency);
    }
  };

  const handleClosePreview = () => {
    if (previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
  };

  return (
    <AppShell role="employee" pageTitle="Gaji & Slip">
      <div className="space-y-5">
        <PageHeader
          title="Gaji & Slip"
          description={`Menampilkan rincian slip gaji final yang telah disetujui HR (${activeCurrency} · ${tzLabel}).`}
          action={
            selected ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={handleOpenPreview}>
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  Pratinjau Slip
                </Button>
                <Button onClick={handleDownload}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Unduh slip PDF
                </Button>
              </div>
            ) : undefined
          }
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {loading ? (
          <div
            className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground"
            aria-busy="true"
          >
            Memuat daftar slip gaji…
          </div>
        ) : isUnlinkedEmployee ? (
          <section className="rounded-[10px] border border-border bg-card p-8 text-center space-y-3">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-accent text-primary">
              <UserX className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="text-base font-semibold text-foreground">
                Akun Anda belum tertaut ke data master karyawan. Hubungi HR.
              </h2>
              <p className="text-xs text-muted-foreground">
                Slip gaji akan muncul di halaman ini setelah akun Anda ditautkan ke profil karyawan
                aktif dan HR memfinalisasi periode payroll bulanan.
              </p>
            </div>
            <div>
              <Link to="/employee/dashboard">
                <Button variant="outline" size="sm">
                  Kembali ke Beranda
                </Button>
              </Link>
            </div>
          </section>
        ) : slips.length === 0 ? (
          <section className="rounded-[10px] border border-border bg-card p-8 text-center space-y-3">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-accent text-primary">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="text-base font-semibold text-foreground">
                Slip gaji belum tersedia
              </h2>
              <p className="text-xs text-muted-foreground">
                Slip akan otomatis muncul di sini setelah tim HR memfinalisasi periode payroll untuk
                entitas aktif Anda.
              </p>
            </div>
          </section>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {slips.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelected(s)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium tabular-nums ${
                    selected?.id === s.id
                      ? 'border-primary bg-accent text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {s.period_start.slice(0, 7)} · {formatCurrency(s.net, activeCurrency)}
                </button>
              ))}
            </div>

            {selected ? (
              <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      SLIP GAJI FINAL · {formatDateID(selected.period_start)} –{' '}
                      {formatDateID(selected.period_end)}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold text-foreground">
                      {selected.name_snapshot} ({selected.employee_code_snapshot})
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {selected.department_name_snapshot}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip label="Final" tone="info" />
                    <StatusChip
                      label={
                        selected.payment_status === 'paid'
                          ? 'Sudah dibayar'
                          : 'Belum dibayar'
                      }
                      tone={selected.payment_status === 'paid' ? 'success' : 'neutral'}
                    />
                  </div>
                </div>

                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Gaji pokok</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(selected.base_salary, activeCurrency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Tunjangan tetap</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(selected.fixed_allowance, activeCurrency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">
                      Uang makan ({selected.present_days} hari hadir ×{' '}
                      {formatCurrency(selected.meal_rate, activeCurrency)})
                    </dt>
                    <dd className="tabular-nums">
                      {formatCurrency(selected.meal_total, activeCurrency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Lembur</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(selected.overtime, activeCurrency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Bonus</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(selected.bonus, activeCurrency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-t border-border pt-2.5 font-medium">
                    <dt>Total Gaji Kotor</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(selected.gross, activeCurrency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 text-[var(--danger-text)]">
                    <dt>Total potongan</dt>
                    <dd className="tabular-nums">
                      -{formatCurrency(selected.deduction, activeCurrency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-t border-border pt-3 text-base font-semibold text-foreground">
                    <dt>Gaji Bersih Diterima ({activeCurrency})</dt>
                    <dd className="tabular-nums">
                      {formatCurrency(selected.net, activeCurrency)}
                    </dd>
                  </div>
                </dl>

                {lineItems.length > 0 ? (
                  <div className="rounded-lg border border-border bg-secondary/35 p-4 space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span>Rincian Komponen Kustom ({lineItems.length})</span>
                    </div>
                    <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                      {lineItems.map((item) => {
                        const isDeduction = item.category === 'deduction';
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2"
                          >
                            <dt className="min-w-0 space-y-0.5">
                              <span className="block font-medium text-foreground truncate">
                                {item.name}
                              </span>
                              <span className="block text-[11px] text-muted-foreground">
                                {formatCategoryLabel(item.category)} ·{' '}
                                {formatCalcModeLabel(item.calc_mode)}
                                {item.category === 'earning' && !item.is_taxable
                                  ? ' · Non-Pajak'
                                  : ''}
                              </span>
                            </dt>
                            <dd
                              className={`shrink-0 font-semibold tabular-nums whitespace-nowrap ${
                                isDeduction ? 'text-[var(--danger-text)]' : 'text-foreground'
                              }`}
                            >
                              {isDeduction ? '-' : '+'}
                              {formatCurrency(item.total_amount, activeCurrency)}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </div>
                ) : null}

                {breakdown ? (
                  <div className="rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--info-text)]">
                        <Calculator className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Rincian Prorata &amp; Potongan Wajib (
                          {breakdown.country_code === 'SG' ? 'CPF Singapura' : 'PPh 21 TER & BPJS'}
                          )
                        </span>
                      </div>
                      <span className="text-xs font-medium text-muted-foreground tabular-nums">
                        Prorata: {breakdown.active_contract_days}/{breakdown.total_period_days} hari (
                        {(Number(breakdown.prorata_factor) * 100).toFixed(1).replace('.', ',')}%)
                      </span>
                    </div>

                    <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                      {breakdown.country_code === 'SG' ? (
                        <>
                          <div className="flex justify-between gap-3 rounded-md bg-card px-3 py-2 border border-border">
                            <dt className="text-muted-foreground">CPF Karyawan</dt>
                            <dd className="font-medium tabular-nums text-[var(--danger-text)]">
                              -{formatCurrency(breakdown.sg_cpf_employee, activeCurrency)}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3 rounded-md bg-card px-3 py-2 border border-border">
                            <dt className="text-muted-foreground">CPF Perusahaan</dt>
                            <dd className="font-medium tabular-nums text-foreground">
                              {formatCurrency(breakdown.sg_cpf_employer, activeCurrency)}
                            </dd>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="flex justify-between gap-3 rounded-md bg-card px-3 py-2 border border-border">
                            <dt className="text-muted-foreground">
                              PPh 21 TER {breakdown.ter_category ?? 'A'} (
                              {Number(breakdown.tax_rate_pct).toFixed(2).replace('.', ',')}%)
                            </dt>
                            <dd className="font-medium tabular-nums text-[var(--danger-text)]">
                              -{formatCurrency(breakdown.pph21_amount, activeCurrency)}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3 rounded-md bg-card px-3 py-2 border border-border">
                            <dt className="text-muted-foreground">BPJS Kesehatan (Karyawan)</dt>
                            <dd className="font-medium tabular-nums text-[var(--danger-text)]">
                              -{formatCurrency(breakdown.bpjs_kes_employee, activeCurrency)}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3 rounded-md bg-card px-3 py-2 border border-border">
                            <dt className="text-muted-foreground">BPJS TK JHT + JP (Karyawan)</dt>
                            <dd className="font-medium tabular-nums text-[var(--danger-text)]">
                              -
                              {formatCurrency(
                                breakdown.bpjs_tk_jht_employee + breakdown.bpjs_tk_jp_employee,
                                activeCurrency,
                              )}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3 rounded-md bg-card px-3 py-2 border border-border">
                            <dt className="text-muted-foreground">Kontribusi Perusahaan (Informatif)</dt>
                            <dd className="font-medium tabular-nums text-foreground">
                              {formatCurrency(breakdown.total_employer_statutory, activeCurrency)}
                            </dd>
                          </div>
                        </>
                      )}
                    </dl>

                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                      Perhitungan pajak dan iuran di atas merupakan rincian internal sistem dan bukan
                      bukti potong pajak resmi.
                    </p>
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>
        )}

        <Modal
          open={Boolean(previewUrl && selected)}
          onClose={handleClosePreview}
          title={
            selected
              ? `Pratinjau Slip Gaji · ${selected.period_start.slice(0, 7)} (${activeCurrency})`
              : 'Pratinjau Slip Gaji'
          }
          size="3xl"
          closeButtonLabel="Tutup pratinjau slip"
          headerActions={
            <div className="flex flex-wrap items-center gap-2">
              {previewUrl ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.open(previewUrl, '_blank', 'noopener,noreferrer')}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Buka PDF di Tab Baru
                </Button>
              ) : null}
              <Button size="sm" onClick={handleDownload}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Unduh PDF
              </Button>
            </div>
          }
          panelClassName="flex h-[85vh] flex-col overflow-hidden p-0 sm:p-0"
          headerClassName="flex-wrap items-center gap-2 px-4 py-3"
          bodyClassName="mt-0 min-h-0 flex-1 overflow-hidden"
        >
          {previewUrl && selected ? (
            <PayslipMobilePreview
              slip={selected}
              currency={activeCurrency}
              entityName={activeCompany?.display_name}
              breakdown={breakdown}
              lineItems={lineItems}
              periodStatus="finalized"
              governanceMeta={governanceMeta}
              activeTimezone={activeTimezone}
              blobUrl={previewUrl}
            />
          ) : null}
        </Modal>
      </div>
    </AppShell>
  );
}
