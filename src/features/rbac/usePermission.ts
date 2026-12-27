import { useAuth } from '@/features/auth/useAuth';
import { resolveActiveCompanyRoleLabel } from '@/lib/format';
import type {
  CompanyMembershipRole,
  MyPermissionsResponse,
  PermissionGrant,
  RbacScopeType,
} from '@/types/domain';

export { resolveActiveCompanyRoleLabel };

export interface ScopeTarget {
  scopeType: RbacScopeType;
  scopeId?: string | null;
}

export type PermissionScopeQuery = ScopeTarget | 'any' | 'company';

/**
 * Default company ID seeded deterministically in migration 0016 (PI-HQ).
 * Legacy admin fallback (0 explicit RBAC role assignments) is strictly restricted
 * to this company and NEVER grants global or Company B privileges (G14.1 F01 & F14).
 */
export const DEFAULT_COMPANY_ID = '00000000-0000-4000-8000-000000000010';

export function isRoleMatchingActiveCompany(
  role: MyPermissionsResponse['roles'][number],
  activeCompanyId?: string | null,
): boolean {
  if (role.scope_type === 'global') return true;
  if (activeCompanyId === null) return false;
  if (activeCompanyId === undefined) return true;
  if (activeCompanyId === '') return false;
  if (role.company_id) {
    return role.company_id === activeCompanyId;
  }
  if (role.scope_type === 'company') {
    return role.scope_id === activeCompanyId;
  }
  return true;
}

/**
 * Returns true if the user's direct RBAC roles on the active company consist exclusively of
 * `employee_self` (or if the user only holds roles on other companies).
 * Mirrors G13C.2A migration 0014 & v2.5.2 migration 0039 so `employee_self` baseline grants
 * never unlock operational `/admin/*` navigation or cross-employee UI.
 */
export function isEmployeeSelfOnly(
  perms: MyPermissionsResponse | null | undefined,
  activeCompanyId?: string | null,
): boolean {
  if (!perms || perms.is_legacy_admin_fallback) return false;
  const roles = perms.roles ?? [];
  if (roles.length === 0) return false;
  const scopedRoles = roles.filter((r) => isRoleMatchingActiveCompany(r, activeCompanyId));
  if (scopedRoles.length === 0) {
    return activeCompanyId !== undefined;
  }
  return scopedRoles.every((r) => r.role_code === 'employee_self');
}

export function isGrantActive(grant: PermissionGrant, nowIso: string): boolean {
  if (grant.source === 'delegation' && grant.valid_until && grant.valid_until < nowIso) {
    return false;
  }
  return true;
}

function isGrantMatchingActiveCompany(
  grant: PermissionGrant,
  activeCompanyId?: string | null,
): boolean {
  if (grant.scope_type === 'global') return true;
  if (activeCompanyId === null) return false;
  if (activeCompanyId === undefined) return true;
  if (activeCompanyId === '') return false;
  if (grant.company_id) {
    return grant.company_id === activeCompanyId;
  }
  if (grant.scope_type === 'company') {
    return grant.scope_id === activeCompanyId;
  }
  return true;
}

