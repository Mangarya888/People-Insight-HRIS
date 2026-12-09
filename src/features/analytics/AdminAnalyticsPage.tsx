import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { ChartCard } from '@/components/common/ChartCard';
import { FreshnessBanner } from '@/components/common/FreshnessBanner';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  getHrAnalytics,
  getHrReport,
  type HrAnalyticsResponse,
  refreshAttendanceFacts,
} from '@/features/analytics/analyticsService';
import { listDepartments } from '@/features/employees/employeeService';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import { formatDateID, formatIDR, formatIDRCompact, formatPercent } from '@/lib/format';
import { formatTimeWita, getTodayWitaISO } from '@/lib/geo';
import type { Department } from '@/types/domain';

const STATUS_META: Record<string, { label: string; color: string }> = {
  present: { label: 'Hadir', color: '#426B4D' },
  leave: { label: 'Izin disetujui', color: '#56758C' },
  absent: { label: 'Alpa', color: '#B91C1C' },
  pending: { label: 'Belum selesai', color: '#B45309' },
};

export function AdminAnalyticsPage() {
  const todayWita = getTodayWitaISO();
  const defaultStart = `${todayWita.slice(0, 7)}-01`;

  const [startDate, setStartDate] = React.useState(defaultStart);
  const [endDate, setEndDate] = React.useState(todayWita);
  const [departmentId, setDepartmentId] = React.useState('');
  const [departments, setDepartments] = React.useState<Department[]>([]);

  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [analytics, setAnalytics] = React.useState<HrAnalyticsResponse | null>(null);

  const loadAnalytics = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [deptRes, anaRes] = await Promise.all([
        listDepartments(),
        getHrAnalytics(startDate, endDate, departmentId || null),
      ]);
      setDepartments(deptRes.filter((d) => d.is_active));
      setAnalytics(anaRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat analitik.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, departmentId]);

  React.useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleRefreshEtl = async () => {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      await refreshAttendanceFacts(startDate, endDate);
      await loadAnalytics();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan ETL analitik.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleExportSummary = async () => {
    try {
      const rows = await getHrReport('attendance_summary', startDate, endDate, departmentId || null);
      if (rows.length === 0) {
        setErrorMsg('Belum ada data ringkasan absensi pada rentang/filter ini untuk diekspor.');
        return;
      }
      const csv = buildSafeCsv(
        [
          'employee_code',
          'full_name',
          'department_name',
          'present_days',
          'late_days',
          'total_late_minutes',
          'leave_days',
          'absent_days',
          'incomplete_days',
        ],
        rows,
      );
      triggerCsvDownload(`ringkasan-absensi-${startDate}-sd-${endDate}.csv`, csv);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor CSV.');
    }
  };

  const kpis = analytics?.kpis;
  const statusChartData = (analytics?.status_distribution ?? []).map((item) => ({
    name: STATUS_META[item.status]?.label ?? item.status,
    value: item.total,
    color: STATUS_META[item.status]?.color ?? '#748375',
  }));

  const weeklyChartData = (analytics?.weekly_trend ?? []).map((w) => ({
    minggu: formatDateID(w.minggu),
    hadirPct:
      w.expected_days > 0 ? Number(((w.present_days / w.expected_days) * 100).toFixed(1)) : 0,
  }));

  const highestLateDept = React.useMemo(() => {
    const candidates = (analytics?.late_by_department ?? []).filter((d) => d.hadir > 0);
    if (candidates.length === 0) return null;
    return candidates.reduce((best, cur) =>
      cur.telat / cur.hadir > best.telat / best.hadir ? cur : best,
    );
  }, [analytics?.late_by_department]);

  return (
    <AppShell role="admin" pageTitle="Analitik SDM">
      <div className="space-y-5">
        <PageHeader
          title="People Analytics"
          description="KPI dan grafik diturunkan dari tabel fakta ETL (`attendance_daily_facts`) dan snapshot payroll final."
          action={
            <Button variant="outline" onClick={() => void handleExportSummary()}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Ekspor CSV
            </Button>
          }
        />

        {/* Filter Bar */}
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label htmlFor="ana-start" className="text-xs font-medium text-foreground">
              Dari tanggal
            </label>
            <Input
              id="ana-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="ana-end" className="text-xs font-medium text-foreground">
              Sampai tanggal
            </label>
            <Input
              id="ana-end"
              type="date"
              max={todayWita}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="ana-dept" className="text-xs font-medium text-foreground">
              Departemen
            </label>
            <select
              id="ana-dept"
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="">Semua departemen</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {analytics ? (
          <FreshnessBanner
            rangeLabel={`${formatDateID(startDate)} – ${formatDateID(endDate)}`}
            lastRefreshed={
              analytics.freshness.last_refreshed_at
                ? `${formatDateID(analytics.freshness.last_refreshed_at)}, ${formatTimeWita(
                    analytics.freshness.last_refreshed_at,
                  )}`
                : 'Belum pernah dijalankan'
            }
            isStale={analytics.freshness.is_stale}
            onRefresh={() => void handleRefreshEtl()}
            refreshDisabled={refreshing}
          />
        ) : null}

        {loading || !kpis ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat data analitik…
          </div>
        ) : (
          <>
            <section
              aria-label="Ringkasan KPI analitik"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
            >
              <MetricCard
                label="Active headcount"
                value={String(kpis.active_headcount)}
                helper={`Per ${formatDateID(endDate)}`}
              />
              <MetricCard
                label="Presence rate"
                value={formatPercent(kpis.present_days, kpis.expected_workdays)}
                helper={`${kpis.present_days} / ${kpis.expected_workdays} hari kerja`}
              />
              <MetricCard
                label="Late rate"
                value={formatPercent(kpis.late_days, kpis.present_days)}
                helper={`${kpis.late_days} / ${kpis.present_days} hadir`}
              />
              <MetricCard
                label="Absent rate"
                value={formatPercent(kpis.absent_days, kpis.expected_workdays)}
                helper={`${kpis.absent_days} / ${kpis.expected_workdays} hari kerja`}
              />
              <MetricCard
                label="Leave days"
                value={String(kpis.leave_days)}
                helper="Izin approved (hari kerja)"
              />
              <MetricCard
                label="Incomplete"
                value={String(kpis.incomplete_days)}
                helper="Check-in tanpa pulang"
              />
            </section>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <ChartCard
                className="lg:col-span-7"
                title="Tren presence mingguan"
                subtitle="Persentase hadir (%) terhadap expected workdays"
                tableView={
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="py-2 font-medium">Minggu</th>
                        <th className="py-2 text-right font-medium">Hadir</th>
                        <th className="py-2 text-right font-medium">Expected</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.weekly_trend.map((row) => (
                        <tr key={row.minggu} className="border-b border-border last:border-0">
                          <td className="py-2">{formatDateID(row.minggu)}</td>
                          <td className="py-2 text-right tabular-nums">{row.present_days}</td>
                          <td className="py-2 text-right tabular-nums">{row.expected_days}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                {weeklyChartData.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    Belum ada fakta mingguan pada rentang ini. Klik Perbarui analitik.
                  </p>
                ) : (
                  <div className="h-[260px] md:h-[300px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={weeklyChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="#E0E3D8" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="minggu" tick={{ fill: '#59675D', fontSize: 12 }} axisLine={{ stroke: '#E0E3D8' }} tickLine={false} />
                        <YAxis domain={[0, 100]} tick={{ fill: '#59675D', fontSize: 12 }} axisLine={false} tickLine={false} unit="%" />
                        <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E0E3D8', borderRadius: '8px', fontSize: '12px' }} />
                        <Line type="monotone" dataKey="hadirPct" name="Presence (%)" stroke="#426B4D" strokeWidth={2.5} dot={{ r: 4, fill: '#426B4D' }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>

              <ChartCard
                className="lg:col-span-5"
                title="Distribusi status hari kerja"
                subtitle="Kategori eksklusif (Hadir, Izin, Alpa, Belum selesai)"
              >
                {statusChartData.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    Belum ada data distribusi status.
                  </p>
                ) : (
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={statusChartData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={82}
                          paddingAngle={2}
                        >
                          {statusChartData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E0E3D8', borderRadius: '8px', fontSize: '12px' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>

              <ChartCard
                className="lg:col-span-4"
                title="Headcount per departemen"
                subtitle="Karyawan aktif pada tanggal acuan"
              >
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.headcount_by_department} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid stroke="#E0E3D8" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="departemen" tick={{ fill: '#59675D', fontSize: 11 }} axisLine={{ stroke: '#E0E3D8' }} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fill: '#59675D', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E0E3D8', borderRadius: '8px', fontSize: '12px' }} />
                      <Bar dataKey="aktif" name="Karyawan aktif" fill="#426B4D" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard
                className="lg:col-span-4"
                title="Keterlambatan per departemen"
                subtitle="Jumlah kejadian terlambat"
              >
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.late_by_department} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid stroke="#E0E3D8" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="departemen" tick={{ fill: '#59675D', fontSize: 11 }} axisLine={{ stroke: '#E0E3D8' }} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fill: '#59675D', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E0E3D8', borderRadius: '8px', fontSize: '12px' }} />
                      <Bar dataKey="telat" name="Terlambat" fill="#B45309" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard
                className="lg:col-span-4"
                title="Payroll gross bulanan"
                subtitle="Khusus periode final (IDR simulasi)"
              >
                {analytics.monthly_payroll.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    Belum ada periode payroll yang difinalisasi.
                  </p>
                ) : (
                  <div className="h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.monthly_payroll} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                        <CartesianGrid stroke="#E0E3D8" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="bulan" tick={{ fill: '#59675D', fontSize: 11 }} axisLine={{ stroke: '#E0E3D8' }} tickLine={false} />
                        <YAxis tickFormatter={formatIDRCompact} tick={{ fill: '#59675D', fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip
                          formatter={(val: number) => formatIDR(val)}
                          contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E0E3D8', borderRadius: '8px', fontSize: '12px' }}
                        />
                        <Bar dataKey="gross" name="Gross payroll" fill="#426B4D" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>
            </div>

            {highestLateDept ? (
              <section className="rounded-[10px] border border-border bg-card p-4 md:p-5">
                <h2 className="text-sm font-semibold text-foreground">
                  Ringkasan berbasis aturan
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Departemen <strong>{highestLateDept.departemen}</strong> memiliki tingkat
                  keterlambatan terbesar pada rentang ini ({highestLateDept.telat} terlambat dari{' '}
                  {highestLateDept.hadir} hari hadir ={' '}
                  {formatPercent(highestLateDept.telat, highestLateDept.hadir)}).
                </p>
              </section>
            ) : null}
          </>
        )}
      </div>
    </AppShell>
  );
}
