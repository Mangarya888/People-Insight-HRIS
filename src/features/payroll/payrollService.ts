import { listEmployees } from '@/features/employees/employeeService';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { getPaginationMeta, MAX_ADMIN_PAGE_SIZE, mergeUniqueById } from '@/lib/pagination';
import {
  buildQueryCacheKey,
  fetchWithSwrCache,
  invalidateQueryCache,
} from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  BankBatchGenerateResult,
  BankBatchSourceType,
  BulkAssignCustomComponentResult,
  ComputeStatutoryPeriodResult,
  Department,
  Employee,
  EmployeeCustomPayrollComponent,
  EmployeeOffboardingSummary,
  EmployeePayslip,
  EmployeeTaxProfile,
  OffcycleGenerateResult,
  PayrollBankBatch,
  PayrollComponentCalcMode,
  PayrollComponentCategory,
  PayrollComponentDefinition,
  PayrollOffcycleItem,
  PayrollOffcycleRun,
  PayrollPeriod,
  PayrollPeriodGovernanceMeta,
  PayrollRecord,
  PayrollRecordLineItem,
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

export async function listSalaryComponents(): Promise<SalaryComponent[]> {
  const cacheKey = buildQueryCacheKey(null, 'salary_components:all');
  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('salary_components')
      .select(
        'id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate, created_at, updated_at, employee:employees(id, employee_code, full_name)',
      )
      .order('effective_from', { ascending: false });

    if (error) throw new Error(mapFriendlyError(error));
    return (data ?? []) as unknown as SalaryComponent[];
  });
}

export async function setSalaryComponent(input: {
  employeeId: string;
  effectiveFrom: string;
  baseSalary: number;
  fixedAllowance: number;
  mealRate: number;
}): Promise<SalaryComponent> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_set_salary_component', {
    p_employee_id: input.employeeId,
    p_effective_from: input.effectiveFrom,
    p_base_salary: input.baseSalary,
    p_fixed_allowance: input.fixedAllowance,
    p_meal_rate: input.mealRate,
  });

  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('salary_components');
  return data as SalaryComponent;
}

export async function listPayrollPeriods(): Promise<PayrollPeriod[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('payroll_periods')
    .select('*')
    .order('period_start', { ascending: false });

  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollPeriod[];
}

export async function getPayrollPeriodGovernanceMeta(
  periodIds: string[],
): Promise<PayrollPeriodGovernanceMeta[]> {
  if (!periodIds || periodIds.length === 0) return [];
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_payroll_period_governance_meta', {
    p_period_ids: periodIds,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return (Array.isArray(data) ? data : []) as PayrollPeriodGovernanceMeta[];
}

export async function listPayrollRecordsByPeriod(
  periodId: string,
): Promise<PayrollRecord[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('payroll_records')
    .select('*')
    .eq('period_id', periodId)
    .order('employee_code_snapshot', { ascending: true });

  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollRecord[];
}

