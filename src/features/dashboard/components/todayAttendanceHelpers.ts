import type {
  AttendanceRecord,
  Employee,
  EmployeeSchedule,
  LeaveRequest,
  LeaveType,
} from '@/types/domain';

export type TodayExceptionTab = 'not_present' | 'late' | 'on_leave' | 'present';

export interface HolidayReminderDecisionInput {
  holidaysLoaded: boolean;
  yearHolidayCount: number;
  canConfigureHolidays: boolean;
}

export function shouldShowYearHolidayReminder(
  input: HolidayReminderDecisionInput,
): boolean {
  return Boolean(
    input.holidaysLoaded && input.canConfigureHolidays && input.yearHolidayCount === 0,
  );
}

export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  annual_leave: 'Cuti tahunan',
  sick: 'Sakit',
  permission: 'Izin pribadi',
};

export interface ClassifiedAttendanceEntry {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  departmentName: string;
  attendance: AttendanceRecord;
}

export interface ClassifiedLeaveEntry {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  departmentName: string;
  leave: LeaveRequest;
}

export interface ClassifiedScheduledAbsenceEntry {
  employee: Employee;
  schedule: EmployeeSchedule | null;
  shiftLabel: string | null;
}

export interface TodayAttendanceClassification {
  notCheckedIn: Employee[];
  overdueEntries: ClassifiedScheduledAbsenceEntry[];
  upcomingShift: ClassifiedScheduledAbsenceEntry[];
  dayOff: ClassifiedScheduledAbsenceEntry[];
  late: ClassifiedAttendanceEntry[];
  onLeave: ClassifiedLeaveEntry[];
  present: ClassifiedAttendanceEntry[];
}

export function normalizeWhatsAppPhone(phone: string | null | undefined): string | null {
  if (typeof phone !== 'string') return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return null;
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

export function getNowHHMMInTimezone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || 'Asia/Makassar',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return new Date().toTimeString().slice(0, 5);
  }
}

function formatShiftSummary(schedule: EmployeeSchedule | null | undefined): string | null {
  if (!schedule || schedule.is_day_off || !schedule.shift) return null;
  const rawName = schedule.shift.name?.trim() || 'Shift';
  const name = rawName.toLowerCase().startsWith('shift ') ? rawName : `Shift ${rawName}`;
  const start = schedule.shift.start_time?.slice(0, 5) ?? '';
  const end = schedule.shift.end_time?.slice(0, 5) ?? '';
  return start && end ? `${name} (${start}–${end})` : name;
}

export function classifyTodayAttendance(input: {
  activeEmployees: Employee[];
  todayAttendances: AttendanceRecord[];
  approvedLeavesToday: LeaveRequest[];
  todaySchedules?: EmployeeSchedule[];
  todayIso?: string;
  nowLocalTimeHHMM?: string;
}): TodayAttendanceClassification {
  const empById = new Map<string, Employee>();
  for (const emp of input.activeEmployees) {
    if (emp.status === 'active') {
      empById.set(emp.id, emp);
    }
  }

  const attByEmpId = new Map<string, AttendanceRecord>();
  for (const att of input.todayAttendances) {
    if (!attByEmpId.has(att.employee_id)) {
      attByEmpId.set(att.employee_id, att);
    }
  }

  const leaveByEmpId = new Map<string, LeaveRequest>();
  for (const lv of input.approvedLeavesToday) {
    if (attByEmpId.has(lv.employee_id)) continue;
    if (!leaveByEmpId.has(lv.employee_id)) {
      leaveByEmpId.set(lv.employee_id, lv);
    }
  }

  const scheduleByEmpId = new Map<string, EmployeeSchedule>();
  for (const sched of input.todaySchedules ?? []) {
    if (input.todayIso && sched.work_date && sched.work_date !== input.todayIso) {
      continue;
    }
    if (!scheduleByEmpId.has(sched.employee_id)) {
      scheduleByEmpId.set(sched.employee_id, sched);
    }
  }

  const nowHHMM = input.nowLocalTimeHHMM ?? '23:59';
  const overdueEntries: ClassifiedScheduledAbsenceEntry[] = [];
  const upcomingShift: ClassifiedScheduledAbsenceEntry[] = [];
  const dayOff: ClassifiedScheduledAbsenceEntry[] = [];

  for (const emp of empById.values()) {
    if (attByEmpId.has(emp.id) || leaveByEmpId.has(emp.id)) continue;
    const sched = scheduleByEmpId.get(emp.id) ?? null;

    if (sched?.is_day_off) {
      dayOff.push({ employee: emp, schedule: sched, shiftLabel: 'Libur Shift' });
      continue;
    }

    const shiftStartHHMM = sched?.shift?.start_time?.slice(0, 5) ?? null;
    if (shiftStartHHMM && shiftStartHHMM > nowHHMM) {
      upcomingShift.push({
        employee: emp,
        schedule: sched,
        shiftLabel: formatShiftSummary(sched),
      });
      continue;
    }

    overdueEntries.push({
      employee: emp,
      schedule: sched,
      shiftLabel: formatShiftSummary(sched),
    });
  }

  const byName = (a: ClassifiedScheduledAbsenceEntry, b: ClassifiedScheduledAbsenceEntry) =>
    a.employee.full_name.localeCompare(b.employee.full_name, 'id');
  overdueEntries.sort(byName);
  upcomingShift.sort(byName);
  dayOff.sort(byName);

  const notCheckedIn = overdueEntries.map((entry) => entry.employee);

  const present: ClassifiedAttendanceEntry[] = [];
  const late: ClassifiedAttendanceEntry[] = [];

  for (const [empId, att] of attByEmpId.entries()) {
    if (!empById.has(empId)) continue;
    const emp = empById.get(empId);
    const entry: ClassifiedAttendanceEntry = {
      employeeId: empId,
      employeeName: emp?.full_name ?? att.employee?.full_name ?? '—',
      employeeCode: emp?.employee_code ?? att.employee?.employee_code ?? '—',
      departmentName: emp?.department?.name ?? att.department?.name ?? '—',
      attendance: att,
    };
    present.push(entry);
    if (att.late_minutes > 0) {
      late.push(entry);
    }
  }

  late.sort((a, b) => b.attendance.late_minutes - a.attendance.late_minutes);
  present.sort((a, b) =>
    (b.attendance.check_in_at ?? '').localeCompare(a.attendance.check_in_at ?? ''),
  );

  const onLeave: ClassifiedLeaveEntry[] = [];
  for (const [empId, lv] of leaveByEmpId.entries()) {
    if (!empById.has(empId)) continue;
    const emp = empById.get(empId);
    onLeave.push({
      employeeId: empId,
      employeeName: emp?.full_name ?? lv.employee?.full_name ?? '—',
      employeeCode: emp?.employee_code ?? lv.employee?.employee_code ?? '—',
      departmentName: emp?.department?.name ?? '—',
      leave: lv,
    });
  }
  onLeave.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'id'));

  return { notCheckedIn, overdueEntries, upcomingShift, dayOff, late, onLeave, present };
}
