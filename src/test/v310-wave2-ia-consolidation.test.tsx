import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MemoryRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import {
  ADMIN_GROUP_ORDER,
  ADMIN_NAV_ITEMS,
  ADMIN_QUICK_JUMP_ALIASES,
  COLLAPSIBLE_ADMIN_GROUPS,
} from '@/app/layouts/navigationConfig';
import { AdminApprovalMonitoringPage } from '@/features/approvals/AdminApprovalMonitoringPage';
import { AdminAttendancePage } from '@/features/attendance/AdminAttendancePage';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminCompaniesPage } from '@/features/companies/AdminCompaniesPage';
import { AdminOrganizationPage } from '@/features/organization/AdminOrganizationPage';
import { AdminRbacPage } from '@/features/rbac/AdminRbacPage';
import { AdminSchedulingPage } from '@/features/workforce/AdminSchedulingPage';
import type {
  AttendanceRecord,
  CompanySummary,
  LeaveRequest,
  OrganizationTreeResponse,
  RbacOverviewResponse,
} from '@/types/domain';

const {
  mockListAdminAttendances,
  mockListAdminLeaves,
  mockGetApprovalMonitoring,
  mockListApprovalWorkflows,
  mockAdminGetOrganizationTree,
  mockAdminListRbacOverview,
  mockGetMyCompanies,
  mockListCompanyGroups,
  mockListProvisionedProfiles,
  mockListScheduleChangeLogs,
} = vi.hoisted(() => ({
  mockListAdminAttendances: vi.fn(),
  mockListAdminLeaves: vi.fn(),
  mockGetApprovalMonitoring: vi.fn(),
  mockListApprovalWorkflows: vi.fn(),
  mockAdminGetOrganizationTree: vi.fn(),
  mockAdminListRbacOverview: vi.fn(),
  mockGetMyCompanies: vi.fn(),
  mockListCompanyGroups: vi.fn(),
  mockListProvisionedProfiles: vi.fn(),
  mockListScheduleChangeLogs: vi.fn(),
}));

vi.mock('@/lib/supabase', () => {
  const client = {
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  };
  return {
    isSupabaseConfigured: true,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: vi.fn(() => 'live'),
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  listAdminAttendances: (...args: unknown[]) => mockListAdminAttendances(...args),
  createAttendancePhotoSignedUrl: vi.fn().mockResolvedValue('https://example.invalid/photo'),
}));

vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  listAdminAttendanceCorrections: vi.fn().mockResolvedValue([]),
  getAttendanceCorrectionLogs: vi.fn().mockResolvedValue([]),
  reviewAttendanceCorrection: vi.fn().mockResolvedValue(undefined),
  createCorrectionEvidenceSignedUrl: vi.fn().mockResolvedValue('https://example.invalid/ev'),
}));

