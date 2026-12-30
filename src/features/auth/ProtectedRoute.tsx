import { LogOut, ShieldAlert } from 'lucide-react';
import { Navigate, Outlet, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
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

export function MembershipRevokedGate() {
  const { signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div
        role="alert"
        className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-sm space-y-4"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--danger-bg)] text-[var(--danger-text)]">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold text-foreground">
            Akses Perusahaan Tidak Aktif
          </h1>
          <p className="text-sm text-muted-foreground">
            Keanggotaan perusahaan Anda tidak aktif atau telah dicabut.
          </p>
          <p className="text-xs text-muted-foreground">
            Hubungi HR Admin atau pengelola akun perusahaan Anda untuk mengaktifkan kembali akses.
          </p>
        </div>
        <Button type="button" onClick={() => void handleSignOut()} className="w-full">
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Keluar dari sesi
        </Button>
      </div>
    </div>
  );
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
    switchingCompany,
    context,
    permissions,
    activeCompanyId,
    membershipRevoked,
    companySwitchNonce,
  } = useAuth();
  const companyOutletKey = `${activeCompanyId ?? 'default'}-${companySwitchNonce ?? 0}`;
  const requiresPermissions = Boolean(requiredPermissions && requiredPermissions.length > 0);

  if (
    loading ||
    switchingCompany ||
    (permissionsLoading && (!permissions || requiresPermissions))
  ) {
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

  if (membershipRevoked) {
    return <MembershipRevokedGate />;
  }

  if (requiresPermissions && requiredPermissions) {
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
