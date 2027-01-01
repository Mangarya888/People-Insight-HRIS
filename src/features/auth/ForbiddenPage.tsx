import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/useAuth';
import { hasOperationalConsoleAccess } from '@/features/rbac/usePermission';

export function ForbiddenPage() {
  const { context, permissions } = useAuth();
  const canUseOperationalConsole = hasOperationalConsoleAccess(permissions, context?.role);
  const backPath =
    context?.role === 'admin'
      ? '/admin/dashboard'
      : context?.role === 'employee'
        ? '/employee/dashboard'
        : '/login';

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md rounded-[10px] border border-border bg-card p-6 text-center space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          403 · Akses ditolak
        </p>
        <h1 className="text-xl font-semibold text-foreground">
          Anda tidak memiliki akses ke halaman ini
        </h1>
        <p className="text-sm text-muted-foreground">
          {canUseOperationalConsole
            ? 'Halaman ini memerlukan izin operasional tambahan. Hubungi Admin Perusahaan atau Super Admin jika Anda membutuhkan akses.'
            : 'Halaman ini hanya dapat diakses oleh Admin HR atau Manajer berwenang.'}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link to={backPath} className="inline-block">
            <Button>Kembali ke beranda</Button>
          </Link>
          {context?.role === 'employee' && canUseOperationalConsole ? (
            <Link to="/admin/dashboard" className="inline-block">
              <Button variant="outline">Buka konsol operasional</Button>
            </Link>
          ) : null}
        </div>
      </div>
    </main>
  );
}
