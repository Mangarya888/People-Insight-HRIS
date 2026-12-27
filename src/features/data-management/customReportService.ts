import type {
  RawContractExpiryRow,
  RawEmployeeExpiryRow,
} from '@/features/analytics/analyticsBiHelpers';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { addDaysISO, formatTimeInTimezone } from '@/lib/geo';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export interface DailyExceptionEmployeeInput {
  id: string;
  employee_code: string;
  full_name: string;
  department_id: string | null;
  department?: { name: string } | { name: string }[] | null;
  hire_date: string;
  end_date: string | null;
  status: 'active' | 'inactive';
}

export interface DailyExceptionAttendanceInput {
  employee_id: string;
  work_date: string;
  check_in_at: string | null;
  late_minutes: number;
}

export interface DailyExceptionLeaveInput {
  employee_id: string;
  start_date: string;
  end_date: string;
}

export interface DailyAttendanceExceptionRow {
  work_date: string;
  employee_code: string;
  full_name: string;
  department_name: string;
  exception_type: 'Belum Hadir' | 'Terlambat';
  check_in_local: string;
  late_minutes: number;
}

export interface ContractExpiryEmployeeInput extends RawEmployeeExpiryRow {
  department_id?: string | null;
}

export interface ContractExpiryReportRow {
  employee_code: string;
  full_name: string;
  department_name: string;
  contract_type_label: string;
  contract_number: string;
  end_date: string;
  days_remaining: number;
}

const CONTRACT_TYPE_LABELS: Record<
  'permanent' | 'contract' | 'intern' | 'probation',
  string
> = {
  probation: 'Probation',
  contract: 'Kontrak',
  intern: 'Magang',
  permanent: 'Tetap',
};

const MAX_EXCEPTION_RANGE_DAYS = 62;

function extractDepartmentName(
  dept: { name: string } | { name: string }[] | null | undefined,
): string {
  if (!dept) return 'Tanpa Departemen';
  if (Array.isArray(dept)) return dept[0]?.name || 'Tanpa Departemen';
  return dept.name || 'Tanpa Departemen';
}

