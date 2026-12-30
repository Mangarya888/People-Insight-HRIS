import * as attendanceCorrectionService from '@/features/attendance/attendanceCorrectionService';
import * as attendanceService from '@/features/attendance/attendanceService';
import * as leaveService from '@/features/leaves/leaveService';
import * as overtimeService from '@/features/overtime/overtimeService';
import * as payrollService from '@/features/payroll/payrollService';
import type {
  AttendanceCorrectionRequest,
  Employee,
  EmployeeTaxProfile,
  LeaveRequest,
  OvertimeRequest,
  PayrollPeriod,
  PayrollRecord,
  SalaryComponent,
} from '@/types/domain';

export interface PayrollReadinessSignals {
  pendingLeaves: LeaveRequest[];
  pendingOvertimes: OvertimeRequest[];
  pendingCorrections: AttendanceCorrectionRequest[];
  incompleteAttendances: { id: string; employee_id: string; work_date: string }[];
}

export interface PayrollReadinessSummary {
  periodMonth: string;
  periodStart: string;
  periodEnd: string;
  pendingLeavesCount: number;
  pendingOvertimeCount: number;
  pendingCorrectionsCount: number;
  totalPendingApprovals: number;
  incompleteCheckoutsCount: number;
  missingBaseSalaryCount: number;
  missingTaxProfileCount: number;
  totalMissingSetupCount: number;
  hasAnyWarning: boolean;
}

export interface NetSalaryVariance {
  previousNet: number;
  previousPeriodMonth: string;
  deltaAmount: number;
  pct: number;
  signedPctLabel: string;
  isAnomaly: boolean;
  direction: 'up' | 'down' | 'flat';
}

async function safeCall<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}

export function resolvePayrollMonthRange(
  monthInput: string,
  fallbackTodayIso: string,
): { periodMonth: string; periodStart: string; periodEnd: string } {
  const validMonth = /^\d{4}-\d{2}$/.test(monthInput.trim())
    ? monthInput.trim()
    : fallbackTodayIso.slice(0, 7);
  const [yStr, mStr] = validMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    periodMonth: validMonth,
    periodStart: `${validMonth}-01`,
    periodEnd: `${validMonth}-${String(lastDay).padStart(2, '0')}`,
  };
}

export async function loadPayrollReadinessSignals(params: {
  periodStart: string;
  periodEnd: string;
  todayIso: string;
}): Promise<PayrollReadinessSignals> {
  const { periodStart, periodEnd, todayIso } = params;
  const [pendingLeaves, pendingOvertimes, pendingCorrections, incompleteAttendances] =
    await Promise.all([
      safeCall(
        () => leaveService.listAdminLeaves({ status: 'pending', page: 1, pageSize: 100 }),
        [] as LeaveRequest[],
      ),
      safeCall(
        () =>
          overtimeService.listAdminOvertimeRequests({
            status: 'pending',
            page: 1,
            pageSize: 100,
          }),
        [] as OvertimeRequest[],
      ),
      safeCall(
        () =>
          attendanceCorrectionService.listAdminAttendanceCorrections({
            status: 'pending',
            page: 1,
            pageSize: 100,
          }),
        [] as AttendanceCorrectionRequest[],
      ),
      safeCall(async () => {
        try {
          return await payrollService.listIncompleteAttendancesInRange(
            periodStart,
            periodEnd,
            todayIso,
          );
        } catch {
          const all = await attendanceService.listAdminAttendances();
          return all
            .filter(
              (a) =>
                a.work_date >= periodStart &&
                a.work_date <= periodEnd &&
                a.work_date < todayIso &&
                Boolean(a.check_in_at) &&
                a.check_out_at == null,
            )
            .map((a) => ({ id: a.id, employee_id: a.employee_id, work_date: a.work_date }));
        }
      }, [] as { id: string; employee_id: string; work_date: string }[]),
    ]);

  return {
    pendingLeaves,
    pendingOvertimes,
    pendingCorrections,
    incompleteAttendances,
  };
}

