import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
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
import { ExportDropdown } from '@/components/common/ExportDropdown';
import { FreshnessBanner } from '@/components/common/FreshnessBanner';
import { KpiStrip, MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { PageTabs } from '@/components/common/PageTabs';
import { Input } from '@/components/ui/input';
import { WorkforceAnalyticsContent } from '@/features/analytics/components/WorkforceAnalyticsTab';
import {
  ANALYTICS_REVERSED_DATE_MSG,
  computeCountDelta,
  computeMonthlyGrossPayrollDelta,
  computeMonthlyOvertimeCostDelta,
  computeMonthlyTurnoverDelta,
  computeOvertimePayrollRatio,
  isAnalyticsDateRangeValid,
  normalizeAttendanceRecapRows,
  type AttendanceRecapRow,
  type ExpiringContractRadarItem,
} from '@/features/analytics/analyticsBiHelpers';
import {
  getHrAnalytics,
  getHrReport,
  type HrAnalyticsResponse,
  logReportExport,
  refreshAttendanceFacts,
} from '@/features/analytics/analyticsService';
import { AnalyticsRiskAndRecapSection } from '@/features/analytics/components/AnalyticsRiskAndRecapSection';
import { listExpiringContractsRadar } from '@/features/analytics/contractRadarService';
import { useAuth } from '@/features/auth/useAuth';
import { listDepartments } from '@/features/employees/employeeService';
import { usePermission } from '@/features/rbac/usePermission';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import {
  formatCurrency,
  formatCurrencyCompact,
  formatDateID,
  formatDecimalPercent,
  formatPercent,
} from '@/lib/format';
import { formatTimeInTimezone, getTodayInTimezoneISO } from '@/lib/geo';
import { triggerReportPdfDownload } from '@/lib/reportPdf';
import { buildSafeXlsxBytes, triggerXlsxDownload } from '@/lib/xlsx';
import type { Department } from '@/types/domain';

type AnalyticsTab = 'overview' | 'workforce_org' | 'leave_overtime' | 'payroll';
type WorkforceOrgSubTab = 'organization' | 'workforce';

const STATUS_META: Record<string, { label: string; color: string }> = {
  present: { label: 'Hadir', color: 'var(--chart-1)' },
  leave: { label: 'Izin disetujui', color: 'var(--chart-4)' },
  absent: { label: 'Alpa', color: 'var(--destructive)' },
  pending: { label: 'Belum selesai', color: 'var(--chart-5)' },
};

const SUMMARY_COLUMNS = [
  { key: 'employee_code', label: 'Kode' },
  { key: 'full_name', label: 'Nama Karyawan' },
  { key: 'department_name', label: 'Departemen' },
  { key: 'present_days', label: 'Hadir', align: 'right' as const },
  { key: 'late_days', label: 'Telat', align: 'right' as const },
  { key: 'total_late_minutes', label: 'Menit Telat', align: 'right' as const },
  { key: 'leave_days', label: 'Izin', align: 'right' as const },
  { key: 'absent_days', label: 'Alpa', align: 'right' as const },
  { key: 'incomplete_days', label: 'Incomplete', align: 'right' as const },
];

function computeAnalyticsPresetRange(
  preset: 'this_month' | 'last_month' | 'last_90d',
  todayIso: string,
): { start: string; end: string } {
  const [yStr, mStr, dStr] = todayIso.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (preset === 'this_month') {
    return { start: `${todayIso.slice(0, 7)}-01`, end: todayIso };
  }
  if (preset === 'last_month') {
    const prevStart = new Date(Date.UTC(year, month - 2, 1));
    const prevEnd = new Date(Date.UTC(year, month - 1, 0));
    return {
      start: prevStart.toISOString().slice(0, 10),
      end: prevEnd.toISOString().slice(0, 10),
    };
  }
  const start90 = new Date(Date.UTC(year, month - 1, day));
  start90.setUTCDate(start90.getUTCDate() - 89);
  return {
    start: start90.toISOString().slice(0, 10),
    end: todayIso,
  };
}

function parseAnalyticsTabParam(raw: string | null): {
  tab: AnalyticsTab;
  subTab: WorkforceOrgSubTab;
} {
  if (raw === 'workforce') {
    return { tab: 'workforce_org', subTab: 'workforce' };
  }
  if (raw === 'organization' || raw === 'workforce_org') {
    return { tab: 'workforce_org', subTab: 'organization' };
  }
  if (raw === 'leave_overtime' || raw === 'payroll') {
    return { tab: raw, subTab: 'organization' };
  }
  return { tab: 'overview', subTab: 'organization' };
}

export function AdminAnalyticsPage() {
  const { companies, activeCompanyId } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId);
  const activeTimezone = activeCompany?.timezone || 'Asia/Makassar';
  const canExportReports = usePermission('reports.export', 'any').allowed;
  const canViewAttendance = usePermission('attendance.view', 'any').allowed;
  const canManageAttendance = usePermission('attendance.manage', 'any').allowed;
  const canViewEmployees = usePermission('employee.view', 'any').allowed;
  const canExportAttendanceSummary = canViewAttendance && canExportReports;
  const todayLocal = getTodayInTimezoneISO(activeTimezone);
  const defaultStart = `${todayLocal.slice(0, 7)}-01`;

  const initialTabState = parseAnalyticsTabParam(searchParams.get('tab'));
  const [tab, setTab] = React.useState<AnalyticsTab>(initialTabState.tab);
  const [workforceOrgSubTab, setWorkforceOrgSubTab] = React.useState<WorkforceOrgSubTab>(
    initialTabState.subTab,
  );
  React.useEffect(() => {
    const parsed = parseAnalyticsTabParam(searchParams.get('tab'));
    setTab(parsed.tab);
    if (searchParams.get('tab') === 'workforce' || searchParams.get('tab') === 'organization') {
      setWorkforceOrgSubTab(parsed.subTab);
    }
  }, [searchParams]);

  const handleTabChange = (next: AnalyticsTab) => {
    setTab(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'overview') {
      nextParams.delete('tab');
    } else if (next === 'workforce_org') {
      nextParams.set('tab', workforceOrgSubTab);
    } else {
      nextParams.set('tab', next);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleWorkforceOrgSubTabChange = (nextSub: WorkforceOrgSubTab) => {
    setWorkforceOrgSubTab(nextSub);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', nextSub);
    setSearchParams(nextParams, { replace: true });
  };

  const [startDate, setStartDate] = React.useState(() => {
    const raw = searchParams.get('start');
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : defaultStart;
  });
  const [endDate, setEndDate] = React.useState(() => {
    const raw = searchParams.get('end');
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : todayLocal;
  });
  const [departmentId, setDepartmentId] = React.useState('');
  const [departments, setDepartments] = React.useState<Department[]>([]);

  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [analytics, setAnalytics] = React.useState<HrAnalyticsResponse | null>(null);
  const [recapRows, setRecapRows] = React.useState<AttendanceRecapRow[]>([]);
  const [recapLoading, setRecapLoading] = React.useState(false);
  const [crossFilterDept, setCrossFilterDept] = React.useState<string | null>(null);
  const [expiringContracts, setExpiringContracts] = React.useState<ExpiringContractRadarItem[]>([]);

  const activeCurrency = analytics?.currency ?? activeCompany?.currency ?? 'IDR';
  const isDateRangeInvalid = !isAnalyticsDateRangeValid(startDate, endDate);

  const loadAnalytics = React.useCallback(async () => {
    if (!isAnalyticsDateRangeValid(startDate, endDate)) {
      setErrorMsg(ANALYTICS_REVERSED_DATE_MSG);
      setLoading(false);
      return;
    }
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

  React.useEffect(() => {
    if (!canExportAttendanceSummary || isDateRangeInvalid) {
      if (!canExportAttendanceSummary) {
        setRecapRows([]);
      }
      setRecapLoading(false);
      return;
    }
    let active = true;
    setRecapLoading(true);
    const loadSecondary = async () => {
      try {
        const recapRaw =
          typeof getHrReport === 'function'
            ? await Promise.resolve(
                getHrReport('attendance_summary', startDate, endDate, departmentId || null),
              ).catch(() => [] as Record<string, unknown>[])
            : [];
        if (active) {
          setRecapRows(normalizeAttendanceRecapRows(recapRaw));
        }
      } finally {
        if (active) {
          setRecapLoading(false);
        }
      }
    };
    void loadSecondary();
    return () => {
      active = false;
    };
  }, [startDate, endDate, departmentId, activeCompanyId, canExportAttendanceSummary, isDateRangeInvalid]);

  React.useEffect(() => {
    if (!canViewEmployees || isDateRangeInvalid) {
      if (!canViewEmployees) {
        setExpiringContracts([]);
      }
      return;
    }
    let active = true;
    void Promise.resolve(listExpiringContractsRadar(endDate, 60, activeCompanyId))
      .then((items) => {
        if (active) setExpiringContracts(items);
      })
      .catch(() => {
        if (active) setExpiringContracts([]);
      });
    return () => {
      active = false;
    };
  }, [endDate, activeCompanyId, canViewEmployees, isDateRangeInvalid]);

  React.useEffect(() => {
    setCrossFilterDept(null);
  }, [departmentId, activeCompanyId]);

  const handleRefreshEtl = async () => {
    if (isDateRangeInvalid) {
      setErrorMsg(ANALYTICS_REVERSED_DATE_MSG);
      return;
    }
    setRefreshing(true);
    setErrorMsg(null);
    setToastMsg(null);
    try {
      const res = await refreshAttendanceFacts(startDate, endDate);
      setToastMsg(
        `ETL analitik selesai (${res.rows_written} baris fakta ditulis${
          res.duration_ms !== undefined ? ` dalam ${res.duration_ms} ms` : ''
        }).`,
      );
      await loadAnalytics();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan ETL analitik.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleExportSummary = async (format: 'csv' | 'xlsx' | 'pdf') => {
    if (isDateRangeInvalid) {
      setErrorMsg(ANALYTICS_REVERSED_DATE_MSG);
      return;
    }
    setExporting(true);
    setErrorMsg(null);
    try {
      const rows = await getHrReport('attendance_summary', startDate, endDate, departmentId || null);
      if (rows.length === 0) {
        setErrorMsg('Belum ada data ringkasan absensi pada rentang/filter ini untuk diekspor.');
        return;
      }
      const baseName = `ringkasan-absensi-${startDate}-sd-${endDate}`;
      if (format === 'csv') {
        const csv = buildSafeCsv(
          SUMMARY_COLUMNS.map((c) => c.key),
          rows,
        );
        triggerCsvDownload(`${baseName}.csv`, csv);
      } else if (format === 'xlsx') {
        const bytes = buildSafeXlsxBytes(
          'Ringkasan Absensi',
          SUMMARY_COLUMNS.map((c) => ({ key: c.key, label: c.label })),
          rows,
          [
            `PeopleInsight — Ringkasan Absensi (${activeCompany?.display_name ?? 'Perusahaan Aktif'})`,
            `Periode: ${startDate} s.d. ${endDate} (${activeTimezone})`,
          ],
        );
        triggerXlsxDownload(`${baseName}.xlsx`, bytes);
      } else {
        triggerReportPdfDownload(`${baseName}.pdf`, {
          title: 'Rekap Absensi Periode',
          subtitle: `Periode ${formatDateID(startDate)} – ${formatDateID(endDate)}`,
          companyLabel: `${activeCompany?.display_name ?? 'PeopleInsight'} (${activeCurrency})`,
          currency: activeCurrency,
          columns: SUMMARY_COLUMNS,
          rows,
        });
      }
      void logReportExport({
        reportType: 'attendance_summary',
        exportFormat: format,
        filters: { start_date: startDate, end_date: endDate, department_id: departmentId || null },
        rowCount: rows.length,
      }).catch(() => {});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor laporan.');
    } finally {
      setExporting(false);
    }
  };

  const kpis = analytics?.kpis;
  const empAna = analytics?.employee_analytics;
  const attAna = analytics?.attendance_analytics;
  const lvAna = analytics?.leave_analytics;
  const otAna = analytics?.overtime_analytics;
  const wfDist = analytics?.workforce_distribution;
  const payAna = analytics?.payroll_analytics;

  const statusChartData = (analytics?.status_distribution ?? []).map((item) => ({
    name: STATUS_META[item.status]?.label ?? item.status,
    value: item.total,
    color: STATUS_META[item.status]?.color ?? 'var(--muted-foreground)',
  }));
  const activeStatusSliceCount = statusChartData.filter((entry) => entry.value > 0).length;

  const weeklyChartData = (analytics?.weekly_trend ?? []).map((w) => ({
    minggu: formatDateID(w.minggu),
    hadirPct:
      w.expected_days > 0 ? Number(((w.present_days / w.expected_days) * 100).toFixed(1)) : 0,
  }));

  const weeklyAttendanceDelta = React.useMemo<{
    label?: string;
    tone: 'positive' | 'negative' | 'neutral';
  }>(() => {
    if (weeklyChartData.length < 2) {
      return { tone: 'neutral' };
    }
    const prev = weeklyChartData[weeklyChartData.length - 2].hadirPct;
    const latest = weeklyChartData[weeklyChartData.length - 1].hadirPct;
    const diff = Number((latest - prev).toFixed(1));
    if (diff === 0) {
      return { label: '0,0% vs minggu lalu', tone: 'neutral' };
    }
    const sign = diff > 0 ? '+' : '';
    return {
      label: `${sign}${diff.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}% vs minggu lalu`,
      tone: diff > 0 ? 'positive' : 'negative',
    };
  }, [weeklyChartData]);

  const highestLateDept = React.useMemo(() => {
    const candidates = (analytics?.late_by_department ?? []).filter((d) => d.hadir > 0);
    if (candidates.length === 0) return null;
    return candidates.reduce((best, cur) =>
      cur.telat / cur.hadir > best.telat / best.hadir ? cur : best,
    );
  }, [analytics?.late_by_department]);

  const turnoverDelta = React.useMemo(
    () => computeMonthlyTurnoverDelta(empAna?.monthly_growth),
    [empAna?.monthly_growth],
  );
  const overtimeCostDelta = React.useMemo(
    () => computeMonthlyOvertimeCostDelta(otAna?.monthly_trends),
    [otAna?.monthly_trends],
  );
  const grossPayrollDelta = React.useMemo(
    () => computeMonthlyGrossPayrollDelta(analytics?.monthly_payroll),
    [analytics?.monthly_payroll],
  );
  const earlyLeaveDelta = React.useMemo(
    () => computeCountDelta(attAna?.early_leave, null),
    [attAna?.early_leave],
  );

  const totalOvertimeCost = otAna?.approved_cost ?? 0;
  const totalGrossPayroll =
    payAna !== undefined && payAna !== null
      ? payAna.total_gross
      : (analytics?.monthly_payroll ?? []).reduce(
          (sum, item) => sum + (Number(item.gross) || 0),
          0,
        );
  const overtimePayrollRatio = React.useMemo(
    () => computeOvertimePayrollRatio(totalOvertimeCost, totalGrossPayroll),
    [totalOvertimeCost, totalGrossPayroll],
  );

  const handleToggleCrossFilterDept = React.useCallback((deptName: string) => {
    const normalized = deptName.trim();
    if (!normalized) return;
    setCrossFilterDept((prev) =>
      prev && prev.toLowerCase() === normalized.toLowerCase() ? null : normalized,
    );
  }, []);

  const periodPresets = React.useMemo(
    () =>
      (
        [
          { id: 'this_month', label: 'Bulan Ini' },
          { id: 'last_month', label: 'Bulan Lalu' },
          { id: 'last_90d', label: '90 Hari' },
        ] as const
      ).map((p) => {
        const range = computeAnalyticsPresetRange(p.id, todayLocal);
        return {
          ...p,
          ...range,
          active: startDate === range.start && endDate === range.end,
        };
      }),
    [endDate, startDate, todayLocal],
  );

  return (
    <AppShell role="admin" pageTitle="Analitik & Laporan">
      <div className="space-y-5">
        <PageHeader
          title="Analitik & Laporan"
          description={`KPI dan grafik diturunkan dari ringkasan data kehadiran, transaksi terverifikasi, dan snapshot payroll final (${activeCurrency}).`}
          action={
            canExportAttendanceSummary || canExportReports ? (
              <div className="flex flex-wrap items-center gap-2">
                {canExportAttendanceSummary ? (
                  <ExportDropdown
                    label="Ekspor Rekap Absensi"
                    disabled={exporting}
                    onExport={(format) => void handleExportSummary(format)}
                  />
                ) : null}
                {canExportReports ? (
                  <Link
                    to="/admin/data?tab=reports"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary/60"
                  >
                    <span>Semua Laporan</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            ) : undefined
          }
        />

        {/* Filter Bar — block labels + 1-click period presets */}
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <span className="block text-xs font-medium text-foreground">Preset periode</span>
            <div
              role="group"
              aria-label="Preset periode cepat"
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
            >
              {periodPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={preset.active}
                  onClick={() => {
                    setStartDate(preset.start);
                    setEndDate(preset.end);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    preset.active
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="ana-start" className="block text-xs font-medium text-foreground">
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
            <label htmlFor="ana-end" className="block text-xs font-medium text-foreground">
              Sampai tanggal
            </label>
            <Input
              id="ana-end"
              type="date"
              min={startDate}
              max={todayLocal}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="ana-dept" className="block text-xs font-medium text-foreground">
              Departemen
            </label>
            <select
              id="ana-dept"
              name="ana_dept"
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-sm text-foreground"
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
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {toastMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {toastMsg}
          </div>
        ) : null}

        {analytics ? (
          <FreshnessBanner
            rangeLabel={`${formatDateID(startDate)} – ${formatDateID(endDate)}`}
            timezone={activeTimezone}
            lastRefreshed={
              analytics.freshness.last_refreshed_at
                ? `${formatDateID(analytics.freshness.last_refreshed_at)}, ${formatTimeInTimezone(
                    analytics.freshness.last_refreshed_at,
                    activeTimezone,
                  )}`
                : 'Belum pernah dijalankan'
            }
            isStale={analytics.freshness.is_stale}
            onRefresh={canManageAttendance ? () => void handleRefreshEtl() : undefined}
            refreshDisabled={refreshing}
          />
        ) : null}

        {/* Domain Tabs (5 -> 4 consolidated domain tabs) */}
        <PageTabs<AnalyticsTab>
          value={tab}
          onChange={handleTabChange}
          ariaLabel="Tab domain analitik"
          items={[
            { id: 'overview', label: 'Ringkasan & Absensi' },
            { id: 'workforce_org', label: 'Tenaga Kerja & Organisasi' },
            { id: 'leave_overtime', label: 'Cuti & Lembur' },
            ...(payAna ? [{ id: 'payroll' as const, label: `Payroll Final (${activeCurrency})` }] : []),
          ]}
        />

        {tab === 'workforce_org' && workforceOrgSubTab === 'workforce' ? (
          <div className="space-y-4">
            <div
              role="group"
              aria-label="Sub-tampilan tenaga kerja dan organisasi"
              className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
            >
              <button
                type="button"
                aria-pressed={false}
                onClick={() => handleWorkforceOrgSubTabChange('organization')}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                Demografi &amp; Organisasi
              </button>
              <button
                type="button"
                aria-pressed={true}
                onClick={() => handleWorkforceOrgSubTabChange('workforce')}
                className="rounded-md bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors"
              >
                Analitik Tenaga Kerja
              </button>
            </div>
            <WorkforceAnalyticsContent
              embedded
              externalStartDate={startDate}
              externalEndDate={endDate}
              externalDepartmentId={departmentId}
            />
          </div>
        ) : loading || !kpis ? (
          <div
            className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground"
            aria-busy="true"
          >
            Memuat data analitik…
          </div>
        ) : tab === 'overview' ? (
          <>
            <KpiStrip columns={5} ariaLabel="Ringkasan KPI analitik">
              <MetricCard
                variant="strip"
                label="Karyawan Aktif"
                value={String(kpis.active_headcount)}
                helper={`Per ${formatDateID(endDate)} · Total ${empAna?.total_employees ?? kpis.active_headcount}`}
              />
              <MetricCard
                variant="strip"
                label="Tingkat Kehadiran"
                value={formatPercent(kpis.present_days, kpis.expected_workdays)}
                helper={`${kpis.present_days} / ${kpis.expected_workdays} hari kerja`}
                delta={weeklyAttendanceDelta.label}
                deltaTone={weeklyAttendanceDelta.tone}
                target="Target >= 95%"
                sparklineData={weeklyChartData.map((w) => w.hadirPct)}
              />
              <MetricCard
                variant="strip"
                label="Tingkat Keterlambatan"
                value={formatPercent(kpis.late_days, kpis.present_days)}
                helper={`${kpis.late_days} / ${kpis.present_days} hadir`}
                target="Target <= 5%"
              />
              <MetricCard
                variant="strip"
                label="Tingkat Alpa"
                value={formatPercent(kpis.absent_days, kpis.expected_workdays)}
                helper={`${kpis.absent_days} / ${kpis.expected_workdays} hari kerja`}
                target="Target <= 2%"
              />
              <MetricCard
                variant="strip"
                label="Hari Cuti"
                value={String(kpis.leave_days)}
                helper="Izin disetujui (hari kerja)"
              />
            </KpiStrip>

            {/* Executive Insight (SCR Flow: Editorial Left-Border Callout before detailed charts) */}
            <section
              aria-label="Ringkasan berbasis aturan"
              className="border-l-2 border-primary pl-3.5 py-0.5"
            >
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-primary">
                Ringkasan berbasis aturan
              </h2>
              {highestLateDept ? (
                <p className="mt-0.5 text-sm text-foreground">
                  Departemen <strong>{highestLateDept.departemen}</strong> memiliki tingkat
                  keterlambatan terbesar pada rentang ini ({highestLateDept.telat} terlambat dari{' '}
                  {highestLateDept.hadir} hari hadir ={' '}
                  {formatPercent(highestLateDept.telat, highestLateDept.hadir)}).
                </p>
              ) : (
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Tidak ada lonjakan keterlambatan signifikan per departemen pada rentang terpilih.
                  Lihat tab Cuti &amp; Lembur atau Analitik Tenaga Kerja untuk rincian operasional.
                </p>
              )}
            </section>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <ChartCard
                className="lg:col-span-7"
                title="Tren kehadiran mingguan"
                subtitle="Persentase hadir (%) terhadap target hari kerja"
                isEmpty={
                  weeklyChartData.length === 0 ||
                  weeklyChartData.every((r) => r.hadirPct === 0)
                }
                emptyMessage="Belum ada data kehadiran mingguan pada rentang ini."
                emptyDescription="Klik Segarkan data untuk menyinkronkan ringkasan kehadiran."
                tableView={
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="py-2 font-medium">Minggu</th>
                        <th className="py-2 text-right font-medium">Hadir</th>
                        <th className="py-2 text-right font-medium">Target</th>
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
                <div className="h-[260px] md:h-[300px] w-full min-w-0 overflow-hidden">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={weeklyChartData} margin={{ top: 8, right: 12, left: -4, bottom: 6 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="minggu" tickMargin={8} padding={{ left: 8, right: 8 }} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} axisLine={false} tickLine={false} unit="%" />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                      <ReferenceLine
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
                      <Line type="monotone" dataKey="hadirPct" name="Kehadiran (%)" stroke="var(--chart-1)" strokeWidth={2.5} dot={{ r: 4, fill: 'var(--chart-1)' }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard
                className="lg:col-span-5"
                title="Distribusi status hari kerja"
                subtitle="Kategori eksklusif (Hadir, Izin, Alpa, Belum selesai)"
                isEmpty={
                  statusChartData.length === 0 ||
                  statusChartData.every((entry) => entry.value === 0)
                }
                emptyMessage="Belum ada data distribusi status."
                tableView={
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="py-2 font-medium">Status</th>
                        <th className="py-2 text-right font-medium">Total Hari</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statusChartData.map((entry) => (
                        <tr key={entry.name} className="border-b border-border last:border-0">
                          <td className="py-2">{entry.name}</td>
                          <td className="py-2 text-right tabular-nums">{entry.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <div className="h-[260px] w-full min-w-0 overflow-hidden">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusChartData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={82}
                        paddingAngle={activeStatusSliceCount > 1 ? 2 : 0}
                      >
                        {statusChartData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard
                className="lg:col-span-4"
                title="Karyawan aktif per departemen"
                subtitle="Karyawan aktif pada tanggal acuan"
                isEmpty={
                  analytics.headcount_by_department.length === 0 ||
                  analytics.headcount_by_department.every((d) => d.aktif === 0)
                }
                emptyMessage="Belum ada data karyawan aktif per departemen."
                tableView={
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="py-2 font-medium">Departemen</th>
                        <th className="py-2 text-right font-medium">Karyawan Aktif</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.headcount_by_department.map((row) => (
                        <tr key={row.departemen} className="border-b border-border last:border-0">
                          <td className="py-2">{row.departemen}</td>
                          <td className="py-2 text-right tabular-nums">{row.aktif}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <div className="h-[240px] w-full min-w-0 overflow-hidden">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.headcount_by_department} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="departemen" tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                      <Bar dataKey="aktif" name="Karyawan aktif" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard
                className="lg:col-span-4"
                title="Keterlambatan per departemen"
                subtitle="Klik batang departemen untuk memfilter tabel rekap karyawan"
                isEmpty={
                  analytics.late_by_department.length === 0 ||
                  analytics.late_by_department.every((d) => d.telat === 0)
                }
                emptyMessage="Tidak ada keterlambatan tercatat pada periode ini."
                tableView={
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="py-2 font-medium">Departemen</th>
                        <th className="py-2 text-right font-medium">Terlambat</th>
                        <th className="py-2 text-right font-medium">Hadir</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.late_by_department.map((row) => (
                        <tr
                          key={row.departemen}
                          onClick={() => handleToggleCrossFilterDept(row.departemen)}
                          className="cursor-pointer border-b border-border last:border-0 hover:bg-secondary/40"
                        >
                          <td className="py-2 font-medium">{row.departemen}</td>
                          <td className="py-2 text-right tabular-nums">{row.telat}</td>
                          <td className="py-2 text-right tabular-nums">{row.hadir}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <div className="space-y-3">
                  <div className="h-[220px] w-full min-w-0 overflow-hidden">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.late_by_department} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="departemen" tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                        <Bar
                          dataKey="telat"
                          name="Terlambat"
                          fill="var(--chart-5)"
                          radius={[4, 4, 0, 0]}
                          cursor="pointer"
                          onClick={(barData: unknown) => {
                            const entry = barData as
                              | { departemen?: string; payload?: { departemen?: string } }
                              | undefined;
                            const dept = entry?.departemen ?? entry?.payload?.departemen;
                            if (dept) handleToggleCrossFilterDept(dept);
                          }}
                        >
                          {analytics.late_by_department.map((entry) => {
                            const isSelected =
                              crossFilterDept?.toLowerCase() === entry.departemen.toLowerCase();
                            return (
                              <Cell
                                key={entry.departemen}
                                fill={isSelected ? 'var(--primary)' : 'var(--chart-5)'}
                                fillOpacity={crossFilterDept && !isSelected ? 0.35 : 1}
                              />
                            );
                          })}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div
                    className="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Filter cepat keterlambatan departemen"
                  >
                    {analytics.late_by_department.map((entry) => {
                      const isSelected =
                        crossFilterDept?.toLowerCase() === entry.departemen.toLowerCase();
                      return (
                        <button
                          key={entry.departemen}
                          type="button"
                          aria-label={`Filter departemen ${entry.departemen}`}
                          aria-pressed={isSelected}
                          onClick={() => handleToggleCrossFilterDept(entry.departemen)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            isSelected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-secondary/40 text-foreground hover:border-primary/40 hover:bg-secondary'
                          }`}
                        >
                          <span>{entry.departemen}</span>
                          <span className="tabular-nums opacity-80">({entry.telat})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </ChartCard>

              <ChartCard
                className="lg:col-span-4"
                title="Total gaji kotor bulanan"
                subtitle={`Khusus periode final (${activeCurrency}) · Delta MoM: ${grossPayrollDelta.label}`}
                isEmpty={
                  analytics.monthly_payroll.length === 0 ||
                  analytics.monthly_payroll.every((m) => m.gross === 0)
                }
                emptyMessage="Belum ada periode payroll yang difinalisasi."
                tableView={
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="py-2 font-medium">Bulan</th>
                        <th className="py-2 text-right font-medium">Gaji Kotor ({activeCurrency})</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.monthly_payroll.map((row) => (
                        <tr key={row.bulan} className="border-b border-border last:border-0">
                          <td className="py-2">{row.bulan}</td>
                          <td className="py-2 text-right tabular-nums">
                            {formatCurrency(row.gross, activeCurrency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <div className="h-[240px] w-full min-w-0 overflow-hidden">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.monthly_payroll} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="bulan" tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                      <YAxis
                        tickFormatter={(val: number) => formatCurrencyCompact(val, activeCurrency)}
                        tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(val: number) => formatCurrency(val, activeCurrency)}
                        contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }}
                      />
                      <Bar dataKey="gross" name="Gaji kotor" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            </div>

            <AnalyticsRiskAndRecapSection
              recapRows={recapRows}
              recapLoading={recapLoading}
              crossFilterDept={crossFilterDept}
              onClearCrossFilter={() => setCrossFilterDept(null)}
              overtimeCost={totalOvertimeCost}
              grossPayroll={totalGrossPayroll}
              currency={activeCurrency}
              expiringContracts={expiringContracts}
            />
          </>
        ) : tab === 'workforce_org' && empAna && wfDist ? (
          <div className="space-y-5">
            <div
              role="group"
              aria-label="Sub-tampilan tenaga kerja dan organisasi"
              className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
            >
              <button
                type="button"
                aria-pressed={true}
                onClick={() => handleWorkforceOrgSubTabChange('organization')}
                className="rounded-md bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors"
              >
                Demografi &amp; Organisasi
              </button>
              <button
                type="button"
                aria-pressed={false}
                onClick={() => handleWorkforceOrgSubTabChange('workforce')}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                Analitik Tenaga Kerja
              </button>
            </div>
            <KpiStrip columns={5} ariaLabel="Ringkasan karyawan dan organisasi">
              <MetricCard variant="strip" label="Total karyawan" value={String(empAna.total_employees)} helper="Seluruh status" />
              <MetricCard variant="strip" label="Karyawan aktif" value={String(empAna.active_employees)} helper="Status active" />
              <MetricCard variant="strip" label="Nonaktif" value={String(empAna.inactive_employees)} helper="Status inactive" />
              <MetricCard variant="strip" label="Rekrutmen baru" value={String(empAna.new_hires)} helper="Masuk pada rentang ini" />
              <MetricCard
                variant="strip"
                label="Turnover"
                value={formatDecimalPercent(empAna.turnover_rate_pct, 1)}
                helper={`${empAna.turnover_count} keluar pada rentang ini`}
                delta={turnoverDelta.label}
                deltaTone={turnoverDelta.tone}
              />
            </KpiStrip>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <ChartCard
                title="Pertumbuhan karyawan (6 bulan)"
                subtitle="Jumlah karyawan aktif bulanan"
                isEmpty={
                  empAna.monthly_growth.length === 0 ||
                  empAna.monthly_growth.every((m) => m.headcount === 0)
                }
                emptyMessage="Belum ada data pertumbuhan karyawan."
                tableView={
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 font-medium">Bulan</th>
                        <th className="py-2 text-right font-medium">Karyawan Aktif</th>
                      </tr>
                    </thead>
                    <tbody>
                      {empAna.monthly_growth.map((m) => (
                        <tr key={m.month} className="border-b border-border last:border-0">
                          <td className="py-2 font-mono">{m.month}</td>
                          <td className="py-2 text-right tabular-nums">{m.headcount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <div className="h-[240px] w-full min-w-0 overflow-hidden">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={empAna.monthly_growth} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="month" tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
                      <YAxis
                        allowDecimals={false}
                        domain={[0, 'dataMax + 2']}
                        tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                      />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px', fontSize: '12px' }} />
                      <Line
                        type="monotone"
                        dataKey="headcount"
                        name="Karyawan Aktif"
                        stroke="var(--chart-2)"
                        strokeWidth={2.5}
                        isAnimationActive={false}
                        dot={{ r: 4, fill: 'var(--chart-2)', strokeWidth: 2 }}
                        activeDot={{ r: 6 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard
                title="Distribusi berdasarkan Cabang & Unit Bisnis"
                subtitle="Struktur organisasi aktif"
                isEmpty={wfDist.by_branch.length === 0 && wfDist.by_business_unit.length === 0}
                emptyMessage="Belum ada data distribusi cabang maupun unit bisnis."
                tableView={
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 font-medium">Kategori</th>
                        <th className="py-2 font-medium">Nama</th>
                        <th className="py-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wfDist.by_branch.map((b) => (
                        <tr key={`br-${b.branch}`} className="border-b border-border/60">
                          <td className="py-1.5 text-muted-foreground">Cabang</td>
                          <td className="py-1.5">{b.branch}</td>
                          <td className="py-1.5 text-right tabular-nums">{b.total}</td>
                        </tr>
                      ))}
                      {wfDist.by_business_unit.map((bu) => (
                        <tr key={`bu-${bu.business_unit}`} className="border-b border-border/60">
                          <td className="py-1.5 text-muted-foreground">Unit Bisnis</td>
                          <td className="py-1.5">{bu.business_unit}</td>
                          <td className="py-1.5 text-right tabular-nums">{bu.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                  <div>
                    <p className="font-semibold text-foreground mb-2">Per Cabang</p>
                    <ul className="space-y-1.5">
                      {wfDist.by_branch.map((b) => (
                        <li key={b.branch} className="flex justify-between border-b border-border/60 pb-1">
                          <span>{b.branch}</span>
                          <span className="font-medium tabular-nums">{b.total}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-foreground mb-2">Per Unit Bisnis</p>
                    <ul className="space-y-1.5">
                      {wfDist.by_business_unit.map((bu) => (
                        <li key={bu.business_unit} className="flex justify-between border-b border-border/60 pb-1">
                          <span>{bu.business_unit}</span>
                          <span className="font-medium tabular-nums">{bu.total}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </ChartCard>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              <div className="rounded-[10px] border border-border bg-card p-4 space-y-2 text-xs">
                <h3 className="text-sm font-semibold text-foreground">Distribusi Jabatan</h3>
                {wfDist.by_position.map((p) => (
                  <div key={p.position} className="flex justify-between border-b border-border/60 py-1">
                    <span>{p.position}</span>
                    <span className="font-medium tabular-nums">{p.total}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-[10px] border border-border bg-card p-4 space-y-2 text-xs">
                <h3 className="text-sm font-semibold text-foreground">Distribusi Job Grade</h3>
                {wfDist.by_job_grade.map((g) => (
                  <div key={g.job_grade} className="flex justify-between border-b border-border/60 py-1">
                    <span>{g.job_grade}</span>
                    <span className="font-medium tabular-nums">{g.total}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-[10px] border border-border bg-card p-4 space-y-2 text-xs">
                <h3 className="text-sm font-semibold text-foreground">Tipe Kontrak & Mutasi</h3>
                {empAna.by_employment_type.map((et) => (
                  <div key={et.employment_type} className="flex justify-between border-b border-border/60 py-1">
                    <span className="capitalize">{et.employment_type}</span>
                    <span className="font-medium tabular-nums">{et.total}</span>
                  </div>
                ))}
                {wfDist.workforce_movement.length > 0 ? (
                  <div className="pt-2">
                    <p className="font-semibold text-muted-foreground mb-1">Pergerakan Penugasan (Rentang Ini)</p>
                    {wfDist.workforce_movement.map((m) => (
                      <div key={m.assignment_type} className="flex justify-between py-0.5">
                        <span className="capitalize">{m.assignment_type}</span>
                        <span className="font-medium tabular-nums">{m.total}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-foreground">Indikator Kinerja per Departemen</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                      <th className="p-3">Departemen</th>
                      <th className="p-3 text-right">Headcount</th>
                      <th className="p-3 text-right">Hadir / Expected</th>
                      <th className="p-3 text-right">Presence (%)</th>
                      <th className="p-3 text-right">Telat</th>
                      <th className="p-3 text-right">Lembur (Jam)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {wfDist.department_indicators.map((di) => (
                      <tr key={di.department_id}>
                        <td className="p-3 font-medium text-foreground">{di.department_name}</td>
                        <td className="p-3 text-right tabular-nums">{di.headcount}</td>
                        <td className="p-3 text-right tabular-nums">
                          {di.present_days} / {di.expected_days}
                        </td>
                        <td className="p-3 text-right tabular-nums">{formatDecimalPercent(di.presence_rate_pct, 1)}</td>
                        <td className="p-3 text-right tabular-nums">{di.late_days}</td>
                        <td className="p-3 text-right tabular-nums">{di.overtime_hours}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : tab === 'leave_overtime' ? (
          <div className="space-y-5">
            <KpiStrip columns={4} ariaLabel="Metrik detail kehadiran, cuti, dan lembur">
              <MetricCard
                variant="strip"
                label="Pulang awal"
                value={String(attAna?.early_leave ?? 0)}
                helper="Check-out sebelum jam pulang"
                delta={earlyLeaveDelta.label}
                deltaTone={earlyLeaveDelta.tone}
              />
              <MetricCard
                variant="strip"
                label="Absensi Belum Lengkap"
                value={String(kpis.incomplete_days)}
                helper="Check-in tanpa pulang"
              />
              <MetricCard
                variant="strip"
                label="Jam lembur disetujui"
                value={`${(otAna?.approved_hours ?? 0).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`}
                helper={`${otAna?.approved ?? 0} pengajuan disetujui`}
              />
              {lvAna ? (
                <MetricCard
                  variant="strip"
                  label="Pengajuan cuti/izin"
                  value={String(lvAna.total_requests)}
                  helper={`Disetujui: ${lvAna.approved} · Pending: ${lvAna.pending} · Ditolak: ${lvAna.rejected}`}
                />
              ) : null}
            </KpiStrip>

            <KpiStrip columns={3} ariaLabel="Metrik biaya dan rasio lembur">
              {otAna ? (
                <MetricCard
                  variant="strip"
                  label="Pengajuan lembur"
                  value={String(otAna.total_requests)}
                  helper={`Disetujui: ${otAna.approved} · Pending: ${otAna.pending} · Ditolak: ${otAna.rejected}`}
                />
              ) : null}
              {otAna ? (
                <MetricCard
                  variant="strip"
                  label={`Biaya lembur (${activeCurrency})`}
                  value={formatCurrency(otAna.approved_cost, activeCurrency)}
                  helper="Terverifikasi pada rentang ini"
                  delta={overtimeCostDelta.label}
                  deltaTone={overtimeCostDelta.tone}
                />
              ) : null}
              <MetricCard
                variant="strip"
                label="Rasio Biaya Lembur / Payroll"
                value={overtimePayrollRatio.formatted}
                helper={
                  totalGrossPayroll > 0
                    ? `${formatCurrency(totalOvertimeCost, activeCurrency)} / ${formatCurrency(totalGrossPayroll, activeCurrency)}`
                    : 'Belum ada payroll kotor final pada periode ini'
                }
              />
            </KpiStrip>

            {lvAna ? (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-foreground">Distribusi Pengajuan Cuti/Izin</h3>
                  {lvAna.by_type.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Belum ada pengajuan cuti pada rentang ini.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="py-2">Jenis</th>
                          <th className="py-2 text-right">Total</th>
                          <th className="py-2 text-right">Disetujui</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lvAna.by_type.map((lt) => (
                          <tr key={lt.leave_type} className="border-b border-border/60">
                            <td className="py-2 font-medium">{lt.leave_type}</td>
                            <td className="py-2 text-right tabular-nums">{lt.total}</td>
                            <td className="py-2 text-right tabular-nums">{lt.approved}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-foreground">Ringkasan Saldo Cuti Aktif</h3>
                  {lvAna.balance_summary.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Belum ada saldo cuti aktif.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="py-2">Jenis Cuti</th>
                          <th className="py-2 text-right">Hak</th>
                          <th className="py-2 text-right">Terpakai</th>
                          <th className="py-2 text-right">Sisa</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lvAna.balance_summary.map((bs) => (
                          <tr key={bs.leave_type_code} className="border-b border-border/60">
                            <td className="py-2 font-medium">{bs.leave_type_name}</td>
                            <td className="py-2 text-right tabular-nums">{bs.total_granted}</td>
                            <td className="py-2 text-right tabular-nums">{bs.total_used}</td>
                            <td className="py-2 text-right font-semibold tabular-nums">{bs.total_remaining}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        ) : tab === 'payroll' && payAna ? (
          <div className="space-y-5">
            <KpiStrip columns={4} ariaLabel="Ringkasan payroll final">
              <MetricCard
                variant="strip"
                label={`Gross payroll final (${payAna.currency})`}
                value={formatCurrency(payAna.total_gross, payAna.currency)}
                helper={`${payAna.finalized_periods_count} periode final (draft tidak dihitung)`}
                delta={grossPayrollDelta.label}
                deltaTone={grossPayrollDelta.tone}
              />
              <MetricCard
                variant="strip"
                label={`Total tunjangan (${payAna.currency})`}
                value={formatCurrency(payAna.total_allowances, payAna.currency)}
                helper="Tetap, makan, lembur & bonus"
              />
              <MetricCard
                variant="strip"
                label={`Total potongan (${payAna.currency})`}
                value={formatCurrency(payAna.total_deductions, payAna.currency)}
                helper="Statutory, komponen kustom & manual"
              />
              <MetricCard
                variant="strip"
                label={`Net payroll final (${payAna.currency})`}
                value={formatCurrency(payAna.total_net, payAna.currency)}
                helper={
                  payAna.latest_vs_previous.latest_month
                    ? `Terbaru ${payAna.latest_vs_previous.latest_month}: ${formatCurrency(
                        payAna.latest_vs_previous.latest_net,
                        payAna.currency,
                      )}`
                    : 'Belum ada periode final'
                }
              />
            </KpiStrip>

            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-foreground">
                  Payroll Final per Departemen ({payAna.currency})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                      <th className="p-3">Departemen</th>
                      <th className="p-3 text-right">Karyawan</th>
                      <th className="p-3 text-right">Tunjangan</th>
                      <th className="p-3 text-right">Potongan</th>
                      <th className="p-3 text-right">Gross</th>
                      <th className="p-3 text-right">Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {payAna.by_department.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-muted-foreground">
                          Belum ada data payroll final pada perusahaan ini.
                        </td>
                      </tr>
                    ) : (
                      payAna.by_department.map((d) => (
                        <tr key={d.department_name}>
                          <td className="p-3 font-medium text-foreground">{d.department_name}</td>
                          <td className="p-3 text-right tabular-nums">{d.employees}</td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(d.allowances, payAna.currency)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(d.deductions, payAna.currency)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {formatCurrency(d.gross, payAna.currency)}
                          </td>
                          <td className="p-3 text-right font-semibold tabular-nums">
                            {formatCurrency(d.net, payAna.currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-[10px] border border-border bg-card p-6 text-center text-sm text-muted-foreground">
            Data analitik pada tab ini tidak tersedia atau memerlukan izin tambahan.
          </div>
        )}
      </div>
    </AppShell>
  );
}
