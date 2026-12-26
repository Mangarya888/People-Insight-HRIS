import * as React from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { PageTabs } from '@/components/common/PageTabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AttendanceAnalytics } from '@/features/analytics/AttendanceAnalytics';
import { CorrectionAnalytics } from '@/features/analytics/CorrectionAnalytics';
import { OvertimeAnalytics } from '@/features/analytics/OvertimeAnalytics';
import { ShiftCoverageAnalytics } from '@/features/analytics/ShiftCoverageAnalytics';
import { WorkforceKpiCards } from '@/features/analytics/WorkforceKpiCards';
import {
  formatOptionalHours,
  getWorkforceAnalytics,
  type WorkforceAnalyticsResponse,
} from '@/features/analytics/workforceAnalyticsService';
import { useAuth } from '@/features/auth/useAuth';
import { listDepartments } from '@/features/employees/employeeService';
import { usePermission } from '@/features/rbac/usePermission';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import { formatDateID } from '@/lib/format';
import { getTimezoneShortLabel, getTodayInTimezoneISO } from '@/lib/geo';
import type { Department } from '@/types/domain';

type WorkforceSectionTab = 'all' | 'attendance' | 'overtime' | 'coverage' | 'corrections';

interface WorkforceAnalyticsContentProps {
  externalStartDate?: string;
  externalEndDate?: string;
  externalDepartmentId?: string;
  embedded?: boolean;
}

