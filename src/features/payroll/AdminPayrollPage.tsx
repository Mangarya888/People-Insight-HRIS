import * as React from 'react';
import { Calculator, CheckCircle2, Download, Eye, Info, Lock, Search, Send, Wallet, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  getApprovalInstanceHistory,
  submitApprovalInstance,
} from '@/features/approvals/approvalEngineService';
import { useAuth } from '@/features/auth/useAuth';
import { listEmployees } from '@/features/employees/employeeService';
import * as payrollService from '@/features/payroll/payrollService';
import {
  PayrollBankBatchPanel,
  PayrollOffcyclePanel,
  PayrollRevisionPanel,
} from '@/features/payroll/PayrollExpansionPanels';
import {
  createPayslipPdfPreviewUrl,
  downloadPayslipPdf,
} from '@/features/payroll/payslipPdf';
import { usePermission } from '@/features/rbac/usePermission';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatCurrency, formatDateID } from '@/lib/format';
import type {
  ApprovalStepDecisionRow,
  Employee,
  EmployeeOffboardingSummary,
  EmployeePayslip,
  EmployeeTaxProfile,
  PayrollBankBatch,
  PayrollOffcycleRun,
  PayrollPeriod,
  PayrollRecord,
  PayrollRevisionRun,
  PayrollStatutoryBreakdown,
  SalaryComponent,
} from '@/types/domain';

const MAX_COMPONENT_AMOUNT = 1_000_000_000;
const PAGE_SIZE = 10;

async function callOptional<T>(invoke: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await invoke();
  } catch {
    return fallback;
  }
}

