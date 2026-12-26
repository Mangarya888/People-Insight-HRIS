import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listAdminAttendanceCorrections } from '@/features/attendance/attendanceCorrectionService';
import { listAllDocuments } from '@/features/documents/documentService';
import { listEmployees } from '@/features/employees/employeeService';
import { listAdminLeaves } from '@/features/leaves/leaveService';
import { listAdminOvertimeRequests } from '@/features/overtime/overtimeService';

interface RecordedQuery {
  table: string;
  selectOptions?: { count?: string };
  eqCalls: Array<[string, unknown]>;
  rangeCalls: Array<[number, number]>;
  limitCalls: number[];
}

const recordedQueries: RecordedQuery[] = [];

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => {
      const rec: RecordedQuery = {
        table,
        eqCalls: [],
        rangeCalls: [],
        limitCalls: [],
      };
      recordedQueries.push(rec);

      const builder: Record<string, unknown> = {};
      builder.select = (_cols?: string, opts?: { count?: string }) => {
        rec.selectOptions = opts;
        return builder;
      };
      builder.eq = (col: string, val: unknown) => {
        rec.eqCalls.push([col, val]);
        return builder;
      };
      builder.order = () => builder;
      builder.range = (from: number, to: number) => {
        rec.rangeCalls.push([from, to]);
        return builder;
      };
      builder.limit = (n: number) => {
        rec.limitCalls.push(n);
        return builder;
      };
      builder.then = (
        resolve: (val: { data: unknown[]; count: number; error: null }) => unknown,
      ) => Promise.resolve({ data: [], count: 0, error: null }).then(resolve);

      return builder;
    },
  },
}; return { ...mocked, requireSupabaseClient: () => mocked.supabase }; });

describe('Sprint 1 — [CODE-P0-5] Safe Pagination & Row Limits on Admin List Queries', () => {
  beforeEach(() => {
    recordedQueries.length = 0;
  });

  it('enforces safe default .range(0, 99) + count: exact on all 5 admin list services (zero unbounded selects)', async () => {
    await listEmployees('co-pi-hq');
    await listAdminLeaves();
    await listAdminOvertimeRequests();
    await listAdminAttendanceCorrections();
    await listAllDocuments();

    expect(recordedQueries).toHaveLength(5);

    for (const q of recordedQueries) {
      const hasSafeRange =
        q.rangeCalls.length > 0 &&
        q.rangeCalls[0][0] === 0 &&
        q.rangeCalls[0][1] >= 99 &&
        q.rangeCalls[0][1] <= 199;
      const hasSafeLimit =
        q.limitCalls.length > 0 && q.limitCalls[0] >= 100 && q.limitCalls[0] <= 200;

      expect(
        hasSafeRange || hasSafeLimit,
        `Expected ${q.table} admin query to enforce safe .range() or .limit() (100-200 rows), got range=${JSON.stringify(q.rangeCalls)} limit=${JSON.stringify(q.limitCalls)}`,
      ).toBe(true);
      expect(
        q.selectOptions?.count,
        `Expected ${q.table} admin query to request count: 'exact'`,
      ).toBe('exact');
    }

    // Preserves existing server-side company_id filter on listEmployees
    expect(recordedQueries[0].eqCalls).toContainEqual(['company_id', 'co-pi-hq']);
  });

  it('supports explicit page/pageSize pagination and clamps excessive pageSize to MAX_ADMIN_PAGE_SIZE (200)', async () => {
    await listEmployees('co-pi-hq', { page: 2, pageSize: 50, status: 'active' });
    await listAllDocuments({ page: 3, pageSize: 999, status: 'pending' });

    expect(recordedQueries).toHaveLength(2);

    // Page 2 with pageSize 50 -> range(50, 99) + server-side status filter
    expect(recordedQueries[0].rangeCalls).toEqual([[50, 99]]);
    expect(recordedQueries[0].eqCalls).toContainEqual(['company_id', 'co-pi-hq']);
    expect(recordedQueries[0].eqCalls).toContainEqual(['status', 'active']);

    // Clamped to 200 -> page 3 is range(400, 599) + status filter
    expect(recordedQueries[1].rangeCalls).toEqual([[400, 599]]);
    expect(recordedQueries[1].eqCalls).toContainEqual(['status', 'pending']);
  });
});
