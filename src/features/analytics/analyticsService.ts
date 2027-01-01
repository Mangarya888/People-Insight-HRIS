import { mapFriendlyError } from '@/lib/friendlyErrors';
import { invalidateQueryCache } from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';

export interface AnalyticsFreshness {
  last_refreshed_at: string | null;
  is_stale: boolean;
  stale_reason: string | null;
  has_facts: boolean;
}

export interface AnalyticsKpis {
  active_headcount: number;
  expected_workdays: number;
  present_days: number;
  late_days: number;
  absent_days: number;
  leave_days: number;
  pending_days: number;
  incomplete_days: number;
}

export interface EmployeeAnalyticsBlock {
  total_employees: number;
  active_employees: number;
  inactive_employees: number;
  new_hires: number;
  turnover_count: number;
  turnover_rate_pct: number;
  by_status: { status: string; total: number }[];
  by_employment_type: { employment_type: string; total: number }[];
  monthly_growth: { month: string; headcount: number; new_hires: number; exits: number }[];
}

export interface AttendanceAnalyticsBlock {
  total_attendance: number;
  present: number;
  absent: number;
  late_arrival: number;
  early_leave: number;
  incomplete: number;
  leave_days: number;
  pending_days: number;
  attendance_rate_pct: number;
}

export interface LeaveAnalyticsBlock {
  total_requests: number;
  approved: number;
  rejected: number;
  pending: number;
  cancelled: number;
  by_type: { leave_type: string; total: number; approved: number }[];
  balance_summary: {
    leave_type_code: string;
    leave_type_name: string;
    total_granted: number;
    total_used: number;
    total_remaining: number;
  }[];
  monthly_trends: { month: string; total: number; approved: number }[];
}

export interface OvertimeAnalyticsBlock {
  total_requests: number;
  approved: number;
  rejected: number;
  pending: number;
  approved_hours: number;
  approved_cost: number;
  monthly_trends: { month: string; requests: number; approved_hours: number; approved_cost: number }[];
}

export interface WorkforceDistributionBlock {
  by_branch: { branch: string; total: number }[];
  by_business_unit: { business_unit: string; total: number }[];
  by_position: { position: string; total: number }[];
  by_job_grade: { job_grade: string; total: number }[];
  workforce_movement: { assignment_type: string; total: number }[];
  department_indicators: {
    department_id: string;
    department_name: string;
    headcount: number;
    present_days: number;
    expected_days: number;
    presence_rate_pct: number;
    late_days: number;
    overtime_hours: number;
  }[];
}

export interface PayrollAnalyticsBlock {
  currency: string;
  finalized_periods_count: number;
  total_gross: number;
  total_net: number;
  total_allowances: number;
  total_deductions: number;
  by_department: {
    department_name: string;
    employees: number;
    gross: number;
    net: number;
    allowances: number;
    deductions: number;
  }[];
  latest_vs_previous: {
    latest_month: string | null;
    latest_net: number;
    previous_month: string | null;
    previous_net: number | null;
  };
}

export interface HrAnalyticsResponse {
  currency?: string;
  freshness: AnalyticsFreshness;
  kpis: AnalyticsKpis;
  headcount_by_department: { departemen: string; aktif: number }[];
  status_distribution: { status: string; total: number }[];
  weekly_trend: {
    minggu: string;
    expected_days: number;
    present_days: number;
    late_days: number;
  }[];
  late_by_department: { departemen: string; telat: number; hadir: number }[];
  monthly_payroll: {
    bulan: string;
    gross: number;
    net: number;
    allowances?: number;
    deductions?: number;
  }[];
  employee_analytics?: EmployeeAnalyticsBlock;
  attendance_analytics?: AttendanceAnalyticsBlock;
  leave_analytics?: LeaveAnalyticsBlock;
  overtime_analytics?: OvertimeAnalyticsBlock;
  workforce_distribution?: WorkforceDistributionBlock;
  payroll_analytics?: PayrollAnalyticsBlock | null;
}

export type HrReportType =
  | 'employees'
  | 'employee_movement'
  | 'contract_expiry'
  | 'attendance_daily'
  | 'attendance_summary'
  | 'daily_attendance_exceptions'
  | 'leave_summary'
  | 'leave_balance'
  | 'overtime_summary'
  | 'payroll_final'
  | 'payroll_by_department'
  | 'executive_summary'
  | 'group_performance';

