import { mapFriendlyError } from '@/lib/friendlyErrors';

export interface BulkApprovalProgress {
  completed: number;
  total: number;
  succeeded: number;
  failed: number;
}

export interface BulkApprovalFailure<T> {
  item: T;
  label: string;
  reason: string;
}

export interface BulkApprovalResult<T> {
  total: number;
  succeeded: number;
  failed: Array<BulkApprovalFailure<T>>;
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
 * - Captures errors per item without aborting remaining valid items in the batch.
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
    return { total: 0, succeeded: 0, failed: [] };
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
          failed.push({
            item,
            label: getLabel(item),
            reason: mapFriendlyError(err, 'Gagal memproses pengajuan.'),
          });
        } finally {
          completed += 1;
          onProgress?.({
            completed,
            total,
            succeeded,
            failed: failed.length,
          });
        }
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  return {
    total,
    succeeded,
    failed,
  };
}
