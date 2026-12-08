import * as React from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { listDepartments, listEmployees } from '@/features/employees/employeeService';

export function AdminDashboardPage() {
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [activeEmployees, setActiveEmployees] = React.useState(0);
  const [totalEmployees, setTotalEmployees] = React.useState(0);
  const [activeDepartments, setActiveDepartments] = React.useState(0);

  const loadCounts = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [emps, depts] = await Promise.all([listEmployees(), listDepartments()]);
      setTotalEmployees(emps.length);
      setActiveEmployees(emps.filter((e) => e.status === 'active').length);
      setActiveDepartments(depts.filter((d) => d.is_active).length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat ringkasan.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  return (
    <AppShell role="admin" pageTitle="Ringkasan SDM">
      <div className="space-y-6">
        <PageHeader
          title="Ringkasan SDM"
          description="Data master langsung dari PostgreSQL (Gate G1)."
          action={
            <Link to="/admin/employees">
              <Button>Kelola karyawan</Button>
            </Link>
          }
        />

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            <span>{errorMsg}</span>
            <Button variant="outline" size="sm" onClick={() => void loadCounts()}>
              Coba lagi
            </Button>
          </div>
        ) : null}

        <section
          aria-label="Indikator master data"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <MetricCard
            label="Karyawan aktif"
            value={loading ? '…' : String(activeEmployees)}
            helper={loading ? 'Memuat…' : `Dari ${totalEmployees} master terdaftar`}
          />
          <MetricCard
            label="Departemen aktif"
            value={loading ? '…' : String(activeDepartments)}
            helper="Data departemen di database"
          />
          <MetricCard
            label="Hadir hari ini"
            value="N/A"
            helper="Modul Absensi dijadwalkan pada Gate G3"
          />
          <MetricCard
            label="Pengajuan menunggu"
            value="N/A"
            helper="Modul Izin dijadwalkan pada Gate G3"
          />
        </section>

        <section className="rounded-[10px] border border-border bg-card p-5 space-y-2">
          <h2 className="text-base font-semibold text-foreground">
            Status modul Gate G1
          </h2>
          <p className="text-sm text-muted-foreground">
            Autentikasi, kontrol akses berbasis role &amp; RLS, serta pengelolaan master karyawan dan
            departemen sudah aktif. Grafik analitik, absensi, izin, dokumen, dan payroll akan
            terhubung secara bertahap pada Gate G2–G5 tanpa menampilkan angka rekaan.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
