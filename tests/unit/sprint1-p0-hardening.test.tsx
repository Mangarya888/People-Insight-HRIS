import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getMyTodayApprovedLeave,
  getMyTodayAttendance,
  listMyAttendances,
} from '@/features/attendance/attendanceService';
import { listMyAttendanceCorrections } from '@/features/attendance/attendanceCorrectionService';
import { listMyDocuments } from '@/features/documents/documentService';
import { listMyLeavePolicyAssignments } from '@/features/leaves/employeeLeavePolicyService';
import { listMyLeaves } from '@/features/leaves/leaveService';
import { listMyOvertimeRequests } from '@/features/overtime/overtimeService';
import { getTodayWitaISO } from '@/lib/geo';

interface RecordedQuery {
  table: string;
  eqFilters: Array<{ col: string; val: unknown }>;
}

const mockDb = {
  queries: [] as RecordedQuery[],
  rowsByTable: {} as Record<string, Array<Record<string, unknown>>>,
};

function createRlsSimBuilder(table: string) {
  const rec: RecordedQuery = { table, eqFilters: [] };
  mockDb.queries.push(rec);
  let rows = [...(mockDb.rowsByTable[table] ?? [])];

  const builder = {
    select: () => builder,
    eq: (col: string, val: unknown) => {
      rec.eqFilters.push({ col, val });
      rows = rows.filter((r) => r[col] === val);
      return builder;
    },
    is: (col: string, val: unknown) => {
      rows = rows.filter((r) => (r[col] ?? null) === val);
      return builder;
    },
    gte: () => builder,
    lte: () => builder,
    order: () => builder,
    limit: (n: number) => {
      rows = rows.slice(0, n);
      return builder;
    },
    range: (from: number, to: number) => {
      rows = rows.slice(from, to + 1);
      return builder;
    },
    maybeSingle: async () => {
      if (rows.length > 1) {
        return {
          data: null,
          error: {
            code: 'PGRST116',
            message: 'JSON object requested, multiple (or no) rows returned',
          },
        };
      }
      return { data: rows[0] ?? null, error: null };
    },
    then: (
      onFulfilled?: (val: { data: unknown[]; error: null; count: number }) => unknown,
      onRejected?: (err: unknown) => unknown,
    ) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(onFulfilled, onRejected),
  };

  return builder;
}

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => createRlsSimBuilder(table),
  },
}; return { ...mocked, requireSupabaseClient: () => mocked.supabase }; });

describe('Sprint 1 — [CODE-P0-1] Self-Service employee_id Filtering', () => {
  beforeEach(() => {
    mockDb.queries = [];
    // Simulate department_manager whose RLS returns BOTH own ('mgr-1') and subordinate ('sub-2') rows
    const todayIso = getTodayWitaISO();
    mockDb.rowsByTable = {
      attendances: [
        { id: 'att-mgr', employee_id: 'mgr-1', work_date: todayIso, check_out_at: `${todayIso}T09:00:00Z` },
        { id: 'att-sub', employee_id: 'sub-2', work_date: todayIso, check_out_at: `${todayIso}T09:05:00Z` },
      ],
      leave_requests: [
        { id: 'lv-mgr', employee_id: 'mgr-1', status: 'approved' },
        { id: 'lv-sub', employee_id: 'sub-2', status: 'approved' },
      ],
      overtime_requests: [
        { id: 'ot-mgr', employee_id: 'mgr-1' },
        { id: 'ot-sub', employee_id: 'sub-2' },
      ],
      attendance_correction_requests: [
        { id: 'cor-mgr', employee_id: 'mgr-1' },
        { id: 'cor-sub', employee_id: 'sub-2' },
      ],
      employee_documents: [
        { id: 'doc-mgr', employee_id: 'mgr-1' },
        { id: 'doc-sub', employee_id: 'sub-2' },
      ],
      employee_leave_policies: [
        { id: 'pol-mgr', employee_id: 'mgr-1' },
        { id: 'pol-sub', employee_id: 'sub-2' },
      ],
    };
  });

  it('filters every getMy*/listMy* query by employee_id and prevents PGRST116 crash for department_manager', async () => {
    const todayAtt = await (getMyTodayAttendance as (empId?: string | null) => Promise<unknown>)('mgr-1');
    expect(todayAtt).toMatchObject({ id: 'att-mgr', employee_id: 'mgr-1' });

    const todayLv = await (getMyTodayApprovedLeave as (empId?: string | null) => Promise<unknown>)('mgr-1');
    expect(todayLv).toMatchObject({ id: 'lv-mgr', employee_id: 'mgr-1' });

    const myAtts = await (listMyAttendances as (empId?: string | null) => Promise<unknown[]>)('mgr-1');
    expect(myAtts).toHaveLength(1);

    const myLeaves = await (listMyLeaves as (empId?: string | null) => Promise<unknown[]>)('mgr-1');
    expect(myLeaves).toHaveLength(1);

    const myOt = await (listMyOvertimeRequests as (empId?: string | null) => Promise<unknown[]>)('mgr-1');
    expect(myOt).toHaveLength(1);

    const myCorrs = await (listMyAttendanceCorrections as (empId?: string | null) => Promise<unknown[]>)('mgr-1');
    expect(myCorrs).toHaveLength(1);

    const myDocs = await (listMyDocuments as (empId?: string | null) => Promise<unknown[]>)('mgr-1');
    expect(myDocs).toHaveLength(1);

    const myPols = await (listMyLeavePolicyAssignments as (empId?: string | null) => Promise<unknown[]>)('mgr-1');
    expect(myPols).toHaveLength(1);

    for (const q of mockDb.queries) {
      expect(q.eqFilters).toContainEqual({ col: 'employee_id', val: 'mgr-1' });
    }
  });

  it('returns safe null/[] without hitting DB when employeeId is empty/null', async () => {
    expect(await (getMyTodayAttendance as (empId?: string | null) => Promise<unknown>)(null)).toBeNull();
    expect(await (getMyTodayApprovedLeave as (empId?: string | null) => Promise<unknown>)('')).toBeNull();
    expect(await (listMyAttendances as (empId?: string | null) => Promise<unknown[]>)(null)).toEqual([]);
    expect(await (listMyLeaves as (empId?: string | null) => Promise<unknown[]>)(null)).toEqual([]);
    expect(await (listMyOvertimeRequests as (empId?: string | null) => Promise<unknown[]>)(null)).toEqual([]);
    expect(await (listMyAttendanceCorrections as (empId?: string | null) => Promise<unknown[]>)(null)).toEqual([]);
    expect(await (listMyDocuments as (empId?: string | null) => Promise<unknown[]>)(null)).toEqual([]);
    expect(await (listMyLeavePolicyAssignments as (empId?: string | null) => Promise<unknown[]>)(null)).toEqual([]);
    expect(mockDb.queries).toHaveLength(0);
  });
});
