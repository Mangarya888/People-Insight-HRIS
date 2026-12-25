import { mapServerError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { LeaveBalanceLedgerEntry, LeaveRequest } from '@/types/domain';

function requireClient() {
  if (!supabase) throw new Error('NETWORK_ERROR');
  return supabase;
}

export interface AccrualRunResult {
  processed: number;
  created: number;
  skipped: number;
}

export interface CarryForwardRunResult {
  transferred: number;
  expired: number;
  skipped: number;
}

export interface ExpiryRunResult {
  expired_lots: number;
  skipped: number;
}

export async function runLeaveAccrual(input: {
  periodMonth: string; // YYYY-MM-01
  policyId?: string | null;
}): Promise<AccrualRunResult> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_run_leave_accrual', {
    p_period_month: input.periodMonth,
    p_policy_id: input.policyId ?? null,
  });

  if (error) throw new Error(mapServerError(error));
  return data as AccrualRunResult;
}

export async function runLeaveCarryForward(input: {
  fromYear: number;
  toYear: number;
  leaveTypeId?: string | null;
}): Promise<CarryForwardRunResult> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_run_leave_carry_forward', {
    p_from_year: input.fromYear,
    p_to_year: input.toYear,
    p_leave_type_id: input.leaveTypeId ?? null,
  });

  if (error) throw new Error(mapServerError(error));
  return data as CarryForwardRunResult;
}

export async function expireLeaveBalances(asOfDate?: string | null): Promise<ExpiryRunResult> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_expire_leave_balances', {
    p_as_of_date: asOfDate || null,
  });

  if (error) throw new Error(mapServerError(error));
  return data as ExpiryRunResult;
}

export async function adjustLeaveBalance(input: {
  employee_id: string;
  leave_type_id: string;
  entry_type: 'opening_balance' | 'hr_adjustment';
  delta_days: number;
  effective_date: string;
  note: string;
  expires_at?: string | null;
  idempotency_key?: string | null;
}): Promise<LeaveBalanceLedgerEntry> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_adjust_leave_balance', {
    p_employee_id: input.employee_id,
    p_leave_type_id: input.leave_type_id,
    p_entry_type: input.entry_type,
    p_delta_days: input.delta_days,
    p_effective_date: input.effective_date,
    p_note: input.note.trim(),
    p_expires_at: input.expires_at ?? null,
    p_idempotency_key: input.idempotency_key ?? null,
  });

  if (error) throw new Error(mapServerError(error));
  return data as LeaveBalanceLedgerEntry;
}

export async function reverseLeaveDeduction(input: {
  original_debit_ledger_id: string;
  reverse_days: number;
  note: string;
  idempotency_key?: string | null;
}): Promise<LeaveBalanceLedgerEntry> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_reverse_leave_deduction', {
    p_original_debit_ledger_id: input.original_debit_ledger_id,
    p_reverse_days: input.reverse_days,
    p_note: input.note.trim(),
    p_idempotency_key: input.idempotency_key ?? null,
  });

  if (error) throw new Error(mapServerError(error));
  return data as LeaveBalanceLedgerEntry;
}

export async function attachLeavePolicySnapshot(input: {
  leave_id: string;
  employee_leave_policy_id: string;
}): Promise<LeaveRequest> {
  const client = requireClient();
  const { data, error } = await client.rpc('admin_attach_leave_policy_snapshot', {
    p_leave_id: input.leave_id,
    p_employee_leave_policy_id: input.employee_leave_policy_id,
  });

  if (error) throw new Error(mapServerError(error));
  return data as LeaveRequest;
}

export async function listEmployeeLeaveLedger(input: {
  employeeId?: string | null;
  leaveTypeId?: string | null;
}): Promise<LeaveBalanceLedgerEntry[]> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_employee_leave_ledger', {
    p_employee_id: input.employeeId ?? null,
    p_leave_type_id: input.leaveTypeId ?? null,
  });

  if (error) throw new Error(mapServerError(error));
  return (data ?? []) as LeaveBalanceLedgerEntry[];
}
