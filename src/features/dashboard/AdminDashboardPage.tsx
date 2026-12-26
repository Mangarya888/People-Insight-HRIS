import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ChartNoAxesCombined,
  Compass,
  MapPin,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppShell } from '@/app/layouts/AppShell';
import { ChartCard } from '@/components/common/ChartCard';
import { FreshnessBanner } from '@/components/common/FreshnessBanner';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import {
  getGroupWorkforceHeadcount,
  getHrAnalytics,
  type GroupWorkforceHeadcountRow,
  type HrAnalyticsResponse,
  refreshAttendanceFacts,
} from '@/features/analytics/analyticsService';
import { listAdminAttendances } from '@/features/attendance/attendanceService';
import { useAuth } from '@/features/auth/useAuth';
import { listEmployees } from '@/features/employees/employeeService';
import { listAdminLeaves } from '@/features/leaves/leaveService';
import { usePermission } from '@/features/rbac/usePermission';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatDateID, formatPercent } from '@/lib/format';
import { formatTimeInTimezone, getTodayWitaISO } from '@/lib/geo';
import type { AttendanceRecord, LeaveRequest } from '@/types/domain';

const STATUS_CHART_META: Record<string, { label: string; color: string }> = {
  present: { label: 'Hadir', color: 'var(--chart-1)' },
  leave: { label: 'Izin / Cuti', color: 'var(--chart-4)' },
  absent: { label: 'Alpa', color: 'var(--destructive)' },
  pending: { label: 'Belum selesai', color: 'var(--chart-5)' },
};

const FALLBACK_CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
];

function getTodayInTimezone(tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below
  }
  return getTodayWitaISO();
}

