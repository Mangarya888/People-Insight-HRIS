import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  attachPaginationMeta,
  resolvePageRange,
  type AdminListPaginationOptions,
} from '@/lib/pagination';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  ManagerOvertimeRequest,
  OvertimeApprovalLog,
  OvertimePolicy,
  OvertimeRequest,
} from '@/types/domain';


export async function listOvertimePolicies(): Promise<OvertimePolicy[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('overtime_policies')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as OvertimePolicy[];
}

export async function upsertOvertimePolicy(
  input: Omit<OvertimePolicy, 'id'> & { id?: string | null },
): Promise<OvertimePolicy> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_overtime_policy', {
    p_id: input.id ?? null,
    p_code: input.code,
    p_name: input.name,
    p_rounding_minutes: input.rounding_minutes,
    p_rounding_mode: input.rounding_mode,
    p_min_overtime_minutes: input.min_overtime_minutes,
    p_salary_basis_divisor: input.salary_basis_divisor,
    p_weekday_first_hour_multiplier: input.weekday_first_hour_multiplier,
    p_weekday_subsequent_multiplier: input.weekday_subsequent_multiplier,
    p_holiday_first_hour_multiplier: input.holiday_first_hour_multiplier,
    p_holiday_subsequent_multiplier: input.holiday_subsequent_multiplier,
    p_max_daily_minutes: input.max_daily_minutes,
    p_max_weekly_minutes: input.max_weekly_minutes,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OvertimePolicy;
}

export async function listMyOvertimeRequests(
  employeeId: string | null | undefined,
): Promise<OvertimeRequest[]> {
  const normalizedId = typeof employeeId === 'string' ? employeeId.trim() : '';
  if (!normalizedId) return [];
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('overtime_requests')
    .select('*')
    .eq('employee_id', normalizedId)
    .order('work_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as OvertimeRequest[];
}

export interface OvertimeAdminListOptions extends AdminListPaginationOptions {
  status?: string;
}

export async function listAdminOvertimeRequests(
  options?: OvertimeAdminListOptions,
): Promise<OvertimeRequest[]> {
  const client = requireSupabaseClient();
  const { page, pageSize, from, to } = resolvePageRange(options);
  let query = client
    .from('overtime_requests')
    .select(
      '*, employee:employees!overtime_requests_employee_id_fkey(id, employee_code, full_name)',
      { count: 'exact' },
    );

  if (options?.status) {
    query = query.eq('status', options.status);
  }

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) throw new Error(mapFriendlyError(error));
  const rows = (data ?? []) as unknown as OvertimeRequest[];
  return attachPaginationMeta(rows, { count, page, pageSize, to });
}

export async function createOvertimeRequest(input: {
  workDate: string;
  requestedStartAt: string;
  requestedEndAt: string;
  reason: string;
}): Promise<OvertimeRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('create_overtime_request', {
    p_work_date: input.workDate,
    p_requested_start_at: input.requestedStartAt,
    p_requested_end_at: input.requestedEndAt,
    p_reason: input.reason.trim(),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OvertimeRequest;
}

export async function resubmitOvertimeRequest(input: {
  overtimeId: string;
  workDate: string;
  requestedStartAt: string;
  requestedEndAt: string;
  reason: string;
}): Promise<OvertimeRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('resubmit_overtime_request', {
    p_overtime_id: input.overtimeId,
    p_work_date: input.workDate,
    p_requested_start_at: input.requestedStartAt,
    p_requested_end_at: input.requestedEndAt,
    p_reason: input.reason.trim(),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OvertimeRequest;
}

export async function cancelOvertimeRequest(overtimeId: string): Promise<OvertimeRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('cancel_overtime_request', {
    p_overtime_id: overtimeId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OvertimeRequest;
}

export async function managerReviewOvertimeRequest(input: {
  overtimeId: string;
  decision: 'approved' | 'returned' | 'rejected';
  note?: string;
  expectedUpdatedAt?: string | null;
}): Promise<OvertimeRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('manager_review_overtime_request', {
    p_overtime_id: input.overtimeId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
    ...(input.expectedUpdatedAt ? { p_expected_updated_at: input.expectedUpdatedAt } : {}),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OvertimeRequest;
}

export async function reviewOvertimeRequest(input: {
  overtimeId: string;
  decision: 'approved' | 'rejected';
  note?: string;
  expectedUpdatedAt?: string | null;
}): Promise<OvertimeRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('review_overtime_request', {
    p_overtime_id: input.overtimeId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
    ...(input.expectedUpdatedAt ? { p_expected_updated_at: input.expectedUpdatedAt } : {}),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OvertimeRequest;
}

export async function getManagerOvertimeRequests(): Promise<ManagerOvertimeRequest[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_manager_overtime_requests');
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ManagerOvertimeRequest[];
}

export async function getOvertimeApprovalLogs(overtimeId: string): Promise<OvertimeApprovalLog[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_overtime_approval_logs', {
    p_overtime_id: overtimeId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as OvertimeApprovalLog[];
}
