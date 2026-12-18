import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type {
  Department,
  Employee,
  EmploymentType,
  ProvisionedProfile,
} from '@/types/domain';

function requireClient() {
  if (!supabase) {
    throw new Error('NETWORK_ERROR');
  }
  return supabase;
}

export async function listDepartments(): Promise<Department[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('departments')
    .select('id, code, name, is_active, created_at, updated_at')
    .order('code', { ascending: true });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as Department[];
}

export async function listEmployees(): Promise<Employee[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('employees')
    .select(
      'id, profile_id, employee_code, full_name, department_id, manager_id, position, hire_date, end_date, employment_type, status, phone, address, birth_date, emergency_contact, nik_demo, created_at, updated_at, department:departments(id, code, name)',
    )
    .order('employee_code', { ascending: true });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as unknown as Employee[];
}

export async function listProvisionedProfiles(): Promise<ProvisionedProfile[]> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_list_provisioned_profiles');
  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as ProvisionedProfile[];
}

export async function upsertDepartment(input: {
  id?: string | null;
  code: string;
  name: string;
  is_active: boolean;
}): Promise<Department> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_upsert_department', {
    p_id: input.id ?? null,
    p_code: input.code,
    p_name: input.name,
    p_is_active: input.is_active,
  });

  if (error) throw new Error(mapServerError(error));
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
}): Promise<Employee> {
  const client = requireClient();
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
  });

  if (error) throw new Error(mapServerError(error));
  return data as Employee;
}

export async function deactivateEmployee(employeeId: string): Promise<Employee> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_set_employee_status', {
    p_employee_id: employeeId,
    p_status: 'inactive',
  });

  if (error) throw new Error(mapServerError(error));
  return data as Employee;
}
