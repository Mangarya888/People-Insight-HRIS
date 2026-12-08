import { Link } from 'react-router-dom';
import { AppShell } from '@/app/layouts/AppShell';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthContext';

export function EmployeeDashboardPage() {
  const { context } = useAuth();
  const firstName = context?.full_name?.split(' ')[0] ?? 'Karyawan';

  return (
    <AppShell role="employee" pageTitle="Beranda">
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Halo, {firstName}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {context?.employee_code
              ? `${context.employee_code} · ${context.department_name ?? 'Departemen belum ditetapkan'}`
              : 'Akun Anda belum tertaut ke data master karyawan. Hubungi HR.'}
          </p>
        </div>

        <section className="rounded-[10px] border border-border bg-card p-5 space-y-3 max-w-xl">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">Status akun</h2>
            <StatusChip
              label={context?.employee_status === 'active' ? 'Aktif' : 'Belum tertaut'}
              tone={context?.employee_status === 'active' ? 'success' : 'neutral'}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Sesi akun Anda aktif dan terlindungi RLS. Fitur absensi mandiri, profil/dokumen, izin,
            dan slip gaji akan tersedia pada Gate G2–G4.
          </p>
          <Link to="/employee/settings" className="inline-block">
            <Button variant="outline">Pengaturan akun &amp; kata sandi</Button>
          </Link>
        </section>
      </div>
    </AppShell>
  );
}
