import { listEmployees } from '@/features/employees/employeeService';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { addDaysISO } from '@/lib/geo';
import { getPaginationMeta, MAX_ADMIN_PAGE_SIZE, mergeUniqueById } from '@/lib/pagination';
import {
  buildQueryCacheKey,
  fetchWithSwrCache,
  invalidateQueryCache,
} from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  Employee,
  EmployeeSchedule,
  ScheduleChangeLog,
  Shift,
  ShiftTemplate,
  WorkforcePolicy,
} from '@/types/domain';

export interface BulkScheduleConflict {
  employee_id: string;
  employee_code?: string | null;
  work_date?: string | null;
  reason: string;
  leave_status?: string | null;
  detail?: string | null;
}

export interface BulkScheduleResult {
  inserted: number;
  updated: number;
  skipped: number;
  leave_conflicts: number;
  conflicts: BulkScheduleConflict[];
}

export interface BulkAssignSchedulesInput {
  employee_ids: string[] | null;
  department_id: string | null;
  start_date: string;
  end_date: string;
  shift_id: string | null;
  is_day_off: boolean;
  weekdays?: number[] | null;
  allow_overwrite?: boolean;
  skip_leave_conflicts?: boolean;
  note?: string | null;
}

export interface CopySchedulesInput {
  source_start: string;
  source_end: string;
  target_start: string;
  employee_ids?: string[] | null;
  department_id?: string | null;
  allow_overwrite?: boolean;
  skip_leave_conflicts?: boolean;
  note?: string | null;
}

export interface ScheduleLeaveConflictItem {
  id: string;
  employee_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  status: 'approved' | 'pending';
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
  } | null;
}


export async function listWorkforcePolicies(): Promise<WorkforcePolicy[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('workforce_policies')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as WorkforcePolicy[];
}

export async function upsertWorkforcePolicy(
  input: Omit<WorkforcePolicy, 'id'> & { id?: string | null },
): Promise<WorkforcePolicy> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_workforce_policy', {
    p_id: input.id ?? null,
    p_code: input.code,
    p_name: input.name,
    p_default_grace_minutes: input.default_grace_minutes,
    p_default_break_minutes: input.default_break_minutes,
    p_default_break_is_paid: input.default_break_is_paid,
    p_allow_flexible_shifts: input.allow_flexible_shifts,
    p_default_flex_window_minutes: input.default_flex_window_minutes,
    p_max_daily_overtime_minutes: input.max_daily_overtime_minutes,
    p_max_weekly_overtime_minutes: input.max_weekly_overtime_minutes,
    p_allow_self_correction: input.allow_self_correction,
    p_correction_window_days: input.correction_window_days,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as WorkforcePolicy;
}

export async function listShifts(): Promise<Shift[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('shifts')
    .select('*')
    .order('is_active', { ascending: false })
    .order('code', { ascending: true });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as Shift[];
}

export async function upsertShift(
  input: Omit<Shift, 'id' | 'expected_work_minutes'> & { id?: string | null },
): Promise<Shift> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_shift', {
    p_id: input.id ?? null,
    p_code: input.code,
    p_name: input.name,
    p_start_time: input.start_time,
    p_end_time: input.end_time,
    p_is_overnight: input.is_overnight,
    p_is_flexible: input.is_flexible,
    p_flex_window_minutes: input.flex_window_minutes,
    p_break_minutes: input.break_minutes,
    p_break_is_paid: input.break_is_paid,
    p_grace_minutes: input.grace_minutes,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('shift_templates');
  return data as Shift;
}

export async function listShiftTemplates(): Promise<ShiftTemplate[]> {
  const cacheKey = buildQueryCacheKey(null, 'shift_templates:all');
  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('shift_templates')
      .select(
        'id, code, name, cycle_days, description, is_active, slots:shift_template_slots(id, template_id, day_offset, shift_id, is_day_off, shift:shifts(id, code, name, start_time, end_time, is_overnight))',
      )
      .order('code', { ascending: true });
    if (error) throw new Error(mapFriendlyError(error));
    return (data ?? []) as unknown as ShiftTemplate[];
  });
}

