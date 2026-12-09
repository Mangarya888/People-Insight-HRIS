import * as React from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '@/app/layouts/AppShell';
import { FreshnessBanner } from '@/components/common/FreshnessBanner';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import {
  getHrAnalytics,
  type HrAnalyticsResponse,
  refreshAttendanceFacts,
} from '@/features/analytics/analyticsService';
import { listAdminAttendances } from '@/features/attendance/attendanceService';
import { listEmployees } from '@/features/employees/employeeService';
import { listAdminLeaves } from '@/features/leaves/leaveService';
import { formatDateID, formatPercent } from '@/lib/format';
import { formatTimeWita, getTodayWitaISO } from '@/lib/geo';
import type { AttendanceRecord, LeaveRequest } from '@/types/domain';

export function AdminDashboardPage() {
  const todayWita = getTodayWitaISO();
  const monthStart = `${todayWita.slice(0, 7)}-01`;

  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [activeEmployees, setActiveEmployees] = React.useState(0);
  const [totalEmployees, setTotalEmployees] = React.useState(0);
  const [todayAttendances, setTodayAttendances] = React.useState<AttendanceRecord[]>([]);
  const [pendingLeaves, setPendingLeaves] = React.useState<LeaveRequest[]>([]);
  const [approvedTodayCount, setApprovedTodayCount] = React.useState(0);
  const [analytics, setAnalytics] = React.useState<HrAnalyticsResponse | null>(null);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [emps, atts, leaves, ana] = await Promise.allSettled([
        listEmployees(),
        listAdminAttendances(todayWita),
        listAdminLeaves(),
        getHrAnalytics(monthStart, todayWita, null),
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
              l.start_date <= todayWita &&
              l.end_date >= todayWita,
          ).length,
        );
      }
      if (ana.status === 'fulfilled') {
        setAnalytics(ana.value);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat ringkasan.');
    } finally {
      setLoading(false);
    }
  }, [todayWita, monthStart]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRefreshEtl = async () => {
    setRefreshing(true);
    try {
      await refreshAttendanceFacts(monthStart, todayWita);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui ETL.');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Ringkasan SDM">
      <div className="space-y-6">
        <PageHeader
          title="Ringkasan SDM"
          description={`${formatDateID(todayWita)} · WITA — Ringkasan operasional dari database.`}
          action={
            <Link to="/admin/analytics">
              <Button>Buka analitik</Button>
            </Link>
          }
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        <section
          aria-label="Indikator utama hari ini"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <MetricCard
            label="Karyawan aktif"
            value={loading ? '…' : String(activeEmployees)}
            helper={loading ? 'Memuat…' : `Dari ${totalEmployees} master terdaftar`}
          />
          <MetricCard
            label="Hadir hari ini"
            value={loading ? '…' : String(todayAttendances.length)}
            helper="Check-in tercatat hari ini"
          />
          <MetricCard
            label="Izin disetujui hari ini"
            value={loading ? '…' : String(approvedTodayCount)}
            helper="Izin/cuti aktif hari ini"
          />
          <MetricCard
            label="Pengajuan menunggu"
            value={loading ? '…' : String(pendingLeaves.length)}
            helper="Menunggu keputusan HR"
          />
        </section>

        {analytics ? (
          <FreshnessBanner
            rangeLabel={`${formatDateID(monthStart)} – ${formatDateID(todayWita)}`}
            lastRefreshed={
              analytics.freshness.last_refreshed_at
                ? `${formatDateID(analytics.freshness.last_refreshed_at)}, ${formatTimeWita(
                    analytics.freshness.last_refreshed_at,
                  )}`
                : 'Belum dijalankan'
            }
            isStale={analytics.freshness.is_stale}
            onRefresh={() => void handleRefreshEtl()}
            refreshDisabled={refreshing}
          />
        ) : null}

        {analytics ? (
          <section className="rounded-[10px] border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">
              Ringkasan kehadiran bulan berjalan
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Presence rate:{' '}
              <strong className="text-foreground tabular-nums">
                {formatPercent(
                  analytics.kpis.present_days,
                  analytics.kpis.expected_workdays,
                )}
              </strong>{' '}
              ({analytics.kpis.present_days} / {analytics.kpis.expected_workdays} hari kerja) · Late
              rate:{' '}
              <strong className="text-foreground tabular-nums">
                {formatPercent(analytics.kpis.late_days, analytics.kpis.present_days)}
              </strong>
            </p>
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
                  <div key={lv.id} className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-0">
                    <div>
                      <p className="text-sm font-medium">{lv.employee?.full_name ?? '—'}</p>
                      <p className="text-xs text-muted-foreground">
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
              <Link to="/admin/attendance" className="text-xs font-medium text-primary hover:underline">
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
                  <div key={att.id} className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0">
                    <div>
                      <p className="text-sm font-medium">{att.employee?.full_name ?? '—'}</p>
                      <p className="text-xs text-muted-foreground">
                        Masuk: {formatTimeWita(att.check_in_at)}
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
