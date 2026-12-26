import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttendanceCorrectionRequest } from '@/types/domain';

const {
  mockFrom,
  mockRpc,
  mockCreateSignedUrl,
  mockGetApprovalMonitoring,
  mockGetMyApprovalInbox,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockCreateSignedUrl: vi.fn(),
  mockGetApprovalMonitoring: vi.fn(),
  mockGetMyApprovalInbox: vi.fn(),
}));

const MOCK_AUTH_VALUE = {
  loading: false,
  user: { id: 'admin-1', email: 'admin@peopleinsight.demo' },
  context: {
    user_id: 'admin-1',
    role: 'admin' as const,
    employee_id: null,
    employee_code: null,
    full_name: 'Admin Demo',
    employee_status: null,
    department_name: null,
  },
  activeCompanyId: 'co-hq',
  companySwitchNonce: 0,
  companies: [
    {
      id: 'co-hq',
      code: 'PI-HQ',
      display_name: 'PeopleInsight HQ',
      legal_name: 'PT PeopleInsight Nusantara',
      currency: 'IDR',
      timezone: 'Asia/Makassar',
      is_default: true,
      is_active: true,
      membership_role: 'group_admin',
    },
  ],
  permissions: {
    is_legacy_admin_fallback: true,
    max_rank: 100,
    roles: [],
    grants: [],
    delegated_grants: [],
  },
  permissionsLoading: false,
  permissionsError: null,
  authNotice: null,
  signIn: vi.fn(),
  signOut: vi.fn(),
  refreshContext: vi.fn(),
  refreshPermissions: vi.fn(),
  switchCompany: vi.fn(),
  clearNotice: vi.fn(),
};

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: mockFrom,
    rpc: mockRpc,
    storage: {
      from: () => ({
        createSignedUrl: mockCreateSignedUrl,
      }),
    },
  },
  requireSupabaseClient: () => ({
    from: mockFrom,
    rpc: mockRpc,
    storage: {
      from: () => ({
        createSignedUrl: mockCreateSignedUrl,
      }),
    },
  }),
}));

vi.mock('@/features/auth/useAuth', () => ({
  useAuth: () => MOCK_AUTH_VALUE,
}));

vi.mock('@/features/rbac/usePermission', () => ({
  usePermission: () => ({ allowed: true, loading: false, isLegacyFallback: false }),
  evaluateOperationalPermissions: () => true,
  hasOperationalConsoleAccess: () => true,
}));

vi.mock('@/features/approvals/approvalEngineService', () => ({
  getApprovalMonitoring: mockGetApprovalMonitoring,
  getMyApprovalInbox: mockGetMyApprovalInbox,
}));

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/features/data-management/components/EmployeeCsvImportTab', () => ({
  EmployeeCsvImportTab: () => <div data-testid="csv-import-tab" />,
}));

vi.mock('@/features/data-management/components/EtlPipelineTab', () => ({
  EtlPipelineTab: () => <div data-testid="etl-pipeline-tab" />,
}));

vi.mock('@/features/data-management/components/ReportsExportTab', () => ({
  ReportsExportTab: () => <div data-testid="reports-export-tab" />,
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  listEtlRuns: vi.fn(async () => []),
  listReportExportLogs: vi.fn(async () => []),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: vi.fn(async () => []),
  listEmployees: vi.fn(async () => []),
}));

vi.mock('@/features/organization/organizationService', () => ({
  adminGetOrganizationTree: vi.fn(async () => ({
    business_units: [],
    branches: [],
    departments: [],
  })),
}));

vi.mock('@/features/rbac/rbacService', () => ({
  adminListRbacOverview: vi.fn(async () => ({
    summary: {
      total_roles: 0,
      total_permissions: 0,
      active_assignments: 0,
      active_delegations: 0,
    },
    roles: [],
    permissions: [],
    assignments: [],
    delegations: [],
    audit_logs: [],
  })),
}));

import { AdminAttendanceCorrectionsPage } from '@/features/attendance/AdminAttendanceCorrectionsPage';
import { AdminDataPage } from '@/features/data-management/AdminDataPage';
import { AdminRbacPage } from '@/features/rbac/AdminRbacPage';
import { fetchAdminSidebarPendingCounts } from '@/hooks/useSidebarPendingCounts';

