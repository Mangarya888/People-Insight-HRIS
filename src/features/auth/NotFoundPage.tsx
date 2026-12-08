import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthContext';

export function NotFoundPage() {
  const { context } = useAuth();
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
          404 · Halaman tidak ditemukan
        </p>
        <h1 className="text-xl font-semibold text-foreground">
          Halaman tidak tersedia
        </h1>
        <p className="text-sm text-muted-foreground">
          Periksa kembali alamat URL atau kembali ke halaman utama Anda.
        </p>
        <Link to={backPath} className="inline-block">
          <Button>Kembali</Button>
        </Link>
      </div>
    </main>
  );
}
