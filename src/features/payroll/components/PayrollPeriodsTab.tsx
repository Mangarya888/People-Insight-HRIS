import * as React from 'react';
import { BookOpenCheck, Calculator, ChevronDown, Search, Send, Users, Wallet } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { submitApprovalInstance } from '@/features/approvals/approvalEngineService';
import { PayrollConfirmationModals } from '@/features/payroll/components/PayrollConfirmationModals';
import {
  callOptional,
  getPayrollFinalizeBlockReason,
  PAYROLL_PAGE_SIZE,
  toPayslipView,
} from '@/features/payroll/components/payrollHelpers';
import { PayrollGovernanceBanner } from '@/features/payroll/components/PayrollGovernanceBanner';
import {
  buildPreviousNetMap,
  computeNetSalaryVariance,
  computePayrollReadinessSummary,
  findPreviousFinalizedPeriod,
  loadPayrollReadinessSignals,
  resolvePayrollMonthRange,
  type PayrollReadinessSignals,
} from '@/features/payroll/components/payrollReadinessHelpers';
import { PayrollRecordInspector } from '@/features/payroll/components/PayrollRecordInspector';
import { PrePayrollReadinessStrip } from '@/features/payroll/components/PrePayrollReadinessStrip';
import * as payrollService from '@/features/payroll/payrollService';
import { createPayslipPdfPreviewUrl } from '@/features/payroll/payslipPdf';
import { formatCurrency } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  ApprovalStepDecisionRow,
  Employee,
  EmployeeTaxProfile,
  PayrollPeriod,
  PayrollPeriodGovernanceMeta,
  PayrollRecord,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
  SalaryComponent,
} from '@/types/domain';

const PayrollGlJournalTab = React.lazy(() =>
  import('@/components/payroll/PayrollGlJournalTab').then((m) => ({
    default: m.PayrollGlJournalTab,
  })),
);

