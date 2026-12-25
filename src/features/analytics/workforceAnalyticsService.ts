import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export interface WorkforceAnalyticsSummary {
  scheduled_working_days: number;
  present_count: number;
  late_arrivals: number;
  early_departures: number;
  absences: number;
  approved_leave_days: number;
  scheduled_shifts: number;
  filled_shifts: number;
  unfilled_shifts: number;
  schedule_conflicts: number;
  scheduled_hours: number | null;
  actual_hours: number | null;
  total_overtime_hours: number;
  total_overtime_cost: number;
  weekday_overtime_hours: number;
  holiday_overtime_hours: number;
  total_corrections: number;
  approved_corrections: number;
  rejected_corrections: number;
  pending_corrections: number;
  missing_checkin_count: number;
  missing_checkout_count: number;
}

export interface WorkforceAttendanceTrendRow {
  week: string;
  present: number;
  late: number;
  early_departure: number;
  absent: number;
  leave: number;
}

export interface WorkforceDepartmentMetric {
  department_id: string;
  department_name: string;
  scheduled_days: number;
  present_days: number;
  late_days: number;
  absent_days: number;
  scheduled_shifts: number;
  filled_shifts: number;
  scheduled_hours: number | null;
  actual_hours: number | null;
  overtime_hours: number;
  overtime_cost: number;
}

export interface WorkforceOvertimeTrendRow {
  month: string;
  weekday_hours: number;
  holiday_hours: number;
  total_hours: number;
  total_cost: number;
}

export interface WorkforceOvertimeByEmployeeRow {
  employee_code: string;
  full_name: string;
  department_name: string;
  approved_hours: number;
  total_cost: number;
  request_count: number;
}

export interface WorkforceCorrectionPatternRow {
  employee_code: string;
  full_name: string;
  total_requests: number;
  missing_checkin: number;
  missing_checkout: number;
  approved: number;
  rejected: number;
  pending: number;
}

export interface WorkforceAnalyticsResponse {
  currency?: string;
  summary: WorkforceAnalyticsSummary;
  attendance_trends: WorkforceAttendanceTrendRow[];
  department_metrics: WorkforceDepartmentMetric[];
  overtime_trends: WorkforceOvertimeTrendRow[];
  overtime_by_employee: WorkforceOvertimeByEmployeeRow[];
  correction_patterns: WorkforceCorrectionPatternRow[];
}

export interface MyWorkforceSummary {
  present_days: number;
  late_days: number;
  approved_overtime_hours: number;
  pending_corrections: number;
}

export function formatOptionalHours(hours: number | null): string {
  if (hours === null || Number.isNaN(hours)) return 'Tidak tersedia';
  return `${hours.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`;
}

export function formatOptionalCoverage(filled: number, scheduled: number): string {
  if (scheduled <= 0) return 'Tidak tersedia';
  return `${((filled / scheduled) * 100).toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

export async function getWorkforceAnalytics(
  startDate: string,
  endDate: string,
  departmentId?: string | null,
): Promise<WorkforceAnalyticsResponse> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_workforce_analytics', {
    p_start_date: startDate,
    p_end_date: endDate,
    p_department_id: departmentId || null,
  });
  if (error) throw new Error(mapServerError(error));
  return data as WorkforceAnalyticsResponse;
}

export async function getMyWorkforceSummary(
  startDate: string,
  endDate: string,
): Promise<MyWorkforceSummary> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_my_workforce_summary', {
    p_start_date: startDate,
    p_end_date: endDate,
  });
  if (error) throw new Error(mapServerError(error));
  return data as MyWorkforceSummary;
}