export function evaluateUiPermission(
  perms: MyPermissionsResponse | null | undefined,
  legacyRole: 'admin' | 'employee' | undefined,
  permissionCode: string,
  scope?: PermissionScopeQuery,
  activeCompanyId?: string | null,
): boolean {
  if (!legacyRole) return false;
  if (perms?.is_suspended) return false;

  // Backward-compatible fallback if migration 0013 / permissions state is unavailable on a legacy admin session
  if (!perms) {
    if (legacyRole !== 'admin') return false;
    if (activeCompanyId === null) return false;
    if (activeCompanyId && activeCompanyId !== DEFAULT_COMPANY_ID) return false;
    return true;
  }

  // G14.1 F01 & F14: Legacy admin fallback is strictly bound to default company PI-HQ (rank 80), never global or Company B
  if (perms.is_legacy_admin_fallback && legacyRole === 'admin') {
    if (activeCompanyId === null) return false;
    if (activeCompanyId && activeCompanyId !== DEFAULT_COMPANY_ID) {
      return false;
    }
    if (scope && scope !== 'any' && scope !== 'company') {
      if (scope.scopeType === 'global') return false;
      if (scope.scopeType === 'company' && scope.scopeId !== DEFAULT_COMPANY_ID) {
        return false;
      }
    }
    return true;
  }

  const nowIso = new Date().toISOString();
  const ignoreDirectRoleGrants = isEmployeeSelfOnly(perms, activeCompanyId);

  const matchesGrant = (g: PermissionGrant): boolean => {
    if (g.permission_code !== permissionCode) return false;
    if (!isGrantActive(g, nowIso)) return false;

    // G14.1 F12 & v2.5.2 AUD-P1-01/02: Never apply Company A's non-global grants when activeCompanyId is Company B or null
    if (!isGrantMatchingActiveCompany(g, activeCompanyId)) return false;

    if (scope === 'any') return true;
    if (scope === 'company') {
      return g.scope_type === 'global' || g.scope_type === 'company';
    }

    const reqType = scope?.scopeType ?? 'global';
    const reqId = scope?.scopeId ?? null;
    if (g.scope_type === 'global') return true;
    if (reqType === 'global') return false;
    return g.scope_type === reqType && g.scope_id === reqId;
  };

  const directMatch = ignoreDirectRoleGrants ? false : (perms.grants ?? []).some(matchesGrant);
  const delegatedMatch = (perms.delegated_grants ?? []).some(matchesGrant);
  return directMatch || delegatedMatch;
}

export function evaluateOperationalPermissions(
  perms: MyPermissionsResponse | null | undefined,
  legacyRole: 'admin' | 'employee' | undefined,
  permissionCodes: string[],
  options?: { scope?: PermissionScopeQuery; requireAll?: boolean; activeCompanyId?: string | null },
): boolean {
  if (!legacyRole || permissionCodes.length === 0 || perms?.is_suspended) return false;
  const scope = options?.scope ?? 'any';
  const requireAll = options?.requireAll ?? false;
  const activeCompanyId = options?.activeCompanyId;

  return requireAll
    ? permissionCodes.every((code) =>
        evaluateUiPermission(perms, legacyRole, code, scope, activeCompanyId),
      )
    : permissionCodes.some((code) =>
        evaluateUiPermission(perms, legacyRole, code, scope, activeCompanyId),
      );
}

export function getActiveDelegatedGrants(
  perms: MyPermissionsResponse | null | undefined,
  activeCompanyId?: string | null,
): PermissionGrant[] {
  if (!perms || perms.is_suspended) return [];
  const nowIso = new Date().toISOString();
  return (perms.delegated_grants ?? []).filter(
    (g) => isGrantActive(g, nowIso) && isGrantMatchingActiveCompany(g, activeCompanyId),
  );
}

export function hasOperationalConsoleAccess(
  perms: MyPermissionsResponse | null | undefined,
  legacyRole: 'admin' | 'employee' | undefined,
  activeCompanyId?: string | null,
): boolean {
  if (!legacyRole || perms?.is_suspended) return false;
  if (!perms) {
    return (
      legacyRole === 'admin' &&
      activeCompanyId !== null &&
      (!activeCompanyId || activeCompanyId === DEFAULT_COMPANY_ID)
    );
  }
  if (perms.is_legacy_admin_fallback && legacyRole === 'admin') {
    return (
      activeCompanyId !== null && (!activeCompanyId || activeCompanyId === DEFAULT_COMPANY_ID)
    );
  }
  if (isEmployeeSelfOnly(perms, activeCompanyId)) {
    return getActiveDelegatedGrants(perms, activeCompanyId).length > 0;
  }
  const nowIso = new Date().toISOString();
  const hasActiveDirect = (perms.grants ?? []).some(
    (g) => isGrantActive(g, nowIso) && isGrantMatchingActiveCompany(g, activeCompanyId),
  );
  return hasActiveDirect || getActiveDelegatedGrants(perms, activeCompanyId).length > 0;
}

export const ADMIN_PORTAL_ROLE_CODES = new Set([
  'super_admin',
  'group_admin',
  'company_admin',
]);

export const ADMIN_DASHBOARD_PERMISSIONS = [
  'reports.view',
  'employee.view',
  'attendance.view',
  'leave.view',
  'overtime.view',
  'payroll.view',
  'organization.view',
  'access_control.view',
] as const;