interface PayrollPeriodsTabProps {
  activeCompanyId?: string | null;
  currentUserId?: string | null;
  periods: PayrollPeriod[];
  selectedPeriod: PayrollPeriod | null;
  initialMonth?: string | null;
  records: PayrollRecord[];
  breakdowns: PayrollStatutoryBreakdown[];
  selectedRecord: PayrollRecord | null;
  approvalHistory: ApprovalStepDecisionRow[];
  employees?: Employee[];
  salaryComponents?: SalaryComponent[];
  taxProfiles?: EmployeeTaxProfile[];
  hasComponents: boolean;
  activeCurrency: string;
  activeTimezone: string;
  activeCompanyName?: string;
  canManagePayroll: boolean;
  canApprovePayroll: boolean;
  kpiStrip: React.ReactNode;
  totalNet: number;
  onSelectPeriod: (period: PayrollPeriod) => Promise<void>;
  onSelectRecord: (record: PayrollRecord) => void;
  onReloadAll: (preferredPeriodId?: string) => Promise<void>;
  onReloadPeriodRecords: (period: PayrollPeriod | null) => Promise<void>;
  onSwitchToComponentsTab: () => void;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function PayrollPeriodsTab({
  activeCompanyId = null,
  currentUserId = null,
  periods,
  selectedPeriod,
  initialMonth = null,
  records,
  breakdowns,
  selectedRecord,
  approvalHistory,
  employees = [],
  salaryComponents = [],
  taxProfiles = [],
  hasComponents,
  activeCurrency,
  activeTimezone,
  activeCompanyName,
  canManagePayroll,
  canApprovePayroll,
  kpiStrip,
  totalNet,
  onSelectPeriod,
  onSelectRecord,
  onReloadAll,
  onReloadPeriodRecords,
  onSwitchToComponentsTab,
  onError,
  onToast,
}: PayrollPeriodsTabProps) {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [deptFilter, setDeptFilter] = React.useState('all');
  const [payStatusFilter, setPayStatusFilter] = React.useState<'all' | 'unpaid' | 'paid'>('all');
  const [currentPage, setCurrentPage] = React.useState(1);

  const [monthInput, setMonthInput] = React.useState(() =>
    initialMonth && /^\d{4}-\d{2}$/.test(initialMonth)
      ? initialMonth
      : getTodayInTimezoneISO(activeTimezone).slice(0, 7),
  );
  const [userEditedMonth, setUserEditedMonth] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = React.useState(false);
  const [computingStatutory, setComputingStatutory] = React.useState(false);
  const [submittingApproval, setSubmittingApproval] = React.useState(false);

  const [showFinalizeConfirm, setShowFinalizeConfirm] = React.useState(false);
  const [finalizing, setFinalizing] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [previewLineItems, setPreviewLineItems] = React.useState<PayrollRecordLineItem[]>([]);
  const [readinessSignals, setReadinessSignals] = React.useState<PayrollReadinessSignals>({
    pendingLeaves: [],
    pendingOvertimes: [],
    pendingCorrections: [],
    incompleteAttendances: [],
  });
  const [showDeptSummary, setShowDeptSummary] = React.useState(false);
  const [periodView, setPeriodView] = React.useState<'records' | 'gl_journal'>('records');
  const [readinessLoading, setReadinessLoading] = React.useState(false);
  const [previousPeriodRecords, setPreviousPeriodRecords] = React.useState<PayrollRecord[]>([]);
  const [governanceMeta, setGovernanceMeta] = React.useState<PayrollPeriodGovernanceMeta | null>(
    null,
  );

  React.useEffect(() => {
    if (!selectedPeriod?.id) {
      setGovernanceMeta(null);
      return;
    }
    let active = true;
    void callOptional(
      () => {
        const fn = payrollService.getPayrollPeriodGovernanceMeta;
        return typeof fn === 'function'
          ? fn([selectedPeriod.id])
          : Promise.resolve([] as PayrollPeriodGovernanceMeta[]);
      },
      [] as PayrollPeriodGovernanceMeta[],
    ).then((rows) => {
      if (active) {
        setGovernanceMeta(rows.find((r) => r.period_id === selectedPeriod.id) ?? null);
      }
    });
    return () => {
      active = false;
    };
  }, [
    selectedPeriod?.id,
    selectedPeriod?.updated_at,
    selectedPeriod?.is_stale,
    selectedPeriod?.calculated_by,
    selectedPeriod?.approved_by,
  ]);

  const todayIso = React.useMemo(() => getTodayInTimezoneISO(activeTimezone), [activeTimezone]);

  const readinessRange = React.useMemo(() => {
    if (selectedPeriod && !userEditedMonth) {
      return {
        periodMonth: selectedPeriod.period_start.slice(0, 7),
        periodStart: selectedPeriod.period_start,
        periodEnd: selectedPeriod.period_end,
      };
    }
    const matchingPeriod = periods.find((p) => p.period_start.slice(0, 7) === monthInput);
    if (matchingPeriod) {
      return {
        periodMonth: matchingPeriod.period_start.slice(0, 7),
        periodStart: matchingPeriod.period_start,
        periodEnd: matchingPeriod.period_end,
      };
    }
    return resolvePayrollMonthRange(monthInput, todayIso);
  }, [monthInput, periods, selectedPeriod, todayIso, userEditedMonth]);

  React.useEffect(() => {
    if (!canManagePayroll && !canApprovePayroll) return;
    let active = true;
    setReadinessLoading(true);
    void loadPayrollReadinessSignals({
      periodStart: readinessRange.periodStart,
      periodEnd: readinessRange.periodEnd,
      todayIso,
    })
      .then((signals) => {
        if (active) setReadinessSignals(signals);
      })
      .finally(() => {
        if (active) setReadinessLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    canApprovePayroll,
    canManagePayroll,
    readinessRange.periodEnd,
    readinessRange.periodStart,
    todayIso,
  ]);

  const readinessSummary = React.useMemo(
    () =>
      computePayrollReadinessSummary({
        periodStart: readinessRange.periodStart,
        periodEnd: readinessRange.periodEnd,
        todayIso,
        employees,
        salaryComponents,
        taxProfiles,
        signals: readinessSignals,
      }),
    [
      employees,
      readinessRange.periodEnd,
      readinessRange.periodStart,
      readinessSignals,
      salaryComponents,
      taxProfiles,
      todayIso,
    ],
  );

  const previousFinalizedPeriod = React.useMemo(
    () =>
      selectedPeriod ? findPreviousFinalizedPeriod(periods, selectedPeriod.period_start) : null,
    [periods, selectedPeriod],
  );

  React.useEffect(() => {
    if (!previousFinalizedPeriod) {
      setPreviousPeriodRecords([]);
      return;
    }
    let active = true;
    void callOptional(
      () => payrollService.listPayrollRecordsByPeriod(previousFinalizedPeriod.id),
      [] as PayrollRecord[],
    ).then((prevRecs) => {
      if (active) setPreviousPeriodRecords(prevRecs);
    });
    return () => {
      active = false;
    };
  }, [previousFinalizedPeriod]);

  const previousNetMap = React.useMemo(
    () =>
      previousFinalizedPeriod
        ? buildPreviousNetMap(
            previousPeriodRecords,
            previousFinalizedPeriod.period_start.slice(0, 7),
          )
        : new Map<string, { net: number; periodMonth: string }>(),
    [previousFinalizedPeriod, previousPeriodRecords],
  );

  const getRecordVariance = React.useCallback(
    (rec: PayrollRecord) => {
      const prevEntry =
        previousNetMap.get(rec.employee_id) ??
        previousNetMap.get(`code:${rec.employee_code_snapshot}`);
      return computeNetSalaryVariance(rec.net, prevEntry);
    },
    [previousNetMap],
  );

  const prevPeriodIdRef = React.useRef(selectedPeriod?.id);
  React.useEffect(() => {
    if (prevPeriodIdRef.current !== selectedPeriod?.id) {
      prevPeriodIdRef.current = selectedPeriod?.id;
      setCurrentPage(1);
    }
  }, [selectedPeriod?.id]);

  React.useEffect(() => {
    return () => {
      if (previewUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const breakdownByRecordId = React.useMemo(() => {
    const map = new Map<string, PayrollStatutoryBreakdown>();
    for (const b of breakdowns) {
      map.set(b.payroll_record_id, b);
    }
    return map;
  }, [breakdowns]);

  const selectedBreakdown = selectedRecord
    ? (breakdownByRecordId.get(selectedRecord.id) ?? null)
    : null;

  const departmentNames = React.useMemo(
    () => Array.from(new Set(records.map((r) => r.department_name_snapshot))).sort(),
    [records],
  );

  const departmentSummary = React.useMemo(() => {
    const map = new Map<string, { dept: string; count: number; gross: number; net: number }>();
    for (const rec of records) {
      const cur = map.get(rec.department_name_snapshot) ?? {
        dept: rec.department_name_snapshot,
        count: 0,
        gross: 0,
        net: 0,
      };
      cur.count += 1;
      cur.gross += rec.gross;
      cur.net += rec.net;
      map.set(rec.department_name_snapshot, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.dept.localeCompare(b.dept));
  }, [records]);

  const filteredRecords = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      const matchQuery =
        !q ||
        rec.name_snapshot.toLowerCase().includes(q) ||
        rec.employee_code_snapshot.toLowerCase().includes(q) ||
        rec.department_name_snapshot.toLowerCase().includes(q);
      const matchDept = deptFilter === 'all' || rec.department_name_snapshot === deptFilter;
      const matchStatus = payStatusFilter === 'all' || rec.payment_status === payStatusFilter;
      return matchQuery && matchDept && matchStatus;
    });
  }, [records, searchQuery, deptFilter, payStatusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAYROLL_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = filteredRecords.slice(
    (safePage - 1) * PAYROLL_PAGE_SIZE,
    safePage * PAYROLL_PAGE_SIZE,
  );

  const latestApprovalAction = approvalHistory[approvalHistory.length - 1]?.action ?? null;
  const isPeriodActionBusy =
    generating || computingStatutory || submittingApproval || finalizing;
  const finalizeGuard = React.useMemo(
    () => getPayrollFinalizeBlockReason(selectedPeriod, currentUserId),
    [selectedPeriod, currentUserId],
  );

  const executeGenerate = async (overrideMonth?: string) => {
    const targetMonth = overrideMonth ?? monthInput;
    onError(null);
    onToast(null);
    setShowRegenerateConfirm(false);
    setGenerating(true);
    try {
      const per = await payrollService.generatePayroll(`${targetMonth}-01`);
      onToast(`Draft payroll periode ${targetMonth} berhasil di-generate.`);
      await onReloadAll(per.id);
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal generate payroll.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateClick = () => {
    if (!/^\d{4}-\d{2}$/.test(monthInput)) {
      onError('Pilih bulan kalender terlebih dahulu.');
      return;
    }
    const existingDraft = periods.find(
      (p) => p.period_start.slice(0, 7) === monthInput && p.status === 'draft',
    );
    if (existingDraft) {
      setShowRegenerateConfirm(true);
      return;
    }
    void executeGenerate();
  };

  const handleComputeStatutory = async () => {
    if (!selectedPeriod || typeof payrollService.computePayrollPeriodStatutory !== 'function') {
      return;
    }
    onError(null);
    onToast(null);
    setComputingStatutory(true);
    try {
      const res = await payrollService.computePayrollPeriodStatutory(selectedPeriod.id);
      onToast(
        `Prorata & statutory selesai (${res.records_computed} karyawan · Potongan karyawan ${formatCurrency(res.total_employee_statutory, activeCurrency)} · Kontribusi perusahaan ${formatCurrency(res.total_employer_statutory, activeCurrency)}).`,
      );
      await onReloadAll(selectedPeriod.id);
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal menghitung prorata & statutory.'));
    } finally {
      setComputingStatutory(false);
    }
  };

  const handleSubmitApproval = async () => {
    if (!selectedPeriod) return;
    onError(null);
    onToast(null);
    setSubmittingApproval(true);
    try {
      await submitApprovalInstance({
        moduleType: 'payroll',
        entityId: selectedPeriod.id,
        idempotencyKey: `payroll-submit-${selectedPeriod.id}-${Date.now()}`,
      });
      onToast(
        `Periode ${selectedPeriod.period_start.slice(0, 7)} berhasil diajukan ke Enterprise Approval Engine (Finance Approver).`,
      );
      await onReloadAll();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal mengajukan persetujuan payroll.'));
    } finally {
      setSubmittingApproval(false);
    }
  };

  const handleFinalize = async () => {
    if (!selectedPeriod) return;
    onError(null);
    setFinalizing(true);
    try {
      const finalized = await payrollService.finalizePayroll(selectedPeriod.id);
      setShowFinalizeConfirm(false);
      onToast('Periode payroll berhasil difinalisasi dan dipublikasikan ke karyawan.');
      await onReloadAll(finalized.id);
    } catch (err) {
      setShowFinalizeConfirm(false);
      onError(mapFriendlyError(err, 'Gagal memfinalisasi payroll.'));
    } finally {
      setFinalizing(false);
    }
  };

  const handleMarkPaid = async (rec: PayrollRecord) => {
    onError(null);
    try {
      await payrollService.markPayrollPaid(rec.id);
      onToast(`Status pembayaran simulasi ${rec.name_snapshot} ditandai Dibayar.`);
      await onReloadPeriodRecords(selectedPeriod);
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal memperbarui status pembayaran.'));
    }
  };

  const handleOpenPreview = (items?: PayrollRecordLineItem[]) => {
    if (!selectedRecord || !selectedPeriod) return;
    if (previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrl);
    }
    const nextItems = Array.isArray(items) ? items : [];
    setPreviewLineItems(nextItems);
    const slip = toPayslipView(selectedRecord, selectedPeriod);
    if (nextItems.length > 0) {
      setPreviewUrl(
        createPayslipPdfPreviewUrl(slip, activeCurrency, selectedBreakdown, nextItems),
      );
    } else if (selectedBreakdown) {
      setPreviewUrl(createPayslipPdfPreviewUrl(slip, activeCurrency, selectedBreakdown));
    } else {
      setPreviewUrl(createPayslipPdfPreviewUrl(slip, activeCurrency));
    }
  };

  const handleClosePreview = () => {
    if (previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setPreviewLineItems([]);
  };

  return (
    <div className="space-y-5">
      {canManagePayroll || canApprovePayroll ? (
        <PrePayrollReadinessStrip
          summary={readinessSummary}
          activeCurrency={activeCurrency}
          loading={readinessLoading}
          onSwitchToComponentsTab={onSwitchToComponentsTab}
        />
      ) : null}

      {canManagePayroll || (canApprovePayroll && selectedPeriod?.status === 'draft') ? (
        <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-4">
          {canManagePayroll ? (
            <>
              <div className="space-y-1">
                <label htmlFor="pay-month" className="block text-xs font-medium text-foreground">
                  Bulan kalender selesai ({activeTimezone})
                </label>
                <Input
                  id="pay-month"
                  type="month"
                  value={monthInput}
                  onChange={(e) => {
                    setMonthInput(e.target.value);
                    setUserEditedMonth(true);
                  }}
                  disabled={isPeriodActionBusy}
                  className="w-full sm:w-44"
                />
              </div>
              <Button
                onClick={handleGenerateClick}
                disabled={isPeriodActionBusy}
                className="min-h-[44px] md:min-h-[40px]"
              >
                {generating ? 'Memproses…' : 'Generate draft payroll'}
              </Button>
              {selectedPeriod && selectedPeriod.status === 'draft' && records.length > 0 ? (
                <Button
                  variant="outline"
                  onClick={() => void handleComputeStatutory()}
                  disabled={isPeriodActionBusy}
                >
                  <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                  {computingStatutory ? 'Menghitung…' : 'Hitung Prorata & Statutory'}
                </Button>
              ) : null}
              {selectedPeriod &&
              selectedPeriod.status === 'draft' &&
              records.length > 0 &&
              latestApprovalAction !== 'submitted' &&
              latestApprovalAction !== 'resubmitted' ? (
                <Button
                  variant="outline"
                  onClick={() => void handleSubmitApproval()}
                  disabled={isPeriodActionBusy}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  {submittingApproval ? 'Mengajukan…' : 'Ajukan persetujuan'}
                </Button>
              ) : null}
            </>
          ) : null}
          {canApprovePayroll && selectedPeriod && selectedPeriod.status === 'draft' ? (() => {
            const finalizeDisabled =
              records.length === 0 || isPeriodActionBusy || finalizeGuard.blocked;
            const finalizeDisabledReason =
              finalizeGuard.reason ??
              (records.length === 0
                ? 'Belum ada data karyawan pada periode draft ini. Jalankan Generate draft payroll terlebih dahulu.'
                : isPeriodActionBusy
                  ? 'Proses payroll lain sedang berjalan. Tunggu hingga selesai.'
                  : null);
            const finalizeDescribedBy = finalizeDisabled
              ? [
                  'payroll-finalize-disabled-hint',
                  finalizeGuard.code === 'stale'
                    ? 'payroll-stale-notice'
                    : finalizeGuard.code === 'maker_checker'
                      ? 'payroll-maker-checker-notice'
                      : null,
                ]
                  .filter(Boolean)
                  .join(' ')
              : undefined;
            return (
              <div className="flex flex-col items-start gap-1">
                <Button
                  variant="outline"
                  onClick={() => setShowFinalizeConfirm(true)}
                  disabled={finalizeDisabled}
                  title={finalizeDisabledReason ?? undefined}
                  aria-describedby={finalizeDescribedBy}
                >
                  Finalisasi periode
                </Button>
                {finalizeDisabled && finalizeDisabledReason ? (
                  <p
                    id="payroll-finalize-disabled-hint"
                    data-testid="payroll-finalize-disabled-hint"
                    className="max-w-xs text-[11px] leading-snug text-muted-foreground"
                  >
                    {finalizeDisabledReason}
                  </p>
                ) : null}
              </div>
            );
          })() : null}
        </div>
      ) : null}

      {selectedPeriod ? (
        <PayrollGovernanceBanner
          period={selectedPeriod}
          governanceMeta={governanceMeta}
          currentUserId={currentUserId}
          activeTimezone={activeTimezone}
          canManagePayroll={canManagePayroll}
          canApprovePayroll={canApprovePayroll}
          busy={isPeriodActionBusy}
          onRecalculate={() => void executeGenerate(selectedPeriod.period_start.slice(0, 7))}
        />
      ) : null}

      {periods.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {periods.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setUserEditedMonth(false);
                void onSelectPeriod(p);
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                selectedPeriod?.id === p.id
                  ? 'border-primary bg-accent text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {p.period_start.slice(0, 7)} (
              {p.status === 'finalized'
                ? 'Final'
                : p.is_stale
                  ? 'Draft · Perlu Hitung Ulang'
                  : 'Draft'}
              )
            </button>
          ))}
        </div>
      ) : null}

      {selectedPeriod ? (
        <>
          {kpiStrip}

          {approvalHistory.length > 0 ? (
            <section className="rounded-[10px] border border-border bg-card p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Riwayat Enterprise Approval ({approvalHistory.length})
                </h2>
                <StatusChip
                  label={
                    selectedPeriod.status === 'finalized'
                      ? 'Disetujui & Final'
                      : latestApprovalAction === 'returned'
                        ? 'Dikembalikan untuk Revisi'
                        : latestApprovalAction === 'rejected'
                          ? 'Ditolak'
                          : 'Menunggu Finance Approver'
                  }
                  tone={
                    selectedPeriod.status === 'finalized'
                      ? 'success'
                      : latestApprovalAction === 'rejected'
                        ? 'danger'
                        : 'warning'
                  }
                />
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                {approvalHistory.map((h) => (
                  <span
                    key={h.id}
                    className="rounded-md border border-border bg-secondary/50 px-2.5 py-1"
                  >
                    {h.step_name}: <strong className="text-foreground">{h.action}</strong>
                    {h.note ? ` — ${h.note}` : ''}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {departmentSummary.length > 0 ? (
            <section className="rounded-[10px] border border-border bg-card overflow-hidden">
              <button
                type="button"
                aria-expanded={showDeptSummary}
                onClick={() => setShowDeptSummary((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-secondary/35 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Ringkasan per Departemen ({activeCurrency})
                  </h2>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                    {departmentSummary.length} departemen
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                  <span>{showDeptSummary ? 'Sembunyikan' : 'Tampilkan'}</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-150 ${
                      showDeptSummary ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </span>
              </button>
              {showDeptSummary ? (
                <div className="border-t border-border p-4">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {departmentSummary.map((d) => (
                      <div
                        key={d.dept}
                        className="flex items-center justify-between rounded-lg border border-border bg-secondary/35 px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-medium text-foreground">{d.dept}</p>
                          <p className="text-muted-foreground">{d.count} karyawan</p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="font-semibold text-foreground">
                            {formatCurrency(d.net, activeCurrency)}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Gross {formatCurrency(d.gross, activeCurrency)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          <div
            role="group"
            aria-label="Mode tampilan periode payroll"
            className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/40 p-1"
          >
            <button
              type="button"
              aria-pressed={periodView === 'records'}
              onClick={() => setPeriodView('records')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                periodView === 'records'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Rincian Karyawan ({records.length})
            </button>
            <button
              type="button"
              aria-pressed={periodView === 'gl_journal'}
              onClick={() => setPeriodView('gl_journal')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                periodView === 'gl_journal'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Jurnal Akuntansi (GL)
            </button>
          </div>

          {periodView === 'gl_journal' ? (
            <React.Suspense
              fallback={
                <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                  Memuat panel Jurnal Akuntansi (GL)…
                </div>
              }
            >
              <PayrollGlJournalTab
                companyId={activeCompanyId}
                period={selectedPeriod}
                currency={activeCurrency}
                canManagePayroll={canManagePayroll}
                onError={onError}
                onToast={onToast}
              />
            </React.Suspense>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[180px]">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Cari karyawan payroll"
                    placeholder="Cari nama, kode, atau departemen…"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="pl-9"
                  />
                </div>
                <select
                  id="payroll-dept-filter"
                  name="payroll_department_filter"
                  aria-label="Filter departemen payroll"
                  value={deptFilter}
                  onChange={(e) => {
                    setDeptFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
                >
                  <option value="all">Semua departemen</option>
                  {departmentNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  id="payroll-pay-status-filter"
                  name="payroll_payment_status_filter"
                  aria-label="Filter status bayar payroll"
                  value={payStatusFilter}
                  onChange={(e) => {
                    setPayStatusFilter(e.target.value as 'all' | 'unpaid' | 'paid');
                    setCurrentPage(1);
                  }}
                  className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
                >
                  <option value="all">Semua status bayar</option>
                  <option value="unpaid">Belum dibayar</option>
                  <option value="paid">Dibayar</option>
                </select>
              </div>

              <div className="rounded-[10px] border border-border bg-card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                        <th className="h-11 px-4">Karyawan</th>
                        <th className="h-11 px-4 text-right whitespace-nowrap">Hadir</th>
                        <th className="h-11 px-4 text-right">Gross</th>
                        <th className="h-11 px-4 text-right">Net</th>
                        <th className="h-11 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {paginatedRecords.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-8 text-center text-sm text-muted-foreground"
                          >
                            Tidak ada record payroll yang cocok dengan filter.
                          </td>
                        </tr>
                      ) : (
                        paginatedRecords.map((rec) => (
                          <tr
                            key={rec.id}
                            onClick={() => onSelectRecord(rec)}
                            className={`cursor-pointer ${
                              selectedRecord?.id === rec.id
                                ? 'bg-accent/60'
                                : 'hover:bg-secondary/40'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <p className="font-medium">{rec.name_snapshot}</p>
                              <p className="text-xs text-muted-foreground">
                                {rec.employee_code_snapshot} · {rec.department_name_snapshot}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                              {rec.present_days} hr
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums">
                              {formatCurrency(rec.gross, activeCurrency)}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold tabular-nums">
                              <div>{formatCurrency(rec.net, activeCurrency)}</div>
                              {(() => {
                                const variance = getRecordVariance(rec);
                                if (!variance) return null;
                                return (
                                  <div className="mt-1 flex justify-end">
                                    <StatusChip
                                      variant={variance.isAnomaly ? 'badge' : 'subtle'}
                                      tone={variance.isAnomaly ? 'warning' : 'neutral'}
                                      label={`Δ ${variance.signedPctLabel} vs Periode Lalu`}
                                    />
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="px-4 py-3">
                              <StatusChip
                                label={rec.payment_status === 'paid' ? 'Dibayar' : 'Belum dibayar'}
                                tone={rec.payment_status === 'paid' ? 'success' : 'neutral'}
                              />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {filteredRecords.length > PAYROLL_PAGE_SIZE ? (
                  <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
                    <span>
                      Menampilkan {(safePage - 1) * PAYROLL_PAGE_SIZE + 1}–
                      {Math.min(safePage * PAYROLL_PAGE_SIZE, filteredRecords.length)} dari{' '}
                      {filteredRecords.length} karyawan
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      >
                        Sebelumnya
                      </Button>
                      <span className="tabular-nums">
                        Hal {safePage}/{totalPages}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={safePage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Berikutnya
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {selectedRecord ? (
              <PayrollRecordInspector
                activeCompanyId={activeCompanyId}
                selectedPeriod={selectedPeriod}
                selectedRecord={selectedRecord}
                selectedBreakdown={selectedBreakdown}
                selectedVariance={getRecordVariance(selectedRecord)}
                activeCurrency={activeCurrency}
                canManagePayroll={canManagePayroll}
                canApprovePayroll={canApprovePayroll}
                onDraftUpdated={async (updated) => {
                  onSelectRecord(updated);
                  await onReloadPeriodRecords(selectedPeriod);
                }}
                onMarkPaid={handleMarkPaid}
                onOpenPreview={handleOpenPreview}
                onError={onError}
                onToast={onToast}
              />
            ) : null}
          </div>
          )}
        </>
      ) : (
        <div className="rounded-[10px] border border-border bg-card p-8 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-accent text-primary">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-foreground">Belum ada periode payroll</h2>
            <p className="text-xs text-muted-foreground">
              Pastikan komponen gaji karyawan aktif sudah diatur, lalu pilih bulan kalender selesai
              dan klik Generate draft payroll untuk memulai perhitungan.
            </p>
          </div>
          {canManagePayroll ? (
            <div className="flex justify-center gap-2 pt-1">
              {!hasComponents ? (
                <Button variant="outline" size="sm" onClick={onSwitchToComponentsTab}>
                  Atur komponen gaji
                </Button>
              ) : (
                <Button size="sm" onClick={handleGenerateClick} disabled={isPeriodActionBusy}>
                  Generate draft payroll
                </Button>
              )}
            </div>
          ) : null}
        </div>
      )}

      <PayrollConfirmationModals
        monthInput={monthInput}
        showRegenerateConfirm={showRegenerateConfirm}
        generating={generating}
        onCancelRegenerate={() => setShowRegenerateConfirm(false)}
        onConfirmRegenerate={() => void executeGenerate()}
        showFinalizeConfirm={showFinalizeConfirm}
        finalizing={finalizing}
        selectedPeriod={selectedPeriod}
        recordsCount={records.length}
        totalNet={totalNet}
        activeCurrency={activeCurrency}
        entityName={activeCompanyName}
        onCancelFinalize={() => setShowFinalizeConfirm(false)}
        onConfirmFinalize={() => void handleFinalize()}
        previewUrl={previewUrl}
        selectedRecord={selectedRecord}
        selectedBreakdown={selectedBreakdown}
        selectedLineItems={previewLineItems}
        governanceMeta={governanceMeta}
        activeTimezone={activeTimezone}
        onClosePreview={handleClosePreview}
      />
    </div>
  );
}