function enumerateIsoDates(startIso: string, endIso: string): string[] {
  const start = new Date(`${startIso.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${endIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return [];
  }
  const dates: string[] = [];
  const cursor = new Date(start.getTime());
  while (cursor <= end && dates.length < MAX_EXCEPTION_RANGE_DAYS) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function isWeekdayIso(isoDate: string): boolean {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  const day = d.getUTCDay();
  return day !== 0 && day !== 6;
}

function daysBetweenIso(fromIso: string, toIso: string): number | null {
  const fromMs = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const toMs = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return null;
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * Pure builder for Daily Attendance Exceptions report (Belum Hadir & Terlambat).
 * Privacy-safe: excludes raw GPS coordinates, photos, and sensitive medical leave reasons.
 */
export function buildDailyAttendanceExceptionRows(input: {
  employees: DailyExceptionEmployeeInput[];
  attendances: DailyExceptionAttendanceInput[];
  approvedLeaves: DailyExceptionLeaveInput[];
  startDate?: string | null;
  endDate?: string | null;
  departmentId?: string | null;
  timezone: string;
  todayIso: string;
}): DailyAttendanceExceptionRow[] {
  const safeToday = input.todayIso.slice(0, 10);
  const rawStart = (input.startDate || safeToday).slice(0, 10);
  const rawEnd = (input.endDate || safeToday).slice(0, 10);
  const effectiveEnd = rawEnd > safeToday ? safeToday : rawEnd;
  const effectiveStart = rawStart > effectiveEnd ? effectiveEnd : rawStart;

  const activeEmployees = input.employees.filter(
    (emp) =>
      emp.status === 'active' &&
      (!input.departmentId || emp.department_id === input.departmentId),
  );

  if (activeEmployees.length === 0) return [];

  // Map attendance by `${employee_id}::${work_date}`
  const attendanceMap = new Map<string, DailyExceptionAttendanceInput>();
  for (const att of input.attendances) {
    const key = `${att.employee_id}::${att.work_date.slice(0, 10)}`;
    if (!attendanceMap.has(key)) {
      attendanceMap.set(key, att);
    }
  }

  // Group approved leaves by employee_id
  const leavesByEmp = new Map<string, DailyExceptionLeaveInput[]>();
  for (const lv of input.approvedLeaves) {
    const list = leavesByEmp.get(lv.employee_id) ?? [];
    list.push(lv);
    leavesByEmp.set(lv.employee_id, list);
  }

  const dates = enumerateIsoDates(effectiveStart, effectiveEnd);
  const rows: DailyAttendanceExceptionRow[] = [];

  for (const dateIso of dates) {
    const weekday = isWeekdayIso(dateIso);
    for (const emp of activeEmployees) {
      if (emp.hire_date && emp.hire_date.slice(0, 10) > dateIso) continue;
      if (emp.end_date && emp.end_date.slice(0, 10) < dateIso) continue;

      const att = attendanceMap.get(`${emp.id}::${dateIso}`);
      if (att) {
        if ((att.late_minutes ?? 0) > 0) {
          rows.push({
            work_date: dateIso,
            employee_code: emp.employee_code,
            full_name: emp.full_name,
            department_name: extractDepartmentName(emp.department),
            exception_type: 'Terlambat',
            check_in_local: att.check_in_at
              ? formatTimeInTimezone(att.check_in_at, input.timezone)
              : '—',
            late_minutes: att.late_minutes,
          });
        }
        continue;
      }

      if (!weekday) continue;

      const empLeaves = leavesByEmp.get(emp.id) ?? [];
      const onApprovedLeave = empLeaves.some(
        (lv) => lv.start_date.slice(0, 10) <= dateIso && lv.end_date.slice(0, 10) >= dateIso,
      );
      if (onApprovedLeave) continue;

      rows.push({
        work_date: dateIso,
        employee_code: emp.employee_code,
        full_name: emp.full_name,
        department_name: extractDepartmentName(emp.department),
        exception_type: 'Belum Hadir',
        check_in_local: '—',
        late_minutes: 0,
      });
    }
  }

  return rows.sort((a, b) => {
    if (b.work_date !== a.work_date) return b.work_date.localeCompare(a.work_date);
    if (a.exception_type !== b.exception_type) {
      return a.exception_type === 'Belum Hadir' ? -1 : 1;
    }
    if (b.late_minutes !== a.late_minutes) return b.late_minutes - a.late_minutes;
    return a.full_name.localeCompare(b.full_name, 'id-ID');
  });
}

/**
 * Pure builder for Contract & Probation Expiry Schedule report.
 * Merges active employee_contracts.valid_to with employees.end_date fallback.
 */
export function buildContractExpiryReportRows(input: {
  contracts: RawContractExpiryRow[];
  employees: ContractExpiryEmployeeInput[];
  startDate?: string | null;
  endDate?: string | null;
  departmentId?: string | null;
  todayIso: string;
}): ContractExpiryReportRow[] {
  const safeToday = input.todayIso.slice(0, 10);
  const defaultMonthStart = `${safeToday.slice(0, 7)}-01`;
  const hasStart = Boolean(input.startDate?.trim());
  const hasEnd = Boolean(input.endDate?.trim());
  const isUntouchedDefaultRange =
    hasStart &&
    hasEnd &&
    input.startDate!.slice(0, 10) === defaultMonthStart &&
    input.endDate!.slice(0, 10) === safeToday;

  let windowStart: string;
  let windowEnd: string;
  if ((!hasStart && !hasEnd) || isUntouchedDefaultRange) {
    windowStart = safeToday;
    windowEnd = addDaysISO(safeToday, 60);
  } else {
    windowStart = (input.startDate || safeToday).slice(0, 10);
    windowEnd = (input.endDate || addDaysISO(windowStart, 60)).slice(0, 10);
  }

  const filteredEmployees = input.employees.filter(
    (emp) => !input.departmentId || emp.department_id === input.departmentId,
  );
  const empMap = new Map<string, ContractExpiryEmployeeInput>();
  for (const emp of filteredEmployees) {
    empMap.set(emp.id, emp);
  }

  const byEmployee = new Map<string, ContractExpiryReportRow>();

  for (const c of input.contracts) {
    if (c.status !== 'active' || !c.valid_to) continue;
    const emp = empMap.get(c.employee_id);
    if (!emp) continue;
    const endIso = c.valid_to.slice(0, 10);
    if (endIso < windowStart || endIso > windowEnd) continue;
    const daysRemaining = daysBetweenIso(safeToday, endIso);
    if (daysRemaining === null) continue;

    const existing = byEmployee.get(emp.id);
    if (!existing || endIso < existing.end_date) {
      byEmployee.set(emp.id, {
        employee_code: emp.employee_code,
        full_name: emp.full_name,
        department_name: extractDepartmentName(emp.department),
        contract_type_label: CONTRACT_TYPE_LABELS[c.contract_type] ?? c.contract_type,
        contract_number: c.contract_number || '—',
        end_date: endIso,
        days_remaining: daysRemaining,
      });
    }
  }

  for (const emp of filteredEmployees) {
    if (!emp.end_date) continue;
    const endIso = emp.end_date.slice(0, 10);
    if (endIso < windowStart || endIso > windowEnd) continue;
    const daysRemaining = daysBetweenIso(safeToday, endIso);
    if (daysRemaining === null) continue;

    const existing = byEmployee.get(emp.id);
    if (!existing || endIso < existing.end_date) {
      byEmployee.set(emp.id, {
        employee_code: emp.employee_code,
        full_name: emp.full_name,
        department_name: extractDepartmentName(emp.department),
        contract_type_label: CONTRACT_TYPE_LABELS[emp.employment_type] ?? emp.employment_type,
        contract_number: '—',
        end_date: endIso,
        days_remaining: daysRemaining,
      });
    }
  }

  return Array.from(byEmployee.values()).sort((a, b) => {
    if (a.end_date !== b.end_date) return a.end_date.localeCompare(b.end_date);
    return a.full_name.localeCompare(b.full_name, 'id-ID');
  });
}

export async function runDailyAttendanceExceptionsReport(params: {
  startDate?: string | null;
  endDate?: string | null;
  departmentId?: string | null;
  companyId?: string | null;
  timezone: string;
  todayIso: string;
}): Promise<Record<string, unknown>[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const safeToday = params.todayIso.slice(0, 10);
  const effectiveStart = (params.startDate || safeToday).slice(0, 10);
  const rawEnd = (params.endDate || safeToday).slice(0, 10);
  const effectiveEnd = rawEnd > safeToday ? safeToday : rawEnd;
  const normalizedCompanyId = typeof params.companyId === 'string' ? params.companyId.trim() : '';

  let empQuery = supabase
    .from('employees')
    .select(
      'id, employee_code, full_name, department_id, hire_date, end_date, status, department:departments!employees_department_id_fkey(name)',
    )
    .eq('status', 'active');

  // Privacy-safe projection: strictly NO GPS coordinates, NO photo paths
  let attQuery = supabase
    .from('attendances')
    .select('employee_id, work_date, check_in_at, late_minutes')
    .gte('work_date', effectiveStart)
    .lte('work_date', effectiveEnd);

  // Privacy-safe projection: strictly NO medical reason or evidence_path
  let leaveQuery = supabase
    .from('leave_requests')
    .select('employee_id, start_date, end_date')
    .eq('status', 'approved')
    .lte('start_date', effectiveEnd)
    .gte('end_date', effectiveStart);

  if (normalizedCompanyId) {
    empQuery = empQuery.eq('company_id', normalizedCompanyId);
    attQuery = attQuery.eq('company_id', normalizedCompanyId);
    leaveQuery = leaveQuery.eq('company_id', normalizedCompanyId);
  }
  if (params.departmentId) {
    empQuery = empQuery.eq('department_id', params.departmentId);
  }

  const [empRes, attRes, leaveRes] = await Promise.all([empQuery, attQuery, leaveQuery]);
  if (empRes.error) throw new Error(mapFriendlyError(empRes.error));
  if (attRes.error) throw new Error(mapFriendlyError(attRes.error));

  const employees = (empRes.data ?? []) as unknown as DailyExceptionEmployeeInput[];
  const attendances = (attRes.data ?? []) as unknown as DailyExceptionAttendanceInput[];
  // Fail-silent if user lacks leave.view while holding attendance.view
  const approvedLeaves = leaveRes.error
    ? []
    : ((leaveRes.data ?? []) as unknown as DailyExceptionLeaveInput[]);

  const rows = buildDailyAttendanceExceptionRows({
    employees,
    attendances,
    approvedLeaves,
    startDate: effectiveStart,
    endDate: effectiveEnd,
    departmentId: params.departmentId,
    timezone: params.timezone,
    todayIso: safeToday,
  });

  return rows as unknown as Record<string, unknown>[];
}

export async function runContractExpiryReport(params: {
  startDate?: string | null;
  endDate?: string | null;
  departmentId?: string | null;
  companyId?: string | null;
  todayIso: string;
}): Promise<Record<string, unknown>[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  try {
    const normalizedCompanyId = typeof params.companyId === 'string' ? params.companyId.trim() : '';

    let contractQuery = supabase
      .from('employee_contracts')
      .select('id, employee_id, contract_number, contract_type, status, valid_from, valid_to')
      .eq('status', 'active')
      .not('valid_to', 'is', null);

    let empQuery = supabase
      .from('employees')
      .select(
        'id, employee_code, full_name, department_id, employment_type, end_date, department:departments!employees_department_id_fkey(name)',
      )
      .eq('status', 'active');

    if (normalizedCompanyId) {
      contractQuery = contractQuery.eq('company_id', normalizedCompanyId);
      empQuery = empQuery.eq('company_id', normalizedCompanyId);
    }
    if (params.departmentId) {
      empQuery = empQuery.eq('department_id', params.departmentId);
    }

    const [contractsRes, employeesRes] = await Promise.all([contractQuery, empQuery]);
    if (employeesRes.error) return [];

    const employees = (employeesRes.data ?? []) as unknown as ContractExpiryEmployeeInput[];
    const contracts = contractsRes.error
      ? []
      : ((contractsRes.data ?? []) as unknown as RawContractExpiryRow[]);

    const rows = buildContractExpiryReportRows({
      contracts,
      employees,
      startDate: params.startDate,
      endDate: params.endDate,
      departmentId: params.departmentId,
      todayIso: params.todayIso,
    });

    return rows as unknown as Record<string, unknown>[];
  } catch {
    return [];
  }
}
