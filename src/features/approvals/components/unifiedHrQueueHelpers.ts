import { processApprovalAction } from '@/features/approvals/approvalEngineService';
import * as attendanceCorrectionService from '@/features/attendance/attendanceCorrectionService';
import * as leaveService from '@/features/leaves/leaveService';
import * as overtimeService from '@/features/overtime/overtimeService';
import { formatDateID } from '@/lib/format';
import type {
  AttendanceCorrectionRequest,
  Department,
  Employee,
  LeaveRequest,
  OvertimeRequest,
} from '@/types/domain';

export type UnifiedHrModule = 'leave' | 'overtime' | 'attendance_correction';

export interface UnifiedHrQueueItem {
  key: string;
  id: string;
  module: UnifiedHrModule;
  moduleLabel: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  departmentName: string | null;
  dateLabel: string;
  durationLabel: string;
  reason: string;
  approvalInstanceId: string | null;
  collisionCount: number;
  createdAt: string;
  updatedAt?: string;
}

const LEAVE_LABELS: Record<string, string> = {
  annual_leave: 'Cuti Tahunan',
  sick: 'Sakit',
  permission: 'Izin Pribadi',
};

const CORRECTION_LABELS: Record<string, string> = {
  missing_checkin: 'Lupa Check-in',
  missing_checkout: 'Lupa Check-out',
  incorrect_checkin: 'Ubah Jam Masuk',
  incorrect_checkout: 'Ubah Jam Pulang',
  both_times: 'Koreksi Masuk & Pulang',
};