export function AdminDashboardPage() {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone || 'Asia/Makassar';

  const canViewEmployees = usePermission('employee.view', 'any').allowed;
  const canViewOrg = usePermission('organization.view', 'any').allowed;
  const canViewAttendance = usePermission('attendance.view', 'any').allowed;
  const canManageAttendance = usePermission('attendance.manage', 'any').allowed;
  const canViewLeaves = usePermission('leave.view', 'any').allowed;
  const canViewReports = usePermission('reports.view', 'any').allowed;

  const todayLocal = React.useMemo(() => getTodayInTimezone(activeTimezone), [activeTimezone]);
  const monthStart = `${todayLocal.slice(0, 7)}-01`;

  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [activeEmployees, setActiveEmployees] = React.useState(0);
  const [totalEmployees, setTotalEmployees] = React.useState(0);
  const [todayAttendances, setTodayAttendances] = React.useState<AttendanceRecord[]>([]);
  const [pendingLeaves, setPendingLeaves] = React.useState<LeaveRequest[]>([]);
  const [approvedTodayCount, setApprovedTodayCount] = React.useState(0);
  const [analytics, setAnalytics] = React.useState<HrAnalyticsResponse | null>(null);
  const [headcountRows, setHeadcountRows] = React.useState<GroupWorkforceHeadcountRow[]>([]);

  const guideStorageKey = `pi_hr_quickstart_dismissed_${activeCompanyId ?? 'default'}`;
  const [guideDismissed, setGuideDismissed] = React.useState<boolean>(() => {
    try {
      return window.localStorage.getItem(guideStorageKey) === '1';
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    try {
      setGuideDismissed(window.localStorage.getItem(guideStorageKey) === '1');
    } catch {
      setGuideDismissed(false);
    }
  }, [guideStorageKey]);

  const handleToggleGuide = (dismiss: boolean) => {
    setGuideDismissed(dismiss);
    try {
      if (dismiss) {
        window.localStorage.setItem(guideStorageKey, '1');
      } else {
        window.localStorage.removeItem(guideStorageKey);
      }
    } catch {
      // Ignore storage quota / private mode restrictions
    }
  };

  const canShowQuickGuide = canViewEmployees || canManageAttendance;

  const loadAll = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setErrorMsg(null);
    }
    try {
      const [emps, atts, leaves, ana, hc] = await Promise.allSettled([
        canViewEmployees ? listEmployees(activeCompanyId) : Promise.resolve([]),
        canViewAttendance ? listAdminAttendances(todayLocal) : Promise.resolve([]),
        canViewLeaves ? listAdminLeaves() : Promise.resolve([]),
        canViewReports ? getHrAnalytics(monthStart, todayLocal, null) : Promise.resolve(null),
        canViewEmployees || canViewOrg
          ? getGroupWorkforceHeadcount(todayLocal)
          : Promise.resolve([]),
      ]);

      if (emps.status === 'fulfilled') {
        setTotalEmployees(emps.value.length);
        setActiveEmployees(emps.value.filter((e) => e.status === 'active').length);
      }
      if (atts.status === 'fulfilled') {
        setTodayAttendances(atts.value);
      }
      if (leaves.status === 'fulfilled') {
        setPendingLeaves(leaves.value.filter((l) => l.status === 'pending'));
        setApprovedTodayCount(
          leaves.value.filter(
            (l) =>
              l.status === 'approved' &&
              l.start_date <= todayLocal &&
              l.end_date >= todayLocal,
          ).length,
        );
      }
      if (ana.status === 'fulfilled') {
        setAnalytics(ana.value);
      }
      if (hc.status === 'fulfilled') {
        setHeadcountRows(hc.value);
      }
    } catch (err) {
      if (!silent) {
        setErrorMsg(mapFriendlyError(err, 'Gagal memuat ringkasan.'));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [
    activeCompanyId,
    todayLocal,
    monthStart,
    canViewEmployees,
    canViewOrg,
    canViewAttendance,
    canViewLeaves,
    canViewReports,
  ]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const realtimeTables = React.useMemo(
    () => ['attendances', 'attendance_correction_requests', 'leave_requests'] as const,
    [],
  );
  const handleRealtimeRefresh = React.useCallback(() => {
    void loadAll(true);
  }, [loadAll]);
  const realtimeStatus = useCompanyRealtimeSync({
    companyId: activeCompanyId,
    tables: realtimeTables,
    onEvent: handleRealtimeRefresh,
    enabled: Boolean(activeCompanyId && (canViewAttendance || canViewLeaves)),
    channelKey: 'admin-dashboard',
  });

  const handleRefreshEtl = async () => {
    setRefreshing(true);
    try {
      await refreshAttendanceFacts(monthStart, todayLocal);
      await loadAll();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal memperbarui ETL.'));
    } finally {
      setRefreshing(false);
    }
  };

  const activeHeadcount = React.useMemo(() => {
    if (headcountRows.length === 0) return null;
    if (activeCompanyId) {
      return headcountRows.find((row) => row.company_id === activeCompanyId) ?? null;
    }
    return headcountRows[0] ?? null;
  }, [headcountRows, activeCompanyId]);

  const weeklyTrendData = React.useMemo(
    () =>
      (analytics?.weekly_trend ?? []).map((w) => ({
        minggu: formatDateID(w.minggu),
        hadir: w.present_days,
        terlambat: w.late_days,
        target: w.expected_days,
        hadirPct:
          w.expected_days > 0 ? Number(((w.present_days / w.expected_days) * 100).toFixed(1)) : 0,
      })),
    [analytics?.weekly_trend],
  );
  const weeklyAttendanceSparkline = React.useMemo(
    () => weeklyTrendData.map((w) => w.hadirPct),
    [weeklyTrendData],
  );

  const statusCompositionData = React.useMemo(
    () =>
      (analytics?.status_distribution ?? []).map((item, idx) => ({
        name: STATUS_CHART_META[item.status]?.label ?? item.status,
        value: item.total,
        color:
          STATUS_CHART_META[item.status]?.color ??
          FALLBACK_CHART_COLORS[idx % FALLBACK_CHART_COLORS.length],
      })),
    [analytics?.status_distribution],
  );

  const totalStatusCount = statusCompositionData.reduce((sum, item) => sum + item.value, 0);
  const activeStatusSliceCount = statusCompositionData.filter((item) => item.value > 0).length;

  return (
    <AppShell role="admin" pageTitle="Ringkasan SDM">
      <div className="space-y-6">
        <PageHeader
          title="Ringkasan SDM"
          description={`${formatDateID(todayLocal)} · ${activeTimezone} — Ringkasan operasional dari database.`}
          action={
            <div className="flex flex-wrap items-center gap-2.5">
              <RealtimeLiveBadge status={realtimeStatus} />
              {canShowQuickGuide && guideDismissed ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleToggleGuide(false)}
                >
                  <Compass className="h-4 w-4" aria-hidden="true" />
                  Panduan mulai cepat
                </Button>
              ) : null}
              {canViewReports ? (
                <Link to="/admin/analytics">
                  <Button>Buka analitik</Button>
                </Link>
              ) : null}
            </div>
          }
        />

        {canShowQuickGuide && !guideDismissed ? (
          <section
            aria-label="Panduan Mulai Cepat HR"
            className="rounded-[10px] border border-[var(--info-border)] bg-[var(--info-bg)]/55 p-4 md:p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Compass
                  className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Panduan Mulai Cepat HR
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Ikuti 4 langkah berurutan ini untuk menyiapkan operasional perusahaan aktif dari
                    awal hingga penggajian &amp; analitik.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleToggleGuide(true)}
                aria-label="Sembunyikan panduan mulai cepat"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-card hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sembunyikan</span>
              </button>
            </div>

            <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <li className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground tabular-nums">
                      1
                    </span>
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Lokasi &amp; Jam Kerja</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Tetapkan titik GPS, radius absensi, dan jam kerja standar kantor.
                  </p>
                </div>
                <Link to="/admin/settings">
                  <Button variant="outline" size="sm" className="w-full">
                    Atur Lokasi Kantor
                  </Button>
                </Link>
              </li>

              <li className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground tabular-nums">
                      2
                    </span>
                    <UsersRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Karyawan &amp; Akun</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Daftarkan departemen, data karyawan, serta tautkan akun login karyawan.
                  </p>
                </div>
                <Link to="/admin/employees">
                  <Button variant="outline" size="sm" className="w-full">
                    Kelola Karyawan
                  </Button>
                </Link>
              </li>

              <li className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground tabular-nums">
                      3
                    </span>
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Komponen &amp; Pajak</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Atur gaji pokok, tunjangan, uang makan, dan profil PTKP / statutory.
                  </p>
                </div>
                <Link to="/admin/payroll">
                  <Button variant="outline" size="sm" className="w-full">
                    Atur Komponen Gaji
                  </Button>
                </Link>
              </li>

              <li className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground tabular-nums">
                      4
                    </span>
                    <ChartNoAxesCombined className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Payroll &amp; Analitik</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Proses draft payroll bulanan, hitung pajak, lalu pantau tren kehadiran.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <Link to="/admin/payroll">
                    <Button variant="outline" size="sm" className="w-full px-2 text-xs">
                      Payroll
                    </Button>
                  </Link>
                  <Link to="/admin/analytics">
                    <Button variant="outline" size="sm" className="w-full px-2 text-xs">
                      Analitik
                    </Button>
                  </Link>
                </div>
              </li>
            </ol>
          </section>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {/* ELEV-04: Contextual Greeting & Live Realtime Pulse Bar */}
        <div
          aria-label="Ringkasan status langsung hari ini"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-border bg-card px-4 py-2.5 text-xs"
        >
          <p className="text-foreground tabular-nums">
            <span className="font-semibold">Hari ini</span>
            {' · '}
            <strong>{todayAttendances.length}</strong> dari{' '}
            <strong>
              {activeHeadcount ? activeHeadcount.unique_active_individuals : activeEmployees}
            </strong>{' '}
            karyawan tercatat hadir · <strong>{pendingLeaves.length}</strong> pengajuan menunggu
            tinjauan
          </p>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <span
              aria-hidden="true"
              className={
                realtimeStatus === 'live'
                  ? 'h-2 w-2 rounded-full bg-[var(--success-accent)] motion-safe:animate-pulse'
                  : 'h-2 w-2 rounded-full bg-muted-foreground/50'
              }
            />
            <span>
              {realtimeStatus === 'live'
                ? 'Realtime aktif'
                : realtimeStatus === 'connecting'
                  ? 'Menghubungkan…'
                  : 'Mode standar'}
            </span>
          </span>
        </div>

        <section
          aria-label="Indikator utama hari ini"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <MetricCard
            label={activeHeadcount ? 'Individu unik aktif' : 'Karyawan aktif'}
            value={String(
              activeHeadcount ? activeHeadcount.unique_active_individuals : activeEmployees,
            )}
            helper={
              activeHeadcount
                ? `Total kontrak aktif: ${activeHeadcount.total_active_contracts} (rehire: ${activeHeadcount.rehire_contract_count})`
                : `Dari ${totalEmployees} master terdaftar`
            }
            loading={loading}
          />
          <MetricCard
            label="Hadir hari ini"
            value={String(todayAttendances.length)}
            helper="Check-in tercatat hari ini"
            sparklineData={weeklyAttendanceSparkline}
            loading={loading}
          />
          <MetricCard
            label="Izin disetujui hari ini"
            value={String(approvedTodayCount)}
            helper="Izin/cuti aktif hari ini"
            loading={loading}
          />
          <MetricCard
            label="Pengajuan menunggu"
            value={String(pendingLeaves.length)}
            helper="Menunggu keputusan HR"
            loading={loading}
          />
        </section>

        {headcountRows.length > 1 ? (
          <section
            aria-label="Ringkasan individu vs kontrak lintas perusahaan"
            className="rounded-[10px] border border-border bg-card overflow-hidden"
          >
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-foreground">
                Individu unik aktif vs total kontrak aktif (Grup)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                    <th className="h-9 px-4 font-medium">Perusahaan</th>
                    <th className="h-9 px-4 text-right font-medium">Individu Unik Aktif</th>
                    <th className="h-9 px-4 text-right font-medium">Total Kontrak Aktif</th>
                    <th className="h-9 px-4 text-right font-medium">Record Karyawan</th>
                    <th className="h-9 px-4 text-right font-medium">Kontrak Rehire</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {headcountRows.map((row) => (
                    <tr key={row.company_id} className="hover:bg-secondary/40">
                      <td className="px-4 py-2.5 font-medium text-foreground">
                        {row.company_code} · {row.company_name}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {row.unique_active_individuals}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {row.total_active_contracts}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {row.active_employee_records}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {row.rehire_contract_count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {analytics ? (
          <FreshnessBanner
            rangeLabel={`${formatDateID(monthStart)} – ${formatDateID(todayLocal)}`}
            timezone={activeTimezone}
            lastRefreshed={
              analytics.freshness.last_refreshed_at
                ? `${formatDateID(analytics.freshness.last_refreshed_at)}, ${formatTimeInTimezone(
                    analytics.freshness.last_refreshed_at,
                    activeTimezone,
                  )}`
                : 'Belum dijalankan'
            }
            isStale={analytics.freshness.is_stale}
            onRefresh={canManageAttendance ? () => void handleRefreshEtl() : undefined}
            refreshDisabled={refreshing}
          />
        ) : null}

        {/* ELEV-07: Executive Insight Callout (SCR Pattern) */}
        {analytics ? (
          <section
            aria-label="Sorotan eksekutif SDM"
            className="rounded-[10px] border border-[var(--info-border)] bg-[var(--info-bg)]/50 px-4 py-3.5"
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider text-primary">
              Sorotan Operasional
            </h2>
            <p className="mt-1 text-sm text-foreground">
              Tingkat kehadiran periode berjalan tercatat{' '}
              <strong className="tabular-nums">
                {formatPercent(analytics.kpis.present_days, analytics.kpis.expected_workdays)}
              </strong>{' '}
              (target SLA 95%) dengan{' '}
              <strong className="tabular-nums">{analytics.kpis.late_days}</strong> kejadian
              terlambat dan <strong className="tabular-nums">{pendingLeaves.length}</strong>{' '}
              pengajuan izin menunggu persetujuan.
            </p>
          </section>
        ) : null}

        {analytics ? (
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12" aria-label="Visualisasi operasional">
            <ChartCard
              className="lg:col-span-8"
              title="Tren kehadiran & keterlambatan mingguan"
              subtitle={`Tingkat kehadiran: ${formatPercent(
                analytics.kpis.present_days,
                analytics.kpis.expected_workdays,
              )} (${analytics.kpis.present_days} / ${analytics.kpis.expected_workdays} hari kerja) · Tingkat keterlambatan: ${formatPercent(
                analytics.kpis.late_days,
                analytics.kpis.present_days,
              )}`}
              isEmpty={
                weeklyTrendData.length === 0 ||
                weeklyTrendData.every((r) => r.hadir === 0 && r.terlambat === 0)
              }
              emptyMessage="Belum ada fakta kehadiran mingguan pada periode berjalan."
              tableView={
                weeklyTrendData.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Belum ada fakta kehadiran mingguan pada periode berjalan.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 font-medium">Minggu</th>
                        <th className="py-2 text-right font-medium">Hadir</th>
                        <th className="py-2 text-right font-medium">Terlambat</th>
                        <th className="py-2 text-right font-medium">Target</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {weeklyTrendData.map((row) => (
                        <tr key={row.minggu}>
                          <td className="py-2">{row.minggu}</td>
                          <td className="py-2 text-right tabular-nums">{row.hadir}</td>
                          <td className="py-2 text-right tabular-nums">{row.terlambat}</td>
                          <td className="py-2 text-right tabular-nums">{row.target}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              }
            >
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={weeklyTrendData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="minggu"
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                      axisLine={{ stroke: 'var(--border)' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="count"
                      allowDecimals={false}
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="pct"
                      orientation="right"
                      domain={[0, 100]}
                      unit="%"
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--card)',
                        borderColor: 'var(--border)',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: 'var(--foreground)',
                      }}
                    />
                    <ReferenceLine
                      yAxisId="pct"
                      y={95}
                      stroke="var(--chart-2)"
                      strokeDasharray="4 4"
                      label={{
                        value: 'Target 95%',
                        position: 'insideTopRight',
                        fontSize: 11,
                        fill: 'var(--muted-foreground)',
                      }}
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="hadir"
                      name="Hadir"
                      fill="var(--chart-1)"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="terlambat"
                      name="Terlambat"
                      fill="var(--chart-5)"
                      radius={[4, 4, 0, 0]}
                    />
                    <Line
                      yAxisId="pct"
                      type="monotone"
                      dataKey="hadirPct"
                      name="Kehadiran (%)"
                      stroke="var(--chart-2)"
                      strokeWidth={2}
                      dot={{ r: 3, fill: 'var(--chart-2)' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              className="lg:col-span-4"
              title="Komposisi status"
              subtitle="Distribusi hari kerja periode berjalan"
              isEmpty={statusCompositionData.length === 0 || totalStatusCount === 0}
              emptyMessage="Belum ada distribusi status pada periode ini."
              tableView={
                statusCompositionData.length === 0 || totalStatusCount === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Belum ada distribusi status periode ini.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 font-medium">Status</th>
                        <th className="py-2 text-right font-medium">Jumlah</th>
                        <th className="py-2 text-right font-medium">Proporsi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {statusCompositionData.map((entry) => (
                        <tr key={entry.name}>
                          <td className="py-2">{entry.name}</td>
                          <td className="py-2 text-right tabular-nums">{entry.value}</td>
                          <td className="py-2 text-right tabular-nums">
                            {formatPercent(entry.value, totalStatusCount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              }
            >
              <div className="space-y-3">
                <div className="h-[180px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusCompositionData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={48}
                        outerRadius={74}
                        paddingAngle={activeStatusSliceCount > 1 ? 2 : 0}
                      >
                        {statusCompositionData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--card)',
                          borderColor: 'var(--border)',
                          borderRadius: '8px',
                          fontSize: '12px',
                          color: 'var(--foreground)',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-1.5 text-xs">
                  {statusCompositionData.map((entry) => (
                    <li key={entry.name} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: entry.color }}
                          aria-hidden="true"
                        />
                        <span>{entry.name}</span>
                      </span>
                      <span className="font-medium text-foreground tabular-nums">
                        {entry.value} ({formatPercent(entry.value, totalStatusCount)})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </ChartCard>
          </section>
        ) : null}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-[10px] border border-border bg-card p-4 md:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground">
                Pengajuan izin menunggu
              </h2>
              <Link to="/admin/leaves" className="text-xs font-medium text-primary hover:underline">
                Lihat semua
              </Link>
            </div>
            {pendingLeaves.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                Tidak ada pengajuan izin yang menunggu tinjauan.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {pendingLeaves.slice(0, 5).map((lv) => (
                  <div
                    key={lv.id}
                    className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-0"
                  >
                    <div>
                      <p className="text-sm font-medium">{lv.employee?.full_name ?? '—'}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {formatDateID(lv.start_date)} – {formatDateID(lv.end_date)} · {lv.reason}
                      </p>
                    </div>
                    <StatusChip label="Menunggu" tone="warning" />
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-[10px] border border-border bg-card p-4 md:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground">
                Absensi terbaru hari ini
              </h2>
              <Link
                to="/admin/attendance"
                className="text-xs font-medium text-primary hover:underline"
              >
                Lihat semua
              </Link>
            </div>
            {todayAttendances.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                Belum ada catatan absensi masuk hari ini.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {todayAttendances.slice(0, 5).map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                  >
                    <div>
                      <p className="text-sm font-medium">{att.employee?.full_name ?? '—'}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Masuk: {formatTimeInTimezone(att.check_in_at, activeTimezone)}
                      </p>
                    </div>
                    <StatusChip
                      label={att.late_minutes > 0 ? `Terlambat ${att.late_minutes} mnt` : 'Hadir'}
                      tone={att.late_minutes > 0 ? 'warning' : 'success'}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
