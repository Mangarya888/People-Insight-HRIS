import type { Employee, EmployeeSchedule } from '@/types/domain';

export interface WeekDayColumn {
  dateIso: string;
  dayShort: string;
  dayNum: string;
  isWeekend: boolean;
}

export interface StandbyReplacementCandidate {
  employee: Employee;
  availabilityLabel: 'Libur' | 'Belum dijadwalkan';
}

const DAY_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const baseMs = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(baseMs)) return isoDate.slice(0, 10);
  const next = new Date(baseMs + deltaDays * 86_400_000);
  return next.toISOString().slice(0, 10);
}

/**
 * Returns the ISO date (YYYY-MM-DD) of Monday (ISO weekday 1) for the week containing anchorIso.
 */
export function getMondayOfIsoWeek(anchorIso: string): string {
  const baseMs = Date.parse(`${anchorIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(baseMs)) return anchorIso.slice(0, 10);
  const utcDay = new Date(baseMs).getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  return shiftIsoDateDays(anchorIso.slice(0, 10), offsetToMonday);
}

export function getWeekDaysMonToSun(anchorIso: string): WeekDayColumn[] {
  const mondayIso = getMondayOfIsoWeek(anchorIso);
  const cols: WeekDayColumn[] = [];
  for (let i = 0; i < 7; i += 1) {
    const dateIso = shiftIsoDateDays(mondayIso, i);
    const d = new Date(`${dateIso}T00:00:00Z`);
    const utcDay = d.getUTCDay();
    const dayNum = `${String(d.getUTCDate()).padStart(2, '0')}/${String(
      d.getUTCMonth() + 1,
    ).padStart(2, '0')}`;
    cols.push({
      dateIso,
      dayShort: DAY_SHORT_ID[utcDay] ?? 'Sen',
      dayNum,
      isWeekend: utcDay === 0 || utcDay === 6,
    });
  }
  return cols;
}

export function isNightShiftSchedule(schedule: EmployeeSchedule | null | undefined): boolean {
  if (!schedule || schedule.is_day_off || !schedule.shift) return false;
  if (schedule.shift.is_overnight) return true;
  const startHHMM = schedule.shift.start_time?.slice(0, 5) ?? '';
  return startHHMM >= '18:00';
}

/**
 * Suggests same-department active employees who are day-off or unscheduled on targetDateIso
 * and did NOT work a night/overnight shift the previous day.
 */
export function findStandbyReplacements(input: {
  targetEmployeeId: string;
  targetDateIso: string;
  employees: Employee[];
  schedules: EmployeeSchedule[];
}): StandbyReplacementCandidate[] {
  const { targetEmployeeId, targetDateIso, employees, schedules } = input;
  if (!targetEmployeeId || !targetDateIso) return [];

  const targetEmp = employees.find((e) => e.id === targetEmployeeId);
  if (!targetEmp) return [];

  const dateKey = targetDateIso.slice(0, 10);
  const yesterdayKey = shiftIsoDateDays(dateKey, -1);

  const todaySchedByEmp = new Map<string, EmployeeSchedule>();
  const yesterdaySchedByEmp = new Map<string, EmployeeSchedule>();

  for (const s of schedules) {
    const wDate = s.work_date.slice(0, 10);
    if (wDate === dateKey && !todaySchedByEmp.has(s.employee_id)) {
      todaySchedByEmp.set(s.employee_id, s);
    } else if (wDate === yesterdayKey && !yesterdaySchedByEmp.has(s.employee_id)) {
      yesterdaySchedByEmp.set(s.employee_id, s);
    }
  }

  const candidates: StandbyReplacementCandidate[] = [];

  for (const emp of employees) {
    if (emp.status !== 'active') continue;
    if (emp.id === targetEmp.id) continue;
    if (emp.department_id !== targetEmp.department_id) continue;

    const todaySched = todaySchedByEmp.get(emp.id) ?? null;
    if (todaySched && !todaySched.is_day_off) {
      continue;
    }

    const yesterdaySched = yesterdaySchedByEmp.get(emp.id) ?? null;
    if (isNightShiftSchedule(yesterdaySched)) {
      continue;
    }

    candidates.push({
      employee: emp,
      availabilityLabel: todaySched?.is_day_off ? 'Libur' : 'Belum dijadwalkan',
    });
  }

  return candidates.sort((a, b) => {
    if (a.availabilityLabel !== b.availabilityLabel) {
      return a.availabilityLabel === 'Libur' ? -1 : 1;
    }
    return a.employee.full_name.localeCompare(b.employee.full_name, 'id');
  });
}
