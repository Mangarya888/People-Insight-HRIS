import type { EmployeePayslip, PayrollPeriod, PayrollRecord } from '@/types/domain';

export const MAX_COMPONENT_AMOUNT = 1_000_000_000;
export const PAYROLL_PAGE_SIZE = 10;

export async function callOptional<T>(invoke: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await invoke();
  } catch {
    return fallback;
  }
}

export function formatThousandInput(raw: string | number): string {
  const str = typeof raw === 'number' ? String(Math.trunc(raw)) : raw;
  const digits = str.replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function parseNonNegativeInt(
  raw: string,
  label: string,
): { value: number; error: string | null } {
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
    bonus: rec.bonus,
    deduction: rec.deduction,
    gross: rec.gross,
    net: rec.net,
    payment_status: rec.payment_status,
    paid_at: rec.paid_at,
  };
}
