import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type {
  EmployeePayslip,
  PayrollPeriod,
  PayrollRecord,
  SalaryComponent,
} from '@/types/domain';

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

export function computePayrollBreakdown(input: {
  baseSalary: number;
  fixedAllowance: number;
  mealRate: number;
  presentDays: number;
  overtime: number;
  bonus: number;
  deduction: number;
}) {
  const mealTotal = Math.trunc(input.presentDays) * Math.trunc(input.mealRate);
  const gross =
    Math.trunc(input.baseSalary) +
    Math.trunc(input.fixedAllowance) +
    mealTotal +
    Math.trunc(input.overtime) +
    Math.trunc(input.bonus);
  const net = gross - Math.trunc(input.deduction);
  return { mealTotal, gross, net };
}

export async function listSalaryComponents(): Promise<SalaryComponent[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('salary_components')
    .select(
      'id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate, created_at, updated_at, employee:employees(id, employee_code, full_name)',
    )
    .order('effective_from', { ascending: false });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as unknown as SalaryComponent[];
}

export async function setSalaryComponent(input: {
  employeeId: string;
  effectiveFrom: string;
  baseSalary: number;
  fixedAllowance: number;
  mealRate: number;
}): Promise<SalaryComponent> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_set_salary_component', {
    p_employee_id: input.employeeId,
    p_effective_from: input.effectiveFrom,
    p_base_salary: input.baseSalary,
    p_fixed_allowance: input.fixedAllowance,
    p_meal_rate: input.mealRate,
  });

  if (error) throw new Error(mapServerError(error));
  return data as SalaryComponent;
}

export async function listPayrollPeriods(): Promise<PayrollPeriod[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('payroll_periods')
    .select('*')
    .order('period_start', { ascending: false });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as PayrollPeriod[];
}

export async function listPayrollRecordsByPeriod(
  periodId: string,
): Promise<PayrollRecord[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('payroll_records')
    .select('*')
    .eq('period_id', periodId)
    .order('employee_code_snapshot', { ascending: true });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as PayrollRecord[];
}

export async function generatePayroll(periodStart: string): Promise<PayrollPeriod> {
  const client = requireClient();
  const { data, error } = await client.rpc('generate_payroll', {
    p_period_start: periodStart,
  });

  if (error) throw new Error(mapServerError(error));
  return data as PayrollPeriod;
}

export async function updatePayrollDraft(input: {
  recordId: string;
  overtime: number;
  bonus: number;
  deduction: number;
}): Promise<PayrollRecord> {
  const client = requireClient();
  const { data, error } = await client.rpc('update_payroll_draft', {
    p_record_id: input.recordId,
    p_overtime: input.overtime,
    p_bonus: input.bonus,
    p_deduction: input.deduction,
  });

  if (error) throw new Error(mapServerError(error));
  return data as PayrollRecord;
}

export async function finalizePayroll(periodId: string): Promise<PayrollPeriod> {
  const client = requireClient();
  const { data, error } = await client.rpc('finalize_payroll', {
    p_period_id: periodId,
  });

  if (error) throw new Error(mapServerError(error));
  return data as PayrollPeriod;
}

export async function markPayrollPaid(recordId: string): Promise<PayrollRecord> {
  const client = requireClient();
  const { data, error } = await client.rpc('mark_payroll_paid', {
    p_record_id: recordId,
  });

  if (error) throw new Error(mapServerError(error));
  return data as PayrollRecord;
}

export async function getMyPayslips(): Promise<EmployeePayslip[]> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_my_payslips');
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as EmployeePayslip[];
}
