import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileSpreadsheet, FileText, RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { ChartCard } from '@/components/common/ChartCard';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { logReportExport } from '@/features/analytics/analyticsService';
import {
  getGroupDashboard,
  getMyCompanies,
  listCompanyGroups,
} from '@/features/companies/companyService';
import { usePermission } from '@/features/rbac/usePermission';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import { formatCurrency } from '@/lib/format';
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

export function AdminGroupDashboardPage() {
  const canExport = usePermission('reports.export', 'any').allowed;
  const todayWita = getTodayWitaISO();

  const [loading, setLoading] = React.useState(true);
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

  const [dashboard, setDashboard] = React.useState<GroupDashboardResponse | null>(null);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dash, coRes, grpRes] = await Promise.all([
        getGroupDashboard({
          groupId: groupFilter || null,
          companyId: companyFilter || null,
          startDate: startDate || null,
          endDate: endDate || null,
          departmentId: departmentFilter || null,
          branchId: branchFilter || null,
          businessUnitId: buFilter || null,
        }),
        getMyCompanies().catch(() => ({ active_company_id: null, companies: [] as CompanySummary[] })),
        listCompanyGroups().catch(() => [] as CompanyGroup[]),
      ]);
      setDashboard(dash);
      setCompanies(coRes.companies);
      setGroups(grpRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat dashboard konsolidasi grup.');
    } finally {
      setLoading(false);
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

  const handleExport = (format: 'csv' | 'xlsx' | 'pdf') => {
    if (!dashboard || dashboard.companies.length === 0) return;
    const rows: Record<string, unknown>[] = dashboard.companies.map((c) => ({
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
          `Rentang: ${dashboard.date_range?.start_date ?? '30 hari terakhir'} s.d. ${dashboard.date_range?.end_date ?? todayWita} (WITA) · Mata uang dipisahkan per ISO`,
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

  return (
    <AppShell role="admin" pageTitle="Dashboard Konsolidasi Grup">
      <div className="space-y-6">
        <PageHeader
          title="Group Management Dashboard"
          description="Pelaporan konsolidasi lintas perusahaan terotorisasi (tanpa PII sensitif dan tanpa menggabungkan mata uang berbeda)."
          action={
            <div className="flex flex-wrap gap-2">
              {canExport && dashboard && dashboard.companies.length > 0 ? (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => handleExport('csv')}>
                    <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => handleExport('xlsx')}>
                    <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Excel
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => handleExport('pdf')}>
                    <FileText className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    PDF
                  </Button>
                </>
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
            className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {/* Comprehensive Scope C Filter Bar */}
        <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter grup perusahaan"
              value={groupFilter}
              onChange={(e) => {
                setGroupFilter(e.target.value);
                setCompanyFilter('');
                setDepartmentFilter('');
                setBranchFilter('');
                setBuFilter('');
              }}
              className="min-h-[38px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
            >
              <option value="">Semua grup terotorisasi</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter perusahaan"
              value={companyFilter}
              onChange={(e) => {
                setCompanyFilter(e.target.value);
                setDepartmentFilter('');
                setBranchFilter('');
                setBuFilter('');
              }}
              className="min-h-[38px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
            >
              <option value="">Semua perusahaan terotorisasi</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name} ({c.code})
                </option>
              ))}
            </select>

            {deptOptions.length > 0 ? (
              <select
                aria-label="Filter departemen grup"
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="min-h-[38px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="">Semua departemen</option>
                {deptOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.company_code} · {d.name}
                  </option>
                ))}
              </select>
            ) : null}

            {branchOptions.length > 0 ? (
              <select
                aria-label="Filter cabang grup"
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="min-h-[38px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="">Semua cabang</option>
                {branchOptions.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.company_code} · {b.name}
                  </option>
                ))}
              </select>
            ) : null}

            {buOptions.length > 0 ? (
              <select
                aria-label="Filter unit bisnis grup"
                value={buFilter}
                onChange={(e) => setBuFilter(e.target.value)}
                className="min-h-[38px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="">Semua unit bisnis</option>
                {buOptions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.company_code} · {u.name}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          <div className="flex flex-wrap items-end gap-3 border-t border-border/60 pt-3">
            <div className="space-y-1">
              <label htmlFor="grp-start" className="block text-[11px] font-medium text-muted-foreground">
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
              <label htmlFor="grp-end" className="block text-[11px] font-medium text-muted-foreground">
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
            <div className="space-y-1">
              <label htmlFor="grp-month" className="block text-[11px] font-medium text-muted-foreground">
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
              <label htmlFor="grp-year" className="block text-[11px] font-medium text-muted-foreground">
                Preset tahun
              </label>
              <select
                id="grp-year"
                value={yearPreset}
                onChange={(e) => handleYearPreset(e.target.value)}
                className="h-9 rounded-lg border border-input bg-card px-2.5 text-xs text-foreground"
              >
                <option value="">30 hari terakhir</option>
                <option value="2026">Tahun 2026</option>
                <option value="2025">Tahun 2025</option>
              </select>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={handleResetFilters}>
              Reset filter
            </Button>
          </div>
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <MetricCard
            label="Total Perusahaan"
            value={loading ? '…' : String(dashboard?.total_companies ?? 0)}
            helper="Entitas aktif terotorisasi"
          />
          <MetricCard
            label="Total Karyawan Aktif"
            value={loading ? '…' : String(dashboard?.total_active_employees ?? 0)}
            helper={
              dashboard?.total_employees !== undefined
                ? `Dari ${dashboard.total_employees} total karyawan`
                : 'Distribusi gabungan lintas entitas'
            }
          />
          <MetricCard
            label="Kehadiran Grup"
            value={
              loading
                ? '…'
                : `${dashboard?.attendance_summary?.presence_rate_pct ?? 0}%`
            }
            helper={`${dashboard?.attendance_summary?.present_days ?? 0} hadir / ${
              dashboard?.attendance_summary?.expected_days ?? 0
            } hari kerja`}
          />
          <MetricCard
            label="Cuti Disetujui"
            value={
              loading
                ? '…'
                : `${dashboard?.leave_summary?.approved_working_days ?? 0} hr`
            }
            helper={`${dashboard?.leave_summary?.approved_requests ?? 0} pengajuan disetujui`}
          />
          <MetricCard
            label="Persetujuan Menunggu"
            value={loading ? '…' : String(dashboard?.pending_approvals ?? 0)}
            helper="Antrean Enterprise Approval"
          />
        </section>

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

        {/* Company Performance Comparison Table */}
        <div className="rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">Perbandingan Kinerja Perusahaan</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                  <th className="h-11 px-4">Perusahaan</th>
                  <th className="h-11 px-4 text-right">Karyawan Aktif</th>
                  <th className="h-11 px-4 text-right">Hadir / Telat</th>
                  <th className="h-11 px-4 text-right">Cuti (Hari Kerja)</th>
                  <th className="h-11 px-4 text-right">Lembur (Jam)</th>
                  <th className="h-11 px-4 text-right">Pending Approval</th>
                  <th className="h-11 px-4 text-right">Payroll Final</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-sm text-muted-foreground"
                      aria-busy="true"
                    >
                      Memuat konsolidasi perusahaan…
                    </td>
                  </tr>
                ) : !dashboard || dashboard.companies.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      Tidak ada data perusahaan terotorisasi.
                    </td>
                  </tr>
                ) : (
                  dashboard.companies.map((row) => (
                    <tr key={row.company_id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{row.display_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.company_code} · {row.timezone} · {row.currency}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{row.active_employees}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {row.present_days_30d} / {row.late_days_30d}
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
                    </tr>
                  ))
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
              subtitle="Hadir vs Alpa dari fakta ETL terotorisasi"
            >
              {(dashboard.monthly_trends ?? []).length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">
                  Belum ada data tren bulanan pada rentang ini.
                </p>
              ) : (
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dashboard.monthly_trends} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid stroke="#E0E3D8" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="month" tick={{ fill: '#59675D', fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fill: '#59675D', fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="present_days" name="Hadir" fill="#426B4D" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="absent_days" name="Alpa" fill="#B91C1C" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </ChartCard>

            <div className="lg:col-span-6 rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">Perbandingan Departemen Lintas Entitas</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                      <th className="p-3">Entitas · Departemen</th>
                      <th className="p-3 text-right">Aktif</th>
                      <th className="p-3 text-right">Hadir</th>
                      <th className="p-3 text-right">Telat</th>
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
                      (dashboard.department_comparison ?? []).map((dc) => (
                        <tr key={dc.department_id}>
                          <td className="p-3 font-medium text-foreground">
                            {dc.company_code} · {dc.department_name}
                          </td>
                          <td className="p-3 text-right tabular-nums">{dc.active_employees}</td>
                          <td className="p-3 text-right tabular-nums">{dc.present_days}</td>
                          <td className="p-3 text-right tabular-nums">{dc.late_days}</td>
                        </tr>
                      ))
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
