import type { StatusTone } from '@/components/common/StatusChip';
import { validateDocumentFile } from '@/features/ess/essSchemas';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  attachPaginationMeta,
  resolvePageRange,
  type AdminListPaginationOptions,
} from '@/lib/pagination';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  ApprovalStage,
  LeaveApprovalLog,
  LeaveBalanceSummary,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  ManagerLeaveRequest,
} from '@/types/domain';

const EVIDENCE_BUCKET = 'leave-evidence';


function extForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  return 'pdf';
}

export function getLeaveDisplayStatus(
  status: LeaveStatus,
  approvalStage: ApprovalStage = 'hr',
): { label: string; tone: StatusTone } {
  if (status === 'pending') {
    if (approvalStage === 'manager') return { label: 'Menunggu Atasan', tone: 'warning' };
    if (approvalStage === 'returned') return { label: 'Perlu Revisi', tone: 'warning' };
    return { label: 'Menunggu HR', tone: 'info' };
  }
  if (status === 'approved') return { label: 'Disetujui', tone: 'success' };
  if (status === 'rejected') return { label: 'Ditolak', tone: 'danger' };
  return { label: 'Dibatalkan', tone: 'neutral' };
}

export function getLeaveDurationDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const baseMs = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(baseMs)) return isoDate.slice(0, 10);
  const next = new Date(baseMs + deltaDays * 86_400_000);
  return next.toISOString().slice(0, 10);
}

export function isBackdateAllowedLeaveType(leaveTypeCode: string): boolean {
  const normalized = leaveTypeCode.trim().toLowerCase();
  return normalized === 'sick' || normalized === 'permission';
}

export function getLeaveMinStartDate(todayIso: string, leaveTypeCode: string): string {
  return isBackdateAllowedLeaveType(leaveTypeCode)
    ? shiftIsoDate(todayIso, -7)
    : todayIso.slice(0, 10);
}

/**
 * Count Monday–Friday working days in [startDate, endDate], matching SQL count_leave_working_days.
 */
export function getLeaveWorkingDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  let count = 0;
  for (let ts = start; ts <= end; ts += 86_400_000) {
    const day = new Date(ts).getUTCDay(); // 0=Sun, 6=Sat
    if (day >= 1 && day <= 5) count += 1;
  }
  return count;
}

export async function getMyLeaveBalances(asOfDate?: string | null): Promise<LeaveBalanceSummary[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_my_leave_balances', {
    p_as_of_date: asOfDate || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as LeaveBalanceSummary[];
}

export async function listMyLeaves(
  employeeId: string | null | undefined,
): Promise<LeaveRequest[]> {
  const normalizedId = typeof employeeId === 'string' ? employeeId.trim() : '';
  if (!normalizedId) return [];
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('leave_requests')
    .select('*')
    .eq('employee_id', normalizedId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as LeaveRequest[];
}

export interface LeaveAdminListOptions extends AdminListPaginationOptions {
  status?: LeaveStatus;
  approvalStage?: string;
}

export async function listAdminLeaves(
  options?: LeaveAdminListOptions,
): Promise<LeaveRequest[]> {
  const client = requireSupabaseClient();
  const { page, pageSize, from, to } = resolvePageRange(options);
  let query = client
    .from('leave_requests')
    .select(
      'id, employee_id, leave_type, leave_type_id, policy_id, employee_leave_policy_id, deducted_working_days, approval_instance_id, start_date, end_date, reason, evidence_path, status, assigned_manager_id, approval_stage, manager_reviewed_by, manager_reviewed_at, manager_note, reviewed_by, reviewed_at, review_note, created_at, updated_at, employee:employees!leave_requests_employee_id_fkey(id, employee_code, full_name, department_id), assigned_manager:employees!leave_requests_assigned_manager_id_fkey(id, employee_code, full_name, status, profile_id)',
      { count: 'exact' },
    );

  if (options?.status) {
    query = query.eq('status', options.status);
  }
  if (options?.approvalStage) {
    query = query.eq('approval_stage', options.approvalStage);
  }

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) throw new Error(mapFriendlyError(error));
  const rows = (data ?? []) as unknown as LeaveRequest[];
  return attachPaginationMeta(rows, { count, page, pageSize, to });
}

