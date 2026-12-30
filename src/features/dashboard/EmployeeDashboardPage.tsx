import * as React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarDays, Clock, FileCheck2, User, Wallet } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { getMyTodayAttendance } from '@/features/attendance/attendanceService';
import { useAuth } from '@/features/auth/useAuth';
import { getMySummary } from '@/features/ess/essService';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone, getTimezoneShortLabel, getTodayInTimezoneISO } from '@/lib/geo';
import type { AttendanceRecord, EmployeeSummary } from '@/types/domain';

function formatLiveClockInTimezone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
      .format(date)
      .replace(/\./g, ':');
  } catch {
    return date.toTimeString().slice(0, 8);
  }
}

export function EmployeeDashboardPage() {
  const { context, companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(activeTimezone);
  const todayIso = getTodayInTimezoneISO(activeTimezone);
  const firstName = context?.full_name?.split(' ')[0] ?? 'Karyawan';
  const [summary, setSummary] = React.useState<EmployeeSummary | null>(null);
  const [todayAtt, setTodayAtt] = React.useState<AttendanceRecord | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [nowClock, setNowClock] = React.useState(() =>
    formatLiveClockInTimezone(new Date(), activeTimezone),
  );

  React.useEffect(() => {
    setNowClock(formatLiveClockInTimezone(new Date(), activeTimezone));
    const id = window.setInterval(() => {
      setNowClock(formatLiveClockInTimezone(new Date(), activeTimezone));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeTimezone]);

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
          getMyTodayAttendance(context.employee_id, activeTimezone),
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
  }, [context?.employee_id, activeTimezone]);

  const isPastUnclosedSession = Boolean(
    todayAtt && !todayAtt.check_out_at && todayAtt.work_date < todayIso,
  );

  const quickActions = [
    {
      label: 'Absen Hari Ini',
      helper: !todayAtt
        ? 'Check-in GPS & kamera'
        : isPastUnclosedSession
          ? 'Sesi kemarin belum pulang'
          : !todayAtt.check_out_at
            ? 'Lanjut check-out'
            : 'Lihat riwayat absen',
      to: '/employee/attendance',
      icon: Clock,
    },
    {
      label: 'Ajukan Izin/Cuti',
      helper: 'Izin, sakit, atau cuti',
      to: '/employee/leaves',
      icon: CalendarDays,
    },
    {
      label: 'Lihat Slip Gaji',
      helper: 'Rincian & unduh PDF',
      to: '/employee/payroll',
      icon: Wallet,
    },
    {
      label: 'Profil & Dokumen',
      helper: 'Biodata & berkas wajib',
      to: '/employee/profile',
      icon: User,
    },
  ];

  return (
    <AppShell role="employee" pageTitle="Beranda">
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Beranda
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Halo, {firstName} ·{' '}
            {context?.employee_code
              ? `${context.employee_code} · ${context.department_name ?? 'Departemen belum ditetapkan'}`
              : 'Akun Anda belum tertaut ke data master karyawan. Hubungi HR.'}
          </p>
        </div>

        {/* Mobile-friendly 1-click Quick Actions */}
        <section aria-label="Aksi Cepat" className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Aksi Cepat
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <Link
                  key={act.to}
                  to={act.to}
                  className="group flex min-h-[72px] flex-col justify-between rounded-[10px] border border-border bg-card p-3.5 transition-colors duration-150 hover:border-primary/45 hover:bg-secondary/30 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground group-hover:text-primary">
                    <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="truncate">{act.label}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{act.helper}</p>
                </Link>
              );
            })}
          </div>
        </section>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Today Attendance Card (never requests GPS/camera on load) */}
          <section className="rounded-[10px] border border-border bg-card p-5 space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-foreground">Absensi hari ini</h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Waktu lokal: <strong className="text-foreground">{nowClock}</strong> {tzLabel}
                </p>
              </div>
              {loading ? (
                <StatusChip label="Memuat" tone="neutral" />
              ) : isPastUnclosedSession ? (
                <StatusChip label="Belum Check-out" tone="warning" />
              ) : todayAtt?.check_out_at ? (
                <StatusChip label="Selesai" tone="success" />
              ) : todayAtt ? (
                <StatusChip label="Sudah check-in" tone="info" />
              ) : (
                <StatusChip label="Belum check-in" tone="neutral" />
              )}
            </div>

            {isPastUnclosedSession && todayAtt ? (
              <div
                role="status"
                className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)] space-y-2.5"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">
                      Sesi kemarin ({formatDateID(todayAtt.work_date)}) belum check-out
                    </p>
                    <p className="mt-0.5">
                      Pilih tindakan di bawah sesuai kondisi jadwal kerja Anda.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  <Link to="/employee/attendance" className="w-full sm:w-auto">
                    <Button size="sm" className="w-full sm:w-auto">
                      Check-out Shift Malam
                    </Button>
                  </Link>
                  <Link
                    to={`/employee/corrections?date=${todayAtt.work_date}&type=missing_checkout`}
                    className="w-full sm:w-auto"
                  >
                    <Button variant="outline" size="sm" className="w-full sm:w-auto bg-card">
                      <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Lupa Check-out Kemarin → Ajukan Koreksi
                    </Button>
                  </Link>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3 rounded-lg bg-secondary/70 p-3">
              <div>
                <p className="text-xs text-muted-foreground">Jam masuk ({tzLabel})</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums">
                  {formatTimeInTimezone(todayAtt?.check_in_at, activeTimezone)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Jam pulang ({tzLabel})</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums">
                  {formatTimeInTimezone(todayAtt?.check_out_at, activeTimezone)}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
              <Link to="/employee/attendance" className="w-full sm:w-auto">
                <Button className="min-h-[48px] w-full sm:w-auto">
                  {!todayAtt
                    ? 'Absen masuk'
                    : !todayAtt.check_out_at
                      ? 'Absen pulang'
                      : 'Lihat riwayat'}
                </Button>
              </Link>
              <Link to="/employee/leaves" className="w-full sm:w-auto">
                <Button variant="outline" className="min-h-[48px] w-full sm:w-auto">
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
              Dokumen wajib (KTP &amp; CV):{' '}
              <strong>
                {summary
                  ? `${summary.required_docs_verified} dari ${summary.required_docs_total} terverifikasi`
                  : '—'}
              </strong>
            </p>
            <Link to="/employee/profile" className="block sm:inline-block">
              <Button variant="outline" size="sm" className="w-full sm:w-auto">
                Kelola profil &amp; dokumen
              </Button>
            </Link>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
