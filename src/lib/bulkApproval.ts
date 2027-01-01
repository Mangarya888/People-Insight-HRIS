import { isOptimisticLockConflictError, mapFriendlyError } from '@/lib/friendlyErrors';

export interface BulkApprovalProgress {
  completed: number;
  total: number;
  succeeded: number;
  conflicts?: number;
  failed: number;
}

export interface BulkApprovalFailure<T> {
  item: T;
  label: string;
  reason: string;
  kind?: 'conflict' | 'error';
}

export interface BulkApprovalResult<T> {
  total: number;
  applied?: number;
  succeeded: number;
  conflicts?: Array<BulkApprovalFailure<T>>;
  failed: Array<BulkApprovalFailure<T>>;
}

/**
 * Formats an honest Indonesian summary for single/bulk approval outcomes,
 * highlighting optimistic-locking conflicts separately from hard errors.
 */
export function formatBulkApprovalSummary(
  result: BulkApprovalResult<unknown>,
  decision: 'approved' | 'rejected',
  itemLabel = 'pengajuan',
): string {
  const conflicts = result.conflicts ?? [];
  const verb = decision === 'approved' ? 'disetujui' : 'ditolak';

  if (conflicts.length > 0) {
    const parts: string[] = [
      `${result.succeeded} ${itemLabel} ${verb}`,
      `${conflicts.length} dilewati karena sudah diproses pengguna lain`,
    ];
    if (result.failed.length > 0) {
      parts.push(`${result.failed.length} gagal diproses`);
    }
    return `${parts.join(', ')}.`;
  }

  return `${result.succeeded} dari ${result.total} ${itemLabel} berhasil diproses.`;
}

/**
 * Generates a unique, deterministic-per-batch idempotency key for Enterprise
 * Approval Engine bulk calls (`processApprovalAction`).
 */
export function makeBulkApprovalIdempotencyKey(
  modulePrefix: 'leave' | 'correction' | 'overtime',
  decision: 'approved' | 'rejected',
  entityId: string,
  batchNonce: string,
): string {
  return `bulk-${modulePrefix}-${decision}-${entityId}-${batchNonce}`;
}

/**
 * Executes bulk approval actions safely against PostgreSQL advisory locks:
 * - Groups items by `employee_id` and executes every item belonging to the SAME
 *   employee strictly sequentially (preventing `att_leave` / `payroll` lock contention
 *   and leave balance FIFO races).
 * - Processes distinct employee groups with bounded concurrency (`maxConcurrency = 4`).
 * - Captures optimistic-lock conflicts (`conflicts`) and hard errors (`failed`) per item
 *   without aborting remaining valid items in the batch.
 */
export async function runBulkApprovalByEmployee<T>(
  items: readonly T[],
  getEmployeeId: (item: T) => string,
  getLabel: (item: T) => string,
  executor: (item: T) => Promise<unknown>,
  onProgress?: (progress: BulkApprovalProgress) => void,
  maxConcurrency = 4,
): Promise<BulkApprovalResult<T>> {
  const total = items.length;
  if (total === 0) {
    return { total: 0, applied: 0, succeeded: 0, conflicts: [], failed: [] };
  }

  const groupMap = new Map<string, T[]>();
  for (const item of items) {
    const rawKey = getEmployeeId(item);
    const key = rawKey && rawKey.trim().length > 0 ? rawKey.trim() : '__unassigned__';
    const existing = groupMap.get(key);
    if (existing) {
      existing.push(item);
    } else {
      groupMap.set(key, [item]);
    }
  }

  const groups = Array.from(groupMap.values());
  const workerCount = Math.min(Math.max(1, Math.floor(maxConcurrency)), groups.length);

  let nextGroupIndex = 0;
  let completed = 0;
  let succeeded = 0;
  const conflicts: Array<BulkApprovalFailure<T>> = [];
  const failed: Array<BulkApprovalFailure<T>> = [];

  const runWorker = async () => {
    while (true) {
      const currentIndex = nextGroupIndex;
      nextGroupIndex += 1;
      if (currentIndex >= groups.length) {
        return;
      }

      const employeeItems = groups[currentIndex];
      for (const item of employeeItems) {
        try {
          await executor(item);
          succeeded += 1;
        } catch (err) {
          if (isOptimisticLockConflictError(err)) {
            conflicts.push({
              item,
              label: getLabel(item),
              reason: mapFriendlyError(
                err,
                'Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.',
              ),
              kind: 'conflict',
            });
          } else {
            failed.push({
              item,
              label: getLabel(item),
              reason: mapFriendlyError(err, 'Gagal memproses pengajuan.'),
              kind: 'error',
            });
          }
        } finally {
          completed += 1;
          onProgress?.({
            completed,
            total,
            succeeded,
            conflicts: conflicts.length,
            failed: failed.length,
          });
        }
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  return {
    total,
    applied: succeeded,
    succeeded,
    conflicts,
    failed,
  };
}
