import * as payrollService from '@/features/payroll/payrollService';
import { formatCurrency } from '@/lib/format';
import { getPaginationMeta, MAX_ADMIN_PAGE_SIZE, mergeUniqueById } from '@/lib/pagination';
import type {
  Department,
  Employee,
  EmployeeCustomPayrollComponent,
  EmployeeOffboardingSummary,
  EmployeePayslip,
  EmployeeTaxProfile,
  PayrollBankBatch,
  PayrollComponentCalcMode,
  PayrollComponentCategory,
  PayrollComponentDefinition,
  PayrollOffcycleRun,
  PayrollPeriod,
  PayrollRecord,
  PayrollRevisionRun,
} from '@/types/domain';

export const MAX_COMPONENT_AMOUNT = 1_000_000_000;
export const MAX_CUSTOM_PAYROLL_AMOUNT_IDR = 10_000_000_000;
export const MAX_CUSTOM_PAYROLL_AMOUNT_SGD = 1_000_000;
export const HIGH_CUSTOM_PAYROLL_THRESHOLD_IDR = 100_000_000;
export const HIGH_CUSTOM_PAYROLL_THRESHOLD_SGD = 10_000;
export const CUSTOM_PAYROLL_POSITIVE_MSG =
  'Nominal harus lebih dari 0. Gunakan komponen bertipe Potongan untuk pengurangan.';
export const PAYROLL_PAGE_SIZE = 10;

const LOCKED_PAYROLL_PERIOD_STATUSES: ReadonlySet<string> = new Set(['finalized', 'paid']);

export function getMaxCustomPayrollAmount(currency: string): number {
  return currency.trim().toUpperCase() === 'SGD'
    ? MAX_CUSTOM_PAYROLL_AMOUNT_SGD
    : MAX_CUSTOM_PAYROLL_AMOUNT_IDR;
}

export function getCustomPayrollHighAmountThreshold(currency: string): number {
  return currency.trim().toUpperCase() === 'SGD'
    ? HIGH_CUSTOM_PAYROLL_THRESHOLD_SGD
    : HIGH_CUSTOM_PAYROLL_THRESHOLD_IDR;
}

export function sanitizeCustomPayrollAmountInput(
  raw: string,
  prevFormatted = '',
): { display: string; error: string | null } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { display: '', error: null };
  }

  // Never silently strip minus sign: surface an explicit negative-amount error.
  if (trimmed.includes('-')) {
    return { display: raw, error: CUSTOM_PAYROLL_POSITIVE_MSG };
  }

  if (trimmed.includes(',') || /[^\d.]/.test(trimmed)) {
    return {
      display: raw,
      error: 'Nominal komponen harus berupa bilangan bulat positif tanpa desimal.',
    };
  }

  if (trimmed.includes('.')) {
    const isExactThousandGroups = /^\d{1,3}(\.\d{3})+$/.test(trimmed);
    const prevHadDot = prevFormatted.includes('.');
    const isNaturalFormattedEdit =
      prevHadDot &&
      /^\d{1,4}(\.\d{2,4})+$/.test(trimmed) &&
      Math.abs(trimmed.length - prevFormatted.length) <= 1;

    if (!isExactThousandGroups && !isNaturalFormattedEdit) {
      return {
        display: raw,
        error: 'Nominal komponen harus berupa bilangan bulat positif tanpa desimal.',
      };
    }
  }

  return { display: formatThousandInput(trimmed), error: null };
}

