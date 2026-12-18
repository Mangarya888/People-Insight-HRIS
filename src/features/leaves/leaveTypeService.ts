import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { LeaveTypeConfig } from '@/types/domain';

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

export async function listLeaveTypes(): Promise<LeaveTypeConfig[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('leave_types')
    .select(
      'id, code, name, description, is_paid, deducts_balance, requires_evidence, evidence_required_after_days, max_days_per_request, is_system, is_active',
    )
    .order('is_system', { ascending: false })
    .order('name', { ascending: true });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as LeaveTypeConfig[];
}

export async function upsertLeaveType(input: {
  id?: string | null;
  code: string;
  name: string;
  description?: string | null;
  is_paid: boolean;
  deducts_balance: boolean;
  requires_evidence: boolean;
  evidence_required_after_days: number | null;
  max_days_per_request: number;
  is_active: boolean;
}): Promise<LeaveTypeConfig> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_upsert_leave_type', {
    p_id: input.id ?? null,
    p_code: input.code,
    p_name: input.name,
    p_description: input.description?.trim() ? input.description.trim() : null,
    p_is_paid: input.is_paid,
    p_deducts_balance: input.deducts_balance,
    p_requires_evidence: input.requires_evidence,
    p_evidence_required_after_days: input.evidence_required_after_days,
    p_max_days_per_request: input.max_days_per_request,
    p_is_active: input.is_active,
  });

  if (error) throw new Error(mapServerError(error));
  return data as LeaveTypeConfig;
}
