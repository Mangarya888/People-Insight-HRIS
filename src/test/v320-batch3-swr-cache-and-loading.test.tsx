import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApprovalMonitoringPage } from '@/features/approvals/AdminApprovalMonitoringPage';
import { UnifiedHrActionQueueTab } from '@/features/approvals/components/UnifiedHrActionQueueTab';
import { AuthContext, type AuthState } from '@/features/auth/authContextObject';
import { EmployeesDirectoryTab } from '@/features/employees/components/EmployeesDirectoryTab';
import {
  buildQueryCacheKey,
  clearAllQueryCache,
  DEFAULT_QUERY_CACHE_TTL_MS,
  fetchWithSwrCache,
  getCachedQueryValue,
  getQueryCacheStats,
  invalidateQueryCache,
  setQueryCacheActiveCompany,
} from '@/lib/queryCache';
import type { ApprovalMonitoringRow, Employee, LeaveRequest } from '@/types/domain';

const mockGetApprovalMonitoring = vi.fn();
const mockGetMyApprovalInbox = vi.fn();
const mockGetMyApprovalHistory = vi.fn();
const mockListAdminLeaves = vi.fn();
const mockListAdminOvertimeRequests = vi.fn();
const mockListAdminAttendanceCorrections = vi.fn();
const mockListEmployees = vi.fn();
const mockListDepartments = vi.fn();

vi.mock('@/features/approvals/approvalEngineService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/approvals/approvalEngineService')>();
  return {
    ...actual,
    getApprovalMonitoring: (...args: unknown[]) => mockGetApprovalMonitoring(...args),
    getMyApprovalInbox: (...args: unknown[]) => mockGetMyApprovalInbox(...args),
  };
});

vi.mock('@/features/approvals/approvalHistoryService', () => ({
  getMyApprovalHistory: (...args: unknown[]) => mockGetMyApprovalHistory(...args),
}));

vi.mock('@/features/leaves/leaveService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/leaves/leaveService')>();
  return {
    ...actual,
    listAdminLeaves: (...args: unknown[]) => mockListAdminLeaves(...args),
  };
});

vi.mock('@/features/overtime/overtimeService', () => ({
  listAdminOvertimeRequests: (...args: unknown[]) => mockListAdminOvertimeRequests(...args),
}));

vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  listAdminAttendanceCorrections: (...args: unknown[]) =>
    mockListAdminAttendanceCorrections(...args),
}));

vi.mock('@/features/employees/employeeService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/employees/employeeService')>();
  return {
    ...actual,
    listEmployees: (...args: unknown[]) => mockListEmployees(...args),
    listDepartments: (...args: unknown[]) => mockListDepartments(...args),
  };
});

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const CO_SG_ID = '00000000-0000-4000-8000-000000000020';