export function validateCustomPayrollAmount(
  raw: string,
  currency: string,
): { value: number; error: string | null; requiresHighAmountConfirm: boolean } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return {
      value: 0,
      error: 'Nominal komponen wajib diisi.',
      requiresHighAmountConfirm: false,
    };
  }

  if (trimmed.includes('-')) {
    return {
      value: 0,
      error: CUSTOM_PAYROLL_POSITIVE_MSG,
      requiresHighAmountConfirm: false,
    };
  }

  if (trimmed.includes(',') || /[^\d.]/.test(trimmed)) {
    return {
      value: 0,
      error: 'Nominal komponen harus berupa bilangan bulat positif tanpa desimal.',
      requiresHighAmountConfirm: false,
    };
  }

  if (trimmed.includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(trimmed)) {
    return {
      value: 0,
      error: 'Nominal komponen harus berupa bilangan bulat positif tanpa desimal.',
      requiresHighAmountConfirm: false,
    };
  }

  const normalized = trimmed.replace(/\./g, '');
  if (!/^\d+$/.test(normalized)) {
    return {
      value: 0,
      error: 'Nominal komponen harus berupa bilangan bulat positif tanpa desimal.',
      requiresHighAmountConfirm: false,
    };
  }

  const maxCap = getMaxCustomPayrollAmount(currency);
  if (normalized.length > 15) {
    return {
      value: 0,
      error: `Nominal komponen melebihi batas maksimal (${formatCurrency(maxCap, currency)}).`,
      requiresHighAmountConfirm: false,
    };
  }

  const num = Number(normalized);
  if (!Number.isFinite(num) || !Number.isSafeInteger(num)) {
    return {
      value: 0,
      error: `Nominal komponen melebihi batas maksimal (${formatCurrency(maxCap, currency)}).`,
      requiresHighAmountConfirm: false,
    };
  }

  if (num <= 0) {
    return {
      value: 0,
      error: CUSTOM_PAYROLL_POSITIVE_MSG,
      requiresHighAmountConfirm: false,
    };
  }

  if (num > maxCap) {
    return {
      value: 0,
      error: `Nominal komponen melebihi batas maksimal (${formatCurrency(maxCap, currency)}).`,
      requiresHighAmountConfirm: false,
    };
  }

  const highThreshold = getCustomPayrollHighAmountThreshold(currency);
  return {
    value: num,
    error: null,
    requiresHighAmountConfirm: num > highThreshold,
  };
}

export function isCustomAssignmentPeriodLocked(
  assignment: Pick<EmployeeCustomPayrollComponent, 'target_period_start'>,
  periods: ReadonlyArray<Pick<PayrollPeriod, 'period_start' | 'status'>>,
): boolean {
  if (!assignment.target_period_start) return false;
  const targetMonth = assignment.target_period_start.slice(0, 7);
  return periods.some(
    (p) =>
      LOCKED_PAYROLL_PERIOD_STATUSES.has(String(p.status)) &&
      (p.period_start === assignment.target_period_start ||
        p.period_start.slice(0, 7) === targetMonth),
  );
}

export interface CustomPayrollComponentPreset {
  key: string;
  label: string;
  code: string;
  name: string;
  category: PayrollComponentCategory;
  calcMode: PayrollComponentCalcMode;
  isTaxable: boolean;
  isBpjsBasis: boolean;
  description: string;
}

export const CUSTOM_PAYROLL_PRESETS: ReadonlyArray<CustomPayrollComponentPreset> = [
  {
    key: 'tunjangan_jabatan',
    label: 'Tunjangan Jabatan',
    code: 'TUNJ_JABATAN',
    name: 'Tunjangan Jabatan',
    category: 'earning',
    calcMode: 'fixed',
    isTaxable: true,
    isBpjsBasis: true,
    description: 'Tunjangan rutin bulanan, objek PPh 21 & basis BPJS',
  },
  {
    key: 'komisi_penjualan',
    label: 'Komisi Penjualan',
    code: 'KOMISI_SALES',
    name: 'Komisi Penjualan',
    category: 'earning',
    calcMode: 'one_time',
    isTaxable: true,
    isBpjsBasis: false,
    description: 'Pendapatan insidental 1 bulan, objek PPh 21',
  },
  {
    key: 'subsidi_non_pajak',
    label: 'Subsidi Non-Pajak',
    code: 'SUBSIDI_NONPAJAK',
    name: 'Subsidi Non-Pajak',
    category: 'earning',
    calcMode: 'fixed',
    isTaxable: false,
    isBpjsBasis: false,
    description: 'Tunjangan tetap di luar objek PPh 21 & basis BPJS',
  },
  {
    key: 'potongan_kasbon',
    label: 'Potongan Kasbon',
    code: 'POT_KASBON',
    name: 'Potongan Kasbon',
    category: 'deduction',
    calcMode: 'one_time',
    isTaxable: false,
    isBpjsBasis: false,
    description: 'Potongan cicilan 1 bulan (terpisah dari PPh 21/BPJS)',
  },
  {
    key: 'potongan_koperasi',
    label: 'Potongan Koperasi',
    code: 'POT_KOPERASI',
    name: 'Potongan Koperasi',
    category: 'deduction',
    calcMode: 'fixed',
    isTaxable: false,
    isBpjsBasis: false,
    description: 'Potongan iuran rutin bulanan karyawan',
  },
];

