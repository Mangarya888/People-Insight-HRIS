import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { EmployeeLeavePolicyAssignment } from '@/types/domain';

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

export async function listEmployeeLeavePolicies(): Promise<EmployeeLeavePolicyAssignment[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('employee_leave_policies')
    .select(
      'id, employee_id, leave_type_id, policy_id, effective_from, effective_to, created_at, employee:employees(id, employee_code, full_name, department_id, status), leave_type:leave_types(id, code, name), policy:leave_policies(id, policy_code, version, name, effective_from, effective_to)',
    )
    .order('effective_from', { ascending: false });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as unknown as EmployeeLeavePolicyAssignment[];
}

export async function listMyLeavePolicyAssignments(
  employeeId: string | null | undefined,
): Promise<EmployeeLeavePolicyAssignment[]> {
  const normalizedId = typeof employeeId === 'string' ? employeeId.trim() : '';
  if (!normalizedId) return [];
  const client = requireClient();
  const { data, error } = await client
    .from('employee_leave_policies')
    .select(
      'id, employee_id, leave_type_id, policy_id, effective_from, effective_to, created_at, leave_type:leave_types(id, code, name), policy:leave_policies(id, policy_code, version, name, effective_from, effective_to, annual_entitlement_days, accrual_method, allow_carry_forward, max_carry_forward_days, carry_forward_expiry_months)',
    )
    .eq('employee_id', normalizedId)
    .order('effective_from', { ascending: false });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as unknown as EmployeeLeavePolicyAssignment[];
}

export async function assignEmployeeLeavePolicy(input: {
  employee_id: string;
  policy_id: string;
  effective_from: string;
  effective_to: string | null;
}): Promise<EmployeeLeavePolicyAssignment> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_assign_employee_leave_policy', {
    p_employee_id: input.employee_id,
    p_policy_id: input.policy_id,
    p_effective_from: input.effective_from,
    p_effective_to: input.effective_to,
  });

  if (error) throw new Error(mapServerError(error));
  return data as EmployeeLeavePolicyAssignment;
}
