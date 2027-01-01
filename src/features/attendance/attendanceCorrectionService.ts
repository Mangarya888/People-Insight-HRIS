import { validateDocumentFile } from '@/features/ess/essSchemas';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  attachPaginationMeta,
  resolvePageRange,
  type AdminListPaginationOptions,
} from '@/lib/pagination';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  AttendanceCorrectionLog,
  AttendanceCorrectionRequest,
  CorrectionType,
  ManagerAttendanceCorrection,
} from '@/types/domain';

const EVIDENCE_BUCKET = 'correction-evidence';


function extForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  return 'pdf';
}

async function uploadCorrectionEvidence(file: File): Promise<string> {
  const fileErr = validateDocumentFile(file);
  if (fileErr) throw new Error(fileErr);

  const client = requireSupabaseClient();
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('AUTH_REQUIRED');

  const path = `${uid}/${crypto.randomUUID()}.${extForMime(file.type)}`;
  const { error } = await client.storage.from(EVIDENCE_BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });

  if (error) throw new Error(mapFriendlyError(error));
  return path;
}

export async function listMyAttendanceCorrections(
  employeeId: string | null | undefined,
): Promise<AttendanceCorrectionRequest[]> {
  const normalizedId = typeof employeeId === 'string' ? employeeId.trim() : '';
  if (!normalizedId) return [];
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('attendance_correction_requests')
    .select('*')
    .eq('employee_id', normalizedId)
    .order('work_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as AttendanceCorrectionRequest[];
}

export interface AttendanceCorrectionAdminListOptions extends AdminListPaginationOptions {
  status?: string;
}

export async function listAdminAttendanceCorrections(
  options?: AttendanceCorrectionAdminListOptions,
): Promise<AttendanceCorrectionRequest[]> {
  const client = requireSupabaseClient();
  const { page, pageSize, from, to } = resolvePageRange(options);
  let query = client
    .from('attendance_correction_requests')
    .select(
      '*, employee:employees!attendance_correction_requests_employee_id_fkey(id, employee_code, full_name)',
      { count: 'exact' },
    );

  if (options?.status) {
    query = query.eq('status', options.status);
  }

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) throw new Error(mapFriendlyError(error));
  const rows = (data ?? []) as unknown as AttendanceCorrectionRequest[];
  return attachPaginationMeta(rows, { count, page, pageSize, to });
}

export async function createAttendanceCorrectionRequest(input: {
  workDate: string;
  correctionType: CorrectionType;
  proposedCheckInAt: string | null;
  proposedCheckOutAt: string | null;
  reason: string;
  evidenceFile?: File | null;
}): Promise<AttendanceCorrectionRequest> {
  const client = requireSupabaseClient();
  let evidencePath: string | null = null;
  if (input.evidenceFile) {
    evidencePath = await uploadCorrectionEvidence(input.evidenceFile);
  }

  const { data, error } = await client.rpc('create_attendance_correction_request', {
    p_work_date: input.workDate,
    p_correction_type: input.correctionType,
    p_proposed_check_in_at: input.proposedCheckInAt,
    p_proposed_check_out_at: input.proposedCheckOutAt,
    p_reason: input.reason.trim(),
    p_evidence_path: evidencePath,
  });

  if (error) {
    if (evidencePath) {
      await client.storage.from(EVIDENCE_BUCKET).remove([evidencePath]);
    }
    throw new Error(mapFriendlyError(error));
  }

  return data as AttendanceCorrectionRequest;
}

export async function resubmitAttendanceCorrectionRequest(input: {
  correctionId: string;
  correctionType: CorrectionType;
  proposedCheckInAt: string | null;
  proposedCheckOutAt: string | null;
  reason: string;
  existingEvidencePath?: string | null;
  newEvidenceFile?: File | null;
}): Promise<AttendanceCorrectionRequest> {
  const client = requireSupabaseClient();
  let uploadedPath: string | null = null;
  let finalPath = input.existingEvidencePath ?? null;
  if (input.newEvidenceFile) {
    uploadedPath = await uploadCorrectionEvidence(input.newEvidenceFile);
    finalPath = uploadedPath;
  }

  const { data, error } = await client.rpc('resubmit_attendance_correction_request', {
    p_correction_id: input.correctionId,
    p_correction_type: input.correctionType,
    p_proposed_check_in_at: input.proposedCheckInAt,
    p_proposed_check_out_at: input.proposedCheckOutAt,
    p_reason: input.reason.trim(),
    p_evidence_path: finalPath,
  });

  if (error) {
    if (uploadedPath) {
      await client.storage.from(EVIDENCE_BUCKET).remove([uploadedPath]);
    }
    throw new Error(mapFriendlyError(error));
  }

  return data as AttendanceCorrectionRequest;
}

export async function cancelAttendanceCorrectionRequest(
  correctionId: string,
): Promise<AttendanceCorrectionRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('cancel_attendance_correction_request', {
    p_correction_id: correctionId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as AttendanceCorrectionRequest;
}

export async function managerReviewAttendanceCorrection(input: {
  correctionId: string;
  decision: 'approved' | 'returned' | 'rejected';
  note?: string;
  expectedUpdatedAt?: string | null;
}): Promise<AttendanceCorrectionRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('manager_review_attendance_correction', {
    p_correction_id: input.correctionId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
    ...(input.expectedUpdatedAt ? { p_expected_updated_at: input.expectedUpdatedAt } : {}),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as AttendanceCorrectionRequest;
}

export async function reviewAttendanceCorrection(input: {
  correctionId: string;
  decision: 'approved' | 'returned' | 'rejected';
  note?: string;
  expectedUpdatedAt?: string | null;
}): Promise<AttendanceCorrectionRequest> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('review_attendance_correction', {
    p_correction_id: input.correctionId,
    p_decision: input.decision,
    p_note: input.note?.trim() || null,
    ...(input.expectedUpdatedAt ? { p_expected_updated_at: input.expectedUpdatedAt } : {}),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as AttendanceCorrectionRequest;
}

export async function getManagerAttendanceCorrections(): Promise<ManagerAttendanceCorrection[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_manager_attendance_corrections');
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ManagerAttendanceCorrection[];
}

export async function getAttendanceCorrectionLogs(
  correctionId: string,
): Promise<AttendanceCorrectionLog[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_attendance_correction_logs', {
    p_correction_id: correctionId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as AttendanceCorrectionLog[];
}

export async function createCorrectionEvidenceSignedUrl(path: string): Promise<string> {
  const client = requireSupabaseClient();
  const { data, error } = await client.storage.from(EVIDENCE_BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) {
    throw new Error('Gagal membuat tautan bukti koreksi absensi.');
  }
  return data.signedUrl;
}
