import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Employee, EmployeeSummary } from '@/types/domain';

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

/**
 * Fetches the authenticated user's linked employee master record using `.maybeSingle()`
 * so unlinked accounts cleanly receive `null` without triggering PostgREST HTTP 406.
 */
export async function getMyProfile(): Promise<Employee | null> {
  const client = requireClient();
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('AUTH_REQUIRED');

  const { data, error } = await client
    .from('employees')
    .select(
      'id, profile_id, employee_code, full_name, department_id, position, hire_date, end_date, employment_type, status, phone, address, birth_date, emergency_contact, nik_demo, created_at, updated_at, department:departments!employees_department_id_fkey(id, code, name)',
    )
    .eq('profile_id', uid)
    .maybeSingle();

  if (error) throw new Error(mapServerError(error));
  if (!data) return null;
  return data as unknown as Employee;
}

export async function updateMyProfile(input: {
  full_name: string;
  phone: string;
  address: string;
  birth_date: string;
  emergency_contact: string;
  nik_demo: string;
}): Promise<Employee> {
  const client = requireClient();
  const { data, error } = await client.rpc('update_my_profile', {
    p_full_name: input.full_name,
    p_phone: input.phone || null,
    p_address: input.address || null,
    p_birth_date: input.birth_date || null,
    p_emergency_contact: input.emergency_contact || null,
    p_nik_demo: input.nik_demo || null,
  });

  if (error) throw new Error(mapServerError(error));
  return data as Employee;
}

export async function getMySummary(): Promise<EmployeeSummary> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_my_summary');
  if (error) throw new Error(mapServerError(error));
  return data as EmployeeSummary;
}
