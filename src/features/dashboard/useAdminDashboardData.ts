import * as React from 'react';
import {
  getGroupWorkforceHeadcount,
  getHrAnalytics,
  type GroupWorkforceHeadcountRow,
  type HrAnalyticsResponse,
  refreshAttendanceFacts,
} from '@/features/analytics/analyticsService';
import { getApprovalMonitoring } from '@/features/approvals/approvalEngineService';
import { listAdminAttendanceCorrections } from '@/features/attendance/attendanceCorrectionService';
import * as attendanceService from '@/features/attendance/attendanceService';
import { listAdminAttendances } from '@/features/attendance/attendanceService';
import { listEmployees } from '@/features/employees/employeeService';
import { listAdminLeaves } from '@/features/leaves/leaveService';
import { listAdminOvertimeRequests } from '@/features/overtime/overtimeService';
import * as payrollService from '@/features/payroll/payrollService';
import * as companyHolidayService from '@/features/workforce/companyHolidayService';
import * as workforceService from '@/features/workforce/workforceService';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import { formatDateID } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { getTodayInTimezoneISO } from '@/lib/geo';
import { isSupabaseConfigured } from '@/lib/supabase';
import type {
  AttendanceRecord,
  CompanyHoliday,
  Employee,
  EmployeeSchedule,
  LeaveRequest,
} from '@/types/domain';

export interface QuickStartMilestones {
  hasOffice: boolean;
  hasEmployees: boolean;
  hasSalaryComponents: boolean;
  hasPayrollOrAnalytics: boolean;
}

export function areAllQuickStartMilestonesComplete(m: QuickStartMilestones): boolean {
  return Boolean(m.hasOffice && m.hasEmployees && m.hasSalaryComponents && m.hasPayrollOrAnalytics);
}

function readGuidePref(key: string): '0' | '1' | null {
  try {
    const val = window.localStorage.getItem(key);
    return val === '0' || val === '1' ? val : null;
  } catch {
    return null;
  }
}

export interface AdminDashboardPermissions {
  canViewEmployees: boolean;
  canViewOrg: boolean;
  canViewAttendance: boolean;
  canViewLeaves: boolean;
  canViewOvertime: boolean;
  canViewCorrections: boolean;
  canViewMonitoring: boolean;
  canViewReports: boolean;
  canViewPayroll?: boolean;
  hasCompanyWorkHours?: boolean;
}