function makeAdminAuth(): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: {
      user_id: 'u-admin',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Admin HR',
      employee_status: null,
      department_name: null,
    },
    permissions: {
      is_legacy_admin_fallback: false,
      is_suspended: false,
      max_rank: 100,
      roles: [
        {
          role_code: 'super_admin',
          role_name: 'Super Admin',
          hierarchy_rank: 100,
          scope_type: 'global',
          scope_id: null,
        },
      ],
      grants: [
        { permission_code: 'access_control.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'leave.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'attendance.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'overtime.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'employee.view', scope_type: 'global', scope_id: null, source: 'role' },
      ],
      delegated_grants: [],
    },
    companies: [
      {
        id: CO_HQ_ID,
        group_id: 'grp-1',
        group_name: 'PeopleInsight Group',
        code: 'PI-HQ',
        legal_name: 'PT PeopleInsight Indonesia',
        display_name: 'PeopleInsight HQ',
        registration_number_demo: null,
        tax_id_demo: null,
        address: null,
        city: 'Denpasar',
        logo_url: null,
        timezone: 'Asia/Makassar',
        currency: 'IDR',
        is_active: true,
        is_default: true,
        is_current: true,
        membership_role: 'group_admin',
        employee_code_prefix: 'PI-',
        default_work_start: '08:00:00',
        default_work_end: '17:00:00',
        default_late_grace_minutes: 15,
        allow_cross_dept_assignments: true,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    companiesLoaded: true,
    activeCompanyId: CO_HQ_ID,
    switchingCompany: false,
    companySwitchNonce: 0,
    membershipRevoked: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

describe('v3.2.0-C Batch 3 — SWR Query Cache, Non-Blocking Account Status & Zero Flash-of-Zero', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllQueryCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    clearAllQueryCache();
  });

  describe('[QA-MED-07] queryCache.ts — SWR, companyId isolation, TTL, invalidation & logout clear', () => {
    it('serves fresh cache hit within 45s TTL and deduplicates concurrent misses', async () => {
      const fetcher = vi.fn().mockResolvedValue([{ id: 'e-1', name: 'Raka' }]);
      const key = buildQueryCacheKey(CO_HQ_ID, 'employees:1:100:all:all');

      // Concurrent miss -> only 1 fetcher call
      const [r1, r2] = await Promise.all([
        fetchWithSwrCache(key, fetcher),
        fetchWithSwrCache(key, fetcher),
      ]);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(r1).toEqual([{ id: 'e-1', name: 'Raka' }]);
      expect(r2).toEqual([{ id: 'e-1', name: 'Raka' }]);

      // Subsequent fresh read within TTL -> 0 additional fetcher calls
      const r3 = await fetchWithSwrCache(key, fetcher);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(r3).toEqual([{ id: 'e-1', name: 'Raka' }]);
      expect(getCachedQueryValue(key)?.isFresh).toBe(true);
    });

    it('isolates cached master data strictly per companyId', async () => {
      setQueryCacheActiveCompany(CO_HQ_ID);
      const hqKey = buildQueryCacheKey(null, 'departments:all');
      const hqData = await fetchWithSwrCache(hqKey, async () => [{ code: 'RND' }]);

      setQueryCacheActiveCompany(CO_SG_ID);
      const sgKey = buildQueryCacheKey(null, 'departments:all');
      const sgData = await fetchWithSwrCache(sgKey, async () => [{ code: 'SG-OPS' }]);

      expect(hqKey).toBe(`${CO_HQ_ID}:departments:all`);
      expect(sgKey).toBe(`${CO_SG_ID}:departments:all`);
      expect(hqData).toEqual([{ code: 'RND' }]);
      expect(sgData).toEqual([{ code: 'SG-OPS' }]);
      expect(getQueryCacheStats().size).toBe(2);
    });

    it('serves stale data immediately after TTL expires while revalidating in background (SWR)', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2027-01-01T08:00:00Z'));

      const key = buildQueryCacheKey(CO_HQ_ID, 'salary_components:all');
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce([{ id: 'sc-1', base_salary: 8_000_000 }])
        .mockResolvedValueOnce([{ id: 'sc-1', base_salary: 9_500_000 }]);

      const first = await fetchWithSwrCache(key, fetcher);
      expect(first).toEqual([{ id: 'sc-1', base_salary: 8_000_000 }]);
      expect(fetcher).toHaveBeenCalledTimes(1);

      // Advance past default 45_000 ms TTL
      vi.advanceTimersByTime(DEFAULT_QUERY_CACHE_TTL_MS + 1_000);
      expect(getCachedQueryValue(key)?.isFresh).toBe(false);

      const onRevalidate = vi.fn();
      const staleImmediate = await fetchWithSwrCache(key, fetcher, { onRevalidate });
      // Returns stale immediately for instant UI response
      expect(staleImmediate).toEqual([{ id: 'sc-1', base_salary: 8_000_000 }]);
      expect(fetcher).toHaveBeenCalledTimes(2);

      // Flush background revalidation microtask
      await Promise.resolve();
      await Promise.resolve();
      expect(onRevalidate).toHaveBeenCalledWith([{ id: 'sc-1', base_salary: 9_500_000 }]);

      // Next read receives freshly revalidated value without another network call
      const refreshed = await fetchWithSwrCache(key, fetcher);
      expect(refreshed).toEqual([{ id: 'sc-1', base_salary: 9_500_000 }]);
      expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('invalidates targeted prefixes on mutation, prevents stale in-flight writes, and clears everything on logout', async () => {
      const empKey = buildQueryCacheKey(CO_HQ_ID, 'employees:1:100:all:all');
      const deptKey = buildQueryCacheKey(CO_HQ_ID, 'departments:all');

      await fetchWithSwrCache(empKey, async () => ['emp-old']);
      await fetchWithSwrCache(deptKey, async () => ['dept-keep']);

      // Invalidate only employees resource
      invalidateQueryCache('employees');
      expect(getCachedQueryValue(empKey)).toBeNull();
      expect(getCachedQueryValue(deptKey)?.value).toEqual(['dept-keep']);

      // Guard against stale in-flight fetch completing after invalidation
      let resolveSlow!: (v: string[]) => void;
      const slowPromise = new Promise<string[]>((resolve) => {
        resolveSlow = resolve;
      });
      const pendingFetch = fetchWithSwrCache(empKey, () => slowPromise);
      invalidateQueryCache('employees');
      resolveSlow(['stale-in-flight']);
      await pendingFetch;
      expect(getCachedQueryValue(empKey)).toBeNull();

      // Clear all on logout resets cache & active company scope
      setQueryCacheActiveCompany(CO_SG_ID);
      await fetchWithSwrCache(buildQueryCacheKey(CO_SG_ID, 'company_holidays::2027:1'), async () => ['h1']);
      expect(getQueryCacheStats().size).toBeGreaterThan(0);

      clearAllQueryCache();
      expect(getQueryCacheStats()).toEqual({
        size: 0,
        inFlight: 0,
        activeCompany: '__default__',
      });
    });
  });

  describe('[QA-MED-07] Non-blocking account status loading pill on /admin/employees', () => {
    it('renders employee rows immediately with Memuat… pill while account statuses are loading', () => {
      const emp: Employee = {
        id: 'emp-1',
        profile_id: 'prof-1',
        employee_code: 'SIM-001',
        full_name: 'Raka Pratama',
        department_id: 'dept-1',
        manager_id: null,
        position: 'Senior Engineer',
        hire_date: '2026-01-01',
        end_date: null,
        employment_type: 'permanent',
        status: 'active',
        phone: '+628123456789',
        address: null,
        birth_date: null,
        emergency_contact: null,
        nik_demo: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        department: { id: 'dept-1', code: 'ENG', name: 'Engineering' },
      };

      const { rerender } = render(
        <EmployeesDirectoryTab
          employees={[emp]}
          departments={[]}
          canCreateEmployee={true}
          canManageAccounts={true}
          accountStatuses={{}}
          accountStatusesLoading={true}
          pageMeta={{ totalCount: 1, page: 1, pageSize: 100, hasMore: false }}
          loadingMore={false}
          onLoadMore={vi.fn()}
          onOpenCreate={vi.fn()}
          onSelectDetail={vi.fn()}
          onOpenEdit={vi.fn()}
          onManageAccount={vi.fn()}
        />,
      );

      expect(screen.getByText('Raka Pratama')).toBeInTheDocument();
      const pill = screen.getByTestId('account-status-loading-pill');
      expect(pill).toHaveTextContent('Memuat…');

      rerender(
        <EmployeesDirectoryTab
          employees={[emp]}
          departments={[]}
          canCreateEmployee={true}
          canManageAccounts={true}
          accountStatuses={{
            'prof-1': {
              email: 'raka@peopleinsight.demo',
              is_suspended: false,
              banned_until: null,
              last_sign_in_at: null,
              must_change_password: false,
              role: 'employee',
            },
          }}
          accountStatusesLoading={false}
          pageMeta={{ totalCount: 1, page: 1, pageSize: 100, hasMore: false }}
          loadingMore={false}
          onLoadMore={vi.fn()}
          onOpenCreate={vi.fn()}
          onSelectDetail={vi.fn()}
          onOpenEdit={vi.fn()}
          onManageAccount={vi.fn()}
        />,
      );

      expect(screen.queryByTestId('account-status-loading-pill')).toBeNull();
      expect(screen.getAllByText('Aktif').length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('[QA-MED-07] Zero Flash-of-Zero (0) & no premature empty state during initial load', () => {
    it('shows (…) counters & shimmer skeletons without flashing (0) or empty state while /admin/approval-monitoring loads', async () => {
      let resolveMonitoring!: (rows: ApprovalMonitoringRow[]) => void;
      let resolveLeaves!: (rows: LeaveRequest[]) => void;

      mockGetApprovalMonitoring.mockReturnValue(
        new Promise<ApprovalMonitoringRow[]>((resolve) => {
          resolveMonitoring = resolve;
        }),
      );
      mockGetMyApprovalInbox.mockResolvedValue([]);
      mockGetMyApprovalHistory.mockResolvedValue([]);
      mockListAdminLeaves.mockReturnValue(
        new Promise<LeaveRequest[]>((resolve) => {
          resolveLeaves = resolve;
        }),
      );
      mockListAdminOvertimeRequests.mockResolvedValue([]);
      mockListAdminAttendanceCorrections.mockResolvedValue([]);
      mockListEmployees.mockResolvedValue([]);
      mockListDepartments.mockResolvedValue([]);

      render(
        <AuthContext.Provider value={makeAdminAuth()}>
          <MemoryRouter initialEntries={['/admin/approval-monitoring']}>
            <AdminApprovalMonitoringPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      // During initial loading: counters show (…), NEVER (0), and NO premature empty state
      expect(screen.getByRole('tab', { name: 'Antrean Tindakan HR (…)' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Monitoring & SLA (…)' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Inbox Persetujuan Saya (…)' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Riwayat Keputusan (…)' })).toBeInTheDocument();
      expect(screen.queryByText(/Tidak ada antrean persetujuan/i)).toBeNull();
      expect(screen.queryByText(/Antrean tindakan HR bersih/i)).toBeNull();

      // Resolve fetches with actual counts
      resolveLeaves([
        {
          id: 'lv-1',
          employee_id: 'emp-1',
          leave_type: 'annual_leave',
          start_date: '2027-01-10',
          end_date: '2027-01-11',
          reason: 'Cuti keluarga',
          evidence_path: null,
          status: 'pending',
          assigned_manager_id: null,
          approval_stage: 'hr',
          manager_reviewed_by: null,
          manager_reviewed_at: null,
          manager_note: null,
          reviewed_by: null,
          reviewed_at: null,
          review_note: null,
          created_at: '2027-01-01T01:00:00Z',
          employee: { id: 'emp-1', employee_code: 'RND_001', full_name: 'Komang Arya' },
          assigned_manager: null,
        },
      ]);
      resolveMonitoring([
        {
          instance_id: 'inst-1',
          module_type: 'leave',
          entity_id: 'lv-1',
          workflow_code: 'leave_default',
          workflow_name: 'Alur Cuti',
          workflow_version: 1,
          requester_code: 'RND_001',
          requester_name: 'Komang Arya',
          department_name: 'R&D',
          overall_status: 'pending',
          current_step_order: 1,
          current_step_started_at: '2027-01-01T01:00:00Z',
          current_step_due_at: null,
          is_overdue: false,
          escalated_count: 0,
          last_escalated_at: null,
          completed_at: null,
          created_at: '2027-01-01T01:00:00Z',
        },
      ]);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Antrean Tindakan HR (1)' })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'Monitoring & SLA (1)' })).toBeInTheDocument();
      });
    });

    it('renders (…) filter counters & skeleton cards in UnifiedHrActionQueueTab when loading', () => {
      render(
        <UnifiedHrActionQueueTab
          items={[]}
          loading={true}
          onChanged={vi.fn().mockResolvedValue(undefined)}
          onError={vi.fn()}
          onToast={vi.fn()}
        />,
      );

      expect(screen.getByRole('button', { name: 'Semua (…)' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Izin & Cuti (…)' })).toBeInTheDocument();
      expect(screen.queryByText(/Antrean tindakan HR bersih/i)).toBeNull();
      expect(screen.getByLabelText(/Memuat antrean tindakan HR lintas modul/i)).toHaveAttribute(
        'aria-busy',
        'true',
      );
    });
  });
});
