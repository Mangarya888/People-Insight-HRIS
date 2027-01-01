import type { CorrectionType, LeaveType, ManagerLeaveRequest } from '@/types/domain';

export type QueueDomain = 'engine' | 'leave' | 'overtime' | 'correction' | 'history';

export interface ReviewModalState {
  domain: QueueDomain;
  id: string;
  stepId?: string;
  employeeName: string;
  decision: 'approved' | 'returned' | 'rejected';
  expectedUpdatedAt?: string;
}

export const INBOX_LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  annual_leave: 'Cuti tahunan',
  sick: 'Sakit',
  permission: 'Izin pribadi',
};

export const INBOX_CORRECTION_TYPE_LABELS: Record<CorrectionType, string> = {
  missing_checkin: 'Lupa Check-in',
  missing_checkout: 'Lupa Check-out',
  incorrect_checkin: 'Koreksi Jam Masuk',
  incorrect_checkout: 'Koreksi Jam Pulang',
  both_times: 'Koreksi Masuk & Pulang',
};

export type LeaveWithOptionalMeta = ManagerLeaveRequest & {
  department_id?: string | null;
  department_name?: string | null;
  remaining_balance?: number | null;
};

export function countLeaveWorkingDaysIso(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  let count = 0;
  for (let ts = start; ts <= end; ts += 86_400_000) {
    const day = new Date(ts).getUTCDay();
    if (day >= 1 && day <= 5) count += 1;
  }
  return count;
}

export function countSameDepartmentLeaveOverlaps(
  targetLeave: LeaveWithOptionalMeta,
  allLeaves: readonly LeaveWithOptionalMeta[],
  deptByLeaveId?: ReadonlyMap<string, string>,
  deptByEmployeeCode?: ReadonlyMap<string, string>,
): number {
  const resolveDept = (lv: LeaveWithOptionalMeta): string | null =>
    lv.department_id ??
    lv.department_name ??
    deptByLeaveId?.get(lv.id) ??
    deptByEmployeeCode?.get(lv.employee_code) ??
    null;

  const targetDept = resolveDept(targetLeave);
  const collidingEmployees = new Set<string>();

  for (const other of allLeaves) {
    if (other.id === targetLeave.id) continue;
    if (other.employee_id === targetLeave.employee_id) continue;
    if (other.status !== 'pending' && other.status !== 'approved') continue;
    if (other.start_date > targetLeave.end_date || other.end_date < targetLeave.start_date) {
      continue;
    }
    const otherDept = resolveDept(other);
    if (targetDept && otherDept && targetDept !== otherDept) {
      continue;
    }
    collidingEmployees.add(other.employee_id);
  }

  return collidingEmployees.size;
}
