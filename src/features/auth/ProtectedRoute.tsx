import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/features/auth/useAuth';
import {
  evaluateOperationalPermissions,
  type PermissionScopeQuery,
} from '@/features/rbac/usePermission';
import type { UserRole } from '@/types/domain';

interface ProtectedRouteProps {
  allowedRole?: UserRole;
  requiredPermissions?: string[];
  requireAll?: boolean;
  scope?: PermissionScopeQuery;
}

export function ProtectedRoute({
  allowedRole,
  requiredPermissions,
  requireAll = false,
  scope = 'any',
}: ProtectedRouteProps) {
  const {
    loading,
    permissionsLoading,
    context,
    permissions,
    activeCompanyId,
    companySwitchNonce,
  } = useAuth();
  const companyOutletKey = `${activeCompanyId ?? 'default'}-${companySwitchNonce ?? 0}`;

  if (loading || (permissionsLoading && !permissions)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="space-y-2 text-center" aria-busy="true">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Memeriksa sesi dan hak akses…</p>
        </div>
      </div>
    );
  }

  if (!context) {
    return <Navigate to="/login" replace />;
  }

  if (requiredPermissions && requiredPermissions.length > 0) {
    const allowed = evaluateOperationalPermissions(
      permissions,
      context.role,
      requiredPermissions,
      { scope, requireAll, activeCompanyId },
    );
    if (!allowed) {
      return <Navigate to="/403" replace />;
    }
    return <Outlet key={companyOutletKey} />;
  }

  if (allowedRole && context.role !== allowedRole) {
    return <Navigate to="/403" replace />;
  }

  return <Outlet key={companyOutletKey} />;
}
