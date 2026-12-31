import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { type PageTabItem, PageTabs } from '@/components/common/PageTabs';
import {
  type EtlRun,
  listEtlRuns,
  listReportExportLogs,
  type ReportExportLog,
} from '@/features/analytics/analyticsService';
import { useAuth } from '@/features/auth/useAuth';
import { AttendanceImportTab } from '@/features/data-management/components/AttendanceImportTab';
import { EmployeeCsvImportTab } from '@/features/data-management/components/EmployeeCsvImportTab';
import { EtlPipelineTab } from '@/features/data-management/components/EtlPipelineTab';
import { ReportsExportTab } from '@/features/data-management/components/ReportsExportTab';
import { listDepartments, listEmployees } from '@/features/employees/employeeService';
import { usePermission } from '@/features/rbac/usePermission';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type { Department, Employee } from '@/types/domain';

type DataManagementTab = 'import' | 'import-attendance' | 'etl' | 'reports';

function resolveInitialTab(
  param: string | null,
  perms: { canImport: boolean; canManageAttendance: boolean; canExportReports: boolean },
): DataManagementTab {
  if (param === 'import-attendance' && perms.canManageAttendance) return 'import-attendance';
  if (param === 'etl' && perms.canManageAttendance) return 'etl';
  if (param === 'reports' && perms.canExportReports) return 'reports';
  if (param === 'import' && perms.canImport) return 'import';
  if (perms.canImport) return 'import';
  if (perms.canManageAttendance) return 'import-attendance';
  return 'reports';
}

export function AdminDataPage() {
  const { activeCompanyId, companies } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId);
  const activeCurrency = activeCompany?.currency ?? 'IDR';
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';

  const canCreateEmp = usePermission('employee.create', 'any').allowed;
  const canManageEmp = usePermission('employee.manage', 'any').allowed;
  const canImport = canCreateEmp && canManageEmp;
  const canRunEtl = usePermission('attendance.manage', 'any').allowed;
  const canExportReports = usePermission('reports.export', 'any').allowed;
  const canReportEmployees = usePermission('employee.view', 'any').allowed;
  const canReportOrg = usePermission('organization.view', 'any').allowed;
  const canReportAttendance = usePermission('attendance.view', 'any').allowed;
  const canReportLeave = usePermission('leave.view', 'any').allowed;
  const canReportOvertimeView = usePermission('overtime.view', 'any').allowed;
  const canReportOvertimeApprove = usePermission('overtime.approve', 'any').allowed;
  const canReportOvertime = canReportOvertimeView || canReportOvertimeApprove;
  const canReportPayrollView = usePermission('payroll.view', 'any').allowed;
  const canReportPayrollApprove = usePermission('payroll.approve', 'any').allowed;
  const canReportPayroll = canReportPayrollView || canReportPayrollApprove;
  const canReportManagement = usePermission('reports.view', 'any').allowed;

  const todayIso = getTodayInTimezoneISO(activeTimezone);
  const urlTabParam = searchParams.get('tab');
  const [tab, setTab] = React.useState<DataManagementTab>(() =>
    resolveInitialTab(urlTabParam, {
      canImport,
      canManageAttendance: canRunEtl,
      canExportReports,
    }),
  );

  React.useEffect(() => {
    if (!urlTabParam) return;
    const next = resolveInitialTab(urlTabParam, {
      canImport,
      canManageAttendance: canRunEtl,
      canExportReports,
    });
    setTab(next);
  }, [urlTabParam, canImport, canRunEtl, canExportReports]);

  const handleTabChange = (next: DataManagementTab) => {
    setTab(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', next);
    setSearchParams(nextParams, { replace: true });
  };

  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [etlRuns, setEtlRuns] = React.useState<EtlRun[]>([]);
  const [exportLogs, setExportLogs] = React.useState<ReportExportLog[]>([]);

  const loadMetaAndRuns = React.useCallback(async () => {
    try {
      const [depts, emps, runs, logs] = await Promise.all([
        canImport || canExportReports
          ? listDepartments().catch(() => [] as Department[])
          : Promise.resolve([] as Department[]),
        canImport || canRunEtl
          ? listEmployees(activeCompanyId).catch(() => [] as Employee[])
          : Promise.resolve([] as Employee[]),
        canRunEtl ? listEtlRuns() : Promise.resolve([] as EtlRun[]),
        canExportReports
          ? listReportExportLogs().catch(() => [] as ReportExportLog[])
          : Promise.resolve([] as ReportExportLog[]),
      ]);
      setDepartments(depts);
      setEmployees(emps);
      setEtlRuns(runs);
      setExportLogs(logs);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat metadata manajemen data.',
      );
    }
  }, [activeCompanyId, canExportReports, canImport, canRunEtl]);

  React.useEffect(() => {
    void loadMetaAndRuns();
  }, [loadMetaAndRuns]);

  return (
    <AppShell role="admin" pageTitle="Manajemen Data">
      <div className="space-y-5">
        <PageHeader
          title="Manajemen Data"
          description="Impor massal karyawan & absensi (CSV/Excel), pusat ekspor laporan (CSV, Excel .xlsx, PDF), dan sinkronisasi data analitik harian."
        />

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

        <PageTabs<DataManagementTab>
          value={tab}
          onChange={handleTabChange}
          ariaLabel="Tab manajemen data"
          items={[
            ...(canImport ? ([{ id: 'import', label: 'Impor Karyawan' }] as PageTabItem<DataManagementTab>[]) : []),
            ...(canRunEtl
              ? ([
                  { id: 'import-attendance', label: 'Impor Absensi' },
                ] as PageTabItem<DataManagementTab>[])
              : []),
            ...(canExportReports
              ? ([
                  { id: 'reports', label: 'Pusat Ekspor Laporan' },
                ] as PageTabItem<DataManagementTab>[])
              : []),
            ...(canRunEtl
              ? ([
                  { id: 'etl', label: `Sinkronisasi Analitik (${etlRuns.length})` },
                ] as PageTabItem<DataManagementTab>[])
              : []),
          ]}
        />

        {tab === 'import' ? (
          <EmployeeCsvImportTab
            departments={departments}
            employees={employees}
            onImported={loadMetaAndRuns}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : tab === 'import-attendance' ? (
          <AttendanceImportTab
            activeCompanyId={activeCompanyId}
            activeTimezone={activeTimezone}
            employees={employees}
            onImported={loadMetaAndRuns}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : tab === 'etl' ? (
          <EtlPipelineTab
            etlRuns={etlRuns}
            activeTimezone={activeTimezone}
            todayIso={todayIso}
            onRefreshRuns={loadMetaAndRuns}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : (
          <ReportsExportTab
            departments={departments}
            exportLogs={exportLogs}
            activeCompanyId={activeCompanyId}
            activeCompanyName={activeCompany?.display_name}
            activeCurrency={activeCurrency}
            activeTimezone={activeTimezone}
            todayIso={todayIso}
            canReportEmployees={canReportEmployees}
            canReportOrg={canReportOrg}
            canReportAttendance={canReportAttendance}
            canReportLeave={canReportLeave}
            canReportOvertime={canReportOvertime}
            canReportPayroll={canReportPayroll}
            canReportManagement={canReportManagement}
            onRefreshLogs={loadMetaAndRuns}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        )}
      </div>
    </AppShell>
  );
}
