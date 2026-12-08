import { Link } from 'react-router-dom';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import type { UserRole } from '@/types/domain';

interface ModulePendingPageProps {
  role: UserRole;
  title: string;
  targetGate: string;
}

export function ModulePendingPage({
  role,
  title,
  targetGate,
}: ModulePendingPageProps) {
  const homePath = role === 'admin' ? '/admin/dashboard' : '/employee/dashboard';

  return (
    <AppShell role={role} pageTitle={title}>
      <div className="space-y-5">
        <PageHeader title={title} />
        <div className="rounded-[10px] border border-border bg-card p-6 max-w-xl space-y-3">
          <h2 className="text-base font-semibold text-foreground">
            Dijadwalkan pada {targetGate}
          </h2>
          <p className="text-sm text-muted-foreground">
            Modul ini belum diimplementasikan pada Gate G1. Sesuai roadmap, fitur ini akan dibuka
            pada {targetGate} setelah verifikasi gate sebelumnya selesai.
          </p>
          <Link to={homePath} className="inline-block">
            <Button variant="outline">Kembali ke beranda</Button>
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