export async function upsertShiftTemplate(input: {
  id?: string | null;
  code: string;
  name: string;
  cycle_days: 7 | 14 | 28;
  description?: string | null;
  is_active: boolean;
  slots: Array<{ day_offset: number; shift_id: string | null; is_day_off: boolean }>;
}): Promise<ShiftTemplate> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_shift_template', {
    p_id: input.id ?? null,
    p_code: input.code,
    p_name: input.name,
    p_cycle_days: input.cycle_days,
    p_description: input.description?.trim() || null,
    p_is_active: input.is_active,
    p_slots: input.slots,
  });
  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('shift_templates');
  return data as ShiftTemplate;
}

export async function listEmployeeSchedules(input: {
  startDate: string;
  endDate: string;
  employeeId?: string | null;
  employeeIds?: string[] | null;
  departmentId?: string | null;
}): Promise<EmployeeSchedule[]> {
  const client = requireSupabaseClient();
  const employeeJoin = input.departmentId
    ? 'employee:employees!inner(id, employee_code, full_name, department_id)'
    : 'employee:employees(id, employee_code, full_name, department_id)';
  const buildQuery = () => {
    let q = client
      .from('employee_schedules')
      .select(
        `id, employee_id, work_date, shift_id, template_id, scheduled_start_at, scheduled_end_at, is_day_off, source_type, version, note, ${employeeJoin}, shift:shifts(id, code, name, start_time, end_time, is_overnight, is_flexible, flex_window_minutes, break_minutes, break_is_paid, grace_minutes, expected_work_minutes, is_active)`,
      )
      .gte('work_date', input.startDate)
      .lte('work_date', input.endDate)
      .order('work_date', { ascending: true });

    if (input.employeeId) {
      q = q.eq('employee_id', input.employeeId);
    } else if (input.employeeIds && input.employeeIds.length > 0) {
      q = q.in('employee_id', input.employeeIds);
    }

    if (input.departmentId) {
      q = q.eq('employee.department_id', input.departmentId);
    }

    return q;
  };

  // Paginate safely beyond PostgREST 1,000-row cap for 100+ employees x monthly views
  const PAGE_SIZE = 1000;
  const MAX_PAGES = 10;
  const firstQuery = buildQuery();

  if (typeof firstQuery.range !== 'function') {
    const { data, error } = await firstQuery;
    if (error) throw new Error(mapFriendlyError(error));
    return (data ?? []) as unknown as EmployeeSchedule[];
  }

  const allRows: EmployeeSchedule[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const q = page === 0 ? firstQuery : buildQuery();
    const { data, error } = await q.range(from, to);
    if (error) throw new Error(mapFriendlyError(error));
    const batch = (data ?? []) as unknown as EmployeeSchedule[];
    allRows.push(...batch);
    if (batch.length < PAGE_SIZE) {
      break;
    }
  }
  return allRows;
}

/**
 * Loads all active employees across pages so scheduling selectors never silently
 * truncate at 100 rows on 100+ employee organizations.
 */
export async function listAllActiveEmployeesForScheduling(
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

export async function bulkAssignEmployeeSchedules(
  payload: BulkAssignSchedulesInput,
): Promise<BulkScheduleResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_bulk_assign_schedules', {
    p_employee_ids:
      payload.employee_ids && payload.employee_ids.length > 0 ? payload.employee_ids : null,
    p_department_id: payload.department_id || null,
    p_start_date: payload.start_date,
    p_end_date: payload.end_date,
    p_shift_id: payload.is_day_off ? null : payload.shift_id,
    p_is_day_off: payload.is_day_off,
    p_weekdays: payload.weekdays && payload.weekdays.length > 0 ? payload.weekdays : null,
    p_allow_overwrite: Boolean(payload.allow_overwrite),
    p_skip_leave_conflicts: payload.skip_leave_conflicts ?? true,
    p_note: payload.note?.trim() || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  const raw = (data ?? {}) as Partial<BulkScheduleResult>;
  return {
    inserted: Number(raw.inserted ?? 0),
    updated: Number(raw.updated ?? 0),
    skipped: Number(raw.skipped ?? 0),
    leave_conflicts: Number(raw.leave_conflicts ?? 0),
    conflicts: Array.isArray(raw.conflicts) ? raw.conflicts : [],
  };
}

