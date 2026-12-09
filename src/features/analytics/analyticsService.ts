import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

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

export interface HrAnalyticsResponse {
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
  monthly_payroll: { bulan: string; gross: number; net: number }[];
}

export interface EtlRun {
  id: string;
  run_type: 'import_employees' | 'attendance_facts';
  range_start: string | null;
  range_end: string | null;
  started_at: string;
  finished_at: string | null;
  status: 'running' | 'success' | 'failed';
  rows_read: number;
  rows_written: number;
  rows_rejected: number;
  error_summary: string | null;
}

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

export async function refreshAttendanceFacts(
  startDate: string,
  endDate: string,
): Promise<{ run_id: string; rows_written: number; status: string }> {
  const client = requireClient();
  const { data, error } = await client.rpc('refresh_attendance_facts', {
    p_start_date: startDate,
    p_end_date: endDate,
  });
  if (error) throw new Error(mapServerError(error));
  return data as { run_id: string; rows_written: number; status: string };
}

export async function getHrAnalytics(
  startDate: string,
  endDate: string,
  departmentId?: string | null,
): Promise<HrAnalyticsResponse> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_hr_analytics', {
    p_start_date: startDate,
    p_end_date: endDate,
    p_department_id: departmentId || null,
  });
  if (error) throw new Error(mapServerError(error));
  return data as HrAnalyticsResponse;
}

export async function getHrReport(
  reportType: 'employees' | 'attendance_summary' | 'leave_summary' | 'payroll_final',
  startDate?: string | null,
  endDate?: string | null,
  departmentId?: string | null,
): Promise<Record<string, unknown>[]> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_hr_report', {
    p_report_type: reportType,
    p_start_date: startDate || null,
    p_end_date: endDate || null,
    p_department_id: departmentId || null,
  });
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as Record<string, unknown>[];
}

export async function listEtlRuns(): Promise<EtlRun[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('etl_runs')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(30);
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as EtlRun[];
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
  const client = requireClient();
  const { data, error } = await client.rpc('import_employee_rows', {
    p_rows: rows,
  });
  if (error) throw new Error(mapServerError(error));
  return data as {
    run_id: string;
    rows_read: number;
    rows_written: number;
    rows_rejected: number;
    rejections: { row: number; employee_code: string; reason: string }[];
  };
}