export function WorkforceAnalyticsContent({
  externalStartDate,
  externalEndDate,
  externalDepartmentId,
  embedded = false,
}: WorkforceAnalyticsContentProps) {
  const { companies, activeCompanyId } = useAuth();
  const canExportReports = usePermission('reports.export', 'any').allowed;
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeCurrency = activeCompany?.currency ?? 'IDR';
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(activeTimezone);
  const todayLocal = getTodayInTimezoneISO(activeTimezone);
  const defaultStart = `${todayLocal.slice(0, 7)}-01`;

  const [localStartDate, setLocalStartDate] = React.useState(defaultStart);
  const [localEndDate, setLocalEndDate] = React.useState(todayLocal);
  const [localDepartmentId, setLocalDepartmentId] = React.useState('');
  const [activeTab, setActiveTab] = React.useState<WorkforceSectionTab>('all');

  const startDate = externalStartDate ?? localStartDate;
  const endDate = externalEndDate ?? localEndDate;
  const departmentId = externalDepartmentId !== undefined ? externalDepartmentId : localDepartmentId;

  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [data, setData] = React.useState<WorkforceAnalyticsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (embedded) return;
    void listDepartments()
      .then((rows) => setDepartments(rows))
      .catch(() => {
        /* department filter falls back to all */
      });
  }, [embedded]);

  const loadAnalytics = React.useCallback(async () => {
    if (!startDate || !endDate || startDate > endDate) {
      setError('Rentang tanggal tidak valid. Tanggal mulai harus <= tanggal akhir.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getWorkforceAnalytics(startDate, endDate, departmentId || null);
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat analitik tenaga kerja.',
      );
    } finally {
      setLoading(false);
    }
  }, [departmentId, endDate, startDate]);

  React.useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleExportCsv = () => {
    if (!data) return;
    const cur = data.currency ?? activeCurrency;
    const headers = [
      'Departemen',
      'Hari Kerja Terjadwal',
      'Hadir',
      'Terlambat',
      'Alpa',
      'Shift Terjadwal',
      'Shift Terisi',
      'Jam Terjadwal',
      'Jam Aktual',
      'Lembur Disetujui (Jam)',
      `Biaya Lembur (${cur})`,
    ];
    const rows: Record<string, unknown>[] = data.department_metrics.map((d) => ({
      Departemen: d.department_name,
      'Hari Kerja Terjadwal': d.scheduled_days,
      Hadir: d.present_days,
      Terlambat: d.late_days,
      Alpa: d.absent_days,
      'Shift Terjadwal': d.scheduled_shifts,
      'Shift Terisi': d.filled_shifts,
      'Jam Terjadwal': d.scheduled_hours ?? '—',
      'Jam Aktual': d.actual_hours ?? '—',
      'Lembur Disetujui (Jam)': d.overtime_hours,
      [`Biaya Lembur (${cur})`]: d.overtime_cost,
    }));
    const csv = buildSafeCsv(headers, rows);
    triggerCsvDownload(`workforce-analytics-${startDate}-${endDate}.csv`, csv);
  };

  const body = (
    <div className="space-y-6">
      {!embedded ? (
        <PageHeader
          title="Analitik Tenaga Kerja"
          description={`Konsolidasi kehadiran, cakupan shift, lembur disetujui, dan koreksi absensi (${formatDateID(startDate)} – ${formatDateID(endDate)}).`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAnalytics()}
                disabled={loading}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Muat ulang
              </Button>
              {canExportReports ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportCsv}
                  disabled={!data || data.department_metrics.length === 0}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Ekspor CSV
                </Button>
              ) : null}
            </div>
          }
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Konsolidasi kehadiran, cakupan shift, lembur disetujui, dan koreksi absensi ({formatDateID(startDate)} – {formatDateID(endDate)}).
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadAnalytics()}
              disabled={loading}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Muat ulang
            </Button>
            {canExportReports ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={!data || data.department_metrics.length === 0}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Ekspor CSV
              </Button>
            ) : null}
          </div>
        </div>
      )}

      {!embedded ? (
        <div className="rounded-[12px] border border-border bg-white p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="wf-start-date"
                className="mb-1 block text-xs font-medium text-[var(--muted-foreground)]"
              >
                Tanggal mulai ({tzLabel})
              </label>
              <Input
                id="wf-start-date"
                type="date"
                value={localStartDate}
                onChange={(e) => setLocalStartDate(e.target.value)}
              />
            </div>
            <div>
              <label
                htmlFor="wf-end-date"
                className="mb-1 block text-xs font-medium text-[var(--muted-foreground)]"
              >
                Tanggal akhir ({tzLabel})
              </label>
              <Input
                id="wf-end-date"
                type="date"
                value={localEndDate}
                onChange={(e) => setLocalEndDate(e.target.value)}
              />
            </div>
            <div>
              <label
                htmlFor="wf-department"
                className="mb-1 block text-xs font-medium text-[var(--muted-foreground)]"
              >
                Filter departemen
              </label>
              <select
                id="wf-department"
                name="wf_department"
                value={localDepartmentId}
                onChange={(e) => setLocalDepartmentId(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm text-foreground"
              >
                <option value="">Semua departemen</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      ) : null}

        {error && (
          <div
            role="alert"
            className="rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="rounded-[12px] border border-border bg-white p-8 text-center text-sm text-[var(--muted-foreground)]">
            Memuat data analitik tenaga kerja...
          </div>
        ) : data ? (
          <div className="space-y-6">
            <WorkforceKpiCards summary={data.summary} currency={data.currency ?? activeCurrency} />

            <PageTabs
              value={activeTab}
              onChange={setActiveTab}
              ariaLabel="Tab analitik tenaga kerja"
              items={[
                { id: 'all', label: 'Semua ringkasan' },
                { id: 'attendance', label: 'Kehadiran' },
                { id: 'overtime', label: 'Lembur' },
                { id: 'coverage', label: 'Cakupan shift & jam' },
                { id: 'corrections', label: 'Koreksi absensi' },
              ]}
            />

            {(activeTab === 'all' || activeTab === 'attendance') && (
              <section aria-label="Analitik Kehadiran" className="space-y-3">
                <h2 className="text-base font-semibold text-foreground">Analitik Kehadiran</h2>
                <AttendanceAnalytics
                  summary={data.summary}
                  trends={data.attendance_trends}
                  departments={data.department_metrics}
                />
              </section>
            )}

            {(activeTab === 'all' || activeTab === 'overtime') && (
              <section aria-label="Analitik Lembur" className="space-y-3">
                <h2 className="text-base font-semibold text-foreground">Analitik Lembur</h2>
                <OvertimeAnalytics
                  summary={data.summary}
                  trends={data.overtime_trends}
                  departments={data.department_metrics}
                  byEmployee={data.overtime_by_employee}
                  currency={data.currency ?? activeCurrency}
                />
              </section>
            )}

            {(activeTab === 'all' || activeTab === 'coverage') && (
              <section aria-label="Cakupan Shift dan Produktivitas" className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground">
                    Cakupan Shift & Jam Kerja Operasional
                  </h2>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    Total terjadwal: {formatOptionalHours(data.summary.scheduled_hours)} · Aktual:{' '}
                    {formatOptionalHours(data.summary.actual_hours)}
                  </span>
                </div>
                <ShiftCoverageAnalytics
                  summary={data.summary}
                  departments={data.department_metrics}
                />
              </section>
            )}

            {(activeTab === 'all' || activeTab === 'corrections') && (
              <section aria-label="Analitik Koreksi Absensi" className="space-y-3">
                <h2 className="text-base font-semibold text-foreground">
                  Analitik Koreksi Absensi
                </h2>
                <CorrectionAnalytics
                  summary={data.summary}
                  patterns={data.correction_patterns}
                />
              </section>
            )}
          </div>
        ) : null}
    </div>
  );

  return body;
}

export function AdminWorkforceAnalyticsPage() {
  return (
    <AppShell role="admin" pageTitle="Analitik Tenaga Kerja">
      <WorkforceAnalyticsContent />
    </AppShell>
  );
}