export async function copyEmployeeSchedules(
  payload: CopySchedulesInput,
): Promise<BulkScheduleResult> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_copy_schedules', {
    p_source_start: payload.source_start,
    p_source_end: payload.source_end,
    p_target_start: payload.target_start,
    p_employee_ids:
      payload.employee_ids && payload.employee_ids.length > 0 ? payload.employee_ids : null,
    p_department_id: payload.department_id || null,
    p_allow_overwrite: Boolean(payload.allow_overwrite),
    p_skip_leave_conflicts: payload.skip_leave_conflicts ?? true,
    p_note: payload.note?.trim() || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  const raw = (data ?? {}) as Partial<BulkScheduleResult>;
  return {
    inserted: Number(raw.inserted ?? 0),
    updated: Number(raw.updated ?? 0),
    skipped: Number(raw.skipped ?? 0),
    leave_conflicts: Number(raw.leave_conflicts ?? 0),
    conflicts: Array.isArray(raw.conflicts) ? raw.conflicts : [],
  };
}

export async function listLeaveConflictsForScheduleRange(
  companyId: string | null | undefined,
  startDate: string,
  endDate: string,
  employeeIds?: string[] | null,
): Promise<ScheduleLeaveConflictItem[]> {
  if (!startDate || !endDate || endDate < startDate) return [];
  const client = requireSupabaseClient();
  let q = client
    .from('leave_requests')
    .select(
      'id, employee_id, leave_type, start_date, end_date, status, employee:employees!leave_requests_employee_id_fkey(id, employee_code, full_name)',
    )
    .in('status', ['approved', 'pending'])
    .lte('start_date', endDate)
    .gte('end_date', startDate)
    .order('start_date', { ascending: true });

  if (companyId) {
    q = q.eq('company_id', companyId);
  }
  if (employeeIds && employeeIds.length > 0) {
    q = q.in('employee_id', employeeIds);
  }

  const { data, error } = await q;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as unknown as ScheduleLeaveConflictItem[];
}

export function countDaysInRange(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return 0;
  return Math.round((endMs - startMs) / 86_400_000) + 1;
}

export function countMatchingWeekdaysInRange(
  startDate: string,
  endDate: string,
  weekdays?: number[] | null,
): number {
  const totalDays = countDaysInRange(startDate, endDate);
  if (totalDays <= 0 || totalDays > 366) return 0;
  const filterSet = weekdays && weekdays.length > 0 ? new Set(weekdays) : null;
  let count = 0;
  for (let i = 0; i < totalDays; i += 1) {
    const iso = addDaysISO(startDate, i);
    const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
    const isoDow = dow === 0 ? 7 : dow;
    if (!filterSet || filterSet.has(isoDow)) {
      count += 1;
    }
  }
  return count;
}

export function countLeaveConflictDaysInRange(
  conflicts: readonly ScheduleLeaveConflictItem[],
  startDate: string,
  endDate: string,
  weekdays?: number[] | null,
): number {
  if (conflicts.length === 0 || !startDate || !endDate || endDate < startDate) return 0;
  const filterSet = weekdays && weekdays.length > 0 ? new Set(weekdays) : null;
  const seenEmpDate = new Set<string>();

  for (const item of conflicts) {
    const effStart = item.start_date > startDate ? item.start_date : startDate;
    const effEnd = item.end_date < endDate ? item.end_date : endDate;
    const span = countDaysInRange(effStart, effEnd);
    for (let i = 0; i < span; i += 1) {
      const iso = addDaysISO(effStart, i);
      const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
      const isoDow = dow === 0 ? 7 : dow;
      if (!filterSet || filterSet.has(isoDow)) {
        seenEmpDate.add(`${item.employee_id}:${iso}`);
      }
    }
  }
  return seenEmpDate.size;
}

export type CopySchedulePreset =
  | 'last_week_to_this'
  | 'this_week_to_next'
  | 'last_month_to_this';