export function useAdminDashboardData(
  activeCompanyId: string | null | undefined,
  activeTimezone: string,
  perms: AdminDashboardPermissions,
) {
  const {
    canViewEmployees,
    canViewOrg,
    canViewAttendance,
    canViewLeaves,
    canViewOvertime,
    canViewCorrections,
    canViewMonitoring,
    canViewReports,
    canViewPayroll = false,
    hasCompanyWorkHours = false,
  } = perms;

  const todayLocal = React.useMemo(() => getTodayInTimezoneISO(activeTimezone), [activeTimezone]);
  const currentYear = Number(todayLocal.slice(0, 4)) || new Date().getFullYear();
  const monthStart = `${todayLocal.slice(0, 7)}-01`;

  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [activeEmployeesList, setActiveEmployeesList] = React.useState<Employee[]>([]);
  const [totalEmployees, setTotalEmployees] = React.useState(0);
  const [todayAttendances, setTodayAttendances] = React.useState<AttendanceRecord[]>([]);
  const [todaySchedules, setTodaySchedules] = React.useState<EmployeeSchedule[]>([]);
  const [todayHoliday, setTodayHoliday] = React.useState<CompanyHoliday | null>(null);
  const [currentYearHolidayCount, setCurrentYearHolidayCount] = React.useState(0);
  const [yearHolidaysLoaded, setYearHolidaysLoaded] = React.useState(false);
  const [hasOfficeConfigured, setHasOfficeConfigured] = React.useState(hasCompanyWorkHours);
  const [hasSalaryComponents, setHasSalaryComponents] = React.useState(false);
  const [hasPayrollPeriods, setHasPayrollPeriods] = React.useState(false);
  const [pendingLeaves, setPendingLeaves] = React.useState<LeaveRequest[]>([]);
  const [approvedLeavesToday, setApprovedLeavesToday] = React.useState<LeaveRequest[]>([]);
  const [pendingOvertimeCount, setPendingOvertimeCount] = React.useState(0);
  const [pendingCorrectionCount, setPendingCorrectionCount] = React.useState(0);
  const [overdueSlaCount, setOverdueSlaCount] = React.useState(0);
  const [analytics, setAnalytics] = React.useState<HrAnalyticsResponse | null>(null);
  const [headcountRows, setHeadcountRows] = React.useState<GroupWorkforceHeadcountRow[]>([]);

  const guideStorageKey = `pi_hr_quickstart_dismissed_${activeCompanyId ?? 'default'}`;
  const [guidePref, setGuidePref] = React.useState<'0' | '1' | null>(() =>
    readGuidePref(guideStorageKey),
  );

  React.useEffect(() => {
    setGuidePref(readGuidePref(guideStorageKey));
  }, [guideStorageKey]);

  const handleToggleGuide = (dismiss: boolean) => {
    const nextPref: '0' | '1' = dismiss ? '1' : '0';
    setGuidePref(nextPref);
    try {
      window.localStorage.setItem(guideStorageKey, nextPref);
    } catch {
      // Ignore storage quota / private mode restrictions
    }
  };

  async function safeOptionalCall<T>(
    enabled: boolean,
    run: () => Promise<T>,
    fallback: T,
  ): Promise<T> {
    if (!enabled) return fallback;
    try {
      return await run();
    } catch {
      return fallback;
    }
  }

  // Non-blocking fail-silent loader for cross-module pending counts & SLA alerts
  const loadCrossModulePending = React.useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const [otRes, corrRes, slaRes, schedRes, officeRes, salRes, payPerRes, holRes] =
      await Promise.allSettled([
        safeOptionalCall(
          canViewOvertime,
          () => listAdminOvertimeRequests({ status: 'pending' }),
          [],
        ),
        safeOptionalCall(
          canViewCorrections,
          () => listAdminAttendanceCorrections({ status: 'pending' }),
          [],
        ),
        safeOptionalCall(
          canViewMonitoring,
          () => getApprovalMonitoring({ status: 'pending', onlyOverdue: true }),
          [],
        ),
        safeOptionalCall(
          canViewAttendance,
          () =>
            workforceService.listEmployeeSchedules({
              startDate: todayLocal,
              endDate: todayLocal,
            }),
          [] as EmployeeSchedule[],
        ),
        safeOptionalCall(
          canViewAttendance,
          () => attendanceService.getActiveOffice(),
          null,
        ),
        safeOptionalCall(
          canViewPayroll,
          () => payrollService.listSalaryComponents(),
          [],
        ),
        safeOptionalCall(
          canViewPayroll,
          () => payrollService.listPayrollPeriods(),
          [],
        ),
        safeOptionalCall(
          canViewAttendance || canViewLeaves,
          () =>
            companyHolidayService.listCompanyHolidays({
              year: currentYear,
              onlyActive: true,
            }),
          null as CompanyHoliday[] | null,
        ),
      ]);

    if (otRes.status === 'fulfilled') {
      setPendingOvertimeCount(otRes.value.filter((o) => o.status === 'pending').length);
    }
    if (corrRes.status === 'fulfilled') {
      setPendingCorrectionCount(corrRes.value.filter((c) => c.status === 'pending').length);
    }
    if (slaRes.status === 'fulfilled') {
      setOverdueSlaCount(slaRes.value.filter((row) => row.is_overdue).length);
    }
    if (schedRes.status === 'fulfilled') {
      setTodaySchedules(Array.isArray(schedRes.value) ? schedRes.value : []);
    }
    if (officeRes.status === 'fulfilled') {
      setHasOfficeConfigured(Boolean(officeRes.value) || hasCompanyWorkHours);
    }
    if (salRes.status === 'fulfilled') {
      setHasSalaryComponents(Array.isArray(salRes.value) && salRes.value.length > 0);
    }
    if (payPerRes.status === 'fulfilled') {
      setHasPayrollPeriods(Array.isArray(payPerRes.value) && payPerRes.value.length > 0);
    }
    if (holRes.status === 'fulfilled' && Array.isArray(holRes.value)) {
      const yearHolidays = holRes.value;
      setTodayHoliday(yearHolidays.find((h) => h.holiday_date === todayLocal) ?? null);
      setCurrentYearHolidayCount(yearHolidays.length);
      setYearHolidaysLoaded(true);
    }
  }, [
    canViewOvertime,
    canViewCorrections,
    canViewMonitoring,
    canViewAttendance,
    canViewLeaves,
    canViewPayroll,
    hasCompanyWorkHours,
    todayLocal,
    currentYear,
  ]);

  const loadAll = React.useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setErrorMsg(null);
      }
      // Trigger secondary cross-module counts in parallel without blocking primary render
      void loadCrossModulePending();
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
          setActiveEmployeesList(emps.value.filter((e) => e.status === 'active'));
        }
        if (atts.status === 'fulfilled') {
          setTodayAttendances(atts.value);
        }
        if (leaves.status === 'fulfilled') {
          setPendingLeaves(leaves.value.filter((l) => l.status === 'pending'));
          setApprovedLeavesToday(
            leaves.value.filter(
              (l) =>
                l.status === 'approved' && l.start_date <= todayLocal && l.end_date >= todayLocal,
            ),
          );
        }
        if (ana.status === 'fulfilled') {
          setAnalytics(ana.value);
        }
        if (hc.status === 'fulfilled') {
          setHeadcountRows(hc.value);
        }
        setLastUpdatedAt(new Date().toISOString());
      } catch (err) {
        if (!silent) {
          setErrorMsg(mapFriendlyError(err, 'Gagal memuat ringkasan.'));
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [
      activeCompanyId,
      todayLocal,
      monthStart,
      canViewEmployees,
      canViewOrg,
      canViewAttendance,
      canViewLeaves,
      canViewReports,
      loadCrossModulePending,
    ],
  );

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

  const milestonesComplete = areAllQuickStartMilestonesComplete({
    hasOffice: hasOfficeConfigured || hasCompanyWorkHours,
    hasEmployees: activeEmployeesList.length > 0,
    hasSalaryComponents,
    hasPayrollOrAnalytics:
      hasPayrollPeriods ||
      (analytics?.kpis.present_days ?? 0) > 0 ||
      todayAttendances.length > 0,
  });

  const autoCollapseGuide =
    !loading &&
    (milestonesComplete || (activeEmployeesList.length > 0 && todayAttendances.length > 0));
  const isGuideCollapsed = guidePref === '1' || (guidePref === null && autoCollapseGuide);

  const totalPendingCount =
    pendingLeaves.length + pendingOvertimeCount + pendingCorrectionCount;

  return {
    todayLocal,
    currentYear,
    monthStart,
    loading,
    refreshing,
    lastUpdatedAt,
    errorMsg,
    activeEmployeesList,
    totalEmployees,
    todayAttendances,
    todaySchedules,
    todayHoliday,
    currentYearHolidayCount,
    yearHolidaysLoaded,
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
  };
}
