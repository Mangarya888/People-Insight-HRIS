import type { LeaveRequest } from '@/types/domain';

/**
 * Computes per-leave team overlap counts for pending leave requests:
 * counts unique same-department colleagues who have an overlapping pending or approved leave.
 */
export function computeLeaveTeamOverlapMap(
  targetLeaves: LeaveRequest[],
  referenceLeaves: LeaveRequest[],
  employeeDeptById?: ReadonlyMap<string, string | null>,
): Map<string, number> {
  const result = new Map<string, number>();

  const activeById = new Map<string, LeaveRequest>();
  for (const lv of referenceLeaves) {
    if (lv.status === 'pending' || lv.status === 'approved') {
      activeById.set(lv.id, lv);
    }
  }
  for (const lv of targetLeaves) {
    if (lv.status === 'pending' || lv.status === 'approved') {
      activeById.set(lv.id, lv);
    }
  }
  const activeLeaves = Array.from(activeById.values());

  const resolveDeptId = (lv: LeaveRequest): string | null =>
    lv.employee?.department_id ?? employeeDeptById?.get(lv.employee_id) ?? null;

  for (const lv of targetLeaves) {
    if (lv.status !== 'pending') continue;
    const deptId = resolveDeptId(lv);
    if (!deptId) continue;

    const overlappingPeerIds = new Set<string>();
    for (const other of activeLeaves) {
      if (other.id === lv.id || other.employee_id === lv.employee_id) continue;
      if (other.start_date <= lv.end_date && other.end_date >= lv.start_date) {
        const otherDeptId = resolveDeptId(other);
        if (otherDeptId && otherDeptId === deptId) {
          overlappingPeerIds.add(other.employee_id);
        }
      }
    }

    if (overlappingPeerIds.size > 0) {
      result.set(lv.id, overlappingPeerIds.size);
    }
  }

  return result;
}
