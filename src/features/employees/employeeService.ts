import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  attachPaginationMeta,
  resolvePageRange,
  type AdminListPaginationOptions,
} from '@/lib/pagination';
import {
  buildQueryCacheKey,
  fetchWithSwrCache,
  invalidateQueryCache,
} from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  Department,
  Employee,
  EmploymentType,
  ProvisionedProfile,
} from '@/types/domain';


export async function listDepartments(): Promise<Department[]> {
  const cacheKey = buildQueryCacheKey(null, 'departments:all');
  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('departments')
      .select('id, code, name, is_active, created_at, updated_at')
      .order('code', { ascending: true });

    if (error) throw new Error(mapFriendlyError(error));
    return (data ?? []) as Department[];
  });
}

export interface EmployeeAdminListOptions extends AdminListPaginationOptions {
  status?: 'active' | 'inactive';
  departmentId?: string;
}

export async function listEmployees(
  companyId?: string | null,
  options?: EmployeeAdminListOptions,
): Promise<Employee[]> {
  const { page, pageSize, from, to } = resolvePageRange(options);
  const normalizedCompanyId = typeof companyId === 'string' ? companyId.trim() : '';
  const resource = `employees:${page}:${pageSize}:${options?.status ?? 'all'}:${options?.departmentId ?? 'all'}`;
  const cacheKey = buildQueryCacheKey(normalizedCompanyId || null, resource);

  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    let query = client
      .from('employees')
      .select(
        'id, company_id, profile_id, employee_code, full_name, department_id, manager_id, position, hire_date, end_date, employment_type, status, phone, address, birth_date, emergency_contact, nik_demo, created_at, updated_at, department:departments!employees_department_id_fkey(id, code, name)',
        { count: 'exact' },
      );

    if (normalizedCompanyId) {
      query = query.eq('company_id', normalizedCompanyId);
    }
    if (options?.status) {
      query = query.eq('status', options.status);
    }
    if (options?.departmentId) {
      query = query.eq('department_id', options.departmentId);
    }

    const { data, count, error } = await query
      .order('employee_code', { ascending: true })
      .range(from, to);

    if (error) throw new Error(mapFriendlyError(error));
    const rows = (data ?? []) as unknown as Employee[];
    return attachPaginationMeta(rows, { count, page, pageSize, to });
  });
}

export async function listProvisionedProfiles(): Promise<ProvisionedProfile[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_list_provisioned_profiles');
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ProvisionedProfile[];
}

export async function upsertDepartment(input: {
  id?: string | null;
  code: string;
  name: string;
  is_active: boolean;
}): Promise<Department> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_department', {
    p_id: input.id ?? null,
    p_code: input.code,
    p_name: input.name,
    p_is_active: input.is_active,
  });

  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('departments');
  return data as Department;
}

export async function upsertEmployee(input: {
  id?: string | null;
  profile_id?: string | null;
  employee_code: string;
  full_name: string;
  department_id: string;
  position: string;
  hire_date: string;
  end_date?: string | null;
  employment_type: EmploymentType;
  manager_id?: string | null;
  phone?: string | null;
}): Promise<Employee> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_employee', {
    p_id: input.id ?? null,
    p_profile_id: input.profile_id || null,
    p_employee_code: input.employee_code,
    p_full_name: input.full_name,
    p_department_id: input.department_id,
    p_position: input.position,
    p_hire_date: input.hire_date,
    p_end_date: input.end_date || null,
    p_employment_type: input.employment_type,
    p_manager_id: input.manager_id || null,
    p_phone: input.phone?.trim() || null,
  });

  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('employees');
  return data as Employee;
}

export interface EmployeeContractRow {
  id: string;
  contract_number: string;
  contract_type: 'permanent' | 'contract' | 'intern' | 'probation';
  status: 'scheduled' | 'active' | 'expired' | 'terminated';
  valid_from: string;
  valid_to: string | null;
  is_rehire: boolean;
}

export interface EmployeeAssignmentTimelineRow {
  id: string;
  assignment_type: 'primary' | 'secondary' | 'acting';
  position_title_snapshot: string;
  effective_from: string;
  effective_to: string | null;
  allocation_pct: number;
  is_active: boolean;
}

export interface EmployeeInvitationStatusRow {
  id: string;
  email: string;
  status: 'created' | 'sent' | 'failed' | 'expired' | 'linked' | 'superseded';
  version: number;
  expires_at: string;
  sent_at: string | null;
  linked_at: string | null;
}

export interface EmployeeLifecycleDetail {
  contracts: EmployeeContractRow[];
  assignments: EmployeeAssignmentTimelineRow[];
  invitations: EmployeeInvitationStatusRow[];
}

export async function getEmployeeLifecycle(
  employeeId: string,
): Promise<EmployeeLifecycleDetail> {
  const client = requireSupabaseClient();
  const [contractsRes, assignmentsRes, invitationsRes] = await Promise.all([
    client
      .from('employee_contracts')
      .select('id, contract_number, contract_type, status, valid_from, valid_to, is_rehire')
      .eq('employee_id', employeeId)
      .order('valid_from', { ascending: false }),
    client
      .from('employee_assignments')
      .select(
        'id, assignment_type, position_title_snapshot, effective_from, effective_to, allocation_pct, is_active',
      )
      .eq('employee_id', employeeId)
      .order('effective_from', { ascending: false }),
    client
      .from('employee_invitations')
      .select('id, email, status, version, expires_at, sent_at, linked_at')
      .eq('employee_id', employeeId)
      .order('version', { ascending: false }),
  ]);

  return {
    contracts: contractsRes.error ? [] : ((contractsRes.data ?? []) as EmployeeContractRow[]),
    assignments: assignmentsRes.error
      ? []
      : ((assignmentsRes.data ?? []) as EmployeeAssignmentTimelineRow[]),
    invitations: invitationsRes.error
      ? []
      : ((invitationsRes.data ?? []) as EmployeeInvitationStatusRow[]),
  };
}

export async function deactivateEmployee(employeeId: string): Promise<Employee> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_set_employee_status', {
    p_employee_id: employeeId,
    p_status: 'inactive',
  });

  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('employees');
  return data as Employee;
}