function countWorkingDaysSimple(startIso: string, endIso: string): number {
  const s = Date.parse(`${startIso.slice(0, 10)}T00:00:00Z`);
  const e = Date.parse(`${endIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  let days = 0;
  for (let ts = s; ts <= e; ts += 86_400_000) {
    const d = new Date(ts).getUTCDay();
    if (d >= 1 && d <= 5) days += 1;
  }
  return days;
}

export function buildUnifiedHrActionQueue(input: {
  leaves: LeaveRequest[];
  overtimes: OvertimeRequest[];
  corrections: AttendanceCorrectionRequest[];
  employees?: Employee[];
  departments?: Department[];
}): UnifiedHrQueueItem[] {
  const empById = new Map<string, Employee>();
  for (const emp of input.employees ?? []) {
    empById.set(emp.id, emp);
  }
  const deptById = new Map<string, string>();
  for (const dept of input.departments ?? []) {
    deptById.set(dept.id, dept.name);
  }

  const resolveDept = (employeeId: string): { id: string | null; name: string | null } => {
    const emp = empById.get(employeeId);
    if (!emp) return { id: null, name: null };
    return {
      id: emp.department_id ?? null,
      name: emp.department?.name ?? (emp.department_id ? deptById.get(emp.department_id) ?? null : null),
    };
  };

  const activeLeaves = input.leaves.filter(
    (lv) => lv.status === 'pending' || lv.status === 'approved',
  );

  const items: UnifiedHrQueueItem[] = [];

  for (const lv of input.leaves) {
    if (lv.status !== 'pending' || lv.approval_stage !== 'hr') continue;
    const dept = resolveDept(lv.employee_id);
    const emp = empById.get(lv.employee_id);
    const workDays = countWorkingDaysSimple(lv.start_date, lv.end_date);

    const overlappingPeerIds = new Set<string>();
    for (const other of activeLeaves) {
      if (other.id === lv.id || other.employee_id === lv.employee_id) continue;
      if (other.start_date <= lv.end_date && other.end_date >= lv.start_date) {
        if (!dept.id) {
          overlappingPeerIds.add(other.employee_id);
        } else {
          const otherDept = resolveDept(other.employee_id);
          if (otherDept.id === dept.id) {
            overlappingPeerIds.add(other.employee_id);
          }
        }
      }
    }

    items.push({
      key: `leave:${lv.id}`,
      id: lv.id,
      module: 'leave',
      moduleLabel: 'Izin & Cuti',
      employeeId: lv.employee_id,
      employeeName: lv.employee?.full_name ?? emp?.full_name ?? 'Karyawan',
      employeeCode: lv.employee?.employee_code ?? emp?.employee_code ?? '—',
      departmentName: dept.name,
      dateLabel:
        lv.start_date === lv.end_date
          ? formatDateID(lv.start_date)
          : `${formatDateID(lv.start_date)} – ${formatDateID(lv.end_date)}`,
      durationLabel: `${LEAVE_LABELS[lv.leave_type] ?? lv.leave_type} · ${workDays} hr kerja`,
      reason: lv.reason,
      approvalInstanceId: lv.approval_instance_id ?? null,
      collisionCount: overlappingPeerIds.size,
      createdAt: lv.created_at,
      updatedAt: lv.updated_at,
    });
  }

  for (const ot of input.overtimes) {
    if (ot.status !== 'pending' || ot.approval_stage !== 'hr') continue;
    const dept = resolveDept(ot.employee_id);
    const emp = empById.get(ot.employee_id);
    const mins = ot.actual_verified_minutes ?? ot.estimated_minutes;
    const hrs = (mins / 60).toLocaleString('id-ID', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });

    items.push({
      key: `overtime:${ot.id}`,
      id: ot.id,
      module: 'overtime',
      moduleLabel: 'Lembur',
      employeeId: ot.employee_id,
      employeeName: ot.employee?.full_name ?? emp?.full_name ?? 'Karyawan',
      employeeCode: ot.employee?.employee_code ?? emp?.employee_code ?? '—',
      departmentName: dept.name,
      dateLabel: formatDateID(ot.work_date),
      durationLabel: `${hrs} jam (${mins} mnt)`,
      reason: ot.reason,
      approvalInstanceId: ot.approval_instance_id ?? null,
      collisionCount: 0,
      createdAt: ot.created_at,
      updatedAt: ot.updated_at,
    });
  }

  for (const corr of input.corrections) {
    if (corr.status !== 'pending' || corr.approval_stage !== 'hr') continue;
    const dept = resolveDept(corr.employee_id);
    const emp = empById.get(corr.employee_id);

    items.push({
      key: `attendance_correction:${corr.id}`,
      id: corr.id,
      module: 'attendance_correction',
      moduleLabel: 'Koreksi Absensi',
      employeeId: corr.employee_id,
      employeeName: corr.employee?.full_name ?? emp?.full_name ?? 'Karyawan',
      employeeCode: corr.employee?.employee_code ?? emp?.employee_code ?? '—',
      departmentName: dept.name,
      dateLabel: formatDateID(corr.work_date),
      durationLabel: CORRECTION_LABELS[corr.correction_type] ?? corr.correction_type,
      reason: corr.reason,
      approvalInstanceId: corr.approval_instance_id ?? null,
      collisionCount: 0,
      createdAt: corr.created_at,
      updatedAt: corr.updated_at,
    });
  }

  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function executeUnifiedHrItemDecision(input: {
  item: UnifiedHrQueueItem;
  decision: 'approved' | 'rejected';
  note?: string;
  idempotencyKey?: string;
}): Promise<unknown> {
  const { item, decision, note, idempotencyKey } = input;
  const optimistic = item.updatedAt ? { expectedUpdatedAt: item.updatedAt } : {};
  if (item.approvalInstanceId) {
    return processApprovalAction({
      instanceId: item.approvalInstanceId,
      action: decision,
      note,
      idempotencyKey,
      ...optimistic,
    });
  }

  if (item.module === 'leave') {
    return leaveService.reviewLeaveRequest({
      leaveId: item.id,
      decision,
      note,
      ...optimistic,
    });
  }
  if (item.module === 'overtime') {
    return overtimeService.reviewOvertimeRequest({
      overtimeId: item.id,
      decision,
      note,
      ...optimistic,
    });
  }
  return attendanceCorrectionService.reviewAttendanceCorrection({
    correctionId: item.id,
    decision,
    note,
    ...optimistic,
  });
}
