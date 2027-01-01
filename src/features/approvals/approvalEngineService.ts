import { mapFriendlyError } from '@/lib/friendlyErrors';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  ApprovalDecisionAction,
  ApprovalInboxItem,
  ApprovalModuleType,
  ApprovalMonitoringRow,
  ApprovalStepDecisionRow,
  ApprovalWorkflowWithSteps,
} from '@/types/domain';
import type { ApprovalWorkflowFormValues } from '@/features/approvals/approvalEngineSchemas';


export const APPROVAL_MODULE_LABELS: Record<ApprovalModuleType, string> = {
  leave: 'Izin & Cuti',
  overtime: 'Lembur',
  attendance_correction: 'Koreksi Absensi',
  payroll: 'Payroll',
};

export const APPROVER_TYPE_LABELS: Record<string, string> = {
  solid_manager: 'Atasan Langsung (Solid Manager)',
  department_head: 'Kepala Departemen',
  hr: 'HR Manager / Admin',
  finance: 'Finance Approver',
  specific_role: 'Role Spesifik',
  specific_employee: 'Karyawan Spesifik',
};

export async function listApprovalWorkflows(
  moduleType?: ApprovalModuleType | null,
): Promise<ApprovalWorkflowWithSteps[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_list_approval_workflows', {
    p_module_type: moduleType ?? null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ApprovalWorkflowWithSteps[];
}

export async function upsertApprovalWorkflow(
  values: ApprovalWorkflowFormValues,
): Promise<{ workflow_id: string; workflow_code: string; version: number; step_count: number }> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_approval_workflow', {
    p_workflow_code: values.workflow_code,
    p_module_type: values.module_type,
    p_name: values.name,
    p_description: values.description?.trim() || null,
    p_scope_type: values.scope_type,
    p_scope_id: values.scope_type === 'global' ? null : (values.scope_id ?? null),
    p_effective_from: values.effective_from,
    p_effective_to: values.effective_to || null,
    p_is_active: values.is_active,
    p_steps: values.steps.map((s) => ({
      step_order: s.step_order,
      parallel_group_key: s.parallel_group_key,
      approval_mode: s.approval_mode,
      step_name: s.step_name,
      approver_type: s.approver_type,
      target_role_code: s.approver_type === 'specific_role' ? (s.target_role_code ?? null) : null,
      target_employee_id:
        s.approver_type === 'specific_employee' ? (s.target_employee_id ?? null) : null,
      allow_delegation: s.allow_delegation,
      skip_if_unassigned: s.skip_if_unassigned,
      sla_hours: s.sla_hours,
      escalation_target: s.escalation_target,
    })),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as { workflow_id: string; workflow_code: string; version: number; step_count: number };
}

export async function getMyApprovalInbox(): Promise<ApprovalInboxItem[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_my_approval_inbox');
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ApprovalInboxItem[];
}

export async function submitApprovalInstance(input: {
  moduleType: ApprovalModuleType;
  entityId: string;
  idempotencyKey?: string | null;
}): Promise<{ id: string; overall_status: string; current_step_order: number }> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('submit_approval_instance', {
    p_module_type: input.moduleType,
    p_entity_id: input.entityId,
    p_idempotency_key: input.idempotencyKey ?? null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as { id: string; overall_status: string; current_step_order: number };
}

export async function processApprovalAction(input: {
  instanceId: string;
  action: ApprovalDecisionAction;
  note?: string;
  stepId?: string | null;
  idempotencyKey?: string | null;
  expectedUpdatedAt?: string | null;
}): Promise<unknown> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('process_approval_action', {
    p_instance_id: input.instanceId,
    p_action: input.action,
    p_note: input.note?.trim() || null,
    p_step_id: input.stepId ?? null,
    p_idempotency_key: input.idempotencyKey ?? null,
    ...(input.expectedUpdatedAt ? { p_expected_updated_at: input.expectedUpdatedAt } : {}),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data;
}

export async function getApprovalMonitoring(filters?: {
  moduleType?: ApprovalModuleType | null;
  status?: string | null;
  onlyOverdue?: boolean;
  departmentId?: string | null;
}): Promise<ApprovalMonitoringRow[]> {
  const client = requireSupabaseClient();
  if (filters?.departmentId) {
    const { data, error } = await client.rpc('get_approval_monitoring_v2', {
      p_module_type: filters?.moduleType ?? null,
      p_status: filters?.status ?? null,
      p_only_overdue: Boolean(filters?.onlyOverdue),
      p_department_id: filters.departmentId,
    });
    if (error) throw new Error(mapFriendlyError(error));
    return (data ?? []) as ApprovalMonitoringRow[];
  }
  const { data, error } = await client.rpc('get_approval_monitoring', {
    p_module_type: filters?.moduleType ?? null,
    p_status: filters?.status ?? null,
    p_only_overdue: Boolean(filters?.onlyOverdue),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ApprovalMonitoringRow[];
}

export async function escalateOverdueApprovals(input?: {
  instanceId?: string | null;
  note?: string;
}): Promise<{ escalated_count: number }> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_escalate_overdue_approvals', {
    p_instance_id: input?.instanceId ?? null,
    p_note: input?.note?.trim() || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as { escalated_count: number };
}

export async function getApprovalInstanceHistory(
  instanceId: string,
): Promise<ApprovalStepDecisionRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_approval_instance_history', {
    p_instance_id: instanceId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as ApprovalStepDecisionRow[];
}
