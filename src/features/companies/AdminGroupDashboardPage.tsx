import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, ChevronDown, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { ChartCard } from '@/components/common/ChartCard';
import { ExportDropdown } from '@/components/common/ExportDropdown';
import { KpiStrip, MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { logReportExport } from '@/features/analytics/analyticsService';
import { useAuth } from '@/features/auth/useAuth';
import { GroupAttendanceComparisonChart } from '@/features/companies/components/GroupAttendanceComparisonChart';
import { GroupContractRadarStrip } from '@/features/companies/components/GroupContractRadarStrip';
import * as companyService from '@/features/companies/companyService';
import type { GroupExpiringContractRadarItem } from '@/features/companies/companyService';
import { usePermission } from '@/features/rbac/usePermission';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import { formatCurrency, formatDateID, formatDecimalPercent, formatPercent } from '@/lib/format';
import { getTodayWitaISO } from '@/lib/geo';
import { triggerReportPdfDownload } from '@/lib/reportPdf';
import { buildSafeXlsxBytes, triggerXlsxDownload } from '@/lib/xlsx';
import type { CompanyGroup, CompanySummary, GroupDashboardResponse } from '@/types/domain';

const GROUP_EXPORT_COLUMNS = [
  { key: 'company_code', label: 'Kode' },
  { key: 'display_name', label: 'Perusahaan' },
  { key: 'currency', label: 'Mata Uang' },
  { key: 'active_employees', label: 'Karyawan Aktif', align: 'right' as const },
  { key: 'present_days_30d', label: 'Hadir', align: 'right' as const },
  { key: 'late_days_30d', label: 'Telat', align: 'right' as const },
  { key: 'approved_leave_days_30d', label: 'Cuti (Hari Kerja)', align: 'right' as const },
  { key: 'approved_overtime_hours_30d', label: 'Lembur (Jam)', align: 'right' as const },
  { key: 'pending_approvals', label: 'Pending Approval', align: 'right' as const },
  { key: 'finalized_payroll_net', label: 'Payroll Final', isCurrency: true, align: 'right' as const },
];

function countWorkdaysInclusive(startIso?: string, endIso?: string): number {
  if (!startIso || !endIso) return 22;
  const start = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 22;
  let count = 0;
  const cursor = new Date(start.getTime());
  while (cursor <= end) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) count += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return Math.max(1, count);
}

