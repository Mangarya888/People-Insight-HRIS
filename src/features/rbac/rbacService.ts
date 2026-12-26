import { mapFriendlyError } from '@/lib/friendlyErrors';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  MyPermissionsResponse,
  PermissionDelegationRow,
  RbacOverviewResponse,
  RbacScopeType,
  UserRoleAssignmentRow,
} from '@/types/domain';


export async function getMyPermissions(): Promise<MyPermissionsResponse> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_my_permissions');
  if (error) throw new Error(mapFriendlyError(error));
  return data as MyPermissionsResponse;
}

export async function checkServerPermission(
  permissionCode: string,
  scopeType: RbacScopeType = 'global',
  scopeId?: string | null,
): Promise<boolean> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('has_permission', {
    p_permission_code: permissionCode,
    p_scope_type: scopeType,
    p_scope_id: scopeType === 'global' ? null : scopeId || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return Boolean(data);
}

export async function adminListRbacOverview(
  limitLogs = 100,
): Promise<RbacOverviewResponse> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_list_rbac_overview', {
    p_limit_logs: limitLogs,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as RbacOverviewResponse;
}

export async function adminUpsertRolePermissions(input: {
  role_code: string;
  permission_codes: string[];
  role_name?: string | null;
  description?: string | null;
  hierarchy_rank?: number | null;
}): Promise<{ role_id: string; role_code: string; permission_count: number }> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_role_permissions', {
    p_role_code: input.role_code,
    p_permission_codes: input.permission_codes,
    p_role_name: input.role_name || null,
    p_description: input.description || null,
    p_hierarchy_rank: input.hierarchy_rank ?? null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as { role_id: string; role_code: string; permission_count: number };
}

export async function adminAssignUserRole(input: {
  id?: string | null;
  profile_id: string;
  role_code: string;
  scope_type: RbacScopeType;
  scope_id?: string | null;
  effective_from: string;
  effective_to?: string | null;
  note?: string | null;
  is_active: boolean;
}): Promise<UserRoleAssignmentRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_assign_user_role', {
    p_id: input.id || null,
    p_profile_id: input.profile_id,
    p_role_code: input.role_code,
    p_scope_type: input.scope_type,
    p_scope_id: input.scope_type === 'global' ? null : input.scope_id || null,
    p_effective_from: input.effective_from,
    p_effective_to: input.effective_to || null,
    p_note: input.note || null,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as UserRoleAssignmentRow;
}

export async function managePermissionDelegation(input: {
  delegator_profile_id: string;
  delegate_profile_id: string;
  delegated_permissions: string[];
  scope_type: RbacScopeType;
  scope_id?: string | null;
  valid_from: string;
  valid_until: string;
  reason: string;
  allow_sensitive_delegation?: boolean;
}): Promise<PermissionDelegationRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('manage_permission_delegation', {
    p_delegator_profile_id: input.delegator_profile_id,
    p_delegate_profile_id: input.delegate_profile_id,
    p_delegated_permissions: input.delegated_permissions,
    p_scope_type: input.scope_type,
    p_scope_id: input.scope_type === 'global' ? null : input.scope_id || null,
    p_valid_from: input.valid_from,
    p_valid_until: input.valid_until,
    p_reason: input.reason,
    p_allow_sensitive_delegation: Boolean(input.allow_sensitive_delegation),
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as PermissionDelegationRow;
}

export async function updatePermissionDelegation(input: {
  delegation_id: string;
  delegated_permissions: string[];
  scope_type: RbacScopeType;
  scope_id?: string | null;
  valid_from: string;
  valid_until: string;
  reason: string;
}): Promise<PermissionDelegationRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('update_permission_delegation', {
    p_delegation_id: input.delegation_id,
    p_delegated_permissions: input.delegated_permissions,
    p_scope_type: input.scope_type,
    p_scope_id: input.scope_type === 'global' ? null : input.scope_id || null,
    p_valid_from: input.valid_from,
    p_valid_until: input.valid_until,
    p_reason: input.reason,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as PermissionDelegationRow;
}

export async function adminRevokePermissionDelegation(
  delegationId: string,
  reason?: string | null,
): Promise<PermissionDelegationRow> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_revoke_permission_delegation', {
    p_delegation_id: delegationId,
    p_reason: reason || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as PermissionDelegationRow;
}
