import { getPaginationMeta, MAX_ADMIN_PAGE_SIZE, mergeUniqueById } from '@/lib/pagination';
import type {
  Employee,
  EmployeePayslip,
  PayrollComponentCalcMode,
  PayrollComponentCategory,
  PayrollPeriod,
  PayrollRecord,
} from '@/types/domain';

export const MAX_COMPONENT_AMOUNT = 1_000_000_000;
export const PAYROLL_PAGE_SIZE = 10;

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