export async function generatePayroll(periodStart: string): Promise<PayrollPeriod> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('generate_payroll', {
    p_period_start: periodStart,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as PayrollPeriod;
}

export async function updatePayrollDraft(input: {
  recordId: string;
  overtime: number;
  bonus: number;
  deduction: number;
}): Promise<PayrollRecord> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('update_payroll_draft', {
    p_record_id: input.recordId,
    p_overtime: input.overtime,
    p_bonus: input.bonus,
    p_deduction: input.deduction,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as PayrollRecord;
}

export async function finalizePayroll(periodId: string): Promise<PayrollPeriod> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('finalize_payroll', {
    p_period_id: periodId,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as PayrollPeriod;
}

export async function markPayrollPaid(recordId: string): Promise<PayrollRecord> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('mark_payroll_paid', {
    p_record_id: recordId,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as PayrollRecord;
}

export async function getMyPayslips(): Promise<EmployeePayslip[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_my_payslips');
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as EmployeePayslip[];
}

// ============================================================================
// G15-B.5: Prorata, Multi-Country Statutory, Off-Cycle, Revisions & Bank Batch
// ============================================================================

export async function listEmployeeTaxProfiles(
  companyId?: string | null,
): Promise<EmployeeTaxProfile[]> {
  const client = requireSupabaseClient();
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
  if (error) throw new Error(mapFriendlyError(error));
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
  const client = requireSupabaseClient();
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
  if (error) throw new Error(mapFriendlyError(error));
  return data as EmployeeTaxProfile;
}

export async function listPayrollStatutoryBreakdowns(
  periodId: string,
): Promise<PayrollStatutoryBreakdown[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('payroll_statutory_breakdowns')
    .select('*')
    .eq('period_id', periodId);

  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollStatutoryBreakdown[];
}

export async function getMyStatutoryBreakdown(
  payrollRecordId: string,
): Promise<PayrollStatutoryBreakdown | null> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('payroll_statutory_breakdowns')
    .select('*')
    .eq('payroll_record_id', payrollRecordId)
    .maybeSingle();

  if (error) throw new Error(mapFriendlyError(error));
  return (data as PayrollStatutoryBreakdown | null) ?? null;
}

export async function computePayrollPeriodStatutory(
  periodId: string,
): Promise<ComputeStatutoryPeriodResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('compute_payroll_period_statutory', {
    p_period_id: periodId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as ComputeStatutoryPeriodResult;
}

export async function listOffcycleRuns(
  companyId?: string | null,
): Promise<PayrollOffcycleRun[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('payroll_offcycle_runs')
    .select('*')
    .order('effective_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollOffcycleRun[];
}

export async function listOffcycleItems(runId: string): Promise<PayrollOffcycleItem[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('payroll_offcycle_items')
    .select('*')
    .eq('run_id', runId)
    .order('employee_code_snapshot', { ascending: true });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollOffcycleItem[];
}

export async function generateThrOffcycleRun(input: {
  companyId: string;
  effectiveDate: string;
  idempotencyKey: string;
}): Promise<OffcycleGenerateResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('generate_thr_offcycle_run', {
    p_company_id: input.companyId,
    p_effective_date: input.effectiveDate,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OffcycleGenerateResult;
}

export async function generateFinalSettlementRun(input: {
  companyId: string;
  offboardingId: string;
  idempotencyKey: string;
}): Promise<OffcycleGenerateResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('generate_final_settlement_run', {
    p_company_id: input.companyId,
    p_offboarding_id: input.offboardingId,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OffcycleGenerateResult;
}

export async function finalizeOffcycleRun(runId: string): Promise<PayrollOffcycleRun> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('finalize_offcycle_run', {
    p_run_id: runId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as PayrollOffcycleRun;
}

export async function listExecutedOffboardings(
  companyId?: string | null,
): Promise<EmployeeOffboardingSummary[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('employee_offboardings')
    .select('id, company_id, employee_id, effective_date, reason, status, employee:employees(id, employee_code, full_name)')
    .eq('status', 'executed')
    .order('effective_date', { ascending: false });
  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as unknown as EmployeeOffboardingSummary[];
}

export async function listRevisionRuns(
  companyId?: string | null,
): Promise<PayrollRevisionRun[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('payroll_revision_runs')
    .select('*')
    .order('created_at', { ascending: false });
  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollRevisionRun[];
}

export async function listRevisionItems(
  revisionRunId: string,
): Promise<PayrollRevisionItem[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('payroll_revision_items')
    .select('*')
    .eq('revision_run_id', revisionRunId)
    .order('employee_code_snapshot', { ascending: true });
  if (error) throw new Error(mapFriendlyError(error));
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
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('create_payroll_revision_run', {
    p_company_id: input.companyId,
    p_source_period_id: input.sourcePeriodId,
    p_revision_type: input.revisionType,
    p_reason: input.reason,
    p_idempotency_key: input.idempotencyKey,
    p_items: input.items,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as RevisionGenerateResult;
}

export async function approveAndFinalizeRevisionRun(
  revisionRunId: string,
): Promise<PayrollRevisionRun> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('approve_and_finalize_revision_run', {
    p_revision_run_id: revisionRunId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as PayrollRevisionRun;
}

export async function listBankBatches(
  companyId?: string | null,
): Promise<PayrollBankBatch[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('payroll_bank_batches')
    .select('*')
    .order('created_at', { ascending: false });
  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollBankBatch[];
}

export async function generateSyntheticBankBatch(input: {
  companyId: string;
  sourceType: BankBatchSourceType;
  sourceId: string;
  idempotencyKey: string;
}): Promise<BankBatchGenerateResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('generate_synthetic_bank_batch', {
    p_company_id: input.companyId,
    p_source_type: input.sourceType,
    p_source_id: input.sourceId,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as BankBatchGenerateResult;
}

// ============================================================================
// v2.3 Sprint 4: Custom Payroll Components, Bulk Assign & Line Items (0037)
// ============================================================================

export interface UpsertPayrollComponentDefinitionInput {
  id?: string | null;
  code: string;
  name: string;
  category: PayrollComponentCategory;
  calcMode: PayrollComponentCalcMode;
  isTaxable: boolean;
  isBpjsBasis: boolean;
  isActive?: boolean;
}

export interface BulkAssignCustomPayrollComponentInput {
  componentDefinitionId: string;
  employeeIds?: string[] | null;
  departmentId?: string | null;
  amount: number;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  targetPeriodStart?: string | null;
  note?: string | null;
}

export async function listPayrollComponentDefinitions(
  companyId?: string | null,
): Promise<PayrollComponentDefinition[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('payroll_component_definitions')
    .select('*')
    .order('is_active', { ascending: false })
    .order('category', { ascending: true })
    .order('code', { ascending: true });

  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollComponentDefinition[];
}

export async function upsertPayrollComponentDefinition(
  payload: UpsertPayrollComponentDefinitionInput,
): Promise<PayrollComponentDefinition> {
  const client = requireSupabaseClient();
  const isEarning = payload.category === 'earning';
  const { data, error } = await client.rpc('admin_upsert_payroll_component_definition', {
    p_id: payload.id ?? null,
    p_code: payload.code.trim().toUpperCase(),
    p_name: payload.name.trim(),
    p_category: payload.category,
    p_calc_mode: payload.calcMode,
    p_is_taxable: isEarning ? Boolean(payload.isTaxable) : false,
    p_is_bpjs_basis: isEarning ? Boolean(payload.isBpjsBasis) : false,
    p_is_active: payload.isActive ?? true,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as PayrollComponentDefinition;
}

export async function togglePayrollComponentDefinition(
  id: string,
  isActive: boolean,
): Promise<PayrollComponentDefinition> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_toggle_payroll_component_definition', {
    p_id: id,
    p_is_active: isActive,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as PayrollComponentDefinition;
}

export async function listEmployeeCustomPayrollComponents(
  companyId?: string | null,
): Promise<EmployeeCustomPayrollComponent[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('employee_custom_payroll_components')
    .select(
      '*, employee:employees(id, employee_code, full_name, department_id), component_definition:payroll_component_definitions(id, code, name, category, calc_mode, is_taxable, is_bpjs_basis, is_active)',
    )
    .order('created_at', { ascending: false });

  if (companyId) {
    query = query.eq('company_id', companyId);
  }
  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as unknown as EmployeeCustomPayrollComponent[];
}

export async function bulkAssignCustomPayrollComponent(
  payload: BulkAssignCustomPayrollComponentInput,
): Promise<BulkAssignCustomComponentResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_bulk_assign_custom_payroll_component', {
    p_component_definition_id: payload.componentDefinitionId,
    p_employee_ids:
      payload.employeeIds && payload.employeeIds.length > 0 ? payload.employeeIds : null,
    p_department_id: payload.departmentId || null,
    p_amount: payload.amount,
    p_effective_from: payload.effectiveFrom || null,
    p_effective_to: payload.effectiveTo || null,
    p_target_period_start: payload.targetPeriodStart || null,
    p_note: payload.note?.trim() || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  const raw = (data ?? {}) as Partial<BulkAssignCustomComponentResult>;
  return {
    assigned: Number(raw.assigned ?? 0),
    updated: Number(raw.updated ?? 0),
    skipped: Number(raw.skipped ?? 0),
  };
}

export async function deleteEmployeeCustomPayrollComponent(
  id: string,
): Promise<{ deleted: boolean; id: string }> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_delete_employee_custom_payroll_component', {
    p_id: id,
  });
  if (error) throw new Error(mapFriendlyError(error));
  const raw = (data ?? {}) as { deleted?: boolean; id?: string };
  return {
    deleted: Boolean(raw.deleted ?? true),
    id: raw.id ?? id,
  };
}

export async function getPayrollRecordLineItems(
  payrollRecordId: string,
): Promise<PayrollRecordLineItem[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_payroll_record_line_items', {
    p_payroll_record_id: payrollRecordId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as PayrollRecordLineItem[];
}

/**
 * Loads all active employees across pages so bulk custom payroll assignment
 * never truncates at 100 rows on 100+ employee organizations.
 */
export async function listAllActiveEmployeesForPayroll(
  companyId?: string | null,
): Promise<Employee[]> {
  const MAX_PAGES = 20;
  let all: Employee[] = [];

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const batch = await listEmployees(companyId, {
      page,
      pageSize: MAX_ADMIN_PAGE_SIZE,
      status: 'active',
    });
    all = mergeUniqueById(all, batch);
    const meta = getPaginationMeta(batch);
    if (!meta.hasMore || batch.length === 0) {
      break;
    }
  }

  return all;
}

export async function listPayrollDepartments(companyId?: string | null): Promise<Department[]> {
  const cacheKey = buildQueryCacheKey(companyId ?? null, 'departments:payroll_active');
  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    let query = client
      .from('departments')
      .select('id, code, name, is_active, created_at, updated_at')
      .eq('is_active', true)
      .order('code', { ascending: true });

    if (companyId) {
      query = query.eq('company_id', companyId);
    }
    const { data, error } = await query;
    if (error) throw new Error(mapFriendlyError(error));
    return (data ?? []) as Department[];
  });
}

export interface IncompleteAttendanceSignalRow {
  id: string;
  employee_id: string;
  work_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
}

export async function listIncompleteAttendancesInRange(
  periodStart: string,
  periodEnd: string,
  todayIso: string,
): Promise<IncompleteAttendanceSignalRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('attendances')
    .select('id, employee_id, work_date, check_in_at, check_out_at')
    .gte('work_date', periodStart)
    .lte('work_date', periodEnd)
    .lt('work_date', todayIso)
    .not('check_in_at', 'is', null)
    .is('check_out_at', null);

  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as IncompleteAttendanceSignalRow[];
}
