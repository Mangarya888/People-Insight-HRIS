import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type {
  BankBatchGenerateResult,
  BankBatchSourceType,
  ComputeStatutoryPeriodResult,
  EmployeeOffboardingSummary,
  EmployeePayslip,
  EmployeeTaxProfile,
  OffcycleGenerateResult,
  PayrollBankBatch,
  PayrollOffcycleItem,
  PayrollOffcycleRun,
  PayrollPeriod,
  PayrollRecord,
  PayrollRevisionItem,
  PayrollRevisionRun,
  PayrollStatutoryBreakdown,
  PtkpStatus,
  RevisionGenerateResult,
  RevisionType,
  SalaryComponent,
  SgResidencyStatus,
  StatutoryCountryCode,
  TaxMethod,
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

// ============================================================================
// G15-B.5: Prorata, Multi-Country Statutory, Off-Cycle, Revisions & Bank Batch
// ============================================================================

export async function listEmployeeTaxProfiles(
  companyId?: string | null,
): Promise<EmployeeTaxProfile[]> {
  const client = requireClient();
  let query = client
    .from('employee_tax_profiles')
    .select(
      '*, employee:employees(id, employee_code, full_name)',
    )
    .order('created_at', { ascending: true });

  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as unknown as EmployeeTaxProfile[];
}

export async function upsertEmployeeTaxProfile(input: {
  companyId: string;
  employeeId: string;
  countryCode: StatutoryCountryCode;
  ptkpStatus: PtkpStatus;
  taxMethod: TaxMethod;
  hasNpwp?: boolean;
  bpjsKesehatanActive?: boolean;
  bpjsTkActive?: boolean;
  jkkRiskRate?: number;
  sgResidencyStatus?: SgResidencyStatus;
  effectiveFrom?: string;
}): Promise<EmployeeTaxProfile> {
  const client = requireClient();
  const { data, error } = await client.rpc('upsert_employee_tax_profile', {
    p_company_id: input.companyId,
    p_employee_id: input.employeeId,
    p_country_code: input.countryCode,
    p_ptkp_status: input.ptkpStatus,
    p_tax_method: input.taxMethod,
    p_has_npwp: input.hasNpwp ?? true,
    p_bpjs_kesehatan_active: input.bpjsKesehatanActive ?? input.countryCode === 'ID',
    p_bpjs_tk_active: input.bpjsTkActive ?? input.countryCode === 'ID',
    p_jkk_risk_rate: input.jkkRiskRate ?? 0.0024,
    p_sg_residency_status: input.sgResidencyStatus ?? 'citizen',
    p_effective_from: input.effectiveFrom ?? '2025-01-01',
  });
  if (error) throw new Error(mapServerError(error));
  return data as EmployeeTaxProfile;
}

export async function listPayrollStatutoryBreakdowns(
  periodId: string,
): Promise<PayrollStatutoryBreakdown[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('payroll_statutory_breakdowns')
    .select('*')
    .eq('period_id', periodId);

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as PayrollStatutoryBreakdown[];
}

export async function getMyStatutoryBreakdown(
  payrollRecordId: string,
): Promise<PayrollStatutoryBreakdown | null> {
  const client = requireClient();
  const { data, error } = await client
    .from('payroll_statutory_breakdowns')
    .select('*')
    .eq('payroll_record_id', payrollRecordId)
    .maybeSingle();

  if (error) throw new Error(mapServerError(error));
  return (data as PayrollStatutoryBreakdown | null) ?? null;
}

export async function computePayrollPeriodStatutory(
  periodId: string,
): Promise<ComputeStatutoryPeriodResult> {
  const client = requireClient();
  const { data, error } = await client.rpc('compute_payroll_period_statutory', {
    p_period_id: periodId,
  });
  if (error) throw new Error(mapServerError(error));
  return data as ComputeStatutoryPeriodResult;
}

export async function listOffcycleRuns(
  companyId?: string | null,
): Promise<PayrollOffcycleRun[]> {
  const client = requireClient();
  let query = client
    .from('payroll_offcycle_runs')
    .select('*')
    .order('effective_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as PayrollOffcycleRun[];
}

export async function listOffcycleItems(runId: string): Promise<PayrollOffcycleItem[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('payroll_offcycle_items')
    .select('*')
    .eq('run_id', runId)
    .order('employee_code_snapshot', { ascending: true });
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as PayrollOffcycleItem[];
}

export async function generateThrOffcycleRun(input: {
  companyId: string;
  effectiveDate: string;
  idempotencyKey: string;
}): Promise<OffcycleGenerateResult> {
  const client = requireClient();
  const { data, error } = await client.rpc('generate_thr_offcycle_run', {
    p_company_id: input.companyId,
    p_effective_date: input.effectiveDate,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw new Error(mapServerError(error));
  return data as OffcycleGenerateResult;
}

export async function generateFinalSettlementRun(input: {
  companyId: string;
  offboardingId: string;
  idempotencyKey: string;
}): Promise<OffcycleGenerateResult> {
  const client = requireClient();
  const { data, error } = await client.rpc('generate_final_settlement_run', {
    p_company_id: input.companyId,
    p_offboarding_id: input.offboardingId,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw new Error(mapServerError(error));
  return data as OffcycleGenerateResult;
}

export async function finalizeOffcycleRun(runId: string): Promise<PayrollOffcycleRun> {
  const client = requireClient();
  const { data, error } = await client.rpc('finalize_offcycle_run', {
    p_run_id: runId,
  });
  if (error) throw new Error(mapServerError(error));
  return data as PayrollOffcycleRun;
}

export async function listExecutedOffboardings(
  companyId?: string | null,
): Promise<EmployeeOffboardingSummary[]> {
  const client = requireClient();
  let query = client
    .from('employee_offboardings')
    .select('id, company_id, employee_id, effective_date, reason, status, employee:employees(id, employee_code, full_name)')
    .eq('status', 'executed')
    .order('effective_date', { ascending: false });
  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as unknown as EmployeeOffboardingSummary[];
}

export async function listRevisionRuns(
  companyId?: string | null,
): Promise<PayrollRevisionRun[]> {
  const client = requireClient();
  let query = client
    .from('payroll_revision_runs')
    .select('*')
    .order('created_at', { ascending: false });
  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as PayrollRevisionRun[];
}

export async function listRevisionItems(
  revisionRunId: string,
): Promise<PayrollRevisionItem[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('payroll_revision_items')
    .select('*')
    .eq('revision_run_id', revisionRunId)
    .order('employee_code_snapshot', { ascending: true });
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as PayrollRevisionItem[];
}

export async function createPayrollRevisionRun(input: {
  companyId: string;
  sourcePeriodId: string;
  revisionType: RevisionType;
  reason: string;
  idempotencyKey: string;
  items: {
    employee_id: string;
    delta_gross: number;
    delta_deduction: number;
    note?: string;
  }[];
}): Promise<RevisionGenerateResult> {
  const client = requireClient();
  const { data, error } = await client.rpc('create_payroll_revision_run', {
    p_company_id: input.companyId,
    p_source_period_id: input.sourcePeriodId,
    p_revision_type: input.revisionType,
    p_reason: input.reason,
    p_idempotency_key: input.idempotencyKey,
    p_items: input.items,
  });
  if (error) throw new Error(mapServerError(error));
  return data as RevisionGenerateResult;
}

export async function approveAndFinalizeRevisionRun(
  revisionRunId: string,
): Promise<PayrollRevisionRun> {
  const client = requireClient();
  const { data, error } = await client.rpc('approve_and_finalize_revision_run', {
    p_revision_run_id: revisionRunId,
  });
  if (error) throw new Error(mapServerError(error));
  return data as PayrollRevisionRun;
}

export async function listBankBatches(
  companyId?: string | null,
): Promise<PayrollBankBatch[]> {
  const client = requireClient();
  let query = client
    .from('payroll_bank_batches')
    .select('*')
    .order('created_at', { ascending: false });
  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as PayrollBankBatch[];
}

export async function generateSyntheticBankBatch(input: {
  companyId: string;
  sourceType: BankBatchSourceType;
  sourceId: string;
  idempotencyKey: string;
}): Promise<BankBatchGenerateResult> {
  const client = requireClient();
  const { data, error } = await client.rpc('generate_synthetic_bank_batch', {
    p_company_id: input.companyId,
    p_source_type: input.sourceType,
    p_source_id: input.sourceId,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw new Error(mapServerError(error));
  return data as BankBatchGenerateResult;
}