function formatUtcDateISO(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getIsoWeekMonday(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const dow = dt.getUTCDay();
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysISO(isoDate, offsetToMonday);
}

export function computeCopySchedulePreset(
  preset: CopySchedulePreset,
  todayIso: string,
): { sourceStart: string; sourceEnd: string; targetStart: string } {
  if (preset === 'last_week_to_this') {
    const thisMon = getIsoWeekMonday(todayIso);
    return {
      sourceStart: addDaysISO(thisMon, -7),
      sourceEnd: addDaysISO(thisMon, -1),
      targetStart: thisMon,
    };
  }
  if (preset === 'this_week_to_next') {
    const thisMon = getIsoWeekMonday(todayIso);
    return {
      sourceStart: thisMon,
      sourceEnd: addDaysISO(thisMon, 6),
      targetStart: addDaysISO(thisMon, 7),
    };
  }
  const [y, m] = todayIso.split('-').map(Number);
  const prevFirst = new Date(Date.UTC(y || 2026, (m || 1) - 2, 1));
  const prevLast = new Date(Date.UTC(y || 2026, (m || 1) - 1, 0));
  const thisFirst = new Date(Date.UTC(y || 2026, (m || 1) - 1, 1));
  return {
    sourceStart: formatUtcDateISO(prevFirst),
    sourceEnd: formatUtcDateISO(prevLast),
    targetStart: formatUtcDateISO(thisFirst),
  };
}

export function formatScheduleConflictReason(conflict: BulkScheduleConflict): string {
  switch (conflict.reason) {
    case 'LEAVE_CONFLICT':
      return conflict.leave_status === 'approved'
        ? 'Bentrok cuti (Disetujui)'
        : 'Bentrok pengajuan cuti (Menunggu)';
    case 'PERIOD_FINALIZED':
      return 'Periode payroll untuk tanggal ini sudah final';
    case 'SELF_ASSIGN_FORBIDDEN':
      return 'Tidak dapat mengatur jadwal shift milik sendiri';
    case 'FORBIDDEN_SCOPE':
      return 'Di luar cakupan izin departemen/perusahaan';
    case 'SHIFT_INACTIVE':
      return 'Shift sumber sudah tidak aktif';
    case 'SCHEDULE_CONFLICT':
      return conflict.detail
        ? conflict.detail.replace(/^SCHEDULE_CONFLICT:\s*/i, '')
        : 'Konflik jadwal atau absensi sudah tercatat';
    default:
      return conflict.detail ?? conflict.reason;
  }
}

export async function assignEmployeeSchedule(input: {
  employee_id: string;
  work_date: string;
  shift_id: string | null;
  is_day_off: boolean;
  note?: string | null;
  allow_overwrite: boolean;
}): Promise<EmployeeSchedule> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_assign_employee_schedule', {
    p_employee_id: input.employee_id,
    p_work_date: input.work_date,
    p_shift_id: input.is_day_off ? null : input.shift_id,
    p_is_day_off: input.is_day_off,
    p_note: input.note?.trim() || null,
    p_allow_overwrite: input.allow_overwrite,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as EmployeeSchedule;
}

export async function generateSchedulesFromTemplate(input: {
  template_id: string;
  start_date: string;
  end_date: string;
  employee_id: string | null;
  department_id: string | null;
  overwrite: boolean;
  note?: string | null;
}): Promise<{ applied: number; skipped: number }> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_generate_schedules_from_template', {
    p_template_id: input.template_id,
    p_start_date: input.start_date,
    p_end_date: input.end_date,
    p_employee_id: input.employee_id,
    p_department_id: input.department_id,
    p_overwrite: input.overwrite,
    p_note: input.note?.trim() || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as { applied: number; skipped: number };
}

export async function listScheduleChangeLogs(employeeId?: string | null): Promise<ScheduleChangeLog[]> {
  const client = requireSupabaseClient();
  let q = client
    .from('schedule_change_logs')
    .select(
      'id, schedule_id, employee_id, work_date, old_shift_id, new_shift_id, old_is_day_off, new_is_day_off, version, reason, changed_by, created_at, employee:employees(id, employee_code, full_name), old_shift:shifts!schedule_change_logs_old_shift_id_fkey(id, code, name), new_shift:shifts!schedule_change_logs_new_shift_id_fkey(id, code, name)',
    )
    .order('created_at', { ascending: false })
    .limit(100);

  if (employeeId) {
    q = q.eq('employee_id', employeeId);
  }

  const { data, error } = await q;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as unknown as ScheduleChangeLog[];
}