vi.mock('@/features/leaves/leaveService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/leaves/leaveService')>();
  return {
    ...actual,
    listAdminLeaves: (...args: unknown[]) => mockListAdminLeaves(...args),
    getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('@/features/overtime/overtimeService', () => ({
  listAdminOvertimeRequests: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/approvals/approvalEngineService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/approvals/approvalEngineService')>();
  return {
    ...actual,
    getApprovalMonitoring: (...args: unknown[]) => mockGetApprovalMonitoring(...args),
    getMyApprovalInbox: vi.fn().mockResolvedValue([]),
    listApprovalWorkflows: (...args: unknown[]) => mockListApprovalWorkflows(...args),
    upsertApprovalWorkflow: vi.fn().mockResolvedValue({
      workflow_id: 'wf-new',
      workflow_code: 'leave_custom',
      version: 1,
      step_count: 1,
    }),
  };
});

vi.mock('@/features/approvals/approvalHistoryService', () => ({
  getMyApprovalHistory: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/organization/organizationService', () => ({
  adminGetOrganizationTree: (...args: unknown[]) => mockAdminGetOrganizationTree(...args),
  listOfficeLocationsForBranches: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: vi.fn().mockResolvedValue([]),
  listDepartments: vi.fn().mockResolvedValue([]),
  listProvisionedProfiles: (...args: unknown[]) => mockListProvisionedProfiles(...args),
}));

vi.mock('@/features/rbac/rbacService', () => ({
  adminListRbacOverview: (...args: unknown[]) => mockAdminListRbacOverview(...args),
}));

vi.mock('@/features/companies/companyService', () => ({
  getMyCompanies: (...args: unknown[]) => mockGetMyCompanies(...args),
  listCompanyGroups: (...args: unknown[]) => mockListCompanyGroups(...args),
  upsertCompany: vi.fn().mockResolvedValue(undefined),
  upsertCompanyGroup: vi.fn().mockResolvedValue(undefined),
  updateCompanyConfig: vi.fn().mockResolvedValue(undefined),
  manageCompanyMembership: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/workforce/workforceService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/workforce/workforceService')>();
  return {
    ...actual,
    listWorkforcePolicies: vi.fn().mockResolvedValue([]),
    listShifts: vi.fn().mockResolvedValue([]),
    listShiftTemplates: vi.fn().mockResolvedValue([]),
    listEmployeeSchedules: vi.fn().mockResolvedValue([]),
    listScheduleChangeLogs: (...args: unknown[]) => mockListScheduleChangeLogs(...args),
    listAllActiveEmployeesForScheduling: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('@/features/workforce/companyHolidayService', () => ({
  listCompanyHolidays: vi.fn().mockResolvedValue([]),
}));

const CO_HQ: CompanySummary = {
  id: 'co-hq',
  group_id: 'grp-1',
  group_name: 'PeopleInsight Group',
  code: 'PI-HQ',
  legal_name: 'PT PeopleInsight Nusantara',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: null,
  tax_id_demo: null,
  address: null,
  city: null,
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'group_admin',
  employee_code_prefix: 'PI',
  default_work_start: '08:00',
  default_work_end: '17:00',
  default_late_grace_minutes: 0,
  allow_cross_dept_assignments: false,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

function makeAuthWithPerms(permCodes: string[], roleCode = 'super_admin'): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: {
      user_id: 'u-1',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Pengguna Uji',
      employee_status: null,
      department_name: null,
    },
    permissions: {
      is_legacy_admin_fallback: false,
      max_rank: roleCode === 'super_admin' ? 100 : 40,
      roles: [
        {
          role_code: roleCode,
          role_name: roleCode === 'super_admin' ? 'Super Admin' : 'Approver Keuangan',
          hierarchy_rank: roleCode === 'super_admin' ? 100 : 40,
          scope_type: 'global',
          scope_id: null,
        },
      ],
      grants: permCodes.map((permission_code) => ({
        permission_code,
        scope_type: 'global' as const,
        scope_id: null,
        source: 'role' as const,
      })),
      delegated_grants: [],
    },
    permissionsError: null,
    companies: [CO_HQ],
    activeCompanyId: 'co-hq',
    switchingCompany: false,
    companySwitchNonce: 0,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true, role: 'admin' }),
    signOut: vi.fn().mockResolvedValue(undefined),
    clearNotice: vi.fn(),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
  };
}

const ALL_ADMIN_PERMS = [
  'reports.view',
  'reports.export',
  'employee.view',
  'employee.create',
  'employee.update',
  'employee.manage',
  'organization.view',
  'organization.manage',
  'attendance.view',
  'attendance.manage',
  'attendance.approve',
  'leave.view',
  'leave.approve',
  'leave.manage',
  'overtime.view',
  'overtime.approve',
  'overtime.manage',
  'payroll.view',
  'payroll.manage',
  'payroll.approve',
  'access_control.view',
  'access_control.manage',
];

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</div>;
}

describe('v3.1.0 Wave 2 — Sidebar IA Consolidation, Route Redirects, Tab Slimming & Creation Modals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAdminAttendances.mockResolvedValue([]);
    mockListAdminLeaves.mockResolvedValue([]);
    mockGetApprovalMonitoring.mockResolvedValue([]);
    mockListApprovalWorkflows.mockResolvedValue([]);
    mockAdminGetOrganizationTree.mockResolvedValue({
      business_units: [{ id: 'bu-1', code: 'BU-1', name: 'Operasional', is_active: true }],
      branches: [{ id: 'br-1', code: 'BR-1', name: 'Cabang Pusat', is_active: true }],
      departments: [{ id: 'd-1', code: 'OPS', name: 'Operasi', is_active: true, parent_department_id: null }],
      job_grades: [{ id: 'jg-1', code: 'G5', name: 'Senior', level_rank: 5, is_active: true }],
      job_positions: [],
      reporting_lines: [],
      summary: {
        total_business_units: 1,
        total_branches: 1,
        total_departments: 1,
        total_job_grades: 1,
        total_job_positions: 0,
        active_assignments: 0,
      },
    } as unknown as OrganizationTreeResponse);
    mockAdminListRbacOverview.mockResolvedValue({
      summary: { total_roles: 4, total_permissions: 22, active_assignments: 3, active_delegations: 1 },
      roles: [],
      permissions: [],
      users: [],
      assignments: [],
      delegations: [],
      audit_logs: [],
    } satisfies RbacOverviewResponse);
    mockGetMyCompanies.mockResolvedValue({ active_company_id: 'co-hq', companies: [CO_HQ] });
    mockListCompanyGroups.mockResolvedValue([
      {
        id: 'grp-1',
        code: 'PI-GRP',
        name: 'PeopleInsight Group',
        description: null,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
      },
    ]);
    mockListProvisionedProfiles.mockResolvedValue([
      {
        id: 'prof-1',
        role: 'employee',
        created_at: '2026-01-01T00:00:00Z',
        linked_employee_id: 'emp-1',
        linked_employee_code: 'PI-001',
      },
    ]);
    mockListScheduleChangeLogs.mockResolvedValue([]);
  });

  it('[SIMP-07 & v3.1.0] consolidates ADMIN_NAV_ITEMS to 16 menus (12 expanded by default), promotes Persetujuan, preserves zero duplicate icons, and bumps version to 3.1.0', () => {
    expect(ADMIN_NAV_ITEMS).toHaveLength(16);
    expect(ADMIN_GROUP_ORDER).toEqual([
      'Utama',
      'Karyawan & Organisasi',
      'Operasional & Penggajian',
      'Sistem & Pengaturan',
    ]);

    const byGroup = ADMIN_NAV_ITEMS.reduce<Record<string, number>>((acc, item) => {
      const g = item.group ?? 'Other';
      acc[g] = (acc[g] ?? 0) + 1;
      return acc;
    }, {});
    expect(byGroup).toEqual({
      Utama: 3,
      'Karyawan & Organisasi': 3,
      'Operasional & Penggajian': 6,
      'Sistem & Pengaturan': 4,
    });

    // Only 12 items visible on initial load when Sistem & Pengaturan is collapsed
    const initialVisibleCount = ADMIN_NAV_ITEMS.filter(
      (item) => !COLLAPSIBLE_ADMIN_GROUPS.has(item.group ?? ''),
    ).length;
    expect(initialVisibleCount).toBe(12);

    // Persetujuan is promoted to first item in Operasional & Penggajian
    const opsItems = ADMIN_NAV_ITEMS.filter((i) => i.group === 'Operasional & Penggajian');
    expect(opsItems[0]?.label).toBe('Persetujuan');
    expect(opsItems[0]?.to).toBe('/admin/approval-monitoring');

    // Zero duplicate Lucide icons
    expect(new Set(ADMIN_NAV_ITEMS.map((i) => i.icon)).size).toBe(ADMIN_NAV_ITEMS.length);

    // All 4 merged sub-modules are indexed in Ctrl+K QuickJump aliases
    expect(ADMIN_QUICK_JUMP_ALIASES.map((a) => a.to)).toEqual([
      '/admin/employees?tab=documents',
      '/admin/attendance?tab=corrections',
      '/admin/leaves?tab=policies',
      '/admin/approval-monitoring?tab=workflows',
    ]);

    // Version bumped to 3.1.0
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('4.0.0');
  });

  it('[SIMP-07] preserves backward-compatible redirects for all 4 legacy URLs behind RBAC guards and exposes Ctrl+K QuickJump aliases', () => {
    const legacyCases = [
      {
        from: '/admin/documents',
        perms: ['employee.manage'],
        expected: '/admin/employees?tab=documents',
      },
      {
        from: '/admin/attendance-corrections',
        perms: ['attendance.manage', 'attendance.approve'],
        expected: '/admin/attendance?tab=corrections',
      },
      {
        from: '/admin/leave-management',
        perms: ['leave.manage'],
        expected: '/admin/leaves?tab=policies',
      },
      {
        from: '/admin/approval-workflows',
        perms: ['access_control.view', 'access_control.manage', 'organization.manage'],
        expected: '/admin/approval-monitoring?tab=workflows',
      },
    ];

    // 1. Authorized admin gets redirected to exact parent ?tab= route
    for (const tc of legacyCases) {
      const { unmount } = render(
        <AuthContext.Provider value={makeAuthWithPerms(ALL_ADMIN_PERMS)}>
          <MemoryRouter initialEntries={[tc.from]}>
            <Routes>
              <Route element={<ProtectedRoute requiredPermissions={tc.perms} />}>
                <Route path={tc.from} element={<Navigate to={tc.expected} replace />} />
              </Route>
              <Route path="/admin/*" element={<LocationProbe />} />
              <Route path="/403" element={<ForbiddenPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );
      expect(screen.getByTestId('loc-probe')).toHaveTextContent(tc.expected);
      unmount();
    }

    // 2. Unauthorized Finance Approver is STILL blocked with 403 on legacy routes
    const financeAuth = makeAuthWithPerms(['payroll.view', 'payroll.approve'], 'finance_approver');
    for (const tc of legacyCases) {
      const { unmount } = render(
        <AuthContext.Provider value={financeAuth}>
          <MemoryRouter initialEntries={[tc.from]}>
            <Routes>
              <Route element={<ProtectedRoute requiredPermissions={tc.perms} />}>
                <Route path={tc.from} element={<Navigate to={tc.expected} replace />} />
              </Route>
              <Route path="/admin/*" element={<LocationProbe />} />
              <Route path="/403" element={<ForbiddenPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );
      expect(screen.getByText(/403 · Akses ditolak/i)).toBeInTheDocument();
      unmount();
    }

    // 3. QuickJumpPalette (Ctrl+K) indexes the 4 merged module aliases for authorized admin
    render(
      <AuthContext.Provider value={makeAuthWithPerms(ALL_ADMIN_PERMS)}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(screen.getByText('Verifikasi Dokumen Karyawan')).toBeInTheDocument();
    expect(screen.getByText('Kebijakan & Saldo Cuti')).toBeInTheDocument();
    expect(screen.getByText('Atur Alur Persetujuan')).toBeInTheDocument();
  });

  it('[SIMP-06] AdminApprovalMonitoringPage auto-selects Antrean Tindakan HR when pending items exist and embeds Atur Alur tab with builder modal', async () => {
    const pendingHrLeave = {
      id: 'lv-hr-1',
      employee_id: 'emp-1',
      leave_type: 'annual_leave',
      start_date: '2026-12-28',
      end_date: '2026-12-29',
      reason: 'Keperluan keluarga',
      status: 'pending',
      approval_stage: 'hr',
      created_at: '2026-12-26T00:00:00Z',
      employee: { full_name: 'Andi Pratama', employee_code: 'PI-001', department_id: 'd-1' },
    } as unknown as LeaveRequest;
    mockListAdminLeaves.mockResolvedValue([pendingHrLeave]);

    render(
      <AuthContext.Provider value={makeAuthWithPerms(ALL_ADMIN_PERMS)}>
        <MemoryRouter initialEntries={['/admin/approval-monitoring']}>
          <AdminApprovalMonitoringPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Antrean Tindakan HR \(1\)/i })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    // Switch to embedded Atur Alur tab and open Builder modal
    fireEvent.click(screen.getByRole('tab', { name: 'Atur Alur' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Buat Alur Baru/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Buat Alur Baru/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Editor Alur Persetujuan/i)).toBeInTheDocument();
  });

  it('[SIMP-08 & SIMP-09 & SIMP-10] verifies Organization 4 tabs, Companies modal & user picker, Attendance quick status pills, Scheduling 4 tabs + History drawer, and RBAC 4 tabs', async () => {
    // 1. AdminOrganizationPage -> 4 consolidated tabs
    const { unmount: unmountOrg } = render(
      <AuthContext.Provider value={makeAuthWithPerms(ALL_ADMIN_PERMS)}>
        <MemoryRouter initialEntries={['/admin/organization']}>
          <AdminOrganizationPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Pohon Organisasi' })).toBeInTheDocument();
    });
    const orgTablist = screen.getByRole('tablist', { name: /Tab struktur organisasi/i });
    expect(within(orgTablist).getAllByRole('tab')).toHaveLength(4);
    unmountOrg();

    // 2. AdminCompaniesPage -> modal creation + user picker on Memberships
    const { unmount: unmountCo } = render(
      <AuthContext.Provider value={makeAuthWithPerms(ALL_ADMIN_PERMS)}>
        <MemoryRouter initialEntries={['/admin/companies']}>
          <AdminCompaniesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Tambah Perusahaan/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tambah Perusahaan/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));

    fireEvent.click(screen.getByRole('tab', { name: /Keanggotaan Pengguna/i }));
    expect(screen.getByLabelText(/Pilih Akun Pengguna Terdaftar/i)).toBeInTheDocument();
    unmountCo();

    // 3. AdminAttendancePage -> quick status pills + Koreksi Absensi tab + Semua tanggal terbaru
    const attRows = [
      {
        id: 'att-1',
        employee_id: 'emp-1',
        work_date: '2026-12-30',
        check_in_at: '2026-12-30T00:05:00Z',
        check_out_at: '2026-12-30T09:00:00Z',
        scheduled_start: '08:00:00',
        scheduled_end: '17:00:00',
        late_minutes: 0,
        employee: { full_name: 'Andi Pratama', employee_code: 'PI-001' },
        department: { id: 'd-1', name: 'Operasi' },
      },
      {
        id: 'att-2',
        employee_id: 'emp-2',
        work_date: '2026-12-30',
        check_in_at: '2026-12-30T00:35:00Z',
        check_out_at: '2026-12-30T09:00:00Z',
        scheduled_start: '08:00:00',
        scheduled_end: '17:00:00',
        late_minutes: 35,
        employee: { full_name: 'Budi Santoso', employee_code: 'PI-002' },
        department: { id: 'd-1', name: 'Operasi' },
      },
    ] as unknown as AttendanceRecord[];
    mockListAdminAttendances.mockResolvedValue(attRows);

    const { unmount: unmountAtt } = render(
      <AuthContext.Provider value={makeAuthWithPerms(ALL_ADMIN_PERMS)}>
        <MemoryRouter initialEntries={['/admin/attendance']}>
          <AdminAttendancePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByText('Andi Pratama')).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: 'Koreksi Absensi' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Semua tanggal terbaru/i })).toBeInTheDocument();
    // Click "Terlambat" status pill -> filters out on-time Andi
    fireEvent.click(screen.getByRole('button', { name: /Terlambat 1/i }));
    expect(screen.queryByText('Andi Pratama')).not.toBeInTheDocument();
    expect(screen.getByText('Budi Santoso')).toBeInTheDocument();
    unmountAtt();

    // 4. AdminSchedulingPage -> 4 tabs + Riwayat slide-over drawer
    const { unmount: unmountSched } = render(
      <AuthContext.Provider value={makeAuthWithPerms(ALL_ADMIN_PERMS)}>
        <MemoryRouter initialEntries={['/admin/workforce-scheduling']}>
          <AdminSchedulingPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Kalender Jadwal' })).toBeInTheDocument();
    });
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: /Riwayat \(0\)/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    unmountSched();

    // 5. AdminRbacPage -> 4 consolidated tabs + top KpiStrip
    render(
      <AuthContext.Provider value={makeAuthWithPerms(ALL_ADMIN_PERMS)}>
        <MemoryRouter initialEntries={['/admin/access-control']}>
          <AdminRbacPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Role & Matriks' })).toBeInTheDocument();
    });
    const rbacTablist = screen.getByRole('tablist', { name: /Tab hak akses dan delegasi/i });
    expect(within(rbacTablist).getAllByRole('tab')).toHaveLength(4);
    expect(screen.getByRole('button', { name: /Katalog Izin/i })).toBeInTheDocument();
  });
});