export function monthInputToPeriodStart(monthInput: string): string | null {
  const trimmed = monthInput.trim();
  if (!/^\d{4}-\d{2}$/.test(trimmed)) return null;
  return `${trimmed}-01`;
}

export function formatCategoryLabel(category: PayrollComponentCategory): string {
  return category === 'earning' ? 'Pendapatan' : 'Potongan';
}

export function formatCalcModeLabel(calcMode: PayrollComponentCalcMode): string {
  switch (calcMode) {
    case 'fixed':
      return 'Tetap';
    case 'per_attendance':
      return 'Per Kehadiran';
    case 'one_time':
      return '1 Bulan';
  }
}

export async function fetchAllEmployeesPaginated(
  fetchPage: (page: number, pageSize: number) => Promise<Employee[]>,
): Promise<Employee[]> {
  const MAX_PAGES = 20;
  let all: Employee[] = [];

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const batch = await fetchPage(page, MAX_ADMIN_PAGE_SIZE);
    all = mergeUniqueById(all, batch);
    const meta = getPaginationMeta(batch);
    if (!meta.hasMore || batch.length === 0) {
      break;
    }
  }

  return all;
}

export async function callOptional<T>(invoke: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await invoke();
  } catch {
    return fallback;
  }
}

export interface PayrollExpansionBundle {
  taxProfiles: EmployeeTaxProfile[];
  offcycleRuns: PayrollOffcycleRun[];
  offboardings: EmployeeOffboardingSummary[];
  revisionRuns: PayrollRevisionRun[];
  bankBatches: PayrollBankBatch[];
  customDefinitions: PayrollComponentDefinition[];
  customAssignments: EmployeeCustomPayrollComponent[];
  departments: Department[];
}

export async function fetchPayrollExpansionBundle(
  companyId: string | null | undefined,
  canManagePayroll: boolean,
): Promise<PayrollExpansionBundle> {
  const [
    taxProfiles,
    offcycleRuns,
    offboardings,
    revisionRuns,
    bankBatches,
    customDefinitions,
    customAssignments,
    departments,
  ] = await Promise.all([
    callOptional(() => payrollService.listEmployeeTaxProfiles(companyId), [] as EmployeeTaxProfile[]),
    callOptional(() => payrollService.listOffcycleRuns(companyId), [] as PayrollOffcycleRun[]),
    callOptional(
      () => payrollService.listExecutedOffboardings(companyId),
      [] as EmployeeOffboardingSummary[],
    ),
    callOptional(() => payrollService.listRevisionRuns(companyId), [] as PayrollRevisionRun[]),
    callOptional(() => payrollService.listBankBatches(companyId), [] as PayrollBankBatch[]),
    canManagePayroll
      ? callOptional(
          () => payrollService.listPayrollComponentDefinitions(companyId),
          [] as PayrollComponentDefinition[],
        )
      : Promise.resolve([] as PayrollComponentDefinition[]),
    canManagePayroll
      ? callOptional(
          () => payrollService.listEmployeeCustomPayrollComponents(companyId),
          [] as EmployeeCustomPayrollComponent[],
        )
      : Promise.resolve([] as EmployeeCustomPayrollComponent[]),
    canManagePayroll
      ? callOptional(() => payrollService.listPayrollDepartments(companyId), [] as Department[])
      : Promise.resolve([] as Department[]),
  ]);

  return {
    taxProfiles,
    offcycleRuns,
    offboardings,
    revisionRuns,
    bankBatches,
    customDefinitions,
    customAssignments,
    departments,
  };
}

export const SALARY_INTEGER_VALIDATION_MSG =
  'Nominal gaji harus berupa bilangan bulat positif tanpa desimal.';

