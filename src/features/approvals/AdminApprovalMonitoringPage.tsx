import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ClipboardCheck, Download, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { KpiStrip, MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { AdminApprovalWorkflowsPage } from '@/features/approvals/AdminApprovalWorkflowsPage';
import {
  APPROVAL_MODULE_LABELS,
  escalateOverdueApprovals,
  getApprovalInstanceHistory,
  getApprovalMonitoring,
  getMyApprovalInbox,
  processApprovalAction,
} from '@/features/approvals/approvalEngineService';
import { getMyApprovalHistory } from '@/features/approvals/approvalHistoryService';
import {
  APPROVAL_SLA_EXPORT_COLUMNS,
  buildApprovalBottleneckByModule,
  buildApprovalSlaExportRows,
  computeApprovalMttaHours,
} from '@/features/approvals/approvalMonitoringHelpers';
import { ApprovalBottleneckChart } from '@/features/approvals/components/ApprovalBottleneckChart';
import { UnifiedHrActionQueueTab } from '@/features/approvals/components/UnifiedHrActionQueueTab';
import { buildUnifiedHrActionQueue } from '@/features/approvals/components/unifiedHrQueueHelpers';
import * as attendanceCorrectionService from '@/features/attendance/attendanceCorrectionService';
import { useAuth } from '@/features/auth/useAuth';
import * as employeeService from '@/features/employees/employeeService';
import * as leaveService from '@/features/leaves/leaveService';
import * as overtimeService from '@/features/overtime/overtimeService';
import { usePermission } from '@/features/rbac/usePermission';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import { formatDateID } from '@/lib/format';
import { isOptimisticLockConflictError } from '@/lib/friendlyErrors';
import { formatTimeInTimezone, getTodayInTimezoneISO } from '@/lib/geo';
import { buildSafeXlsxBytes, triggerXlsxDownload } from '@/lib/xlsx';
import type {
  ApprovalInboxItem,
  ApprovalModuleType,
  ApprovalMonitoringRow,
  ApprovalStepDecisionRow,
  AttendanceCorrectionRequest,
  Department,
  Employee,
  LeaveRequest,
  MyApprovalHistoryRow,
  OvertimeRequest,
} from '@/types/domain';

type ApprovalHubTab = 'monitoring' | 'hr_queue' | 'inbox' | 'history' | 'workflows';

function parseApprovalTabParam(raw: string | null): ApprovalHubTab | null {
  if (
    raw === 'monitoring' ||
    raw === 'hr_queue' ||
    raw === 'inbox' ||
    raw === 'history' ||
    raw === 'workflows'
  ) {
    return raw;
  }
  return null;
}

function parseApprovalModuleParam(raw: string | null): ApprovalModuleType | '' {
  if (
    raw === 'leave' ||
    raw === 'overtime' ||
    raw === 'attendance_correction' ||
    raw === 'payroll'
  ) {
    return raw;
  }
  return '';
}

function parseMonitoringStatusParam(raw: string | null): string {
  if (
    raw === 'pending' ||
    raw === 'returned' ||
    raw === 'approved' ||
    raw === 'rejected' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return '';
}

export function AdminApprovalMonitoringPage() {
  const { activeCompanyId, companies, companySwitchNonce } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTimezone =
    (companies ?? []).find((c) => c.id === activeCompanyId)?.timezone || 'Asia/Makassar';
  const canViewAccess = usePermission('access_control.view', 'any').allowed;
  const canEscalateAccess = usePermission('access_control.manage', 'any').allowed;
  const canManageOrg = usePermission('organization.manage', 'any').allowed;
  const canEscalateLeave = usePermission('leave.manage', 'any').allowed;
  const canEscalateAttendance = usePermission('attendance.manage', 'any').allowed;
  const canManageOvertime = usePermission('overtime.manage', 'any').allowed;
  const canViewEmployees = usePermission('employee.view', 'any').allowed;
  const canEscalatePayroll = usePermission('payroll.approve', 'any').allowed;
  const canEscalate =
    canEscalateAccess || canEscalateLeave || canEscalateAttendance || canEscalatePayroll;
  const canAccessWorkflows = canViewAccess || canEscalateAccess || canManageOrg;

  const urlTabParam = parseApprovalTabParam(searchParams.get('tab'));
  const urlModuleParam = parseApprovalModuleParam(searchParams.get('module'));
  const urlStatusParam = parseMonitoringStatusParam(searchParams.get('status'));
  const urlDeptParam = searchParams.get('dept') ?? '';
  const urlOverdueParam =
    searchParams.get('overdue') === '1' || searchParams.get('overdue') === 'true';
  const hasExplicitMonitoringQuery = Boolean(
    urlModuleParam || urlStatusParam || urlDeptParam || urlOverdueParam,
  );

  const [activeTab, setActiveTab] = React.useState<ApprovalHubTab>(() => {
    if (urlTabParam === 'workflows' && !canAccessWorkflows) return 'monitoring';
    return urlTabParam ?? 'monitoring';
  });
  const userPickedTabRef = React.useRef(Boolean(urlTabParam || hasExplicitMonitoringQuery));

  React.useEffect(() => {
    if (urlTabParam) {
      if (urlTabParam === 'workflows' && !canAccessWorkflows) return;
      userPickedTabRef.current = true;
      setActiveTab(urlTabParam);
    } else if (hasExplicitMonitoringQuery) {
      userPickedTabRef.current = true;
      setActiveTab('monitoring');
    }
  }, [urlTabParam, hasExplicitMonitoringQuery, canAccessWorkflows]);

  const syncMonitoringParams = React.useCallback(
    (patch: {
      tab?: ApprovalHubTab;
      module?: ApprovalModuleType | '';
      status?: string;
      dept?: string;
      overdue?: boolean;
    }) => {
      const nextParams = new URLSearchParams(searchParams);
      if (patch.tab !== undefined) {
        if (patch.tab === 'monitoring') nextParams.delete('tab');
        else nextParams.set('tab', patch.tab);
      }
      if (patch.module !== undefined) {
        if (patch.module) nextParams.set('module', patch.module);
        else nextParams.delete('module');
      }
      if (patch.status !== undefined) {
        if (patch.status) nextParams.set('status', patch.status);
        else nextParams.delete('status');
      }
      if (patch.dept !== undefined) {
        if (patch.dept) nextParams.set('dept', patch.dept);
        else nextParams.delete('dept');
      }
      if (patch.overdue !== undefined) {
        if (patch.overdue) nextParams.set('overdue', '1');
        else nextParams.delete('overdue');
      }
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const handleTabChange = (next: ApprovalHubTab) => {
    userPickedTabRef.current = true;
    setActiveTab(next);
    syncMonitoringParams({ tab: next });
  };
  const [rows, setRows] = React.useState<ApprovalMonitoringRow[]>([]);
  const [inboxRows, setInboxRows] = React.useState<ApprovalInboxItem[]>([]);
  const [myHistoryRows, setMyHistoryRows] = React.useState<MyApprovalHistoryRow[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [hrLeaves, setHrLeaves] = React.useState<LeaveRequest[]>([]);
  const [hrOvertimes, setHrOvertimes] = React.useState<OvertimeRequest[]>([]);
  const [hrCorrections, setHrCorrections] = React.useState<AttendanceCorrectionRequest[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [hrQueueLoading, setHrQueueLoading] = React.useState(true);
  const [hasLoadedHrQueue, setHasLoadedHrQueue] = React.useState(false);
  const [hasLoadedMonitoring, setHasLoadedMonitoring] = React.useState(false);
  const [moduleFilter, setModuleFilterState] = React.useState<ApprovalModuleType | ''>(
    () => urlModuleParam,
  );
  const [statusFilter, setStatusFilterState] = React.useState(() => urlStatusParam);
  const [departmentFilter, setDepartmentFilterState] = React.useState(() => urlDeptParam);
  const [onlyOverdue, setOnlyOverdueState] = React.useState(() => urlOverdueParam);

  React.useEffect(() => {
    setModuleFilterState(urlModuleParam);
    setStatusFilterState(urlStatusParam);
    setDepartmentFilterState(urlDeptParam);
    setOnlyOverdueState(urlOverdueParam);
  }, [urlModuleParam, urlStatusParam, urlDeptParam, urlOverdueParam]);

  const setModuleFilter = (next: ApprovalModuleType | '') => {
    setModuleFilterState(next);
    syncMonitoringParams({ module: next });
  };
  const setStatusFilter = (next: string) => {
    setStatusFilterState(next);
    syncMonitoringParams({ status: next });
  };
  const setDepartmentFilter = (next: string) => {
    setDepartmentFilterState(next);
    syncMonitoringParams({ dept: next });
  };
  const setOnlyOverdue = (next: boolean) => {
    setOnlyOverdueState(next);
    syncMonitoringParams({ overdue: next });
  };
  const [loading, setLoading] = React.useState(true);
  const [escalating, setEscalating] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [decisionModal, setDecisionModal] = React.useState<{
    instanceId: string;
    stepId: string;
    requesterName: string;
    action: 'approved' | 'returned' | 'rejected';
    expectedUpdatedAt?: string;
  } | null>(null);
  const [decisionNote, setDecisionNote] = React.useState('');
  const [decisionError, setDecisionError] = React.useState<string | null>(null);
  const [processingDecision, setProcessingDecision] = React.useState(false);

  const [historyId, setHistoryId] = React.useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [historyRows, setHistoryRows] = React.useState<ApprovalStepDecisionRow[]>([]);

  const loadUnifiedHrQueue = React.useCallback(async () => {
    setHrQueueLoading(true);
    const safeOpt = async <T,>(enabled: boolean, run: () => Promise<T>, fallback: T): Promise<T> => {
      if (!enabled) return fallback;
      try {
        return await run();
      } catch {
        return fallback;
      }
    };
    try {
      const [leavesData, otData, corrData, empData] = await Promise.all([
        safeOpt(
          canEscalateLeave,
          () => leaveService.listAdminLeaves({ page: 1, pageSize: 100 }),
          [] as LeaveRequest[],
        ),
        safeOpt(
          canManageOvertime || canEscalateAttendance,
          () =>
            overtimeService.listAdminOvertimeRequests({
              status: 'pending',
              page: 1,
              pageSize: 100,
            }),
          [] as OvertimeRequest[],
        ),
        safeOpt(
          canEscalateAttendance,
          () =>
            attendanceCorrectionService.listAdminAttendanceCorrections({
              status: 'pending',
              page: 1,
              pageSize: 100,
            }),
          [] as AttendanceCorrectionRequest[],
        ),
        safeOpt(
          canViewEmployees,
          () => employeeService.listEmployees(activeCompanyId, { page: 1, pageSize: 200 }),
          [] as Employee[],
        ),
      ]);
      setHrLeaves(leavesData ?? []);
      setHrOvertimes(otData ?? []);
      setHrCorrections(corrData ?? []);
      setEmployees(empData ?? []);
    } finally {
      setHasLoadedHrQueue(true);
      setHrQueueLoading(false);
    }
  }, [
    activeCompanyId,
    canEscalateAttendance,
    canEscalateLeave,
    canManageOvertime,
    canViewEmployees,
  ]);

  const loadMonitoring = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    // Load unified HR domain queues in parallel without blocking primary SLA/MTTA table
    void loadUnifiedHrQueue();
    try {
      const [data, depts, inbox, myHist] = await Promise.all([
        getApprovalMonitoring({
          moduleType: moduleFilter || null,
          status: statusFilter || null,
          onlyOverdue,
          departmentId: departmentFilter || null,
        }),
        Promise.resolve(employeeService.listDepartments()).catch(() => [] as Department[]),
        Promise.resolve(getMyApprovalInbox()).catch(() => [] as ApprovalInboxItem[]),
        Promise.resolve(getMyApprovalHistory(50)).catch(() => [] as MyApprovalHistoryRow[]),
      ]);
      setRows(data);
      setDepartments(depts ?? []);
      setInboxRows(inbox ?? []);
      setMyHistoryRows(myHist ?? []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat pemantauan persetujuan.',
      );
    } finally {
      setHasLoadedMonitoring(true);
      setLoading(false);
    }
  }, [moduleFilter, statusFilter, onlyOverdue, departmentFilter, loadUnifiedHrQueue]);

  React.useEffect(() => {
    setHasLoadedMonitoring(false);
    setHasLoadedHrQueue(false);
  }, [activeCompanyId, companySwitchNonce]);

  React.useEffect(() => {
    void loadMonitoring();
  }, [loadMonitoring, activeCompanyId, companySwitchNonce]);

  const handleEscalate = async (instanceId?: string) => {
    setEscalating(true);
    setErrorMsg(null);
    setToastMsg(null);
    try {
      const res = await escalateOverdueApprovals({
        instanceId: instanceId ?? null,
        note: instanceId
          ? 'Eskalasi manual dari panel monitoring SLA'
          : 'Eskalasi massal pengajuan melewati SLA',
      });
      setToastMsg(`${res.escalated_count} pengajuan berhasil dieskalasi.`);
      await loadMonitoring();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengeksekusi eskalasi SLA.');
    } finally {
      setEscalating(false);
    }
  };

  const openHistory = async (instanceId: string) => {
    setHistoryId(instanceId);
    setHistoryLoading(true);
    try {
      setHistoryRows(await getApprovalInstanceHistory(instanceId));
    } catch {
      setHistoryRows([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionModal) return;
    setDecisionError(null);
    if (
      (decisionModal.action === 'returned' || decisionModal.action === 'rejected') &&
      decisionNote.trim().length < 3
    ) {
      setDecisionError('Catatan wajib diisi minimal 3 karakter.');
      return;
    }
    setProcessingDecision(true);
    try {
      await processApprovalAction({
        instanceId: decisionModal.instanceId,
        action: decisionModal.action,
        note: decisionNote.trim() || undefined,
        stepId: decisionModal.stepId,
        ...(decisionModal.expectedUpdatedAt
          ? { expectedUpdatedAt: decisionModal.expectedUpdatedAt }
          : {}),
      });
      setDecisionModal(null);
      setDecisionNote('');
      setToastMsg('Keputusan persetujuan berhasil dicatat.');
      await loadMonitoring();
    } catch (err) {
      setDecisionError(
        err instanceof Error ? err.message : 'Gagal memproses keputusan persetujuan.',
      );
      if (isOptimisticLockConflictError(err)) {
        await loadMonitoring();
      }
    } finally {
      setProcessingDecision(false);
    }
  };

  const pendingCount = rows.filter((r) => r.overall_status === 'pending').length;
  const overdueCount = rows.filter((r) => r.is_overdue).length;
  const escalatedCount = rows.filter((r) => r.escalated_count > 0).length;
  const unifiedHrQueueItems = React.useMemo(
    () =>
      buildUnifiedHrActionQueue({
        leaves: hrLeaves,
        overtimes: hrOvertimes,
        corrections: hrCorrections,
        employees,
        departments,
      }),
    [hrLeaves, hrOvertimes, hrCorrections, employees, departments],
  );

  // [SIMP-06] Default to Antrean Tindakan HR when actionable HR items exist and user hasn't picked another tab
  React.useEffect(() => {
    if (
      !userPickedTabRef.current &&
      !hrQueueLoading &&
      unifiedHrQueueItems.length > 0 &&
      activeTab === 'monitoring'
    ) {
      setActiveTab('hr_queue');
    }
  }, [activeTab, hrQueueLoading, unifiedHrQueueItems.length]);
  const mtta = React.useMemo(() => computeApprovalMttaHours(rows), [rows]);
  const bottleneckData = React.useMemo(() => buildApprovalBottleneckByModule(rows), [rows]);
  const activeCompanyName =
    (companies ?? []).find((c) => c.id === activeCompanyId)?.display_name || 'Perusahaan Aktif';

  const handleExportSla = (format: 'csv' | 'xlsx') => {
    if (rows.length === 0) return;
    const exportRows = buildApprovalSlaExportRows(rows, activeTimezone);
    const stamp = getTodayInTimezoneISO(activeTimezone);
    const baseName = `monitoring-sla-persetujuan-${stamp}`;
    if (format === 'csv') {
      const csv = buildSafeCsv(
        APPROVAL_SLA_EXPORT_COLUMNS.map((c) => c.key),
        exportRows,
      );
      triggerCsvDownload(`${baseName}.csv`, csv);
      setToastMsg(`Berhasil mengekspor ${rows.length} baris monitoring SLA ke CSV.`);
    } else {
      const bytes = buildSafeXlsxBytes(
        'Monitoring SLA',
        APPROVAL_SLA_EXPORT_COLUMNS.map((c) => ({ key: c.key, label: c.label })),
        exportRows,
        [
          `PeopleInsight — Monitoring SLA Persetujuan (${activeCompanyName})`,
          `Tanggal ekspor: ${stamp} (${activeTimezone}) · MTTA: ${mtta.formatted}`,
        ],
      );
      triggerXlsxDownload(`${baseName}.xlsx`, bytes);
      setToastMsg(`Berhasil mengekspor ${rows.length} baris monitoring SLA ke XLSX.`);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Persetujuan">
      <div className="space-y-6">
        <PageHeader
          title="Persetujuan"
          description="Proses antrean tindakan HR, pantau SLA lintas modul, riwayat keputusan, dan kelola alur persetujuan."
          action={
            activeTab !== 'workflows' ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleExportSla('csv')}
                  disabled={loading || rows.length === 0}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Ekspor CSV
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleExportSla('xlsx')}
                  disabled={loading || rows.length === 0}
                >
                  <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Ekspor XLSX
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void loadMonitoring()}
                  disabled={loading}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Muat ulang
                </Button>
                {canEscalate ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleEscalate()}
                    disabled={escalating || overdueCount === 0}
                  >
                    <AlertTriangle className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    {escalating
                      ? 'Mengeskalasi…'
                      : `Eskalasi Melewati SLA (${!hasLoadedMonitoring ? '…' : overdueCount})`}
                  </Button>
                ) : null}
              </div>
            ) : undefined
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

        {toastMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {toastMsg}
          </div>
        ) : null}

        <KpiStrip columns={5} ariaLabel="Ringkasan monitoring persetujuan">
          <MetricCard
            variant="strip"
            label="Total Pengajuan"
            value={String(rows.length)}
            helper="Sesuai filter aktif"
            loading={!hasLoadedMonitoring && loading}
          />
          <MetricCard
            variant="strip"
            label="Menunggu"
            value={String(pendingCount)}
            helper="Menunggu keputusan"
            loading={!hasLoadedMonitoring && loading}
          />
          <MetricCard
            variant="strip"
            label="Melewati SLA"
            value={String(overdueCount)}
            helper="Perlu perhatian / eskalasi"
            loading={!hasLoadedMonitoring && loading}
          />
          <MetricCard
            variant="strip"
            label="Pernah Dieskalasi"
            value={String(escalatedCount)}
            helper="Tercatat di log audit"
            loading={!hasLoadedMonitoring && loading}
          />
          <MetricCard
            variant="strip"
            label="Rata-rata MTTA (Jam)"
            value={mtta.formatted}
            target="Rata-rata waktu persetujuan"
            helper={
              mtta.decidedCount > 0
                ? `Dari ${mtta.decidedCount} pengajuan diputuskan`
                : 'Belum ada pengajuan selesai'
            }
            loading={!hasLoadedMonitoring && loading}
          />
        </KpiStrip>

        <div className="flex flex-wrap gap-6 border-b border-border" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'hr_queue'}
            onClick={() => handleTabChange('hr_queue')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              activeTab === 'hr_queue'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Antrean Tindakan HR ({!hasLoadedHrQueue ? '…' : unifiedHrQueueItems.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'monitoring'}
            onClick={() => handleTabChange('monitoring')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              activeTab === 'monitoring'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Monitoring &amp; SLA ({!hasLoadedMonitoring ? '…' : rows.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'inbox'}
            onClick={() => handleTabChange('inbox')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              activeTab === 'inbox'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Inbox Persetujuan Saya ({!hasLoadedMonitoring ? '…' : inboxRows.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => handleTabChange('history')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              activeTab === 'history'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Riwayat Keputusan ({!hasLoadedMonitoring ? '…' : myHistoryRows.length})
          </button>
          {canAccessWorkflows ? (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'workflows'}
              onClick={() => handleTabChange('workflows')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                activeTab === 'workflows'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Atur Alur
            </button>
          ) : null}
        </div>

        {activeTab === 'workflows' && canAccessWorkflows ? (
          <AdminApprovalWorkflowsPage embedded />
        ) : activeTab === 'hr_queue' ? (
          <UnifiedHrActionQueueTab
            items={unifiedHrQueueItems}
            loading={hrQueueLoading || !hasLoadedHrQueue}
            searchParams={searchParams}
            onSearchParamsChange={(next) => setSearchParams(next, { replace: true })}
            onChanged={loadMonitoring}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : activeTab === 'inbox' ? (
          loading && !hasLoadedMonitoring ? (
            <div
              className="space-y-2.5 rounded-[10px] border border-border bg-card p-5"
              aria-busy="true"
              aria-label="Memuat kotak masuk persetujuan"
            >
              <div className="skeleton-shimmer h-14 w-full rounded-lg" />
              <div className="skeleton-shimmer h-14 w-full rounded-lg" />
            </div>
          ) : inboxRows.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Tidak ada pengajuan yang menunggu tindakan Anda pada perusahaan aktif.
            </div>
          ) : (
            <div className="space-y-3">
              {inboxRows.map((item) => (
                <article
                  key={`${item.instance_id}-${item.step_id}`}
                  className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {APPROVAL_MODULE_LABELS[item.module_type]} · {item.requester_name} ({item.requester_code})
                      </span>
                      <StatusChip
                        label={`Tahap ${item.step_order}: ${item.step_name}`}
                        tone={item.is_overdue ? 'danger' : 'info'}
                      />
                      {item.via_delegation_id ? (
                        <StatusChip label="Via Delegasi" tone="warning" />
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Workflow: {item.workflow_name} (v{item.workflow_version})
                      {item.department_name ? ` · ${item.department_name}` : ''}
                      {item.current_step_due_at
                        ? ` · Batas SLA: ${formatDateID(item.current_step_due_at)} ${formatTimeInTimezone(item.current_step_due_at, activeTimezone)}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void openHistory(item.instance_id)}
                    >
                      Linimasa
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setDecisionError(null);
                        setDecisionNote('');
                        setDecisionModal({
                          instanceId: item.instance_id,
                          stepId: item.step_id,
                          requesterName: item.requester_name,
                          action: 'approved',
                          ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
                        });
                      }}
                    >
                      Setujui
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setDecisionError(null);
                        setDecisionNote('');
                        setDecisionModal({
                          instanceId: item.instance_id,
                          stepId: item.step_id,
                          requesterName: item.requester_name,
                          action: 'returned',
                          ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
                        });
                      }}
                    >
                      Kembalikan
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setDecisionError(null);
                        setDecisionNote('');
                        setDecisionModal({
                          instanceId: item.instance_id,
                          stepId: item.step_id,
                          requesterName: item.requester_name,
                          action: 'rejected',
                          ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
                        });
                      }}
                    >
                      Tolak
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )
        ) : activeTab === 'history' ? (
          loading && !hasLoadedMonitoring ? (
            <div
              className="space-y-2.5 rounded-[10px] border border-border bg-card p-5"
              aria-busy="true"
              aria-label="Memuat riwayat keputusan"
            >
              <div className="skeleton-shimmer h-10 w-full rounded-lg" />
              <div className="skeleton-shimmer h-10 w-full rounded-lg" />
            </div>
          ) : myHistoryRows.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Belum ada riwayat keputusan persetujuan Anda pada perusahaan aktif.
            </div>
          ) : (
            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                      <th className="p-3">Waktu ({activeTimezone})</th>
                      <th className="p-3">Modul &amp; Pemohon</th>
                      <th className="p-3">Tahap</th>
                      <th className="p-3">Aksi &amp; Transisi</th>
                      <th className="p-3">Catatan</th>
                      <th className="p-3 text-right">Linimasa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {myHistoryRows.map((h) => (
                      <tr key={h.decision_id}>
                        <td className="p-3 text-muted-foreground tabular-nums">
                          {formatDateID(h.created_at)} · {formatTimeInTimezone(h.created_at, activeTimezone)}
                        </td>
                        <td className="p-3">
                          <p className="font-medium text-foreground">
                            {APPROVAL_MODULE_LABELS[h.module_type]} · {h.requester_name}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {h.workflow_name} (v{h.workflow_version})
                          </p>
                        </td>
                        <td className="p-3">
                          Tahap {h.step_order}: {h.step_name}
                        </td>
                        <td className="p-3">
                          <StatusChip
                            label={h.action}
                            tone={
                              h.action === 'approved'
                                ? 'success'
                                : h.action === 'rejected'
                                  ? 'danger'
                                  : 'warning'
                            }
                          />
                          {h.previous_status || h.new_status ? (
                            <span className="block mt-0.5 text-[10px] text-muted-foreground">
                              {h.previous_status ?? '—'} → {h.new_status ?? '—'}
                            </span>
                          ) : null}
                        </td>
                        <td className="p-3 text-muted-foreground">{h.note ?? '—'}</td>
                        <td className="p-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void openHistory(h.instance_id)}
                          >
                            Linimasa
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : (
        <>
        <ApprovalBottleneckChart data={bottleneckData} />

        <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-4">
          <select
            id="monitoring-module-filter"
            name="monitoring_module_filter"
            aria-label="Filter modul monitoring"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value as ApprovalModuleType | '')}
            className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-xs text-foreground"
          >
            <option value="">Semua modul</option>
            <option value="leave">Izin &amp; Cuti</option>
            <option value="overtime">Lembur</option>
            <option value="attendance_correction">Koreksi Absensi</option>
            <option value="payroll">Payroll</option>
          </select>

          <select
            id="monitoring-status-filter"
            name="monitoring_status_filter"
            aria-label="Filter status monitoring"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-xs text-foreground"
          >
            <option value="">Semua status</option>
            <option value="pending">Pending</option>
            <option value="returned">Dikembalikan</option>
            <option value="approved">Disetujui</option>
            <option value="rejected">Ditolak</option>
            <option value="cancelled">Dibatalkan</option>
          </select>

          <select
            id="monitoring-department-filter"
            name="monitoring_department_filter"
            aria-label="Filter departemen monitoring"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-xs text-foreground"
          >
            <option value="">Semua departemen</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={onlyOverdue}
              onChange={(e) => setOnlyOverdue(e.target.checked)}
            />
            Hanya melewati SLA
          </label>
        </div>

        <div className="rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                  <th className="h-11 px-4">Modul &amp; Workflow</th>
                  <th className="h-11 px-4">Pemohon</th>
                  <th className="h-11 px-4">Tahap</th>
                  <th className="h-11 px-4">Batas SLA ({activeTimezone})</th>
                  <th className="h-11 px-4">Status</th>
                  <th className="h-11 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      Memuat data monitoring…
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-4">
                      <EmptyState
                        compact
                        icon={ClipboardCheck}
                        title="Tidak ada antrean persetujuan"
                        description="Belum ada proses persetujuan yang sesuai dengan filter modul atau status saat ini."
                      />
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.instance_id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">
                          {APPROVAL_MODULE_LABELS[row.module_type]}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {row.workflow_name} (v{row.workflow_version})
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{row.requester_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.requester_code}
                          {row.department_name ? ` · ${row.department_name}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums">
                        Tahap {row.current_step_order}
                        {row.escalated_count > 0 ? (
                          <span className="ml-1.5 rounded bg-[var(--warning-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                            Eskalasi ×{row.escalated_count}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums">
                        {row.current_step_due_at ? (
                          <span className={row.is_overdue ? 'font-semibold text-[var(--danger-text)]' : ''}>
                            {formatDateID(row.current_step_due_at)} · {formatTimeInTimezone(row.current_step_due_at, activeTimezone)}
                            {row.is_overdue ? ' (Melewati SLA)' : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusChip
                          label={row.overall_status}
                          tone={
                            row.overall_status === 'approved'
                              ? 'success'
                              : row.overall_status === 'rejected'
                                ? 'danger'
                                : row.is_overdue
                                  ? 'warning'
                                  : 'info'
                          }
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void openHistory(row.instance_id)}
                          >
                            Linimasa
                          </Button>
                          {canEscalate && row.overall_status === 'pending' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={escalating}
                              onClick={() => void handleEscalate(row.instance_id)}
                            >
                              Eskalasi
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        </>
        )}

        <Modal
          open={Boolean(decisionModal)}
          onClose={() => {
            if (!processingDecision) setDecisionModal(null);
          }}
          title={
            decisionModal?.action === 'approved'
              ? 'Setujui Pengajuan'
              : decisionModal?.action === 'returned'
                ? 'Kembalikan untuk Revisi'
                : 'Tolak Pengajuan'
          }
          ariaLabel="Konfirmasi keputusan persetujuan"
          size="md"
          closeButtonLabel="Tutup dialog keputusan"
          closeOnBackdrop={!processingDecision}
          closeOnEscape={!processingDecision}
          closeDisabled={processingDecision}
        >
          {decisionModal ? (
            <form onSubmit={handleConfirmDecision} className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Pemohon: <strong className="text-foreground">{decisionModal.requesterName}</strong>
              </p>
              {decisionError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                >
                  {decisionError}
                </div>
              ) : null}
              <div className="space-y-1">
                <label htmlFor="admin-decision-note" className="text-xs font-medium text-foreground">
                  Catatan {decisionModal.action === 'approved' ? '(opsional)' : '(wajib min. 3 karakter) *'}
                </label>
                <textarea
                  id="admin-decision-note"
                  rows={3}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground"
                  placeholder="Tulis catatan keputusan…"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={processingDecision}
                  onClick={() => setDecisionModal(null)}
                >
                  Batal
                </Button>
                <Button type="submit" size="sm" disabled={processingDecision}>
                  {processingDecision ? 'Memproses…' : 'Konfirmasi'}
                </Button>
              </div>
            </form>
          ) : null}
        </Modal>

        <Modal
          open={Boolean(historyId)}
          onClose={() => setHistoryId(null)}
          title="Linimasa Keputusan & Eskalasi"
          ariaLabel="Riwayat keputusan dan eskalasi"
          size="lg"
          closeButtonLabel="Tutup linimasa"
        >
          {historyLoading ? (
            <p className="text-xs text-muted-foreground">Memuat riwayat…</p>
          ) : historyRows.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada catatan keputusan.</p>
          ) : (
            <ul className="space-y-2 text-xs max-h-80 overflow-y-auto">
              {historyRows.map((h) => (
                <li key={h.id} className="rounded-lg border border-border p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      Tahap {h.step_order} · {h.step_name} ({h.action})
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatDateID(h.created_at)} {formatTimeInTimezone(h.created_at, activeTimezone)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Aktor: <span className="font-medium text-foreground">{h.actor_name ?? h.actor_profile_id.slice(0, 8)}</span>
                    {h.previous_status || h.new_status
                      ? ` · Transisi: ${h.previous_status ?? '—'} → ${h.new_status ?? '—'}`
                      : ''}
                  </p>
                  {h.acted_via_delegation_id ? (
                    <p className="text-[11px] text-primary">
                      Diproses melalui delegasi aktif
                      {h.on_behalf_of_name ? ` (atas nama ${h.on_behalf_of_name})` : ''}
                    </p>
                  ) : null}
                  {h.note ? <p className="text-muted-foreground">{h.note}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Modal>
      </div>
    </AppShell>
  );
}
