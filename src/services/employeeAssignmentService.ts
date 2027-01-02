import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  buildQueryCacheKey,
  fetchWithSwrCache,
  invalidateQueryCache,
} from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';

export type AssignmentEmploymentStatus =
  | 'permanent'
  | 'contract'
  | 'intern'
  | 'probation'
  | 'active'
  | 'inactive';

export interface EmployeeAssignmentHistoryItem {
  id: string;
  company_id: string;
  employee_id: string;
  department_id: string | null;
  department_code: string | null;
  department_name: string | null;
  office_location_id: string | null;
  office_location_name: string | null;
  cost_center_code: string;
  job_title: string | null;
  employment_status: string | null;
  base_salary: number;
  currency: string;
  effective_from: string;
  effective_to: string | null;
  change_reason: string | null;
  assignment_type: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmployeeAssignmentAsOfRow {
  assignment_id: string;
  company_id: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  employee_status: string;
  hire_date: string;
  department_id: string | null;
  department_code: string | null;
  department_name: string | null;
  office_location_id: string | null;
  office_location_name: string | null;
  cost_center_code: string;
  job_title: string | null;
  employment_status: string | null;
  base_salary: number;
  currency: string;
  effective_from: string;
  effective_to: string | null;
  change_reason: string | null;
}

export interface RecordEmployeeAssignmentInput {
  employeeId: string;
  effectiveFrom: string;
  departmentId?: string | null;
  officeLocationId?: string | null;
  costCenterCode: string;
  jobTitle: string;
  employmentStatus?: AssignmentEmploymentStatus | string | null;
  baseSalary?: number | null;
  currency?: string | null;
  changeReason?: string | null;
}

export interface OfficeLocationOption {
  id: string;
  name: string;
  is_active: boolean;
}

interface RawHistoryRow extends Omit<EmployeeAssignmentHistoryItem, 'base_salary'> {
  base_salary: number | string | null;
}

interface RawAsOfRow extends Omit<EmployeeAssignmentAsOfRow, 'base_salary'> {
  base_salary: number | string | null;
}

function toNumber(val: number | string | null | undefined): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export async function getEmployeeAssignmentHistory(
  employeeId: string,
): Promise<EmployeeAssignmentHistoryItem[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_employee_assignment_history', {
    p_employee_id: employeeId,
  });
  if (error) {
    throw new Error(mapFriendlyError(error, 'Gagal memuat riwayat penugasan karyawan.'));
  }
  const rows = (Array.isArray(data) ? data : []) as RawHistoryRow[];
  return rows.map((row) => ({
    ...row,
    base_salary: toNumber(row.base_salary),
  }));
}

export async function getEmployeeAssignmentAsOf(
  companyId: string | null | undefined,
  asOfDate?: string,
): Promise<EmployeeAssignmentAsOfRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_employee_assignment_as_of', {
    p_company_id: companyId ?? null,
    ...(asOfDate ? { p_as_of: asOfDate } : {}),
  });
  if (error) {
    throw new Error(mapFriendlyError(error, 'Gagal memuat snapshot penugasan per tanggal.'));
  }
  const rows = (Array.isArray(data) ? data : []) as RawAsOfRow[];
  return rows.map((row) => ({
    ...row,
    base_salary: toNumber(row.base_salary),
  }));
}

export async function recordEmployeeAssignment(
  input: RecordEmployeeAssignmentInput,
): Promise<EmployeeAssignmentHistoryItem> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_record_employee_assignment', {
    p_employee_id: input.employeeId,
    p_effective_from: input.effectiveFrom,
    p_department_id: input.departmentId ?? null,
    p_office_location_id: input.officeLocationId ?? null,
    p_cost_center_code: input.costCenterCode.trim().toUpperCase(),
    p_job_title: input.jobTitle.trim(),
    p_employment_status: input.employmentStatus ?? null,
    p_base_salary: input.baseSalary ?? null,
    p_currency: input.currency ?? null,
    p_change_reason: input.changeReason?.trim() || null,
  });
  if (error) {
    throw new Error(mapFriendlyError(error, 'Gagal mencatat mutasi atau promosi karyawan.'));
  }
  invalidateQueryCache('employees');
  const raw = (data ?? {}) as RawHistoryRow;
  return {
    ...raw,
    base_salary: toNumber(raw.base_salary),
  };
}

export async function listCompanyOfficeLocations(
  companyId?: string | null,
): Promise<OfficeLocationOption[]> {
  const cacheKey = buildQueryCacheKey(companyId ?? null, 'office_locations:options');
  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    let query = client
      .from('office_locations')
      .select('id, name, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });
    if (companyId) {
      query = query.eq('company_id', companyId);
    }
    const { data, error } = await query;
    if (error) {
      throw new Error(mapFriendlyError(error, 'Gagal memuat daftar lokasi kantor.'));
    }
    return (data ?? []) as OfficeLocationOption[];
  });
}