export function AdminGroupDashboardPage() {
  const { switchCompany } = useAuth();
  const navigate = useNavigate();
  const canExport = usePermission('reports.export', 'any').allowed;
  const todayWita = getTodayWitaISO();
  const currentYear = new Date().getFullYear();
  const dynamicYearOptions = React.useMemo(
    () => [currentYear, currentYear - 1, currentYear - 2].map(String),
    [currentYear],
  );

  const [loading, setLoading] = React.useState(true);
  const [switchingCompanyId, setSwitchingCompanyId] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [groups, setGroups] = React.useState<CompanyGroup[]>([]);
  const [companies, setCompanies] = React.useState<CompanySummary[]>([]);

  // Filters (Scope C: Group, Company, Department, Branch, Business Unit, Date Range, Month/Year preset)
  const [groupFilter, setGroupFilter] = React.useState('');
  const [companyFilter, setCompanyFilter] = React.useState('');
  const [departmentFilter, setDepartmentFilter] = React.useState('');
  const [branchFilter, setBranchFilter] = React.useState('');
  const [buFilter, setBuFilter] = React.useState('');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');
  const [monthPreset, setMonthPreset] = React.useState('');
  const [yearPreset, setYearPreset] = React.useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = React.useState(false);
  const [hideEmptyEntities, setHideEmptyEntities] = React.useState(true);

  const [dashboard, setDashboard] = React.useState<GroupDashboardResponse | null>(null);
  const [contractRadarItems, setContractRadarItems] = React.useState<
    GroupExpiringContractRadarItem[]
  >([]);
  const [radarLoading, setRadarLoading] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setRadarLoading(true);
    setErrorMsg(null);
    const loadRadarSafe = async (): Promise<GroupExpiringContractRadarItem[]> => {
      try {
        return await companyService.getGroupExpiringContractsRadar({
          groupId: groupFilter || null,
          companyId: companyFilter || null,
          maxDays: 60,
        });
      } catch {
        return [];
      }
    };
    try {
      const [dash, coRes, grpRes, radarRes] = await Promise.all([
        companyService.getGroupDashboard({
          groupId: groupFilter || null,
          companyId: companyFilter || null,
          startDate: startDate || null,
          endDate: endDate || null,
          departmentId: departmentFilter || null,
          branchId: branchFilter || null,
          businessUnitId: buFilter || null,
        }),
        companyService
          .getMyCompanies()
          .catch(() => ({ active_company_id: null, companies: [] as CompanySummary[] })),
        companyService.listCompanyGroups().catch(() => [] as CompanyGroup[]),
        loadRadarSafe(),
      ]);
      setDashboard(dash);
      setCompanies(coRes.companies);
      setGroups(grpRes);
      setContractRadarItems(radarRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat dashboard konsolidasi grup.');
    } finally {
      setLoading(false);
      setRadarLoading(false);
    }
  }, [groupFilter, companyFilter, startDate, endDate, departmentFilter, branchFilter, buFilter]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleMonthPreset = (val: string) => {
    setMonthPreset(val);
    setYearPreset('');
    if (!val) {
      setStartDate('');
      setEndDate('');
      return;
    }
    const [yStr, mStr] = val.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    setStartDate(`${val}-01`);
    setEndDate(`${val}-${String(lastDay).padStart(2, '0')}`);
  };

  const handleYearPreset = (val: string) => {
    setYearPreset(val);
    setMonthPreset('');
    if (!val) {
      setStartDate('');
      setEndDate('');
      return;
    }
    setStartDate(`${val}-01-01`);
    setEndDate(`${val}-12-31`);
  };

  const handleResetFilters = () => {
    setGroupFilter('');
    setCompanyFilter('');
    setDepartmentFilter('');
    setBranchFilter('');
    setBuFilter('');
    setStartDate('');
    setEndDate('');
    setMonthPreset('');
    setYearPreset('');
  };

  const buildContextualDrillDownPath = React.useCallback(
    (destination: 'dashboard' | 'analytics' | 'payroll' | 'employees'): string => {
      if (destination === 'employees') return '/admin/employees';
      if (destination === 'dashboard') return '/admin/dashboard';

      const effStart = startDate || dashboard?.date_range?.start_date || '';
      const effEnd = endDate || dashboard?.date_range?.end_date || '';

      if (destination === 'analytics') {
        const params = new URLSearchParams();
        if (effStart) params.set('start', effStart);
        if (effEnd) params.set('end', effEnd);
        const qs = params.toString();
        return qs ? `/admin/analytics?${qs}` : '/admin/analytics';
      }

      const effPeriod =
        monthPreset ||
        (startDate
          ? startDate.slice(0, 7)
          : endDate
            ? endDate.slice(0, 7)
            : effEnd
              ? effEnd.slice(0, 7)
              : '');
      if (effPeriod && /^\d{4}-\d{2}$/.test(effPeriod)) {
        return `/admin/payroll?period=${encodeURIComponent(effPeriod)}`;
      }
      return '/admin/payroll';
    },
    [dashboard?.date_range?.end_date, dashboard?.date_range?.start_date, endDate, monthPreset, startDate],
  );

  const handleDrillDownCompany = async (
    companyId: string,
    destination: 'dashboard' | 'analytics' | 'payroll' | 'employees' = 'dashboard',
  ) => {
    if (switchingCompanyId || !switchCompany) return;
    setSwitchingCompanyId(companyId);
    setErrorMsg(null);
    try {
      const res = await switchCompany(companyId);
      if (res && res.ok === false) {
        setErrorMsg(res.error ?? 'Gagal berpindah ke perusahaan tujuan.');
        return;
      }
      navigate(buildContextualDrillDownPath(destination));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal berpindah ke perusahaan tujuan.');
    } finally {
      setSwitchingCompanyId(null);
    }
  };

  const handleOpenCompany = async (companyId: string) => {
    await handleDrillDownCompany(companyId, 'dashboard');
  };

  const visibleCompanies = React.useMemo(() => {
    const all = dashboard?.companies ?? [];
    if (!hideEmptyEntities) return all;
    return all.filter((c) => c.active_employees > 0);
  }, [dashboard?.companies, hideEmptyEntities]);

  const hiddenEmptyCount = React.useMemo(() => {
    const all = dashboard?.companies ?? [];
    return all.filter((c) => c.active_employees <= 0).length;
  }, [dashboard?.companies]);

  const visibleContractRadarItems = React.useMemo(() => {
    if (!hideEmptyEntities) return contractRadarItems;
    const emptyCompanyIds = new Set(
      (dashboard?.companies ?? [])
        .filter((c) => c.active_employees <= 0)
        .map((c) => c.company_id),
    );
    return contractRadarItems.filter((item) => !emptyCompanyIds.has(item.company_id));
  }, [contractRadarItems, dashboard?.companies, hideEmptyEntities]);

  const handleExport = (format: 'csv' | 'xlsx' | 'pdf') => {
    if (!dashboard || visibleCompanies.length === 0) return;
    const rows: Record<string, unknown>[] = visibleCompanies.map((c) => ({
      company_code: c.company_code,
      display_name: c.display_name,
      currency: c.currency,
      active_employees: c.active_employees,
      present_days_30d: c.present_days_30d,
      late_days_30d: c.late_days_30d,
      approved_leave_days_30d: c.approved_leave_days_30d,
      approved_overtime_hours_30d: c.approved_overtime_hours_30d,
      pending_approvals: c.pending_approvals,
      finalized_payroll_net: c.finalized_payroll_net,
    }));
    const rangeTxt = dashboard.date_range
      ? `${dashboard.date_range.start_date}_sd_${dashboard.date_range.end_date}`
      : todayWita;
    const baseName = `group-performance-${rangeTxt}`;
    if (format === 'csv') {
      const csv = buildSafeCsv(
        GROUP_EXPORT_COLUMNS.map((c) => c.key),
        rows,
      );
      triggerCsvDownload(`${baseName}.csv`, csv);
    } else if (format === 'xlsx') {
      const bytes = buildSafeXlsxBytes(
        'Group Performance',
        GROUP_EXPORT_COLUMNS.map((c) => ({ key: c.key, label: c.label })),
        rows,
        [
          'PeopleInsight — Laporan Konsolidasi Grup Perusahaan',
          `Rentang: ${dashboard.date_range?.start_date ?? '30 hari terakhir'} s.d. ${dashboard.date_range?.end_date ?? todayWita} · Mata uang dipisahkan per ISO`,
        ],
      );
      triggerXlsxDownload(`${baseName}.xlsx`, bytes);
    } else {
      triggerReportPdfDownload(`${baseName}.pdf`, {
        title: 'Group Performance Report',
        subtitle: `Rentang ${dashboard.date_range?.start_date ?? '30 hari terakhir'} s.d. ${dashboard.date_range?.end_date ?? todayWita} · IDR & SGD dipisahkan`,
        companyLabel: `Total ${dashboard.total_companies} perusahaan terotorisasi`,
        currency: 'IDR',
        columns: GROUP_EXPORT_COLUMNS,
        rows,
      });
    }
    void logReportExport({
      reportType: 'group_performance',
      exportFormat: format,
      filters: {
        group_id: groupFilter || null,
        company_id: companyFilter || null,
        department_id: departmentFilter || null,
        branch_id: branchFilter || null,
        business_unit_id: buFilter || null,
        start_date: startDate || null,
        end_date: endDate || null,
      },
      rowCount: rows.length,
    }).catch(() => {});
  };

  const deptOptions = (dashboard?.filter_options?.departments ?? []).filter(
    (d) => !companyFilter || d.company_id === companyFilter,
  );
  const branchOptions = (dashboard?.filter_options?.branches ?? []).filter(
    (b) => !companyFilter || b.company_id === companyFilter,
  );
  const buOptions = (dashboard?.filter_options?.business_units ?? []).filter(
    (u) => !companyFilter || u.company_id === companyFilter,
  );

  const hasCustomDateRange = Boolean(startDate || endDate || monthPreset);

  const activePeriodLabel = React.useMemo(() => {
    const drStart = dashboard?.date_range?.start_date ?? startDate;
    const drEnd = dashboard?.date_range?.end_date ?? endDate;
    if (yearPreset) {
      return drStart && drEnd
        ? `Tahun ${yearPreset} (${formatDateID(drStart)} – ${formatDateID(drEnd)})`
        : `Tahun ${yearPreset}`;
    }
    if (monthPreset) {
      return drStart && drEnd
        ? `Bulan ${monthPreset} (${formatDateID(drStart)} – ${formatDateID(drEnd)})`
        : `Bulan ${monthPreset}`;
    }
    if (startDate || endDate) {
      return `${startDate ? formatDateID(startDate) : 'Awal'} – ${endDate ? formatDateID(endDate) : 'Sekarang'}`;
    }
    if (drStart && drEnd) {
      return `30 hari terakhir (${formatDateID(drStart)} – ${formatDateID(drEnd)})`;
    }
    return '30 hari terakhir';
  }, [dashboard?.date_range, startDate, endDate, monthPreset, yearPreset]);

  const avgExpectedPerEmployee = React.useMemo(() => {
    const exp = dashboard?.attendance_summary?.expected_days ?? 0;
    const active = dashboard?.total_active_employees ?? 0;
    if (exp > 0 && active > 0) {
      return exp / active;
    }
    return countWorkdaysInclusive(
      dashboard?.date_range?.start_date ?? startDate,
      dashboard?.date_range?.end_date ?? endDate,
    );
  }, [
    dashboard?.attendance_summary?.expected_days,
    dashboard?.total_active_employees,
    dashboard?.date_range?.start_date,
    dashboard?.date_range?.end_date,
    startDate,
    endDate,
  ]);

  const groupOvertimeRatio = React.useMemo(() => {
    if (!dashboard || dashboard.total_active_employees <= 0) return '—';
    const totalHours = dashboard.companies.reduce(
      (sum, c) => sum + (Number(c.approved_overtime_hours_30d) || 0),
      0,
    );
    const ratio = totalHours / dashboard.total_active_employees;
    return `${ratio.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} jam/org`;
  }, [dashboard]);

  const groupTurnoverMetric = React.useMemo(() => {
    if (
      !dashboard ||
      dashboard.total_employees === undefined ||
      dashboard.total_employees <= 0
    ) {
      return { value: '—', helper: 'Data nonaktif belum tersedia' };
    }
    const inactive = Math.max(0, dashboard.total_employees - dashboard.total_active_employees);
    return {
      value: formatPercent(inactive, dashboard.total_employees, 1),
      helper: `${inactive} nonaktif dari ${dashboard.total_employees} total`,
    };
  }, [dashboard]);

  const monthlyTrendChartData = React.useMemo(
    () =>
      (dashboard?.monthly_trends ?? []).map((m) => {
        const denom = m.present_days + m.absent_days;
        return {
          ...m,
          presencePct: denom > 0 ? Number(((m.present_days / denom) * 100).toFixed(1)) : 0,
        };
      }),
    [dashboard?.monthly_trends],
  );
  const groupAttendanceSparkline = React.useMemo(
    () => monthlyTrendChartData.map((m) => m.presencePct),
    [monthlyTrendChartData],
  );

  return (
    <AppShell role="admin" pageTitle="Dashboard Grup">
      <div className="space-y-6">
        <PageHeader
          title="Dashboard Grup"
          description="Pelaporan konsolidasi lintas perusahaan terotorisasi (tanpa PII sensitif dan tanpa menggabungkan mata uang berbeda)."
          action={
            <div className="flex flex-wrap gap-2">
              {canExport && dashboard && dashboard.companies.length > 0 ? (
                <ExportDropdown onExport={(format) => handleExport(format)} />
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAll()}
                disabled={loading}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Muat ulang
              </Button>
            </div>
          }
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {/* Compact 1-Row Primary Filter Bar + Progressive Advanced Filters */}
        <div className="rounded-[10px] border border-border bg-card p-3.5 space-y-3">
          {(() => {
            const hasCustomOnlyDate = Boolean((startDate || endDate) && !monthPreset && !yearPreset);
            const advancedCount =
              (groupFilter ? 1 : 0) +
              (departmentFilter ? 1 : 0) +
              (branchFilter ? 1 : 0) +
              (buFilter ? 1 : 0) +
              (hasCustomOnlyDate ? 1 : 0);
            const hasAnyFilter = Boolean(
              companyFilter || monthPreset || yearPreset || advancedCount > 0,
            );
            return (
              <>
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="space-y-1">
                    <label
                      htmlFor="grp-company-filter"
                      className="block text-[11px] font-medium text-muted-foreground"
                    >
                      Perusahaan
                    </label>
                    <select
                      id="grp-company-filter"
                      name="company_filter"
                      aria-label="Filter perusahaan"
                      value={companyFilter}
                      onChange={(e) => {
                        setCompanyFilter(e.target.value);
                        setDepartmentFilter('');
                        setBranchFilter('');
                        setBuFilter('');
                      }}
                      className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-xs text-foreground"
                    >
                      <option value="">Semua perusahaan terotorisasi</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.display_name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="grp-month"
                      className="block text-[11px] font-medium text-muted-foreground"
                    >
                      Preset bulan
                    </label>
                    <Input
                      id="grp-month"
                      type="month"
                      value={monthPreset}
                      onChange={(e) => handleMonthPreset(e.target.value)}
                      className="h-9 w-40 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="grp-year"
                      className="block text-[11px] font-medium text-muted-foreground"
                    >
                      Preset tahun
                    </label>
                    <select
                      id="grp-year"
                      name="group_year_preset"
                      value={yearPreset}
                      onChange={(e) => handleYearPreset(e.target.value)}
                      className="h-9 rounded-lg border border-input bg-card pl-2.5 pr-8 text-xs text-foreground"
                    >
                      <option value="">
                        {hasCustomDateRange ? 'Rentang kustom' : '30 hari terakhir'}
                      </option>
                      {dynamicYearOptions.map((year) => (
                        <option key={year} value={year}>
                          Tahun {year}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-expanded={showAdvancedFilters}
                    onClick={() => setShowAdvancedFilters((prev) => !prev)}
                    className="h-9 gap-1.5 text-xs"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Filter Lanjutan</span>
                    {advancedCount > 0 ? (
                      <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">
                        {advancedCount}
                      </span>
                    ) : null}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-150 ${
                        showAdvancedFilters ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </Button>

                  {hasAnyFilter ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleResetFilters}
                      className="h-9 text-xs"
                    >
                      Reset filter
                    </Button>
                  ) : null}

                  <label className="ml-auto inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-lg border border-border bg-secondary/35 px-3 py-1.5 text-xs text-foreground select-none">
                    <input
                      type="checkbox"
                      checked={hideEmptyEntities}
                      onChange={(e) => setHideEmptyEntities(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-input accent-[var(--primary)]"
                    />
                    <span>Sembunyikan entitas tanpa karyawan aktif</span>
                    {hiddenEmptyCount > 0 ? (
                      <span className="rounded bg-card px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                        {hiddenEmptyCount}
                      </span>
                    ) : null}
                  </label>
                </div>

                {showAdvancedFilters ? (
                  <div className="flex flex-wrap items-end gap-2.5 border-t border-border/60 pt-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="grp-group-filter"
                        className="block text-[11px] font-medium text-muted-foreground"
                      >
                        Grup perusahaan
                      </label>
                      <select
                        id="grp-group-filter"
                        name="group_filter"
                        aria-label="Filter grup perusahaan"
                        value={groupFilter}
                        onChange={(e) => {
                          setGroupFilter(e.target.value);
                          setCompanyFilter('');
                          setDepartmentFilter('');
                          setBranchFilter('');
                          setBuFilter('');
                        }}
                        className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-xs text-foreground"
                      >
                        <option value="">Semua grup terotorisasi</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {deptOptions.length > 0 ? (
                      <div className="space-y-1">
                        <label
                          htmlFor="grp-department-filter"
                          className="block text-[11px] font-medium text-muted-foreground"
                        >
                          Departemen
                        </label>
                        <select
                          id="grp-department-filter"
                          name="department_filter"
                          aria-label="Filter departemen grup"
                          value={departmentFilter}
                          onChange={(e) => setDepartmentFilter(e.target.value)}
                          className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-xs text-foreground"
                        >
                          <option value="">Semua departemen</option>
                          {deptOptions.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.company_code} · {d.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    {branchOptions.length > 0 ? (
                      <div className="space-y-1">
                        <label
                          htmlFor="grp-branch-filter"
                          className="block text-[11px] font-medium text-muted-foreground"
                        >
                          Cabang
                        </label>
                        <select
                          id="grp-branch-filter"
                          name="branch_filter"
                          aria-label="Filter cabang grup"
                          value={branchFilter}
                          onChange={(e) => setBranchFilter(e.target.value)}
                          className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-xs text-foreground"
                        >
                          <option value="">Semua cabang</option>
                          {branchOptions.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.company_code} · {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    {buOptions.length > 0 ? (
                      <div className="space-y-1">
                        <label
                          htmlFor="grp-bu-filter"
                          className="block text-[11px] font-medium text-muted-foreground"
                        >
                          Unit bisnis
                        </label>
                        <select
                          id="grp-bu-filter"
                          name="business_unit_filter"
                          aria-label="Filter unit bisnis grup"
                          value={buFilter}
                          onChange={(e) => setBuFilter(e.target.value)}
                          className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-xs text-foreground"
                        >
                          <option value="">Semua unit bisnis</option>
                          {buOptions.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.company_code} · {u.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    <div className="space-y-1">
                      <label
                        htmlFor="grp-start"
                        className="block text-[11px] font-medium text-muted-foreground"
                      >
                        Dari tanggal
                      </label>
                      <Input
                        id="grp-start"
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          setMonthPreset('');
                          setYearPreset('');
                        }}
                        className="h-9 w-36 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="grp-end"
                        className="block text-[11px] font-medium text-muted-foreground"
                      >
                        Sampai tanggal
                      </label>
                      <Input
                        id="grp-end"
                        type="date"
                        value={endDate}
                        onChange={(e) => {
                          setEndDate(e.target.value);
                          setMonthPreset('');
                          setYearPreset('');
                        }}
                        className="h-9 w-36 text-xs"
                      />
                    </div>
                  </div>
                ) : null}
              </>
            );
          })()}
        </div>

        <KpiStrip columns={4} ariaLabel="Indikator utama grup">
          <MetricCard
            variant="strip"
            label="Total Perusahaan"
            value={String(dashboard?.total_companies ?? 0)}
            helper="Entitas aktif terotorisasi"
            loading={loading}
          />
          <MetricCard
            variant="strip"
            label="Total Karyawan Aktif"
            value={String(dashboard?.total_active_employees ?? 0)}
            helper={
              dashboard?.total_employees !== undefined
                ? `Dari ${dashboard.total_employees} total karyawan`
                : 'Distribusi gabungan lintas entitas'
            }
            loading={loading}
          />
          <MetricCard
            variant="strip"
            label="Kehadiran Grup"
            value={formatDecimalPercent(dashboard?.attendance_summary?.presence_rate_pct ?? 0, 1)}
            helper={`${dashboard?.attendance_summary?.present_days ?? 0} hadir / ${
              dashboard?.attendance_summary?.expected_days ?? 0
            } hari kerja`}
            target="Target >= 95%"
            sparklineData={groupAttendanceSparkline}
            loading={loading}
          />
          <MetricCard
            variant="strip"
            label="Persetujuan Menunggu"
            value={String(dashboard?.pending_approvals ?? 0)}
            helper="Antrean Enterprise Approval"
            loading={loading}
          />
        </KpiStrip>

        {/* ELEV-07: Executive Insight Callout + Compact Secondary Group Metrics */}
        {dashboard ? (
          <section
            aria-label="Sorotan eksekutif grup"
            className="border-l-2 border-primary pl-3.5 py-0.5 space-y-2"
          >
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-primary">
              Sorotan Eksekutif Grup
            </h2>
            <p className="text-sm text-foreground">
              Konsolidasi{' '}
              <strong className="tabular-nums">{dashboard.total_companies}</strong> entitas aktif
              mencatat kehadiran{' '}
              <strong className="tabular-nums">
                {formatDecimalPercent(dashboard.attendance_summary?.presence_rate_pct ?? 0, 1)}
              </strong>{' '}
              (target SLA 95%) dengan{' '}
              <strong className="tabular-nums">{dashboard.pending_approvals}</strong> antrean
              persetujuan menunggu tindak lanjut.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1">
                <span>Cuti Disetujui:</span>
                <strong className="text-foreground">
                  {dashboard.leave_summary?.approved_working_days ?? 0} hr
                </strong>
                <span>({dashboard.leave_summary?.approved_requests ?? 0} pengajuan)</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1">
                <span>Rasio Lembur Grup:</span>
                <strong className="text-foreground">{groupOvertimeRatio}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1">
                <span>Tingkat Turnover Grup:</span>
                <strong className="text-foreground">{groupTurnoverMetric.value}</strong>
              </span>
            </div>
          </section>
        ) : null}

        {/* Currency-Segregated Payroll Totals */}
        {dashboard && dashboard.payroll_by_currency.length > 0 ? (
          <section className="rounded-[10px] border border-border bg-card p-5 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Total Biaya Payroll Final per Mata Uang
              </h2>
              <p className="text-xs text-muted-foreground">
                Dipisahkan per mata uang ISO tanpa konversi otomatis untuk mencegah distorsi laporan lintas negara.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {dashboard.payroll_by_currency.map((item) => (
                <div
                  key={item.currency}
                  className="rounded-lg border border-border bg-secondary/40 p-3.5"
                >
                  <p className="text-xs font-medium text-muted-foreground">
                    Mata Uang {item.currency} ({item.company_count} perusahaan)
                  </p>
                  <p className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                    {formatCurrency(item.total_finalized_net, item.currency)}
                  </p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Consolidated Group Expiring Contracts & Probation Radar (<= 60 Days) */}
        <GroupContractRadarStrip
          items={visibleContractRadarItems}
          loading={radarLoading}
          switchingCompanyId={switchingCompanyId}
          onSelectCompany={(companyId) => void handleDrillDownCompany(companyId, 'employees')}
        />

        {/* Horizontal Bar Chart: Company Attendance Rate Comparison */}
        {dashboard ? (
          <GroupAttendanceComparisonChart
            companies={visibleCompanies}
            avgExpectedPerEmployee={avgExpectedPerEmployee}
            activePeriodLabel={activePeriodLabel}
            onSelectCompany={(companyId) => void handleOpenCompany(companyId)}
          />
        ) : null}

        {/* Company Performance Comparison Table */}
        <div className="rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Perbandingan Kinerja Perusahaan</h2>
              <p className="text-xs text-muted-foreground">
                Pilih tautan kontekstual Ringkasan, Analitik, atau Payroll untuk beralih perusahaan dengan menjaga konteks periode.
              </p>
            </div>
            <span className="inline-flex items-center rounded-md border border-[var(--info-border)] bg-[var(--info-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--info-text)] tabular-nums">
              Periode: {activePeriodLabel}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                  <th className="h-11 px-4">Perusahaan</th>
                  <th className="h-11 px-4 text-right">Karyawan Aktif</th>
                  <th className="h-11 px-4 text-right">Kehadiran (%)</th>
                  <th className="h-11 px-4 text-right">Keterlambatan (%)</th>
                  <th className="h-11 px-4 text-right">Cuti (Hari Kerja)</th>
                  <th className="h-11 px-4 text-right">Lembur (Jam)</th>
                  <th className="h-11 px-4 text-right">Pending Approval</th>
                  <th className="h-11 px-4 text-right">Payroll Final</th>
                  <th className="h-11 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-8 text-center text-sm text-muted-foreground"
                      aria-busy="true"
                    >
                      Memuat konsolidasi perusahaan…
                    </td>
                  </tr>
                ) : !dashboard || visibleCompanies.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      {dashboard && dashboard.companies.length > 0 && hideEmptyEntities
                        ? 'Tidak ada entitas dengan karyawan aktif pada filter ini. Nonaktifkan "Sembunyikan entitas tanpa karyawan aktif" untuk menampilkan entitas kosong.'
                        : 'Tidak ada data perusahaan terotorisasi.'}
                    </td>
                  </tr>
                ) : (
                  visibleCompanies.map((row) => {
                    const trackedDenom =
                      typeof row.absent_days_30d === 'number' &&
                      row.present_days_30d + row.absent_days_30d > 0
                        ? row.present_days_30d + row.absent_days_30d
                        : Math.max(
                            row.present_days_30d,
                            Math.round(row.active_employees * avgExpectedPerEmployee),
                          );
                    const presencePct =
                      trackedDenom > 0
                        ? formatPercent(row.present_days_30d, trackedDenom, 1)
                        : '—';
                    const latePct =
                      row.present_days_30d > 0
                        ? formatPercent(row.late_days_30d, row.present_days_30d, 1)
                        : '0,0%';

                    return (
                      <tr
                        key={row.company_id}
                        onClick={() => void handleOpenCompany(row.company_id)}
                        className="cursor-pointer transition-colors hover:bg-secondary/40"
                      >
                        <td className="px-4 py-3">
                          <p className="font-medium text-foreground">{row.display_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {row.company_code} · {row.timezone} · {row.currency}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{row.active_employees}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <p className="font-semibold text-foreground">{presencePct}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {row.present_days_30d} hr hadir
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <p className="font-medium text-foreground">{latePct}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {row.late_days_30d} hr telat
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{row.approved_leave_days_30d}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{row.approved_overtime_hours_30d}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{row.pending_approvals}</td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums">
                          {row.finalized_payroll_net === null ? (
                            <span className="text-xs text-muted-foreground">Terkunci</span>
                          ) : (
                            formatCurrency(row.finalized_payroll_net, row.currency)
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={switchingCompanyId === row.company_id}
                              aria-label={`Ringkasan — Buka perusahaan ${row.display_name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDrillDownCompany(row.company_id, 'dashboard');
                              }}
                            >
                              {switchingCompanyId === row.company_id ? 'Membuka…' : 'Ringkasan'}
                              <ArrowUpRight className="ml-0.5 h-3 w-3" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={switchingCompanyId === row.company_id}
                              aria-label={`Analitik ${row.display_name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDrillDownCompany(row.company_id, 'analytics');
                              }}
                              className="px-2 text-xs text-primary hover:text-primary"
                            >
                              Analitik
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={switchingCompanyId === row.company_id}
                              aria-label={`Payroll ${row.display_name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDrillDownCompany(row.company_id, 'payroll');
                              }}
                              className="px-2 text-xs text-primary hover:text-primary"
                            >
                              Payroll
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Monthly Trends & Department Comparison */}
        {dashboard ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <ChartCard
              className="lg:col-span-6"
              title="Tren Kehadiran Bulanan Grup"
              subtitle="Persentase kehadiran (%) lintas entitas terhadap target SLA 95%"
              isEmpty={
                monthlyTrendChartData.length === 0 ||
                monthlyTrendChartData.every(
                  (m) => m.present_days === 0 && m.absent_days === 0,
                )
              }
              emptyMessage="Belum ada data tren bulanan pada rentang ini."
              tableView={
                monthlyTrendChartData.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Belum ada data tren bulanan pada rentang ini.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 font-medium">Bulan</th>
                        <th className="py-2 text-right font-medium">Kehadiran (%)</th>
                        <th className="py-2 text-right font-medium">Hadir</th>
                        <th className="py-2 text-right font-medium">Telat</th>
                        <th className="py-2 text-right font-medium">Alpa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {monthlyTrendChartData.map((m) => (
                        <tr key={m.month}>
                          <td className="py-2 font-mono">{m.month}</td>
                          <td className="py-2 text-right font-medium tabular-nums">
                            {formatDecimalPercent(m.presencePct, 1)}
                          </td>
                          <td className="py-2 text-right tabular-nums">{m.present_days}</td>
                          <td className="py-2 text-right tabular-nums">{m.late_days}</td>
                          <td className="py-2 text-right tabular-nums">{m.absent_days}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              }
            >
              <div className="h-[220px] w-full min-w-0 overflow-hidden">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={monthlyTrendChartData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="month" tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
                    <YAxis
                      yAxisId="pct"
                      domain={[0, 100]}
                      unit="%"
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                    />
                    <YAxis
                      yAxisId="count"
                      orientation="right"
                      allowDecimals={false}
                      width={32}
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--card)',
                        borderColor: 'var(--border)',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <ReferenceLine
                      yAxisId="pct"
                      y={95}
                      stroke="var(--chart-2)"
                      strokeDasharray="4 4"
                      label={{
                        value: 'Target 95%',
                        position: 'insideTopRight',
                        offset: 8,
                        dy: -16,
                        fontSize: 11,
                        fill: 'var(--muted-foreground)',
                      }}
                    />
                    <Line
                      yAxisId="pct"
                      type="monotone"
                      dataKey="presencePct"
                      name="Kehadiran (%)"
                      stroke="var(--chart-1)"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: 'var(--chart-1)' }}
                    />
                    <Line
                      yAxisId="count"
                      type="monotone"
                      dataKey="absent_days"
                      name="Alpa (hari)"
                      stroke="var(--destructive)"
                      strokeWidth={2}
                      strokeDasharray="3 3"
                      dot={{ r: 3, fill: 'var(--destructive)' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <div className="lg:col-span-6 rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">Perbandingan Departemen Lintas Entitas</h2>
                <span className="inline-flex items-center rounded-md border border-[var(--info-border)] bg-[var(--info-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)] tabular-nums">
                  Periode: {activePeriodLabel}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                      <th className="p-3">Entitas · Departemen</th>
                      <th className="p-3 text-right">Aktif</th>
                      <th className="p-3 text-right">Kehadiran (%)</th>
                      <th className="p-3 text-right">Keterlambatan (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(dashboard.department_comparison ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-6 text-center text-muted-foreground">
                          Belum ada data departemen pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      (dashboard.department_comparison ?? []).map((dc) => {
                        const deptExpected = Math.max(
                          dc.present_days,
                          Math.round(dc.active_employees * avgExpectedPerEmployee),
                        );
                        const deptPresencePct =
                          deptExpected > 0
                            ? formatPercent(dc.present_days, deptExpected, 1)
                            : '—';
                        const deptLatePct =
                          dc.present_days > 0
                            ? formatPercent(dc.late_days, dc.present_days, 1)
                            : '0,0%';

                        return (
                          <tr key={dc.department_id}>
                            <td className="p-3 font-medium text-foreground">
                              {dc.company_code} · {dc.department_name}
                            </td>
                            <td className="p-3 text-right tabular-nums">{dc.active_employees}</td>
                            <td className="p-3 text-right tabular-nums">
                              <p className="font-semibold text-foreground">{deptPresencePct}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {dc.present_days} hr
                              </p>
                            </td>
                            <td className="p-3 text-right tabular-nums">
                              <p className="font-medium text-foreground">{deptLatePct}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {dc.late_days} hr
                              </p>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
