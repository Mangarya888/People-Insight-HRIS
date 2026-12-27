import { useAuth } from '@/features/auth/useAuth';
import type { MyPermissionsResponse, PermissionGrant, RbacScopeType } from '@/types/domain';

export interface ScopeTarget {
  scopeType: RbacScopeType;
  scopeId?: string | null;
}

export type PermissionScopeQuery = ScopeTarget | 'any';

/**
 * Default company ID seeded deterministically in migration 0016 (PI-HQ).
 * Legacy admin fallback (0 explicit RBAC role assignments) is strictly restricted
 * to this company and NEVER grants global or Company B privileges (G14.1 F01 & F14).
 */
export const DEFAULT_COMPANY_ID = '00000000-0000-4000-8000-000000000010';

/**
 * Returns true if the user's direct RBAC roles consist exclusively of `employee_self`.
 * Mirrors G13C.2A migration 0014 (`r.code <> 'employee_self'`) so `employee_self`
 * baseline grants never unlock operational `/admin/*` navigation or cross-employee UI.
 */
export function isEmployeeSelfOnly(perms: MyPermissionsResponse | null | undefined): boolean {
  if (!perms || perms.is_legacy_admin_fallback) return false;
  if (perms.roles.length === 0) return false;
  return perms.roles.every((r) => r.role_code === 'employee_self');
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
  if (!activeCompanyId) return true;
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

  // Backward-compatible fallback if migration 0013 / permissions state is unavailable on a legacy admin session
  if (!perms) {
    if (legacyRole !== 'admin') return false;
    if (activeCompanyId && activeCompanyId !== DEFAULT_COMPANY_ID) return false;
    return true;
  }

  // G14.1 F01 & F14: Legacy admin fallback is strictly bound to default company PI-HQ (rank 80), never global or Company B
  if (perms.is_legacy_admin_fallback && legacyRole === 'admin') {
    if (activeCompanyId && activeCompanyId !== DEFAULT_COMPANY_ID) {
      return false;
    }
    if (scope && scope !== 'any') {
      if (scope.scopeType === 'global') return false;
      if (scope.scopeType === 'company' && scope.scopeId !== DEFAULT_COMPANY_ID) {
        return false;
      }
    }
    return true;
  }

  const nowIso = new Date().toISOString();
  const ignoreDirectRoleGrants = isEmployeeSelfOnly(perms);

  const matchesGrant = (g: PermissionGrant): boolean => {
    if (g.permission_code !== permissionCode) return false;
    if (!isGrantActive(g, nowIso)) return false;

    // G14.1 F12: Never apply Company A's company-scoped grants when activeCompanyId is Company B
    if (!isGrantMatchingActiveCompany(g, activeCompanyId)) return false;

    if (scope === 'any') return true;

    const reqType = scope?.scopeType ?? 'global';
    const reqId = scope?.scopeId ?? null;
    if (g.scope_type === 'global') return true;
    if (reqType === 'global') return false;
    return g.scope_type === reqType && g.scope_id === reqId;
  };

  const directMatch = ignoreDirectRoleGrants ? false : perms.grants.some(matchesGrant);
  const delegatedMatch = perms.delegated_grants.some(matchesGrant);
  return directMatch || delegatedMatch;
}

export function evaluateOperationalPermissions(
  perms: MyPermissionsResponse | null | undefined,
  legacyRole: 'admin' | 'employee' | undefined,
  permissionCodes: string[],
  options?: { scope?: PermissionScopeQuery; requireAll?: boolean; activeCompanyId?: string | null },
): boolean {
  if (!legacyRole || permissionCodes.length === 0) return false;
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
  if (!perms) return [];
  const nowIso = new Date().toISOString();
  return perms.delegated_grants.filter(
    (g) => isGrantActive(g, nowIso) && isGrantMatchingActiveCompany(g, activeCompanyId),
  );
}

export function hasOperationalConsoleAccess(
  perms: MyPermissionsResponse | null | undefined,
  legacyRole: 'admin' | 'employee' | undefined,
  activeCompanyId?: string | null,
): boolean {
  if (!legacyRole) return false;
  if (!perms) {
    return legacyRole === 'admin' && (!activeCompanyId || activeCompanyId === DEFAULT_COMPANY_ID);
  }
  if (perms.is_legacy_admin_fallback && legacyRole === 'admin') {
    return !activeCompanyId || activeCompanyId === DEFAULT_COMPANY_ID;
  }
  if (isEmployeeSelfOnly(perms)) {
    return getActiveDelegatedGrants(perms, activeCompanyId).length > 0;
  }
  const nowIso = new Date().toISOString();
  const hasActiveDirect = perms.grants.some(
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
  if (!legacyRole) return false;
  if (legacyRole === 'admin') return true;
  if (!perms) return false;

  const hasExplicitAdminRole = (perms.roles ?? []).some((role) => {
    if (!ADMIN_PORTAL_ROLE_CODES.has(role.role_code)) return false;
    if (
      activeCompanyId &&
      role.scope_type === 'company' &&
      role.scope_id &&
      role.scope_id !== activeCompanyId
    ) {
      return false;
    }
    return true;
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
