import * as React from 'react';
import {
  getApprovalMonitoring,
  getMyApprovalInbox,
} from '@/features/approvals/approvalEngineService';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import { isSupabaseConfigured, requireSupabaseClient } from '@/lib/supabase';
import type { UserRole } from '@/types/domain';

interface UseSidebarPendingCountsOptions {
  role: UserRole;
  userId?: string | null;
  companyId?: string | null;
  companySwitchNonce?: number;
  canQueryAdminPending: boolean;
  canQueryApprovalMonitoring?: boolean;
  /** Internal test hook: defaults to false so legacy unit suites stay offline. */
  allowInTest?: boolean;
}

const ADMIN_PENDING_REALTIME_TABLES = [
  'leave_requests',
  'attendance_correction_requests',
  'overtime_requests',
] as const;

async function countDomainPendingHr(
  table: 'leave_requests' | 'attendance_correction_requests' | 'overtime_requests',
  companyId: string,
): Promise<number | null> {
  let client;
  try {
    client = requireSupabaseClient();
  } catch {
    return null;
  }
  if (!client || typeof client.from !== 'function') return null;
  const { count, error } = await client
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('status', 'pending')
    .eq('approval_stage', 'hr');

  if (error || typeof count !== 'number') return null;
  return count;
}

/**
 * Computes exact Admin sidebar pending pill counts by querying each domain table's
 * HR-pending queue directly (independent of whether `approval_instance_id` is populated),
 * while still querying `approval_instances` for Monitoring Persetujuan and fallback counts.
 */
export async function fetchAdminSidebarPendingCounts(
  companyId: string,
  options?: { includeApprovalMonitoring?: boolean },
): Promise<Record<string, number>> {
  const includeApprovalMonitoring = options?.includeApprovalMonitoring ?? true;
  const [leaveRes, corrRes, otRes, monitorRes] = await Promise.allSettled([
    countDomainPendingHr('leave_requests', companyId),
    countDomainPendingHr('attendance_correction_requests', companyId),
    countDomainPendingHr('overtime_requests', companyId),
    includeApprovalMonitoring
      ? getApprovalMonitoring({ status: 'pending' })
      : Promise.resolve([]),
  ]);

  const fallbackByRoute: Record<string, number> = {};
  let monitoringTotal = 0;

  if (monitorRes.status === 'fulfilled') {
    for (const row of monitorRes.value) {
      if (row.overall_status !== 'pending') continue;
      monitoringTotal += 1;
      if (row.module_type === 'leave') {
        fallbackByRoute['/admin/leaves'] = (fallbackByRoute['/admin/leaves'] ?? 0) + 1;
      } else if (row.module_type === 'attendance_correction') {
        fallbackByRoute['/admin/attendance-corrections'] =
          (fallbackByRoute['/admin/attendance-corrections'] ?? 0) + 1;
      } else if (row.module_type === 'overtime') {
        fallbackByRoute['/admin/overtime'] = (fallbackByRoute['/admin/overtime'] ?? 0) + 1;
      }
    }
  }

  const leaveCount =
    leaveRes.status === 'fulfilled' && leaveRes.value !== null
      ? leaveRes.value
      : (fallbackByRoute['/admin/leaves'] ?? 0);
  const corrCount =
    corrRes.status === 'fulfilled' && corrRes.value !== null
      ? corrRes.value
      : (fallbackByRoute['/admin/attendance-corrections'] ?? 0);
  const otCount =
    otRes.status === 'fulfilled' && otRes.value !== null
      ? otRes.value
      : (fallbackByRoute['/admin/overtime'] ?? 0);

  const next: Record<string, number> = {};
  if (leaveCount > 0) next['/admin/leaves'] = leaveCount;
  if (corrCount > 0) {
    next['/admin/attendance'] = corrCount;
    next['/admin/attendance-corrections'] = corrCount;
  }
  if (otCount > 0) next['/admin/overtime'] = otCount;
  if (monitoringTotal > 0) next['/admin/approval-monitoring'] = monitoringTotal;

  return next;
}

/**
 * Lightweight, non-blocking, fail-silent hook for sidebar pending pill counters.
 * Never throws or logs console errors if an RPC or query is unavailable or unauthorized.
 */
export function useSidebarPendingCounts({
  role,
  userId,
  companyId,
  companySwitchNonce = 0,
  canQueryAdminPending,
  canQueryApprovalMonitoring = true,
  allowInTest = false,
}: UseSidebarPendingCountsOptions): Record<string, number> {
  const [counts, setCounts] = React.useState<Record<string, number>>({});
  const [refreshTick, setRefreshTick] = React.useState(0);

  const isDisabled =
    !isSupabaseConfigured ||
    (import.meta.env.MODE === 'test' && !allowInTest) ||
    !userId ||
    !companyId;

  const handleRealtimeEvent = React.useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  useCompanyRealtimeSync({
    companyId: !isDisabled && role === 'admin' && canQueryAdminPending ? companyId : null,
    tables: ADMIN_PENDING_REALTIME_TABLES,
    onEvent: handleRealtimeEvent,
    channelKey: 'sidebar-pending-counts',
    debounceMs: 450,
  });

  React.useEffect(() => {
    if (isDisabled || !companyId) {
      setCounts((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    let cancelled = false;
    const activeCompanyId = companyId;

    async function load() {
      try {
        if (role === 'admin') {
          if (!canQueryAdminPending) {
            if (!cancelled) setCounts({});
            return;
          }
          const next = await fetchAdminSidebarPendingCounts(activeCompanyId, {
            includeApprovalMonitoring: canQueryApprovalMonitoring,
          });
          if (!cancelled) setCounts(next);
          return;
        }

        const inbox = await getMyApprovalInbox();
        if (cancelled) return;
        const pendingCount = inbox.length;
        setCounts(pendingCount > 0 ? { '/employee/approvals': pendingCount } : {});
      } catch {
        if (!cancelled) {
          setCounts({});
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    isDisabled,
    role,
    companyId,
    companySwitchNonce,
    canQueryAdminPending,
    canQueryApprovalMonitoring,
    refreshTick,
  ]);

  return counts;
}