const CORRECTION_WITH_EVIDENCE: AttendanceCorrectionRequest = {
  id: 'corr-e2e-1',
  employee_id: 'emp-1',
  attendance_id: null,
  work_date: '2026-12-26',
  correction_type: 'incorrect_checkin',
  proposed_check_in_at: '2026-12-26T00:00:00+00:00',
  proposed_check_out_at: null,
  original_check_in_at: '2026-12-26T00:25:00+00:00',
  original_check_out_at: null,
  reason: 'Gangguan sinyal GPS saat check-in',
  evidence_path: 'uid-1/evidence-sample.png',
  status: 'pending',
  assigned_manager_id: null,
  approval_stage: 'hr',
  manager_reviewed_by: null,
  manager_reviewed_at: null,
  manager_note: null,
  reviewed_by: null,
  reviewed_at: null,
  review_note: null,
  applied_at: null,
  created_at: '2026-12-26T02:00:00+00:00',
  employee: { id: 'emp-1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
};

describe('v2.2.1 QA Findings Regression Suite (QA-E2E-P2-01, P2-02, P3-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('[QA-E2E-P2-01] renders attachment indicator in table and opens signed URL from Admin review modal with error handling', async () => {
    mockFrom.mockImplementation(() => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        range: () => chain,
        then: (
          onFulfilled?: (v: { data: unknown[]; error: null; count: number }) => unknown,
          onRejected?: (e: unknown) => unknown,
        ) =>
          Promise.resolve({ data: [CORRECTION_WITH_EVIDENCE], error: null, count: 1 }).then(
            onFulfilled,
            onRejected,
          ),
      };
      return chain;
    });
    mockRpc.mockResolvedValue({ data: [], error: null });

    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    mockCreateSignedUrl.mockResolvedValueOnce({
      data: {
        signedUrl:
          'https://xucjfatrzsqcbgpzvcen.supabase.co/storage/v1/object/sign/correction-evidence/sample',
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={['/admin/attendance-corrections']}>
        <AdminAttendanceCorrectionsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Ada lampiran')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tinjau' }));

    const viewBtn = await screen.findByRole('button', { name: /Lihat Bukti Lampiran/i });
    expect(viewBtn).toBeInTheDocument();

    fireEvent.click(viewBtn);

    await waitFor(() => {
      expect(mockCreateSignedUrl).toHaveBeenCalledWith('uid-1/evidence-sample.png', 60);
      expect(openSpy).toHaveBeenCalledWith(
        'https://xucjfatrzsqcbgpzvcen.supabase.co/storage/v1/object/sign/correction-evidence/sample',
        '_blank',
        'noopener,noreferrer',
      );
    });

    // Error state: friendly inline alert when signed URL generation fails
    mockCreateSignedUrl.mockResolvedValueOnce({
      data: null,
      error: { message: 'Storage signed url failed' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Lihat Bukti Lampiran/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        'Gagal membuat tautan bukti koreksi absensi.',
      );
    });

    openSpy.mockRestore();
  });

  it('[QA-E2E-P2-02] counts pending HR leaves, corrections, and overtime directly from domain tables even when approval_instances lacks rows', async () => {
    const queriedTables: string[] = [];
    const domainCounts: Record<string, number> = {
      leave_requests: 4,
      attendance_correction_requests: 3,
      overtime_requests: 3,
    };

    mockFrom.mockImplementation((table: string) => {
      queriedTables.push(table);
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          return chain;
        },
        then: (
          onFulfilled?: (v: { count: number; error: null }) => unknown,
          onRejected?: (e: unknown) => unknown,
        ) => {
          expect(filters.company_id).toBe('co-hq');
          expect(filters.status).toBe('pending');
          expect(filters.approval_stage).toBe('hr');
          return Promise.resolve({ count: domainCounts[table] ?? 0, error: null }).then(
            onFulfilled,
            onRejected,
          );
        },
      };
      return chain;
    });

    // approval_instances only knows about 2 corrections & 2 overtimes (missing direct RPC inserts)
    mockGetApprovalMonitoring.mockResolvedValue([
      { overall_status: 'pending', module_type: 'leave' },
      { overall_status: 'pending', module_type: 'leave' },
      { overall_status: 'pending', module_type: 'leave' },
      { overall_status: 'pending', module_type: 'leave' },
      { overall_status: 'pending', module_type: 'attendance_correction' },
      { overall_status: 'pending', module_type: 'attendance_correction' },
      { overall_status: 'pending', module_type: 'overtime' },
      { overall_status: 'pending', module_type: 'overtime' },
    ]);

    const result = await fetchAdminSidebarPendingCounts('co-hq');

    expect(queriedTables).toEqual([
      'leave_requests',
      'attendance_correction_requests',
      'overtime_requests',
    ]);
    expect(result['/admin/leaves']).toBe(4);
    expect(result['/admin/attendance-corrections']).toBe(3);
    expect(result['/admin/overtime']).toBe(3);
    expect(result['/admin/approval-monitoring']).toBe(8);
  });

  it('[QA-E2E-P3-01] aligns AdminRbacPage and AdminDataPage h1 titles 1:1 with sidebar labels', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/admin/access-control']}>
        <AdminRbacPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Hak Akses' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { level: 1, name: 'Hak Akses & Delegasi' })).toBeNull();
    unmount();

    render(
      <MemoryRouter initialEntries={['/admin/data']}>
        <AdminDataPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const h1 = screen.getByRole('heading', { level: 1 });
      expect(h1.textContent).toBe('Manajemen Data');
    });
  });
});