async function uploadLeaveEvidence(file: File): Promise<string> {
  const fileErr = validateDocumentFile(file);
  if (fileErr) throw new Error(fileErr);

  const client = requireSupabaseClient();
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('AUTH_REQUIRED');

  const path = `${uid}/${crypto.randomUUID()}.${extForMime(file.type)}`;
  const { error: uploadErr } = await client.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, file, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadErr) throw new Error(mapFriendlyError(uploadErr));
  return path;
}

export async function createLeaveRequest(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  evidenceFile?: File | null;
}): Promise<LeaveRequest> {
  const client = requireSupabaseClient();
  let evidencePath: string | null = null;

  if (input.evidenceFile) {
    evidencePath = await uploadLeaveEvidence(input.evidenceFile);
  }

  const { data, error: rpcErr } = await client.rpc('create_leave_request', {
    p_leave_type: input.leaveType,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reason: input.reason,
    p_evidence_path: evidencePath,
  });

  if (rpcErr) {
    if (evidencePath) {
      await client.storage.from(EVIDENCE_BUCKET).remove([evidencePath]);
    }
    throw new Error(mapFriendlyError(rpcErr));
  }

  return data as LeaveRequest;
}

export async function resubmitLeaveRequest(input: {
  leaveId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  existingEvidencePath?: string | null;
  newEvidenceFile?: File | null;
}): Promise<LeaveRequest> {
  const client = requireSupabaseClient();
  let uploadedPath: string | null = null;
  let finalPath = input.existingEvidencePath ?? null;

  if (input.newEvidenceFile) {
    uploadedPath = await uploadLeaveEvidence(input.newEvidenceFile);
    finalPath = uploadedPath;
  }

  const { data, error: rpcErr } = await client.rpc('resubmit_leave_request', {
    p_leave_id: input.leaveId,
    p_leave_type: input.leaveType,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reason: input.reason,
    p_evidence_path: finalPath,
  });

  if (rpcErr) {
    if (uploadedPath) {
      await client.storage.from(EVIDENCE_BUCKET).remove([uploadedPath]);
    }
    throw new Error(mapFriendlyError(rpcErr));
  }

  return data as LeaveRequest;
}

export async function cancelLeaveRequest(leaveId: string): Promise<LeaveRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('cancel_leave_request', {
    p_leave_id: leaveId,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as LeaveRequest;
}

export async function managerReviewLeaveRequest(input: {
  leaveId: string;
  decision: 'approved' | 'rejected' | 'returned';
  note?: string;
  expectedUpdatedAt?: string | null;
}): Promise<LeaveRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('manager_review_leave_request', {
    p_leave_id: input.leaveId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
    ...(input.expectedUpdatedAt ? { p_expected_updated_at: input.expectedUpdatedAt } : {}),
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as LeaveRequest;
}

export async function reviewLeaveRequest(input: {
  leaveId: string;
  decision: 'approved' | 'rejected';
  note?: string;
  expectedUpdatedAt?: string | null;
}): Promise<LeaveRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('review_leave_request', {
    p_leave_id: input.leaveId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
    ...(input.expectedUpdatedAt ? { p_expected_updated_at: input.expectedUpdatedAt } : {}),
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as LeaveRequest;
}

export async function adminEscalateLeaveToHr(input: {
  leaveId: string;
  note?: string;
}): Promise<LeaveRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_escalate_leave_to_hr', {
    p_leave_id: input.leaveId,
    p_note: input.note?.trim() || null,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return data as LeaveRequest;
}

export async function getManagerLeaveRequests(): Promise<ManagerLeaveRequest[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_manager_leave_requests');
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ManagerLeaveRequest[];
}

export async function getLeaveApprovalLogs(leaveId: string): Promise<LeaveApprovalLog[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_leave_approval_logs', {
    p_leave_id: leaveId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as LeaveApprovalLog[];
}

export async function createLeaveEvidenceSignedUrl(path: string): Promise<string> {
  const client = requireSupabaseClient();
  const { data, error } = await client.storage
    .from(EVIDENCE_BUCKET)
    .createSignedUrl(path, 60);

  if (error || !data?.signedUrl) {
    throw new Error('Gagal membuat tautan bukti izin.');
  }
  return data.signedUrl;
}
