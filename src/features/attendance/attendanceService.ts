import { mapFriendlyError } from '@/lib/friendlyErrors';
import { getTodayInTimezoneISO } from '@/lib/geo';
import {
  buildQueryCacheKey,
  fetchWithSwrCache,
  invalidateQueryCache,
} from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';
import type { AttendanceRecord, LeaveRequest, OfficeLocation } from '@/types/domain';

const PHOTO_BUCKET = 'attendance-photos';


export async function getActiveOffice(): Promise<OfficeLocation | null> {
  const cacheKey = buildQueryCacheKey(null, 'office_locations:active');
  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('office_locations')
      .select('*')
      .eq('is_active', true)
      .maybeSingle();

    if (error) throw new Error(mapFriendlyError(error));
    return (data as OfficeLocation | null) ?? null;
  });
}

export async function adminSetOffice(input: {
  name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  work_start: string;
  work_end: string;
  late_grace_minutes: number;
}): Promise<OfficeLocation> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_set_office', {
    p_name: input.name,
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_radius_m: input.radius_m,
    p_work_start: input.work_start,
    p_work_end: input.work_end,
    p_late_grace_minutes: input.late_grace_minutes,
  });

  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('office_locations');
  return data as OfficeLocation;
}

export async function getMyTodayApprovedLeave(
  employeeId: string | null | undefined,
  timezone?: string,
): Promise<LeaveRequest | null> {
  const normalizedId = typeof employeeId === 'string' ? employeeId.trim() : '';
  if (!normalizedId) return null;
  const client = requireSupabaseClient();
  const today = getTodayInTimezoneISO(timezone);
  const { data, error } = await client
    .from('leave_requests')
    .select('*')
    .eq('employee_id', normalizedId)
    .eq('status', 'approved')
    .lte('start_date', today)
    .gte('end_date', today)
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(mapFriendlyError(error));
  return (data as LeaveRequest | null) ?? null;
}

export async function getMyTodayAttendance(
  employeeId: string | null | undefined,
  timezone?: string,
): Promise<AttendanceRecord | null> {
  const normalizedId = typeof employeeId === 'string' ? employeeId.trim() : '';
  if (!normalizedId) return null;
  const client = requireSupabaseClient();
  const today = getTodayInTimezoneISO(timezone);
  const prevDate = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);

  // Check open session first (handles overnight check-in from previous date)
  const { data: openData, error: openErr } = await client
    .from('attendances')
    .select('*')
    .eq('employee_id', normalizedId)
    .is('check_out_at', null)
    .gte('work_date', prevDate)
    .order('work_date', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (openErr) throw new Error(mapFriendlyError(openErr));
  if (openData) return openData as AttendanceRecord;

  const { data, error } = await client
    .from('attendances')
    .select('*')
    .eq('employee_id', normalizedId)
    .eq('work_date', today)
    .maybeSingle();

  if (error) throw new Error(mapFriendlyError(error));
  return (data as AttendanceRecord | null) ?? null;
}

export async function listMyAttendances(
  employeeId: string | null | undefined,
): Promise<AttendanceRecord[]> {
  const normalizedId = typeof employeeId === 'string' ? employeeId.trim() : '';
  if (!normalizedId) return [];
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('attendances')
    .select('*')
    .eq('employee_id', normalizedId)
    .order('work_date', { ascending: false })
    .limit(60);

  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as AttendanceRecord[];
}

export async function listAdminAttendances(workDate?: string): Promise<AttendanceRecord[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('attendances')
    .select(
      'id, employee_id, work_date, office_id, department_id, check_in_at, check_out_at, in_photo_path, out_photo_path, in_accuracy_m, in_distance_m, out_accuracy_m, out_distance_m, scheduled_start, scheduled_end, grace_minutes, late_minutes, employee:employees(id, employee_code, full_name), department:departments(id, code, name)',
    )
    .order('work_date', { ascending: false })
    .order('check_in_at', { ascending: false });

  if (workDate) {
    query = query.eq('work_date', workDate);
  } else {
    query = query.limit(100);
  }

  const { data, error } = await query;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as unknown as AttendanceRecord[];
}

export async function submitAttendance(input: {
  mode: 'check_in' | 'check_out';
  latitude: number;
  longitude: number;
  accuracy: number;
  photoBlob: Blob;
}): Promise<AttendanceRecord> {
  const client = requireSupabaseClient();
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('AUTH_REQUIRED');

  const path = `${uid}/${crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await client.storage
    .from(PHOTO_BUCKET)
    .upload(path, input.photoBlob, {
      contentType: 'image/jpeg',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(mapFriendlyError(uploadError));
  }

  const rpcName = input.mode === 'check_in' ? 'record_check_in' : 'record_check_out';
  const { data, error: rpcError } = await client.rpc(rpcName, {
    p_lat: input.latitude,
    p_lng: input.longitude,
    p_accuracy_m: input.accuracy,
    p_photo_path: path,
  });

  if (rpcError) {
    await client.storage.from(PHOTO_BUCKET).remove([path]);
    throw new Error(mapFriendlyError(rpcError));
  }

  return data as AttendanceRecord;
}

export async function createAttendancePhotoSignedUrl(path: string): Promise<string> {
  const client = requireSupabaseClient();
  const { data, error } = await client.storage
    .from(PHOTO_BUCKET)
    .createSignedUrl(path, 60);

  if (error || !data?.signedUrl) {
    throw new Error('Gagal membuat tautan pratinjau foto absensi.');
  }
  return data.signedUrl;
}

export type AttendanceImportMode = 'skip' | 'overwrite';

export interface AttendanceImportRowPayload {
  employee_code: string;
  work_date: string;
  check_in: string;
  check_out: string | null;
  notes: string | null;
}

export interface AttendanceImportServerError {
  row_index: number;
  employee_code: string;
  work_date: string;
  reason: string;
}

export interface AttendanceImportResult {
  inserted_count: number;
  updated_count: number;
  skipped_count: number;
  failed_count: number;
  present_count?: number;
  late_count?: number;
  incomplete_count?: number;
  facts_refreshed?: boolean;
  range_start?: string | null;
  range_end?: string | null;
  errors: AttendanceImportServerError[];
}

export async function importAttendancesBulk(input: {
  rows: AttendanceImportRowPayload[];
  mode: AttendanceImportMode;
  companyId?: string | null;
}): Promise<AttendanceImportResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_import_attendances', {
    p_rows: input.rows,
    p_mode: input.mode,
    p_company_id: input.companyId ?? null,
  });
  if (error) {
    throw new Error(mapFriendlyError(error, 'Gagal mengimpor data absensi massal.'));
  }
  const parsed = (data ?? {}) as Partial<AttendanceImportResult>;
  return {
    inserted_count: parsed.inserted_count ?? 0,
    updated_count: parsed.updated_count ?? 0,
    skipped_count: parsed.skipped_count ?? 0,
    failed_count: parsed.failed_count ?? 0,
    present_count: parsed.present_count,
    late_count: parsed.late_count,
    incomplete_count: parsed.incomplete_count,
    facts_refreshed: parsed.facts_refreshed,
    range_start: parsed.range_start ?? null,
    range_end: parsed.range_end ?? null,
    errors: Array.isArray(parsed.errors) ? parsed.errors : [],
  };
}
