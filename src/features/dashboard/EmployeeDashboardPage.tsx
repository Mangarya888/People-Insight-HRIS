import * as React from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '@/app/layouts/AppShell';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { getMyTodayAttendance } from '@/features/attendance/attendanceService';
import { useAuth } from '@/features/auth/useAuth';
import { getMySummary } from '@/features/ess/essService';
import { formatTimeWita } from '@/lib/geo';
import type { AttendanceRecord, EmployeeSummary } from '@/types/domain';

export function EmployeeDashboardPage() {
  const { context } = useAuth();
  const firstName = context?.full_name?.split(' ')[0] ?? 'Karyawan';
  const [summary, setSummary] = React.useState<EmployeeSummary | null>(null);
  const [todayAtt, setTodayAtt] = React.useState<AttendanceRecord | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let active = true;
    async function load() {
      if (!context?.employee_id) {
        setLoading(false);
        return;
      }
      try {
        const [sumRes, attRes] = await Promise.all([
          getMySummary(),
          getMyTodayAttendance(),
        ]);
        if (active) {
          setSummary(sumRes);
          setTodayAtt(attRes);
        }
      } catch {
        // Graceful fallback
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [context?.employee_id]);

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

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Today Attendance Card (never requests GPS/camera on load) */}
          <section className="rounded-[10px] border border-border bg-card p-5 space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground">Absensi hari ini</h2>
              {loading ? (
                <StatusChip label="Memuat" tone="neutral" />
              ) : todayAtt?.check_out_at ? (
                <StatusChip label="Selesai" tone="success" />
              ) : todayAtt ? (
                <StatusChip label="Sudah check-in" tone="info" />
              ) : (
                <StatusChip label="Belum check-in" tone="neutral" />
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg bg-secondary/70 p-3">
              <div>
                <p className="text-xs text-muted-foreground">Jam masuk</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums">
                  {formatTimeWita(todayAtt?.check_in_at)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Jam pulang</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums">
                  {formatTimeWita(todayAtt?.check_out_at)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link to="/employee/attendance">
                <Button size="sm">
                  {!todayAtt
                    ? 'Absen masuk'
                    : !todayAtt.check_out_at
                      ? 'Absen pulang'
                      : 'Lihat riwayat'}
                </Button>
              </Link>
              <Link to="/employee/leaves">
                <Button variant="outline" size="sm">
                  Ajukan izin
                </Button>
              </Link>
            </div>
          </section>

          {/* Profile & Docs Completeness */}
          <section className="rounded-[10px] border border-border bg-card p-5 space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground">Kelengkapan profil</h2>
              <span className="text-xs font-medium tabular-nums text-foreground">
                {loading
                  ? 'Memuat…'
                  : summary
                    ? `${summary.profile_completed} dari ${summary.profile_total} data lengkap`
                    : '—'}
              </span>
            </div>
            {summary ? (
              <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{
                    width: `${(summary.profile_completed / summary.profile_total) * 100}%`,
                  }}
                />
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Dokumen wajib (KTP SAMPLE &amp; CV):{' '}
              <strong>
                {summary
                  ? `${summary.required_docs_verified} dari ${summary.required_docs_total} terverifikasi`
                  : '—'}
              </strong>
            </p>
            <Link to="/employee/profile" className="inline-block">
              <Button variant="outline" size="sm">
                Kelola profil &amp; dokumen
              </Button>
            </Link>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
