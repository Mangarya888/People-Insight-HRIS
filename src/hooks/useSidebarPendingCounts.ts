import * as React from 'react';
import {
  getApprovalMonitoring,
  getMyApprovalInbox,
} from '@/features/approvals/approvalEngineService';
import { isSupabaseConfigured } from '@/lib/supabase';
import type { UserRole } from '@/types/domain';

interface UseSidebarPendingCountsOptions {
  role: UserRole;
  userId?: string | null;
  companyId?: string | null;
  companySwitchNonce?: number;
  canQueryAdminPending: boolean;
}

/**
 * Lightweight, non-blocking, fail-silent hook for sidebar pending pill counters.
 * Never throws or logs console errors if an RPC is unavailable or unauthorized.
 */
export function useSidebarPendingCounts({
  role,
  userId,
  companyId,
  companySwitchNonce = 0,
  canQueryAdminPending,
}: UseSidebarPendingCountsOptions): Record<string, number> {
  const [counts, setCounts] = React.useState<Record<string, number>>({});

  React.useEffect(() => {
    if (!isSupabaseConfigured || import.meta.env.MODE === 'test' || !userId || !companyId) {
      setCounts({});
      return;
    }

    let cancelled = false;

    async function load() {
      try {
        if (role === 'admin') {
          if (!canQueryAdminPending) {
            if (!cancelled) setCounts({});
            return;
          }
          const rows = await getApprovalMonitoring({ status: 'pending' });
          if (cancelled) return;
          const next: Record<string, number> = {};
          let total = 0;
          for (const row of rows) {
            if (row.overall_status !== 'pending') continue;
            total += 1;
            if (row.module_type === 'leave') {
              next['/admin/leaves'] = (next['/admin/leaves'] ?? 0) + 1;
            } else if (row.module_type === 'attendance_correction') {
              next['/admin/attendance-corrections'] =
                (next['/admin/attendance-corrections'] ?? 0) + 1;
            } else if (row.module_type === 'overtime') {
              next['/admin/overtime'] = (next['/admin/overtime'] ?? 0) + 1;
            }
          }
          if (total > 0) {
            next['/admin/approval-monitoring'] = total;
          }
          setCounts(next);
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
  }, [role, userId, companyId, companySwitchNonce, canQueryAdminPending]);

  return counts;
}
