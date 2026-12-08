import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import type { UserRole } from '@/types/domain';

interface ProtectedRouteProps {
  allowedRole: UserRole;
}

export function ProtectedRoute({ allowedRole }: ProtectedRouteProps) {
  const { loading, context } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="space-y-2 text-center" aria-busy="true">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Memeriksa sesi akun…</p>
        </div>
      </div>
    );
  }

  if (!context) {
    return <Navigate to="/login" replace />;
  }

  if (context.role !== allowedRole) {
    return <Navigate to="/403" replace />;
  }

  return <Outlet />;
}