function formatThousandInput(raw: string | number): string {
  const str = typeof raw === 'number' ? String(Math.trunc(raw)) : raw;
  const digits = str.replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function parseNonNegativeInt(raw: string, label: string): { value: number; error: string | null } {
  const trimmed = raw.trim().replace(/\./g, '');
  if (trimmed === '') return { value: 0, error: null };
  if (!/^-?\d+$/.test(trimmed)) {
    return { value: 0, error: `${label} harus berupa bilangan bulat tanpa desimal.` };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { value: 0, error: `${label} harus berupa bilangan bulat tanpa desimal.` };
  }
  if (num < 0 || num > MAX_COMPONENT_AMOUNT) {
    return { value: 0, error: `${label} harus bernilai 0 s.d. 1.000.000.000.` };
  }
  return { value: num, error: null };
}

function toPayslipView(rec: PayrollRecord, period: PayrollPeriod): EmployeePayslip {
  return {
    id: rec.id,
    period_id: rec.period_id,
    period_start: period.period_start,
    period_end: period.period_end,
    finalized_at: period.finalized_at,
    employee_code_snapshot: rec.employee_code_snapshot,
    name_snapshot: rec.name_snapshot,
    department_name_snapshot: rec.department_name_snapshot,
    base_salary: rec.base_salary,
    fixed_allowance: rec.fixed_allowance,
    meal_rate: rec.meal_rate,
    present_days: rec.present_days,
    meal_total: rec.meal_total,
    overtime_auto: rec.overtime_auto,
    overtime_manual_adjustment: rec.overtime_manual_adjustment,
    overtime: rec.overtime,
    bonus: rec.bonus,
    deduction: rec.deduction,
    gross: rec.gross,
    net: rec.net,
    payment_status: rec.payment_status,
    paid_at: rec.paid_at,
  };
}

export function AdminPayrollPage() {
  const { activeCompanyId, companies, context } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeCurrency = activeCompany?.currency ?? 'IDR';
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';

  const canManagePayroll = usePermission('payroll.manage', 'any').allowed;
  const canApprovePayroll = usePermission('payroll.approve', 'any').allowed;

  const [tab, setTab] = React.useState<
    'periods' | 'components' | 'offcycle' | 'revisions' | 'bank_batches'
  >('periods');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [components, setComponents] = React.useState<SalaryComponent[]>([]);
  const [taxProfiles, setTaxProfiles] = React.useState<EmployeeTaxProfile[]>([]);
  const [periods, setPeriods] = React.useState<PayrollPeriod[]>([]);
  const [selectedPeriod, setSelectedPeriod] = React.useState<PayrollPeriod | null>(null);
  const [records, setRecords] = React.useState<PayrollRecord[]>([]);
  const [breakdowns, setBreakdowns] = React.useState<PayrollStatutoryBreakdown[]>([]);
  const [selectedRecord, setSelectedRecord] = React.useState<PayrollRecord | null>(null);
  const [approvalHistory, setApprovalHistory] = React.useState<ApprovalStepDecisionRow[]>([]);
  const [computingStatutory, setComputingStatutory] = React.useState(false);

  // G15-B.5 expansion collections
  const [offcycleRuns, setOffcycleRuns] = React.useState<PayrollOffcycleRun[]>([]);
  const [offboardings, setOffboardings] = React.useState<EmployeeOffboardingSummary[]>([]);
  const [revisionRuns, setRevisionRuns] = React.useState<PayrollRevisionRun[]>([]);
  const [bankBatches, setBankBatches] = React.useState<PayrollBankBatch[]>([]);

  // Search, filter & pagination for records
  const [searchQuery, setSearchQuery] = React.useState('');
  const [deptFilter, setDeptFilter] = React.useState('all');
  const [payStatusFilter, setPayStatusFilter] = React.useState<'all' | 'unpaid' | 'paid'>('all');
  const [currentPage, setCurrentPage] = React.useState(1);

  // Generate period input (YYYY-MM) + regenerate confirm (PAY-04)
  const [monthInput, setMonthInput] = React.useState('2026-11');
  const [generating, setGenerating] = React.useState(false);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = React.useState(false);

  // Enterprise Approval submit state
  const [submittingApproval, setSubmittingApproval] = React.useState(false);

  // Draft adjustment form
  const [adjOvertime, setAdjOvertime] = React.useState('0');
  const [adjBonus, setAdjBonus] = React.useState('0');
  const [adjDeduction, setAdjDeduction] = React.useState('0');
  const [savingDraft, setSavingDraft] = React.useState(false);

  // Finalize modal & PDF preview modal
  const [showFinalizeConfirm, setShowFinalizeConfirm] = React.useState(false);
  const [finalizing, setFinalizing] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);

  // Salary component form (starts empty/unselected to prevent accidental salary overwrites)
  const [compEmpId, setCompEmpId] = React.useState('');
  const [compMonth, setCompMonth] = React.useState('2026-11');
  const [compBase, setCompBase] = React.useState('');
  const [compFixed, setCompFixed] = React.useState('');
  const [compMeal, setCompMeal] = React.useState('');
  const [savingComp, setSavingComp] = React.useState(false);

  React.useEffect(() => {
    return () => {
      if (previewUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const loadPeriodRecords = React.useCallback(async (period: PayrollPeriod | null) => {
    if (!period) {
      setRecords([]);
      setBreakdowns([]);
      setSelectedRecord(null);
      setApprovalHistory([]);
      return;
    }
    const [recs, hist, statList] = await Promise.all([
      payrollService.listPayrollRecordsByPeriod(period.id),
      period.approval_instance_id
        ? getApprovalInstanceHistory(period.approval_instance_id).catch(
            () => [] as ApprovalStepDecisionRow[],
          )
        : Promise.resolve([] as ApprovalStepDecisionRow[]),
      callOptional(
        () => payrollService.listPayrollStatutoryBreakdowns(period.id),
        [] as PayrollStatutoryBreakdown[],
      ),
    ]);
    setRecords(recs);
    setBreakdowns(statList);
    setApprovalHistory(hist);
    setSelectedRecord((prev) => recs.find((r) => r.id === prev?.id) ?? recs[0] ?? null);
    setCurrentPage(1);
  }, []);

  const loadExpansionData = React.useCallback(async () => {
    const [taxVal, offVal, offbVal, revVal, bankVal] = await Promise.all([
      callOptional(
        () => payrollService.listEmployeeTaxProfiles(activeCompanyId),
        [] as EmployeeTaxProfile[],
      ),
      callOptional(
        () => payrollService.listOffcycleRuns(activeCompanyId),
        [] as PayrollOffcycleRun[],
      ),
      callOptional(
        () => payrollService.listExecutedOffboardings(activeCompanyId),
        [] as EmployeeOffboardingSummary[],
      ),
      callOptional(
        () => payrollService.listRevisionRuns(activeCompanyId),
        [] as PayrollRevisionRun[],
      ),
      callOptional(
        () => payrollService.listBankBatches(activeCompanyId),
        [] as PayrollBankBatch[],
      ),
    ]);
    setTaxProfiles(taxVal);
    setOffcycleRuns(offVal);
    setOffboardings(offbVal);
    setRevisionRuns(revVal);
    setBankBatches(bankVal);
  }, [activeCompanyId]);

  const loadAll = React.useCallback(async (preferredPeriodId?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [empRes, compRes, periodRes] = await Promise.allSettled([
        canManagePayroll ? listEmployees(activeCompanyId) : Promise.resolve([] as Employee[]),
        canManagePayroll ? payrollService.listSalaryComponents() : Promise.resolve([] as SalaryComponent[]),
        payrollService.listPayrollPeriods(),
      ]);

      const errors: string[] = [];

      if (empRes.status === 'fulfilled') {
        setEmployees(empRes.value);
        if (compEmpId && !empRes.value.some((e) => e.id === compEmpId)) {
          setCompEmpId('');
          setCompBase('');
          setCompFixed('');
          setCompMeal('');
        }
      } else {
        errors.push(
          empRes.reason instanceof Error ? empRes.reason.message : 'Gagal memuat daftar karyawan.',
        );
      }

      if (compRes.status === 'fulfilled') {
        setComponents(compRes.value);
      } else {
        errors.push(
          compRes.reason instanceof Error
            ? compRes.reason.message
            : 'Gagal memuat komponen gaji.',
        );
      }

      if (periodRes.status === 'fulfilled') {
        setPeriods(periodRes.value);
        const targetId = preferredPeriodId ?? selectedPeriod?.id;
        const activePer =
          periodRes.value.find((p) => p.id === targetId) ?? periodRes.value[0] ?? null;
        setSelectedPeriod(activePer);
        await loadPeriodRecords(activePer);
      } else {
        errors.push(
          periodRes.reason instanceof Error
            ? periodRes.reason.message
            : 'Gagal memuat periode payroll.',
        );
      }

      await loadExpansionData();

      if (errors.length > 0) {
        setErrorMsg(errors[0]);
      }
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal memuat data payroll.'));
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, canManagePayroll, compEmpId, loadExpansionData, loadPeriodRecords, selectedPeriod?.id]);

  React.useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanyId]);

  React.useEffect(() => {
    if (selectedRecord) {
      setAdjOvertime(String(selectedRecord.overtime));
      setAdjBonus(String(selectedRecord.bonus));
      setAdjDeduction(String(selectedRecord.deduction));
    }
  }, [selectedRecord]);

  const handleSelectPeriod = async (p: PayrollPeriod) => {
    setSelectedPeriod(p);
    await loadPeriodRecords(p);
  };

  const executeGenerate = async () => {
    setErrorMsg(null);
    setToastMsg(null);
    setShowRegenerateConfirm(false);
    setGenerating(true);
    try {
      const per = await payrollService.generatePayroll(`${monthInput}-01`);
      setSelectedPeriod(per);
      setToastMsg(`Draft payroll periode ${monthInput} berhasil di-generate.`);
      await loadAll(per.id);
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal generate payroll.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateClick = () => {
    if (!/^\d{4}-\d{2}$/.test(monthInput)) {
      setErrorMsg('Pilih bulan kalender terlebih dahulu.');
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

  const handleSubmitApproval = async () => {
    if (!selectedPeriod) return;
    setErrorMsg(null);
    setToastMsg(null);
    setSubmittingApproval(true);
    try {
      await submitApprovalInstance({
        moduleType: 'payroll',
        entityId: selectedPeriod.id,
        idempotencyKey: `payroll-submit-${selectedPeriod.id}-${Date.now()}`,
      });
      setToastMsg(
        `Periode ${selectedPeriod.period_start.slice(0, 7)} berhasil diajukan ke Enterprise Approval Engine (Finance Approver).`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal mengajukan persetujuan payroll.'));
    } finally {
      setSubmittingApproval(false);
    }
  };

  const handleSaveDraftAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;
    setErrorMsg(null);
    setToastMsg(null);

    const otParsed = parseNonNegativeInt(adjOvertime, 'Lembur');
    const bonusParsed = parseNonNegativeInt(adjBonus, 'Bonus');
    const dedParsed = parseNonNegativeInt(adjDeduction, 'Potongan');
    const firstErr = otParsed.error ?? bonusParsed.error ?? dedParsed.error;
    if (firstErr) {
      setErrorMsg(firstErr);
      return;
    }

    const minOtAuto = selectedRecord.overtime_auto ?? 0;
    if (otParsed.value < minOtAuto) {
      setErrorMsg(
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
      setErrorMsg('Potongan tidak boleh melebihi total gross (gaji bersih tidak boleh negatif).');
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
      setSelectedRecord(updated);
      setToastMsg(`Draft ${updated.name_snapshot} berhasil diperbarui.`);
      await loadPeriodRecords(selectedPeriod);
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menyimpan penyesuaian draft.'));
    } finally {
      setSavingDraft(false);
    }
  };

  const handleFinalize = async () => {
    if (!selectedPeriod) return;
    setErrorMsg(null);
    setFinalizing(true);
    try {
      const finalized = await payrollService.finalizePayroll(selectedPeriod.id);
      setShowFinalizeConfirm(false);
      setSelectedPeriod(finalized);
      setToastMsg('Periode payroll berhasil difinalisasi dan dipublikasikan ke karyawan.');
      await loadAll(finalized.id);
    } catch (err) {
      setShowFinalizeConfirm(false);
      setErrorMsg(mapFriendlyError(err, 'Gagal memfinalisasi payroll.'));
    } finally {
      setFinalizing(false);
    }
  };

  const handleMarkPaid = async (rec: PayrollRecord) => {
    setErrorMsg(null);
    try {
      await payrollService.markPayrollPaid(rec.id);
      setToastMsg(`Status pembayaran simulasi ${rec.name_snapshot} ditandai Dibayar.`);
      await loadPeriodRecords(selectedPeriod);
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal memperbarui status pembayaran.'));
    }
  };

  const handleSelectComponentEmployee = (nextEmpId: string) => {
    setCompEmpId(nextEmpId);
    setErrorMsg(null);
    if (!nextEmpId) {
      setCompBase('');
      setCompFixed('');
      setCompMeal('');
      return;
    }
    const latestComp = [...components]
      .filter((c) => c.employee_id === nextEmpId)
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
    if (latestComp) {
      setCompBase(formatThousandInput(latestComp.base_salary));
      setCompFixed(formatThousandInput(latestComp.fixed_allowance));
      setCompMeal(formatThousandInput(latestComp.meal_rate));
      if (latestComp.effective_from.length >= 7) {
        setCompMonth(latestComp.effective_from.slice(0, 7));
      }
    } else {
      setCompBase('');
      setCompFixed('');
      setCompMeal('');
    }
  };

  const handleSaveSalaryComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setToastMsg(null);
    if (!compEmpId || !/^\d{4}-\d{2}$/.test(compMonth)) {
      setErrorMsg('Pilih karyawan dan bulan efektif.');
      return;
    }
    if (compBase.trim() === '') {
      setErrorMsg('Gaji pokok wajib diisi.');
      return;
    }
    const baseParsed = parseNonNegativeInt(compBase, 'Gaji pokok');
    const fixedParsed = parseNonNegativeInt(compFixed, 'Tunjangan tetap');
    const mealParsed = parseNonNegativeInt(compMeal, 'Rate makan');
    const firstErr = baseParsed.error ?? fixedParsed.error ?? mealParsed.error;
    if (firstErr) {
      setErrorMsg(firstErr);
      return;
    }

    setSavingComp(true);
    try {
      await payrollService.setSalaryComponent({
        employeeId: compEmpId,
        effectiveFrom: `${compMonth}-01`,
        baseSalary: baseParsed.value,
        fixedAllowance: fixedParsed.value,
        mealRate: mealParsed.value,
      });
      setToastMsg('Komponen gaji berhasil disimpan.');
      await loadAll();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menyimpan komponen gaji.'));
    } finally {
      setSavingComp(false);
    }
  };

  const breakdownByRecordId = React.useMemo(() => {
    const map = new Map<string, PayrollStatutoryBreakdown>();
    for (const b of breakdowns) {
      map.set(b.payroll_record_id, b);
    }
    return map;
  }, [breakdowns]);

  const selectedBreakdown = selectedRecord ? breakdownByRecordId.get(selectedRecord.id) ?? null : null;

  const finalizedPeriods = React.useMemo(
    () => periods.filter((p) => p.status === 'finalized'),
    [periods],
  );
  const finalizedOffcycleRuns = React.useMemo(
    () => offcycleRuns.filter((r) => r.status === 'finalized'),
    [offcycleRuns],
  );
  const finalizedRevisions = React.useMemo(
    () => revisionRuns.filter((r) => r.status === 'finalized'),
    [revisionRuns],
  );

  const handleComputeStatutory = async () => {
    if (!selectedPeriod || typeof payrollService.computePayrollPeriodStatutory !== 'function') {
      return;
    }
    setErrorMsg(null);
    setToastMsg(null);
    setComputingStatutory(true);
    try {
      const res = await payrollService.computePayrollPeriodStatutory(selectedPeriod.id);
      setToastMsg(
        `Prorata & statutory selesai (${res.records_computed} karyawan · Potongan karyawan ${formatCurrency(res.total_employee_statutory, activeCurrency)} · Kontribusi perusahaan ${formatCurrency(res.total_employer_statutory, activeCurrency)}).`,
      );
      await loadPeriodRecords(selectedPeriod);
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menghitung prorata & statutory.'));
    } finally {
      setComputingStatutory(false);
    }
  };

  const handleOpenPreview = () => {
    if (!selectedRecord || !selectedPeriod) return;
    if (previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrl);
    }
    const slip = toPayslipView(selectedRecord, selectedPeriod);
    setPreviewUrl(
      selectedBreakdown
        ? createPayslipPdfPreviewUrl(slip, activeCurrency, selectedBreakdown)
        : createPayslipPdfPreviewUrl(slip, activeCurrency),
    );
  };

  const handleClosePreview = () => {
    if (previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
  };

  // Aggregations & department breakdown (Section 3G)
  const totalGross = records.reduce((sum, r) => sum + r.gross, 0);
  const totalNet = records.reduce((sum, r) => sum + r.net, 0);
  const totalAllowances = records.reduce(
    (sum, r) => sum + r.fixed_allowance + r.meal_total + r.overtime + r.bonus,
    0,
  );
  const totalDeductions = records.reduce((sum, r) => sum + r.deduction, 0);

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

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = filteredRecords.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const latestApprovalAction = approvalHistory[approvalHistory.length - 1]?.action ?? null;

  return (
    <AppShell role="admin" pageTitle="Payroll">
      <div className="space-y-5">
        <PageHeader
          title="Payroll"
          description={`Simulasi penggajian multi-entitas (${activeCurrency} · ${activeTimezone}) — non-filing & tanpa transfer bank riil.`}
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {toastMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {toastMsg}
          </div>
        ) : null}

        {/* 4-Step Beginner-Friendly Payroll Workflow Bar */}
        <ol
          aria-label="Alur 4 langkah proses payroll"
          className="grid grid-cols-1 gap-2 rounded-[10px] border border-border bg-card p-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {[
            {
              step: 1,
              title: 'Komponen & Pajak',
              done: components.length > 0,
              desc: 'Isi gaji pokok & profil PTKP',
            },
            {
              step: 2,
              title: 'Generate Draft',
              done: Boolean(selectedPeriod),
              desc: 'Rekap hadir & lembur bulan selesai',
            },
            {
              step: 3,
              title: 'Hitung PPh 21 TER & BPJS',
              done: breakdowns.length > 0,
              desc: 'Kalkulasi prorata & potongan resmi',
            },
            {
              step: 4,
              title: 'Finalisasi & Slip PDF',
              done: selectedPeriod?.status === 'finalized',
              desc: 'Kunci angka & terbitkan slip gaji',
            },
          ].map((wf) => (
            <li
              key={wf.step}
              className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs ${
                wf.done
                  ? 'border-[var(--success-border)] bg-[var(--success-bg)]/45'
                  : 'border-border bg-secondary/35'
              }`}
            >
              {wf.done ? (
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success-text)]"
                  aria-hidden="true"
                />
              ) : (
                <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground tabular-nums">
                  {wf.step}
                </span>
              )}
              <div className="min-w-0">
                <p className="font-semibold text-foreground">
                  {wf.step}. {wf.title}
                </p>
                <p className="text-[11px] text-muted-foreground">{wf.desc}</p>
              </div>
            </li>
          ))}
        </ol>

        <div
          className="border-b border-border flex gap-5 overflow-x-auto whitespace-nowrap"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'periods'}
            onClick={() => setTab('periods')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'periods'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Periode payroll
          </button>
          {canManagePayroll ? (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'components'}
              onClick={() => setTab('components')}
              className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
                tab === 'components'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Komponen gaji ({components.length})
            </button>
          ) : null}
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'offcycle'}
            onClick={() => setTab('offcycle')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'offcycle'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Off-Cycle ({offcycleRuns.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'revisions'}
            onClick={() => setTab('revisions')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'revisions'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Revisi Terkontrol ({revisionRuns.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'bank_batches'}
            onClick={() => setTab('bank_batches')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'bank_batches'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Bank Batch CSV ({bankBatches.length})
          </button>
        </div>

        {loading ? (
          <div
            className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground"
            aria-busy="true"
          >
            Memuat data payroll…
          </div>
        ) : tab === 'periods' ? (
          <div className="space-y-5">
            <div className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-2.5 text-xs text-[var(--info-text)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Setelah draft dibuat, klik <strong>Hitung Prorata &amp; Statutory</strong> untuk
                menghitung otomatis{' '}
                {activeCurrency === 'IDR' ? 'PPh 21 TER & BPJS' : 'SG Statutory Sim'}{' '}
                sesuai masa aktif kontrak karyawan sebelum mengajukan persetujuan finalisasi.
              </p>
            </div>
            {/* Generate, Statutory Compute, Approval Submit & Finalize Toolbar */}
            {canManagePayroll || (canApprovePayroll && selectedPeriod?.status === 'draft') ? (
              <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-4">
                {canManagePayroll ? (
                  <>
                    <div className="space-y-1">
                      <label htmlFor="pay-month" className="text-xs font-medium text-foreground">
                        Bulan kalender selesai ({activeTimezone})
                      </label>
                      <Input
                        id="pay-month"
                        type="month"
                        value={monthInput}
                        onChange={(e) => setMonthInput(e.target.value)}
                        className="w-full sm:w-44"
                      />
                    </div>
                    <Button onClick={handleGenerateClick} disabled={generating}>
                      {generating ? 'Memproses…' : 'Generate draft payroll'}
                    </Button>
                    {selectedPeriod &&
                    selectedPeriod.status === 'draft' &&
                    records.length > 0 ? (
                      <Button
                        variant="outline"
                        onClick={() => void handleComputeStatutory()}
                        disabled={computingStatutory}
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
                        disabled={submittingApproval}
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        {submittingApproval ? 'Mengajukan…' : 'Ajukan persetujuan'}
                      </Button>
                    ) : null}
                  </>
                ) : null}
                {canApprovePayroll && selectedPeriod && selectedPeriod.status === 'draft' ? (
                  <Button
                    variant="outline"
                    onClick={() => setShowFinalizeConfirm(true)}
                    disabled={records.length === 0}
                  >
                    Finalisasi periode
                  </Button>
                ) : null}
              </div>
            ) : null}

            {periods.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {periods.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void handleSelectPeriod(p)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      selectedPeriod?.id === p.id
                        ? 'border-primary bg-accent text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {p.period_start.slice(0, 7)} ({p.status === 'finalized' ? 'Final' : 'Draft'})
                  </button>
                ))}
              </div>
            ) : null}

            {selectedPeriod ? (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <MetricCard
                    label="Periode dipilih"
                    value={selectedPeriod.period_start.slice(0, 7)}
                    helper={`Status: ${selectedPeriod.status === 'finalized' ? 'Final (immutable)' : 'Draft'}`}
                  />
                  <MetricCard
                    label="Total gross"
                    value={formatCurrency(totalGross, activeCurrency)}
                    helper={`${records.length} karyawan eligible`}
                  />
                  <MetricCard
                    label="Total tunjangan"
                    value={formatCurrency(totalAllowances, activeCurrency)}
                    helper="Tetap, makan, lembur & bonus"
                  />
                  <MetricCard
                    label="Total potongan"
                    value={formatCurrency(totalDeductions, activeCurrency)}
                    helper="Potongan simulasi manual"
                  />
                  <MetricCard
                    label="Total net"
                    value={formatCurrency(totalNet, activeCurrency)}
                    helper={`Integer ${activeCurrency}`}
                  />
                </div>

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

                {/* Payroll by Department summary */}
                {departmentSummary.length > 0 ? (
                  <section className="rounded-[10px] border border-border bg-card p-4 space-y-2.5">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Ringkasan per Departemen ({activeCurrency})
                    </h2>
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
                  </section>
                ) : null}

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-7 space-y-3">
                    {/* Search & Filter Toolbar */}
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
                              <th className="h-11 px-4 text-right">Hadir</th>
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
                                  onClick={() => setSelectedRecord(rec)}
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
                                  <td className="px-4 py-3 text-right tabular-nums">
                                    {rec.present_days} hr
                                  </td>
                                  <td className="px-4 py-3 text-right tabular-nums">
                                    {formatCurrency(rec.gross, activeCurrency)}
                                  </td>
                                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                                    {formatCurrency(rec.net, activeCurrency)}
                                  </td>
                                  <td className="px-4 py-3">
                                    <StatusChip
                                      label={
                                        rec.payment_status === 'paid' ? 'Dibayar' : 'Belum dibayar'
                                      }
                                      tone={rec.payment_status === 'paid' ? 'success' : 'neutral'}
                                    />
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>

                      {filteredRecords.length > PAGE_SIZE ? (
                        <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
                          <span>
                            Menampilkan {(safePage - 1) * PAGE_SIZE + 1}–
                            {Math.min(safePage * PAGE_SIZE, filteredRecords.length)} dari{' '}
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
                    <aside className="lg:col-span-5 rounded-[10px] border border-border bg-card p-5 space-y-4 h-fit">
                      <div className="flex items-start justify-between border-b border-border pb-3">
                        <div>
                          <h2 className="text-base font-semibold text-foreground">
                            {selectedRecord.name_snapshot}
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            {selectedRecord.employee_code_snapshot} ·{' '}
                            {formatDateID(selectedPeriod.period_start)} –{' '}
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
                          <dd className="tabular-nums">
                            {formatCurrency(selectedRecord.bonus, activeCurrency)}
                          </dd>
                        </div>
                        <div className="flex justify-between border-t border-border pt-2 font-medium">
                          <dt>Total gross</dt>
                          <dd className="tabular-nums">
                            {formatCurrency(selectedRecord.gross, activeCurrency)}
                          </dd>
                        </div>
                        <div className="flex justify-between text-[var(--danger-text)]">
                          <dt>Potongan</dt>
                          <dd className="tabular-nums">
                            -{formatCurrency(selectedRecord.deduction, activeCurrency)}
                          </dd>
                        </div>
                        <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
                          <dt>Gaji bersih (Net)</dt>
                          <dd className="tabular-nums">
                            {formatCurrency(selectedRecord.net, activeCurrency)}
                          </dd>
                        </div>
                      </dl>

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
                              Prorata {selectedBreakdown.active_contract_days}/
                              {selectedBreakdown.total_period_days} hr (
                              {(Number(selectedBreakdown.prorata_factor) * 100).toFixed(1)}%)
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
                                    {formatCurrency(
                                      selectedBreakdown.total_employer_statutory,
                                      activeCurrency,
                                    )}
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
                                <label
                                  htmlFor="adj-bonus"
                                  className="text-[11px] text-muted-foreground"
                                >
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
                                <label
                                  htmlFor="adj-ded"
                                  className="text-[11px] text-muted-foreground"
                                >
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
                            <Button
                              type="submit"
                              size="sm"
                              className="w-full"
                              disabled={savingDraft}
                            >
                              {savingDraft ? 'Menghitung…' : 'Simpan penyesuaian'}
                            </Button>
                          </form>
                        ) : null
                      ) : (
                        <div className="space-y-2 border-t border-border pt-4">
                          {selectedRecord.payment_status === 'unpaid' && canApprovePayroll ? (
                            <Button
                              size="sm"
                              className="w-full"
                              onClick={() => void handleMarkPaid(selectedRecord)}
                            >
                              Tandai dibayar (simulasi)
                            </Button>
                          ) : null}
                          <div className="grid grid-cols-2 gap-2">
                            <Button variant="outline" size="sm" onClick={handleOpenPreview}>
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              Pratinjau PDF
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                const slip = toPayslipView(selectedRecord, selectedPeriod);
                                if (selectedBreakdown) {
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
                  ) : null}
                </div>
              </>
            ) : (
              <div className="rounded-[10px] border border-border bg-card p-8 text-center space-y-3">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-accent text-primary">
                  <Wallet className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h2 className="text-base font-semibold text-foreground">
                    Belum ada periode payroll
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Pastikan komponen gaji karyawan aktif sudah diatur, lalu pilih bulan kalender
                    selesai dan klik Generate draft payroll untuk memulai perhitungan.
                  </p>
                </div>
                {canManagePayroll ? (
                  <div className="flex justify-center gap-2 pt-1">
                    {components.length === 0 ? (
                      <Button variant="outline" size="sm" onClick={() => setTab('components')}>
                        Atur komponen gaji
                      </Button>
                    ) : (
                      <Button size="sm" onClick={handleGenerateClick} disabled={generating}>
                        Generate draft payroll
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        ) : tab === 'components' ? (
          <div className="space-y-6">
          <div className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-2.5 text-xs text-[var(--info-text)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Tetapkan gaji pokok, tunjangan tetap, dan uang makan per kehadiran di sini; tarif{' '}
              {activeCurrency === 'IDR' ? 'PPh 21 TER & BPJS' : 'SG Statutory Sim'} otomatis
              mengikuti profil pajak masing-masing karyawan.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSaveSalaryComponent}
              className="lg:col-span-5 rounded-[10px] border border-border bg-card p-5 space-y-4 h-fit"
            >
              <h2 className="text-base font-semibold text-foreground">
                Atur komponen gaji ({activeCurrency})
              </h2>
              <div className="space-y-1">
                <label htmlFor="comp-emp" className="text-xs font-medium text-foreground">
                  Karyawan
                </label>
                <select
                  id="comp-emp"
                  value={compEmpId}
                  onChange={(e) => handleSelectComponentEmployee(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">
                    {employees.length === 0 ? 'Belum ada data karyawan' : '-- Pilih karyawan --'}
                  </option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employee_code} · {emp.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="comp-month" className="text-xs font-medium text-foreground">
                  Berlaku mulai (tanggal 1 bulan)
                </label>
                <Input
                  id="comp-month"
                  type="month"
                  value={compMonth}
                  onChange={(e) => setCompMonth(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="comp-base" className="text-xs font-medium text-foreground">
                  Gaji pokok ({activeCurrency})
                </label>
                <Input
                  id="comp-base"
                  type="text"
                  inputMode="numeric"
                  placeholder="mis. 7.500.000"
                  className="tabular-nums"
                  value={compBase}
                  onChange={(e) => setCompBase(formatThousandInput(e.target.value))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="comp-fixed" className="text-xs font-medium text-foreground">
                    Tunjangan tetap
                  </label>
                  <Input
                    id="comp-fixed"
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    className="tabular-nums"
                    value={compFixed}
                    onChange={(e) => setCompFixed(formatThousandInput(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="comp-meal" className="text-xs font-medium text-foreground">
                    Rate makan / hadir
                  </label>
                  <Input
                    id="comp-meal"
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    className="tabular-nums"
                    value={compMeal}
                    onChange={(e) => setCompMeal(formatThousandInput(e.target.value))}
                  />
                </div>
              </div>
              <Button type="submit" className="w-full" disabled={savingComp || !compEmpId}>
                {savingComp ? 'Menyimpan…' : 'Simpan komponen'}
              </Button>
            </form>

            <div className="lg:col-span-7 rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                      <th className="h-11 px-4">Karyawan</th>
                      <th className="h-11 px-4">Efektif</th>
                      <th className="h-11 px-4 text-right">Pokok</th>
                      <th className="h-11 px-4 text-right">Tetap</th>
                      <th className="h-11 px-4 text-right">Makan/hr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {components.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-sm text-muted-foreground"
                        >
                          Belum ada komponen gaji terdaftar.
                        </td>
                      </tr>
                    ) : (
                      components.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-3 font-medium">
                            {c.employee?.full_name ?? '—'}{' '}
                            <span className="text-xs text-muted-foreground">
                              ({c.employee?.employee_code ?? '—'})
                            </span>
                          </td>
                          <td className="px-4 py-3 tabular-nums">{c.effective_from}</td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatCurrency(c.base_salary, activeCurrency)}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatCurrency(c.fixed_allowance, activeCurrency)}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatCurrency(c.meal_rate, activeCurrency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {taxProfiles.length > 0 ? (
            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="border-b border-border bg-secondary/40 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Profil Pajak &amp; Statutory Sintetis ({taxProfiles.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                      <th className="h-10 px-4">Karyawan</th>
                      <th className="h-10 px-4">Yurisdiksi</th>
                      <th className="h-10 px-4">PTKP / Residensi</th>
                      <th className="h-10 px-4">Metode Pajak</th>
                      <th className="h-10 px-4">
                        {activeCurrency === 'IDR' ? 'BPJS Kesehatan & TK' : 'Skema Statutory'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {taxProfiles.map((tp) => (
                      <tr key={tp.id}>
                        <td className="px-4 py-2.5 font-medium">
                          {tp.employee?.full_name ?? '—'}{' '}
                          <span className="text-xs text-muted-foreground">
                            ({tp.employee?.employee_code ?? '—'})
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusChip label={tp.country_code} tone="info" />
                        </td>
                        <td className="px-4 py-2.5 tabular-nums">
                          {tp.country_code === 'SG' && activeCurrency !== 'IDR'
                            ? tp.sg_residency_status.toUpperCase()
                            : tp.ptkp_status}
                        </td>
                        <td className="px-4 py-2.5">{tp.tax_method}</td>
                        <td className="px-4 py-2.5 text-xs text-muted-foreground">
                          {tp.country_code === 'SG' && activeCurrency !== 'IDR'
                            ? 'SG Statutory Sim'
                            : `${tp.bpjs_kesehatan_active ? 'Kes' : '—'} · ${tp.bpjs_tk_active ? 'TK' : '—'}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
          </div>
        ) : tab === 'offcycle' ? (
          <PayrollOffcyclePanel
            companyId={activeCompanyId ?? null}
            currency={activeCurrency}
            canManage={canManagePayroll}
            canApprove={canApprovePayroll}
            runs={offcycleRuns}
            offboardings={offboardings}
            onRefresh={loadExpansionData}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : tab === 'revisions' ? (
          <PayrollRevisionPanel
            companyId={activeCompanyId ?? null}
            currency={activeCurrency}
            currentUserId={context?.user_id ?? null}
            canManage={canManagePayroll}
            canApprove={canApprovePayroll}
            finalizedPeriods={finalizedPeriods}
            revisions={revisionRuns}
            onRefresh={loadExpansionData}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : (
          <PayrollBankBatchPanel
            companyId={activeCompanyId ?? null}
            currency={activeCurrency}
            canManage={canManagePayroll}
            canApprove={canApprovePayroll}
            finalizedPeriods={finalizedPeriods}
            finalizedOffcycleRuns={finalizedOffcycleRuns}
            finalizedRevisions={finalizedRevisions}
            batches={bankBatches}
            onRefresh={loadExpansionData}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        )}

        {/* Regenerate Draft Confirmation Dialog (PAY-04) */}
        {showRegenerateConfirm ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi generate ulang draft payroll"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg">
              <h2 className="text-lg font-semibold text-foreground">
                Generate ulang draft periode {monthInput}?
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Periode draft <strong>{monthInput}</strong> sudah ada. Generate ulang akan
                menghitung ulang rekap kehadiran, komponen gaji aktif, dan lembur otomatis dari
                database serta <strong>mereset seluruh penyesuaian manual</strong> (bonus, lembur
                manual, potongan) pada draft ini.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowRegenerateConfirm(false)}
                  disabled={generating}
                >
                  Batal
                </Button>
                <Button onClick={() => void executeGenerate()} disabled={generating}>
                  {generating ? 'Memproses…' : 'Ya, generate ulang'}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Finalize Confirmation Dialog */}
        {showFinalizeConfirm && selectedPeriod ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi finalisasi payroll"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg">
              <h2 className="text-lg font-semibold text-foreground">
                Finalisasi periode {selectedPeriod.period_start.slice(0, 7)}?
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Finalisasi memvalidasi ulang komponen gaji &amp; lembur, mengunci nilai secara
                immutable, dan memublikasikan slip ke <strong>{records.length} karyawan</strong>{' '}
                dengan total net{' '}
                <strong className="tabular-nums">
                  {formatCurrency(totalNet, activeCurrency)}
                </strong>
                . Record final tidak dapat diedit ulang.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowFinalizeConfirm(false)}
                  disabled={finalizing}
                >
                  Batal
                </Button>
                <Button onClick={() => void handleFinalize()} disabled={finalizing}>
                  {finalizing ? 'Memfinalisasi…' : 'Ya, finalisasi'}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Payslip PDF Preview Modal */}
        {previewUrl && selectedRecord && selectedPeriod ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pratinjau slip gaji PDF"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          >
            <div className="flex h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">
                  Pratinjau Slip Gaji · {selectedRecord.name_snapshot} (
                  {selectedPeriod.period_start.slice(0, 7)} · {activeCurrency})
                </h2>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      const slip = toPayslipView(selectedRecord, selectedPeriod);
                      if (selectedBreakdown) {
                        downloadPayslipPdf(slip, activeCurrency, selectedBreakdown);
                      } else {
                        downloadPayslipPdf(slip, activeCurrency);
                      }
                    }}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Unduh PDF
                  </Button>
                  <button
                    type="button"
                    aria-label="Tutup pratinjau PDF"
                    onClick={handleClosePreview}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <iframe
                title="Pratinjau Slip Gaji PDF"
                src={previewUrl}
                className="h-full w-full flex-1 bg-white"
              />
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