export interface EtlRun {
  id: string;
  run_type: 'import_employees' | 'attendance_facts';
  execution_mode?: 'full' | 'incremental' | 'retry';
  retry_of_run_id?: string | null;
  range_start: string | null;
  range_end: string | null;
  started_at: string;
  finished_at: string | null;
  duration_ms?: number;
  status: 'running' | 'success' | 'failed';
  rows_read: number;
  rows_written: number;
  rows_rejected: number;
  error_summary: string | null;
  error_details?: Record<string, unknown> | null;
}

export interface ReportExportLog {
  id: string;
  company_id: string;
  actor_profile_id: string;
  report_type: string;
  export_format: 'preview' | 'csv' | 'xlsx' | 'pdf';
  filters: Record<string, unknown>;
  row_count: number;
  status: 'success' | 'failed';
  error_message: string | null;
  created_at: string;
}


export async function refreshAttendanceFacts(
  startDate: string,
  endDate: string,
): Promise<{ run_id: string; rows_written: number; status: string; duration_ms?: number }> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('refresh_attendance_facts', {
    p_start_date: startDate,
    p_end_date: endDate,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as { run_id: string; rows_written: number; status: string; duration_ms?: number };
}

export async function refreshAttendanceFactsV2(options: {
  startDate?: string | null;
  endDate?: string | null;
  mode: 'full' | 'incremental' | 'retry';
  retryOfRunId?: string | null;
}): Promise<{
  run_id: string;
  rows_written: number;
  status: string;
  execution_mode: string;
  duration_ms: number;
  range_start: string;
  range_end: string;
}> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('refresh_attendance_facts_v2', {
    p_start_date: options.startDate || null,
    p_end_date: options.endDate || null,
    p_mode: options.mode,
    p_retry_of_run_id: options.retryOfRunId || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as {
    run_id: string;
    rows_written: number;
    status: string;
    execution_mode: string;
    duration_ms: number;
    range_start: string;
    range_end: string;
  };
}

export async function getHrAnalytics(
  startDate: string,
  endDate: string,
  departmentId?: string | null,
): Promise<HrAnalyticsResponse> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_hr_analytics', {
    p_start_date: startDate,
    p_end_date: endDate,
    p_department_id: departmentId || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as HrAnalyticsResponse;
}

export async function getHrReport(
  reportType: HrReportType,
  startDate?: string | null,
  endDate?: string | null,
  departmentId?: string | null,
): Promise<Record<string, unknown>[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_hr_report', {
    p_report_type: reportType,
    p_start_date: startDate || null,
    p_end_date: endDate || null,
    p_department_id: departmentId || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as Record<string, unknown>[];
}

export async function logReportExport(input: {
  reportType: string;
  exportFormat: 'preview' | 'csv' | 'xlsx' | 'pdf';
  filters?: Record<string, unknown>;
  rowCount: number;
  status?: 'success' | 'failed';
  errorMessage?: string | null;
}): Promise<ReportExportLog> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('log_report_export', {
    p_report_type: input.reportType,
    p_export_format: input.exportFormat,
    p_filters: input.filters ?? {},
    p_row_count: input.rowCount,
    p_status: input.status ?? 'success',
    p_error_message: input.errorMessage ?? null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as ReportExportLog;
}

export async function listReportExportLogs(): Promise<ReportExportLog[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('report_export_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ReportExportLog[];
}

export async function listEtlRuns(): Promise<EtlRun[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('etl_runs')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(30);
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as EtlRun[];
}

export interface GroupWorkforceHeadcountRow {
  company_id: string;
  company_code: string;
  company_name: string;
  unique_active_individuals: number;
  total_active_contracts: number;
  active_employee_records: number;
  rehire_contract_count: number;
}

export async function getGroupWorkforceHeadcount(
  asOfDate?: string | null,
): Promise<GroupWorkforceHeadcountRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_group_workforce_headcount', {
    p_as_of_date: asOfDate || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as GroupWorkforceHeadcountRow[];
}

export async function importEmployeeRows(
  rows: {
    employee_code: string;
    full_name: string;
    department_code: string;
    position: string;
    hire_date: string;
    employment_type: string;
  }[],
): Promise<{
  run_id: string;
  rows_read: number;
  rows_written: number;
  rows_rejected: number;
  rejections: { row: number; employee_code: string; reason: string }[];
}> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('import_employee_rows', {
    p_rows: rows,
  });
  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('employees');
  return data as {
    run_id: string;
    rows_read: number;
    rows_written: number;
    rows_rejected: number;
    rejections: { row: number; employee_code: string; reason: string }[];
  };
}