export function canAccessAdminPortal(
  perms: MyPermissionsResponse | null | undefined,
  legacyRole: 'admin' | 'employee' | undefined,
  activeCompanyId?: string | null,
): boolean {
  if (!legacyRole || perms?.is_suspended) return false;
  if (!perms) {
    return (
      legacyRole === 'admin' &&
      activeCompanyId !== null &&
      (!activeCompanyId || activeCompanyId === DEFAULT_COMPANY_ID)
    );
  }
  if (perms.is_legacy_admin_fallback && legacyRole === 'admin') {
    return (
      activeCompanyId !== null && (!activeCompanyId || activeCompanyId === DEFAULT_COMPANY_ID)
    );
  }

  const hasExplicitAdminRole = (perms.roles ?? []).some((role) => {
    if (!ADMIN_PORTAL_ROLE_CODES.has(role.role_code)) return false;
    return isRoleMatchingActiveCompany(role, activeCompanyId);
  });
  if (hasExplicitAdminRole) return true;

  return (
    hasOperationalConsoleAccess(perms, legacyRole, activeCompanyId) &&
    evaluateOperationalPermissions(perms, legacyRole, [...ADMIN_DASHBOARD_PERMISSIONS], {
      scope: 'any',
      activeCompanyId,
    })
  );
}

/**
 * Mirrors Edge Function `admin-account-lifecycle` authorization 1:1 so non-admin operational
 * roles (e.g., `hr_manager`, `department_manager`, `finance_approver`) do not render account
 * provisioning controls or trigger 403 calls to `list_account_statuses`.
 */
export function canManageCompanyAccounts(
  perms: MyPermissionsResponse | null | undefined,
  legacyRole: 'admin' | 'employee' | undefined,
  activeCompanyId?: string | null,
  activeCompanyMembershipRole?: CompanyMembershipRole | null,
): boolean {
  if (!legacyRole || perms?.is_suspended) return false;
  if (!perms) {
    return (
      legacyRole === 'admin' &&
      activeCompanyId !== null &&
      (!activeCompanyId || activeCompanyId === DEFAULT_COMPANY_ID)
    );
  }
  if (perms.is_legacy_admin_fallback && legacyRole === 'admin') {
    return (
      activeCompanyId !== null && (!activeCompanyId || activeCompanyId === DEFAULT_COMPANY_ID)
    );
  }
  if (activeCompanyId === null || activeCompanyId === '') return false;

  const hasAuthorizedRole = (perms.roles ?? []).some((role) => {
    if (!ADMIN_PORTAL_ROLE_CODES.has(role.role_code)) return false;
    return isRoleMatchingActiveCompany(role, activeCompanyId);
  });
  if (hasAuthorizedRole) return true;

  return (
    activeCompanyMembershipRole === 'company_admin' ||
    activeCompanyMembershipRole === 'group_admin'
  );
}

/**
 * Informational UI permission helper. Backend PostgreSQL RPCs & RLS remain authoritative.
 */
export function usePermission(
  permissionCode: string,
  scope?: PermissionScopeQuery,
): {
  allowed: boolean;
  loading: boolean;
  error: string | null;
  isLegacyFallback: boolean;
} {
  const { loading, permissionsLoading, context, permissions, permissionsError, activeCompanyId } =
    useAuth();
  const allowed = evaluateUiPermission(
    permissions,
    context?.role,
    permissionCode,
    scope,
    activeCompanyId,
  );

  return {
    allowed,
    loading: loading || Boolean(permissionsLoading),
    error: permissionsError ?? null,
    isLegacyFallback: Boolean(permissions?.is_legacy_admin_fallback),
  };
}

export function useAnyPermission(
  permissionCodes: string[],
  options?: { scope?: PermissionScopeQuery; requireAll?: boolean },
): {
  allowed: boolean;
  loading: boolean;
  error: string | null;
} {
  const { loading, permissionsLoading, context, permissions, permissionsError, activeCompanyId } =
    useAuth();
  const allowed = evaluateOperationalPermissions(
    permissions,
    context?.role,
    permissionCodes,
    { ...options, activeCompanyId },
  );

  return {
    allowed,
    loading: loading || Boolean(permissionsLoading),
    error: permissionsError ?? null,
  };
}
