import { mapFriendlyError } from '@/lib/friendlyErrors';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  EmployeeSchedule,
  ScheduleChangeLog,
  Shift,
  ShiftTemplate,
  WorkforcePolicy,
} from '@/types/domain';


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
  return data as Shift;
}

export async function listShiftTemplates(): Promise<ShiftTemplate[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('shift_templates')
    .select(
      'id, code, name, cycle_days, description, is_active, slots:shift_template_slots(id, template_id, day_offset, shift_id, is_day_off, shift:shifts(id, code, name, start_time, end_time, is_overnight))',
    )
    .order('code', { ascending: true });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as unknown as ShiftTemplate[];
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
  return data as ShiftTemplate;
}

export async function listEmployeeSchedules(input: {
  startDate: string;
  endDate: string;
  employeeId?: string | null;
}): Promise<EmployeeSchedule[]> {
  const client = requireSupabaseClient();
  let q = client
    .from('employee_schedules')
    .select(
      'id, employee_id, work_date, shift_id, template_id, scheduled_start_at, scheduled_end_at, is_day_off, source_type, version, note, employee:employees(id, employee_code, full_name, department_id), shift:shifts(id, code, name, start_time, end_time, is_overnight, is_flexible, flex_window_minutes, break_minutes, break_is_paid, grace_minutes, expected_work_minutes, is_active)',
    )
    .gte('work_date', input.startDate)
    .lte('work_date', input.endDate)
    .order('work_date', { ascending: true });

  if (input.employeeId) {
    q = q.eq('employee_id', input.employeeId);
  }

  const { data, error } = await q;
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as unknown as EmployeeSchedule[];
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