export function formatThousandInput(raw: string | number): string {
  const str = typeof raw === 'number' ? String(Math.trunc(raw)) : raw;
  const digits = str.replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Validates and formats integer salary inputs without silently stripping decimal points
 * (e.g. 8000000.55 -> 800.000.055) or flipping negative signs (e.g. -5000000 -> 5.000.000).
 */
export function sanitizeSalaryAmountInput(
  raw: string,
  prevFormatted = '',
): { display: string; error: string | null } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { display: '', error: null };
  }

  // Reject negative sign, comma decimals, or letters/symbols other than digits & dots
  if (trimmed.includes('-') || trimmed.includes(',') || /[^\d.]/.test(trimmed)) {
    return { display: raw, error: SALARY_INTEGER_VALIDATION_MSG };
  }

  if (trimmed.includes('.')) {
    const isExactThousandGroups = /^\d{1,3}(\.\d{3})+$/.test(trimmed);
    const prevHadDot = prevFormatted.includes('.');
    // Allow natural deletion/typing within an already thousand-formatted string (e.g. "8.000.000" -> "8.000.00" or "8.000.0000")
    const isNaturalFormattedEdit =
      prevHadDot &&
      /^\d{1,4}(\.\d{2,4})+$/.test(trimmed) &&
      Math.abs(trimmed.length - prevFormatted.length) <= 1;

    if (!isExactThousandGroups && !isNaturalFormattedEdit) {
      return { display: raw, error: SALARY_INTEGER_VALIDATION_MSG };
    }
  }

  return { display: formatThousandInput(trimmed), error: null };
}

export function parseNonNegativeInt(
  raw: string,
  label: string,
): { value: number; error: string | null } {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: 0, error: null };

  if (trimmed.includes('-') || trimmed.includes(',')) {
    return { value: 0, error: `${label} harus berupa bilangan bulat positif tanpa desimal.` };
  }

  if (trimmed.includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(trimmed)) {
    return { value: 0, error: `${label} harus berupa bilangan bulat positif tanpa desimal.` };
  }

  const normalized = trimmed.replace(/\./g, '');
  if (!/^\d+$/.test(normalized)) {
    return { value: 0, error: `${label} harus berupa bilangan bulat positif tanpa desimal.` };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { value: 0, error: `${label} harus berupa bilangan bulat positif tanpa desimal.` };
  }
  if (num < 0 || num > MAX_COMPONENT_AMOUNT) {
    return { value: 0, error: `${label} harus bernilai 0 s.d. 1.000.000.000.` };
  }
  return { value: num, error: null };
}

export interface PayrollFinalizeBlockState {
  blocked: boolean;
  code: 'stale' | 'maker_checker' | null;
  reason: string | null;
}

export function getPayrollFinalizeBlockReason(
  period: PayrollPeriod | null,
  currentUserId: string | null | undefined,
): PayrollFinalizeBlockState {
  if (!period || period.status !== 'draft') {
    return { blocked: false, code: null, reason: null };
  }
  if (period.is_stale) {
    return {
      blocked: true,
      code: 'stale',
      reason:
        'Data sumber berubah sejak perhitungan terakhir. Jalankan Hitung Ulang sebelum Finalisasi.',
    };
  }
  if (period.calculated_by && currentUserId && period.calculated_by === currentUserId) {
    return {
      blocked: true,
      code: 'maker_checker',
      reason:
        'Pemisahan tugas (Maker-Checker): penghitung payroll tidak dapat menyetujui/memfinalisasi periode yang sama. Gunakan akun Admin/Finance berizin lain.',
    };
  }
  return { blocked: false, code: null, reason: null };
}

export function toPayslipView(rec: PayrollRecord, period: PayrollPeriod): EmployeePayslip {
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
    custom_earning_total: rec.custom_earning_total,
    custom_deduction_total: rec.custom_deduction_total,
    statutory_deduction_total: rec.statutory_deduction_total,
    tax_allowance_total: rec.tax_allowance_total,
    manual_bonus: rec.manual_bonus,
    manual_deduction: rec.manual_deduction,
    bonus: rec.bonus,
    deduction: rec.deduction,
    gross: rec.gross,
    net: rec.net,
    payment_status: rec.payment_status,
    paid_at: rec.paid_at,
  };
}
