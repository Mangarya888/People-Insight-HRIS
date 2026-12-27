import * as React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Compass } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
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
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/useAuth';
import {
  GroupHeadcountTable,
  PendingApprovalsSummaryPanel,
  StatusCompositionTableView,
  WeeklyTrendTableView,
} from '@/features/dashboard/components/DashboardAuxPanels';
import { HrQuickStartGuide } from '@/features/dashboard/components/HrQuickStartGuide';
import { TodayAttendanceExceptionPanel } from '@/features/dashboard/components/TodayAttendanceExceptionPanel';
import { useAdminDashboardData } from '@/features/dashboard/useAdminDashboardData';
import { useAnyPermission, usePermission } from '@/features/rbac/usePermission';
import { formatDateID, formatPercent } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';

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

export function AdminDashboardPage() {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone || 'Asia/Makassar';

  const canViewEmployees = usePermission('employee.view', 'any').allowed;
  const canViewOrg = usePermission('organization.view', 'any').allowed;
  const canViewAttendance = usePermission('attendance.view', 'any').allowed;
  const canManageAttendance = usePermission('attendance.manage', 'any').allowed;
  const canApproveAttendance = usePermission('attendance.approve', 'any').allowed;
  const canViewLeaves = usePermission('leave.view', 'any').allowed;
  const canViewOvertimePerm = usePermission('overtime.view', 'any').allowed;
  const canApproveOvertimePerm = usePermission('overtime.approve', 'any').allowed;
  const canViewOvertime = canViewOvertimePerm || canApproveOvertimePerm;
  const canViewCorrections = canViewAttendance || canApproveAttendance;
  const canViewMonitoring = useAnyPermission(
    ['access_control.view', 'leave.manage', 'attendance.manage', 'payroll.approve', 'reports.view'],
    { scope: 'company' },
  ).allowed;
  const canViewReports = usePermission('reports.view', 'company').allowed;

  const {
    todayLocal,
    monthStart,
    loading,
    refreshing,
    errorMsg,
    activeEmployeesList,
    totalEmployees,
    todayAttendances,
    pendingLeaves,
    approvedLeavesToday,
    pendingOvertimeCount,
    pendingCorrectionCount,
    overdueSlaCount,
    totalPendingCount,
    analytics,
    headcountRows,
    activeHeadcount,
    weeklyTrendData,
    weeklyAttendanceSparkline,
    realtimeStatus,
    isGuideCollapsed,
    handleToggleGuide,
    handleRefreshEtl,
  } = useAdminDashboardData(activeCompanyId, activeTimezone, {
    canViewEmployees,
    canViewOrg,
    canViewAttendance,
    canViewLeaves,
    canViewOvertime,
    canViewCorrections,
    canViewMonitoring,
    canViewReports,
  });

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

  const canShowQuickGuide = canViewEmployees || canManageAttendance;
  const pendingHelperText = `Cuti: ${pendingLeaves.length} · Lembur: ${pendingOvertimeCount} · Koreksi: ${pendingCorrectionCount}`;
  const pendingDrilldownTo =
    canViewMonitoring &&
    (overdueSlaCount > 0 || pendingOvertimeCount > 0 || pendingCorrectionCount > 0)
      ? '/admin/approval-monitoring'
      : canViewLeaves
        ? '/admin/leaves?status=pending'
        : canViewOvertime
          ? '/admin/overtime'
          : '/admin/attendance-corrections';
  const activeHeadcountCount = activeHeadcount
    ? activeHeadcount.unique_active_individuals
    : activeEmployeesList.length;

  return (
    <AppShell role="admin" pageTitle="Ringkasan SDM">
      <div className="space-y-6">
        <PageHeader
          title="Ringkasan SDM"
          description={`${formatDateID(todayLocal)} · ${activeTimezone} — Ringkasan operasional dari database.`}
          action={
            <div className="flex flex-wrap items-center gap-2.5">
              <RealtimeLiveBadge status={realtimeStatus} />
              {canShowQuickGuide && isGuideCollapsed ? (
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

        {canShowQuickGuide && !isGuideCollapsed ? (
          <HrQuickStartGuide onDismiss={() => handleToggleGuide(true)} />
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {/* Contextual Morning Status & Live Realtime Pulse Bar */}
        <div
          aria-label="Ringkasan status langsung hari ini"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-border bg-card px-4 py-2.5 text-xs"
        >
          <p className="text-foreground tabular-nums">
            <span className="font-semibold">Hari ini</span>
            {' · '}
            <strong>{todayAttendances.length}</strong> dari <strong>{activeHeadcountCount}</strong>{' '}
            karyawan tercatat hadir · <strong>{totalPendingCount}</strong> pengajuan menunggu
            tinjauan
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {overdueSlaCount > 0 ? (
              <Link
                to="/admin/approval-monitoring"
                className="inline-flex items-center gap-1 font-medium text-[var(--danger-text)] hover:underline"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{overdueSlaCount} melewati SLA</span>
              </Link>
            ) : null}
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
        </div>

        <section
          aria-label="Indikator utama hari ini"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <MetricCard
            label={activeHeadcount ? 'Individu unik aktif' : 'Karyawan aktif'}
            value={String(activeHeadcountCount)}
            helper={
              activeHeadcount
                ? `Total kontrak aktif: ${activeHeadcount.total_active_contracts} (rehire: ${activeHeadcount.rehire_contract_count})`
                : `Dari ${totalEmployees} master terdaftar`
            }
            to="/admin/employees"
            loading={loading}
          />
          <MetricCard
            label="Hadir hari ini"
            value={String(todayAttendances.length)}
            helper="Check-in tercatat hari ini"
            sparklineData={weeklyAttendanceSparkline}
            to={`/admin/attendance?date=${todayLocal}`}
            loading={loading}
          />
          <MetricCard
            label="Izin disetujui hari ini"
            value={String(approvedLeavesToday.length)}
            helper="Izin/cuti aktif hari ini"
            to="/admin/leaves?status=approved"
            loading={loading}
          />
          <MetricCard
            label="Pengajuan menunggu"
            value={String(totalPendingCount)}
            helper={pendingHelperText}
            delta={overdueSlaCount > 0 ? `${overdueSlaCount} melewati SLA` : undefined}
            deltaTone={overdueSlaCount > 0 ? 'negative' : 'neutral'}
            to={pendingDrilldownTo}
            loading={loading}
          />
        </section>

        {canViewEmployees || canViewAttendance || canViewLeaves ? (
          <TodayAttendanceExceptionPanel
            activeEmployees={activeEmployeesList}
            todayAttendances={todayAttendances}
            approvedLeavesToday={approvedLeavesToday}
            todayIso={todayLocal}
            activeTimezone={activeTimezone}
            loading={loading}
          />
        ) : null}

        <GroupHeadcountTable rows={headcountRows} />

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
              terlambat dan <strong className="tabular-nums">{totalPendingCount}</strong> pengajuan
              menunggu persetujuan.
            </p>
          </section>
        ) : null}

        {analytics ? (
          <section
            className="grid grid-cols-1 gap-5 lg:grid-cols-12"
            aria-label="Visualisasi operasional"
          >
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
              tableView={<WeeklyTrendTableView rows={weeklyTrendData} />}
            >
              <div className="h-[260px] w-full">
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
                    <Legend
                      iconType="circle"
                      wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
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
                <StatusCompositionTableView
                  rows={statusCompositionData}
                  total={totalStatusCount}
                />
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

        {canViewLeaves || canViewOvertime || canViewCorrections ? (
          <PendingApprovalsSummaryPanel
            pendingLeaves={pendingLeaves}
            pendingOvertimeCount={pendingOvertimeCount}
            pendingCorrectionCount={pendingCorrectionCount}
            overdueSlaCount={overdueSlaCount}
          />
        ) : null}
      </div>
    </AppShell>
  );
}