export function computePayrollReadinessSummary(params: {
  periodStart: string;
  periodEnd: string;
  todayIso: string;
  employees: Employee[];
  salaryComponents: SalaryComponent[];
  taxProfiles: EmployeeTaxProfile[];
  signals: PayrollReadinessSignals;
}): PayrollReadinessSummary {
  const {
    periodStart,
    periodEnd,
    todayIso,
    employees,
    salaryComponents,
    taxProfiles,
    signals,
  } = params;

  const pendingLeavesCount = signals.pendingLeaves.filter(
    (lv) => lv.status === 'pending' && lv.start_date <= periodEnd && lv.end_date >= periodStart,
  ).length;

  const pendingOvertimeCount = signals.pendingOvertimes.filter(
    (ot) => ot.status === 'pending' && ot.work_date >= periodStart && ot.work_date <= periodEnd,
  ).length;

  const pendingCorrectionsCount = signals.pendingCorrections.filter(
    (c) => c.status === 'pending' && c.work_date >= periodStart && c.work_date <= periodEnd,
  ).length;

  const incompleteCheckoutsCount = signals.incompleteAttendances.filter(
    (a) => a.work_date >= periodStart && a.work_date <= periodEnd && a.work_date < todayIso,
  ).length;

  const eligibleActiveEmployees = employees.filter(
    (emp) =>
      emp.status === 'active' &&
      (!emp.hire_date || emp.hire_date <= periodEnd) &&
      (!emp.end_date || emp.end_date >= periodStart),
  );

  const salaryEmployeeIds = new Set(
    salaryComponents
      .filter((sc) => sc.base_salary > 0 && (!sc.effective_from || sc.effective_from <= periodEnd))
      .map((sc) => sc.employee_id),
  );

  const taxProfileEmployeeIds = new Set(taxProfiles.map((tp) => tp.employee_id));

  let missingBaseSalaryCount = 0;
  let missingTaxProfileCount = 0;
  for (const emp of eligibleActiveEmployees) {
    if (!salaryEmployeeIds.has(emp.id)) {
      missingBaseSalaryCount += 1;
    }
    if (!taxProfileEmployeeIds.has(emp.id)) {
      missingTaxProfileCount += 1;
    }
  }

  const totalPendingApprovals =
    pendingLeavesCount + pendingOvertimeCount + pendingCorrectionsCount;
  const totalMissingSetupCount = missingBaseSalaryCount + missingTaxProfileCount;
  const hasAnyWarning =
    totalPendingApprovals > 0 ||
    incompleteCheckoutsCount > 0 ||
    totalMissingSetupCount > 0;

  return {
    periodMonth: periodStart.slice(0, 7),
    periodStart,
    periodEnd,
    pendingLeavesCount,
    pendingOvertimeCount,
    pendingCorrectionsCount,
    totalPendingApprovals,
    incompleteCheckoutsCount,
    missingBaseSalaryCount,
    missingTaxProfileCount,
    totalMissingSetupCount,
    hasAnyWarning,
  };
}

export function findPreviousFinalizedPeriod(
  periods: PayrollPeriod[],
  targetPeriodStart: string,
): PayrollPeriod | null {
  const candidates = periods
    .filter((p) => p.status === 'finalized' && p.period_start < targetPeriodStart)
    .sort((a, b) => b.period_start.localeCompare(a.period_start));
  return candidates[0] ?? null;
}

export function buildPreviousNetMap(
  previousRecords: PayrollRecord[],
  previousPeriodMonth: string,
): Map<string, { net: number; periodMonth: string }> {
  const map = new Map<string, { net: number; periodMonth: string }>();
  for (const rec of previousRecords) {
    if (rec.employee_id) {
      map.set(rec.employee_id, { net: rec.net, periodMonth: previousPeriodMonth });
    }
    if (rec.employee_code_snapshot) {
      map.set(`code:${rec.employee_code_snapshot}`, {
        net: rec.net,
        periodMonth: previousPeriodMonth,
      });
    }
  }
  return map;
}

export function computeNetSalaryVariance(
  currentNet: number,
  previousEntry: { net: number; periodMonth: string } | null | undefined,
): NetSalaryVariance | null {
  if (!previousEntry || !Number.isFinite(previousEntry.net) || previousEntry.net <= 0) {
    return null;
  }
  const deltaAmount = currentNet - previousEntry.net;
  const rawPct = (deltaAmount / previousEntry.net) * 100;
  const pct = Number(rawPct.toFixed(1));
  const absFormatted = Math.abs(pct).toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const sign = pct > 0 ? '+' : pct < 0 ? '-' : '';
  const direction: 'up' | 'down' | 'flat' = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return {
    previousNet: previousEntry.net,
    previousPeriodMonth: previousEntry.periodMonth,
    deltaAmount,
    pct,
    signedPctLabel: `${sign}${absFormatted}%`,
    isAnomaly: Math.abs(rawPct) > 20,
    direction,
  };
}
