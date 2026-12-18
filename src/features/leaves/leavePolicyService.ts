import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { AccrualMethod, EmploymentType, LeavePolicy, RoundingMode } from '@/types/domain';

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

export async function listLeavePolicies(): Promise<LeavePolicy[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('leave_policies')
    .select(
      'id, policy_code, version, leave_type_id, name, effective_from, effective_to, annual_entitlement_days, accrual_method, proration_cutoff_day, require_full_month_end, rounding_mode, allow_carry_forward, max_carry_forward_days, carry_forward_expiry_months, allow_negative_balance, is_active, created_at, leave_type:leave_types(id, code, name, deducts_balance), eligibilities:leave_policy_eligibilities(id, policy_id, employment_types, min_tenure_months, department_id, department:departments(id, code, name))',
    )
    .order('policy_code', { ascending: true })
    .order('version', { ascending: false });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as unknown as LeavePolicy[];
}

export async function upsertLeavePolicy(input: {
  id?: string | null;
  policy_code: string;
  leave_type_id: string;
  name: string;
  effective_from: string;
  effective_to: string | null;
  annual_entitlement_days: number;
  accrual_method: AccrualMethod;
  proration_cutoff_day: number;
  require_full_month_end: boolean;
  rounding_mode: RoundingMode;
  allow_carry_forward: boolean;
  max_carry_forward_days: number;
  carry_forward_expiry_months: number | null;
  is_active: boolean;
  eligibilities: Array<{
    employment_types: EmploymentType[];
    min_tenure_months: number;
    department_id: string | null;
  }>;
}): Promise<LeavePolicy> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_upsert_leave_policy', {
    p_id: input.id ?? null,
    p_policy_code: input.policy_code,
    p_leave_type_id: input.leave_type_id,
    p_name: input.name,
    p_effective_from: input.effective_from,
    p_effective_to: input.effective_to,
    p_annual_entitlement_days: input.annual_entitlement_days,
    p_accrual_method: input.accrual_method,
    p_proration_cutoff_day: input.proration_cutoff_day,
    p_require_full_month_end: input.require_full_month_end,
    p_rounding_mode: input.rounding_mode,
    p_allow_carry_forward: input.allow_carry_forward,
    p_max_carry_forward_days: input.allow_carry_forward ? input.max_carry_forward_days : 0,
    p_carry_forward_expiry_months: input.allow_carry_forward
      ? input.carry_forward_expiry_months
      : null,
    p_allow_negative_balance: false,
    p_is_active: input.is_active,
    p_eligibilities: input.eligibilities,
  });

  if (error) throw new Error(mapServerError(error));
  return data as LeavePolicy;
}
