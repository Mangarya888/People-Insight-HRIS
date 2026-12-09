import { validateDocumentFile } from '@/features/ess/essSchemas';
import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { LeaveRequest, LeaveType } from '@/types/domain';

const EVIDENCE_BUCKET = 'leave-evidence';

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

function extForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  return 'pdf';
}

export async function listMyLeaves(): Promise<LeaveRequest[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('leave_requests')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as LeaveRequest[];
}

export async function listAdminLeaves(): Promise<LeaveRequest[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('leave_requests')
    .select(
      'id, employee_id, leave_type, start_date, end_date, reason, evidence_path, status, reviewed_by, reviewed_at, review_note, created_at, employee:employees(id, employee_code, full_name)',
    )
    .order('created_at', { ascending: false });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as unknown as LeaveRequest[];
}

export async function createLeaveRequest(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  evidenceFile?: File | null;
}): Promise<LeaveRequest> {
  const client = requireClient();
  let evidencePath: string | null = null;

  if (input.evidenceFile) {
    const fileErr = validateDocumentFile(input.evidenceFile);
    if (fileErr) throw new Error(fileErr);

    const { data: userData } = await client.auth.getUser();
    const uid = userData.user?.id;
    if (!uid) throw new Error('AUTH_REQUIRED');

    evidencePath = `${uid}/${crypto.randomUUID()}.${extForMime(input.evidenceFile.type)}`;
    const { error: uploadErr } = await client.storage
      .from(EVIDENCE_BUCKET)
      .upload(evidencePath, input.evidenceFile, {
        contentType: input.evidenceFile.type,
        upsert: false,
      });

    if (uploadErr) {
      throw new Error(mapServerError(uploadErr));
    }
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
    throw new Error(mapServerError(rpcErr));
  }

  return data as LeaveRequest;
}

export async function cancelLeaveRequest(leaveId: string): Promise<LeaveRequest> {
  const client = requireClient();
  const { data, error } = await client.rpc('cancel_leave_request', {
    p_leave_id: leaveId,
  });

  if (error) throw new Error(mapServerError(error));
  return data as LeaveRequest;
}

export async function reviewLeaveRequest(input: {
  leaveId: string;
  decision: 'approved' | 'rejected';
  note?: string;
}): Promise<LeaveRequest> {
  const client = requireClient();
  const { data, error } = await client.rpc('review_leave_request', {
    p_leave_id: input.leaveId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
  });

  if (error) throw new Error(mapServerError(error));
  return data as LeaveRequest;
}

export async function createLeaveEvidenceSignedUrl(path: string): Promise<string> {
  const client = requireClient();
  const { data, error } = await client.storage
    .from(EVIDENCE_BUCKET)
    .createSignedUrl(path, 60);

  if (error || !data?.signedUrl) {
    throw new Error('Gagal membuat tautan bukti izin.');
  }
  return data.signedUrl;
}
