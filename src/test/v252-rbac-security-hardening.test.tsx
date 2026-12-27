import * as React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell, PersistentAppShell } from '@/app/layouts/AppShell';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import { AuthProvider } from '@/features/auth/AuthContext';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AuthContext, useAuth, type AuthState } from '@/features/auth/useAuth';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import { AdminEmployeesPage } from '@/features/employees/AdminEmployeesPage';
import {
  canAccessAdminPortal,
  canManageCompanyAccounts,
  DEFAULT_COMPANY_ID,
  evaluateUiPermission,
  hasOperationalConsoleAccess,
  resolveActiveCompanyRoleLabel,
} from '@/features/rbac/usePermission';
import { SettingsPage } from '@/features/settings/SettingsPage';
import type {
  CompanySummary,
  MyPermissionsResponse,
  SessionContext,
} from '@/types/domain';

type AuthChangeCallback = (event: string, session?: unknown) => void;

const mockRpc = vi.fn();
const mockGetSession = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockSignOut = vi.fn();
const mockUpdateUser = vi.fn();
let authListeners: AuthChangeCallback[] = [];

vi.mock('@/lib/supabase', () => {
  const client = {
    rpc: (...args: unknown[]) => mockRpc(...args),
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      signInWithPassword: (...args: unknown[]) => mockSignInWithPassword(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
      onAuthStateChange: (cb: AuthChangeCallback) => {
        authListeners.push(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                authListeners = authListeners.filter((fn) => fn !== cb);
              },
            },
          },
        };
      },
    },
  };
  return {
    isSupabaseConfigured: true,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

const listEmployeeAccountStatusesMock = vi.fn();
vi.mock('@/services/accountLifecycleService', () => ({
  listEmployeeAccountStatuses: (...args: unknown[]) =>
    listEmployeeAccountStatusesMock(...args),
  provisionEmployeeAccount: vi.fn(),
  resetEmployeePassword: vi.fn(),
  setEmployeeAccountStatus: vi.fn(),
  updateEmployeeAccountRole: vi.fn(),
}));

const listEmployeesMock = vi.fn();
const listDepartmentsMock = vi.fn();
const listProvisionedProfilesMock = vi.fn();
vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: (...args: unknown[]) => listEmployeesMock(...args),
  listDepartments: (...args: unknown[]) => listDepartmentsMock(...args),
  listProvisionedProfiles: (...args: unknown[]) => listProvisionedProfilesMock(...args),
  deactivateEmployee: vi.fn(),
  upsertDepartment: vi.fn(),
  upsertEmployee: vi.fn(),
}));

const getHrAnalyticsMock = vi.fn();
const getHrReportMock = vi.fn();
const getGroupWorkforceHeadcountMock = vi.fn();
vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: (...args: unknown[]) => getHrAnalyticsMock(...args),
  getHrReport: (...args: unknown[]) => getHrReportMock(...args),
  getGroupWorkforceHeadcount: (...args: unknown[]) => getGroupWorkforceHeadcountMock(...args),
  logReportExport: vi.fn().mockResolvedValue(undefined),
  refreshAttendanceFacts: vi.fn().mockResolvedValue({ rows_written: 0 }),
}));

vi.mock('@/features/analytics/contractRadarService', () => ({
  listExpiringContractsRadar: vi.fn().mockResolvedValue([]),
}));

const getApprovalMonitoringMock = vi.fn();
vi.mock('@/features/approvals/approvalEngineService', () => ({
  getApprovalMonitoring: (...args: unknown[]) => getApprovalMonitoringMock(...args),
  getMyApprovalInbox: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  listAdminAttendances: vi.fn().mockResolvedValue([]),
  getActiveOffice: vi.fn().mockResolvedValue(null),
  adminSetOffice: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  listAdminAttendanceCorrections: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  listAdminLeaves: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/overtime/overtimeService', () => ({
  listAdminOvertimeRequests: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: () => 'standard' as const,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

const CO_HQ_ID = DEFAULT_COMPANY_ID;
const CO_B_ID = '00000000-0000-4000-8000-000000000020';
const DEPT_HQ_ID = '00000000-0000-4000-8000-000000000101';

const CO_HQ: CompanySummary = {
  id: CO_HQ_ID,
  group_id: 'grp-1',
  group_name: 'GRP-E2E',
  code: 'PI-HQ',
  legal_name: 'PeopleInsight HQ',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: null,
  tax_id_demo: null,
  address: null,
  city: 'Makassar',
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'member',
  employee_code_prefix: 'PI-',
  default_work_start: '08:00:00',
  default_work_end: '17:00:00',
  default_late_grace_minutes: 15,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

const CO_B: CompanySummary = {
  ...CO_HQ,
  id: CO_B_ID,
  code: 'PI-AUD-B',
  legal_name: 'PeopleInsight Audit B',
  display_name: 'PeopleInsight Audit B',
  is_default: false,
  is_current: false,
};

const BASE_EMP_CTX: SessionContext = {
  user_id: 'u-emp-1',
  role: 'employee',
  employee_id: 'emp-1',
  employee_code: 'PI-001',
  full_name: 'Rina Auditor',
  employee_status: 'active',
  department_name: 'Operasional',
};

function makeAuth(overrides: Partial<AuthState>): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: BASE_EMP_CTX,
    permissions: null,
    permissionsError: null,
    companies: [CO_HQ, CO_B],
    activeCompanyId: CO_HQ_ID,
    companiesLoaded: true,
    membershipRevoked: false,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
    ...overrides,
  };
}

const DEPT_MGR_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 40,
  roles: [
    {
      role_code: 'department_manager',
      role_name: 'Manajer Departemen',
      hierarchy_rank: 40,
      scope_type: 'department',
      scope_id: DEPT_HQ_ID,
      company_id: CO_HQ_ID,
    },
  ],
  grants: [
    {
      permission_code: 'employee.view',
      scope_type: 'department',
      scope_id: DEPT_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'leave.view',
      scope_type: 'department',
      scope_id: DEPT_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'leave.approve',
      scope_type: 'department',
      scope_id: DEPT_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'reports.view',
      scope_type: 'department',
      scope_id: DEPT_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
  ],
  delegated_grants: [],
};

const FINANCE_COMPANY_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 60,
  roles: [
    {
      role_code: 'finance_approver',
      role_name: 'Finance Approver',
      hierarchy_rank: 60,
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
    },
  ],
  grants: [
    {
      permission_code: 'payroll.view',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'payroll.approve',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'reports.view',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'reports.export',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
  ],
  delegated_grants: [],
};

const HR_MGR_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 70,
  roles: [
    {
      role_code: 'hr_manager',
      role_name: 'HR Manager',
      hierarchy_rank: 70,
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
    },
  ],
  grants: [
    {
      permission_code: 'employee.view',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'employee.create',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'employee.manage',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
  ],
  delegated_grants: [],
};

const MULTI_COMPANY_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 80,
  roles: [
    {
      role_code: 'company_admin',
      role_name: 'Company Admin',
      hierarchy_rank: 80,
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
    },
    {
      role_code: 'finance_approver',
      role_name: 'Finance Approver',
      hierarchy_rank: 60,
      scope_type: 'company',
      scope_id: CO_B_ID,
      company_id: CO_B_ID,
    },
  ],
  grants: [
    {
      permission_code: 'employee.manage',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'access_control.manage',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      company_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'payroll.approve',
      scope_type: 'company',
      scope_id: CO_B_ID,
      company_id: CO_B_ID,
      source: 'role',
    },
    {
      permission_code: 'reports.view',
      scope_type: 'company',
      scope_id: CO_B_ID,
      company_id: CO_B_ID,
      source: 'role',
    },
  ],
  delegated_grants: [],
};

function AuthStateProbe({
  onSnapshot,
}: {
  onSnapshot?: (snap: {
    loading: boolean;
    permissionsLoading: boolean;
    hasContext: boolean;
    activeCompanyId: string | null | undefined;
    membershipRevoked: boolean;
    authNotice: string | null;
  }) => void;
}) {
  const auth = useAuth();
  React.useEffect(() => {
    onSnapshot?.({
      loading: auth.loading,
      permissionsLoading: Boolean(auth.permissionsLoading),
      hasContext: Boolean(auth.context),
      activeCompanyId: auth.activeCompanyId,
      membershipRevoked: Boolean(auth.membershipRevoked),
      authNotice: auth.authNotice,
    });
  }, [auth, onSnapshot]);

  return (
    <div>
      <span data-testid="probe-user">{auth.context?.full_name ?? 'NONE'}</span>
      <span data-testid="probe-notice">{auth.authNotice ?? ''}</span>
      <span data-testid="probe-revoked">{auth.membershipRevoked ? 'REVOKED' : 'OK'}</span>
      <span data-testid="probe-perms-loading">{auth.permissionsLoading ? 'YES' : 'NO'}</span>
      <span data-testid="probe-company">{auth.activeCompanyId ?? 'NULL'}</span>
    </div>
  );
}

describe('v2.5.2 Wave 2 — RBAC Security, Hydration, RPC Guards & Role Label Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authListeners = [];
    mockSignOut.mockResolvedValue({ error: null });
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    listEmployeesMock.mockResolvedValue([]);
    listDepartmentsMock.mockResolvedValue([]);
    listProvisionedProfilesMock.mockResolvedValue([]);
    listEmployeeAccountStatusesMock.mockResolvedValue({});
    getGroupWorkforceHeadcountMock.mockResolvedValue([]);
    getApprovalMonitoringMock.mockResolvedValue([]);
    getHrReportMock.mockResolvedValue([]);
    getHrAnalyticsMock.mockResolvedValue({
      currency: 'IDR',
      kpis: {
        active_headcount: 2,
        present_days: 20,
        expected_workdays: 22,
        late_days: 1,
        leave_days: 0,
        absent_days: 1,
        incomplete_days: 0,
        pending_leaves: 0,
      },
      freshness: { last_refreshed_at: null, is_stale: false },
      headcount_by_department: [],
      status_distribution: [],
      weekly_trend: [],
      late_by_department: [],
      monthly_payroll: [],
    });
  });

  it('1. [AUD-P0-01/P1-01/P1-02] usePermission rejects activeCompanyId=null, cross-company department grants, suspended users, and department grants on company scope', () => {
    // (a) activeCompanyId === null denies ALL non-global scopes (company, department, branch, business_unit)
    expect(
      evaluateUiPermission(FINANCE_COMPANY_PERMS, 'employee', 'payroll.approve', 'any', null),
    ).toBe(false);
    expect(
      evaluateUiPermission(DEPT_MGR_PERMS, 'employee', 'leave.approve', 'any', null),
    ).toBe(false);
    expect(hasOperationalConsoleAccess(DEPT_MGR_PERMS, 'employee', null)).toBe(false);
    expect(canAccessAdminPortal(FINANCE_COMPANY_PERMS, 'employee', null)).toBe(false);

    // (b) department grant from PI-HQ MUST NOT leak when activeCompanyId is PI-AUD-B
    expect(
      evaluateUiPermission(DEPT_MGR_PERMS, 'employee', 'leave.approve', 'any', CO_HQ_ID),
    ).toBe(true);
    expect(
      evaluateUiPermission(DEPT_MGR_PERMS, 'employee', 'leave.approve', 'any', CO_B_ID),
    ).toBe(false);
    expect(hasOperationalConsoleAccess(DEPT_MGR_PERMS, 'employee', CO_B_ID)).toBe(false);

    // (c) scope='company' rejects department_manager, accepts company_admin & finance_approver
    expect(
      evaluateUiPermission(DEPT_MGR_PERMS, 'employee', 'reports.view', 'company', CO_HQ_ID),
    ).toBe(false);
    expect(
      evaluateUiPermission(FINANCE_COMPANY_PERMS, 'employee', 'reports.view', 'company', CO_HQ_ID),
    ).toBe(true);

    // (d) is_suspended === true denies EVERY permission including global super_admin
    const suspendedSuper: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      is_suspended: true,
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
        {
          permission_code: 'access_control.manage',
          scope_type: 'global',
          scope_id: null,
          source: 'role',
        },
      ],
      delegated_grants: [],
    };
    expect(
      evaluateUiPermission(suspendedSuper, 'admin', 'access_control.manage', 'any', CO_HQ_ID),
    ).toBe(false);
    expect(hasOperationalConsoleAccess(suspendedSuper, 'admin', CO_HQ_ID)).toBe(false);
    expect(canAccessAdminPortal(suspendedSuper, 'admin', CO_HQ_ID)).toBe(false);

    // (e) canManageCompanyAccounts allows company_admin on active company, denies hr_manager & department_manager
    expect(canManageCompanyAccounts(MULTI_COMPANY_PERMS, 'employee', CO_HQ_ID, 'company_admin')).toBe(
      true,
    );
    expect(canManageCompanyAccounts(MULTI_COMPANY_PERMS, 'employee', CO_B_ID, 'member')).toBe(
      false,
    );
    expect(canManageCompanyAccounts(HR_MGR_PERMS, 'employee', CO_HQ_ID, 'member')).toBe(false);
    expect(canManageCompanyAccounts(DEPT_MGR_PERMS, 'employee', CO_HQ_ID, 'member')).toBe(false);
  });

  it('2a. [AUD-P0-01] AuthContext signs out, clears state, and surfaces friendly notice on ACCOUNT_SUSPENDED & is_suspended:true', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'tok-susp', user: { id: 'u-susp' } } },
      error: null,
    });
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === 'get_my_session_context') {
        return {
          data: null,
          error: { message: 'ACCOUNT_SUSPENDED: Akun ditangguhkan', code: 'P0001' },
        };
      }
      return { data: null, error: null };
    });

    const { unmount } = render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('probe-user')).toHaveTextContent('NONE');
      expect(screen.getByTestId('probe-notice')).toHaveTextContent(
        /Akun Anda sedang ditangguhkan oleh admin/i,
      );
    });
    unmount();

    // Case 2: get_my_permissions() returns is_suspended: true
    mockSignOut.mockClear();
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === 'get_my_session_context') {
        return { data: BASE_EMP_CTX, error: null };
      }
      if (fn === 'get_my_permissions') {
        return {
          data: {
            is_legacy_admin_fallback: false,
            is_suspended: true,
            max_rank: 0,
            roles: [],
            grants: [],
            delegated_grants: [],
          },
          error: null,
        };
      }
      if (fn === 'get_my_companies') {
        return { data: { active_company_id: null, companies: [] }, error: null };
      }
      return { data: null, error: null };
    });

    render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('probe-user')).toHaveTextContent('NONE');
      expect(screen.getByTestId('probe-notice')).toHaveTextContent(
        /Akun Anda sedang ditangguhkan oleh admin/i,
      );
    });
  });

  it('2b. [AUD-P1-06] AuthContext waits for BOTH get_my_permissions and get_my_companies before releasing permissionsLoading/context', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'tok-ok', user: { id: 'u-emp-1' } } },
      error: null,
    });

    let resolveCompanies!: (val: unknown) => void;
    const companiesPromise = new Promise((resolve) => {
      resolveCompanies = resolve;
    });

    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'get_my_session_context') {
        return Promise.resolve({ data: BASE_EMP_CTX, error: null });
      }
      if (fn === 'get_my_permissions') {
        // Resolves IMMEDIATELY before get_my_companies
        return Promise.resolve({ data: FINANCE_COMPANY_PERMS, error: null });
      }
      if (fn === 'get_my_companies') {
        return companiesPromise;
      }
      return Promise.resolve({ data: null, error: null });
    });

    const snapshots: Array<{
      loading: boolean;
      permissionsLoading: boolean;
      hasContext: boolean;
      activeCompanyId: string | null | undefined;
    }> = [];

    render(
      <AuthProvider>
        <AuthStateProbe onSnapshot={(s) => snapshots.push(s)} />
      </AuthProvider>,
    );

    // Give get_my_session_context + get_my_permissions time to settle while get_my_companies is still pending
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    // Must keep permissionsLoading=true and NEVER expose hydrated context with activeCompanyId=null while companies RPC is still in-flight
    expect(screen.getByTestId('probe-perms-loading')).toHaveTextContent('YES');
    expect(screen.getByTestId('probe-user')).toHaveTextContent('NONE');
    const racedSnapshot = snapshots.find(
      (s) => s.hasContext && !s.permissionsLoading && !s.activeCompanyId,
    );
    expect(racedSnapshot).toBeUndefined();

    // Now resolve get_my_companies
    await act(async () => {
      resolveCompanies({ data: { active_company_id: CO_HQ_ID, companies: [CO_HQ] }, error: null });
      await new Promise((r) => setTimeout(r, 20));
    });

    await waitFor(() => {
      expect(screen.getByTestId('probe-user')).toHaveTextContent('Rina Auditor');
      expect(screen.getByTestId('probe-company')).toHaveTextContent(CO_HQ_ID);
      expect(screen.getByTestId('probe-perms-loading')).toHaveTextContent('NO');
    });
  });

  it('2c. [AUD-P1-01] Revoked membership (companies=[]) blocks admin portal and shows friendly message with sign-out button', async () => {
    // 1. Real AuthProvider marks membershipRevoked=true when get_my_companies returns []
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'tok-rev', user: { id: 'u-emp-1' } } },
      error: null,
    });
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === 'get_my_session_context') return { data: BASE_EMP_CTX, error: null };
      if (fn === 'get_my_permissions') return { data: FINANCE_COMPANY_PERMS, error: null };
      if (fn === 'get_my_companies') {
        return { data: { active_company_id: null, companies: [] }, error: null };
      }
      return { data: null, error: null };
    });

    const { unmount } = render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe-revoked')).toHaveTextContent('REVOKED');
    });
    unmount();

    // 2. PersistentAppShell blocks admin portal and renders friendly notice + sign-out button
    const signOutFn = vi.fn().mockResolvedValue(undefined);
    const revokedAuth = makeAuth({
      context: BASE_EMP_CTX,
      permissions: FINANCE_COMPANY_PERMS,
      companies: [],
      activeCompanyId: null,
      companiesLoaded: true,
      membershipRevoked: true,
      signOut: signOutFn,
    });

    render(
      <AuthContext.Provider value={revokedAuth}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <Routes>
            <Route element={<PersistentAppShell role="admin" />}>
              <Route path="/admin/dashboard" element={<div>Rahasia Dashboard</div>} />
            </Route>
            <Route path="/login" element={<div>Halaman Login</div>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByText(/Keanggotaan perusahaan Anda tidak aktif atau telah dicabut/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('Rahasia Dashboard')).not.toBeInTheDocument();
    expect(screen.queryByText('Payroll')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Keluar dari sesi/i }));
    await waitFor(() => {
      expect(signOutFn).toHaveBeenCalledTimes(1);
    });
  });

  it('3. [AUD-P1-03] AppShell must_change_password banner links finance_approver to /employee/settings and company_admin to /admin/settings', async () => {
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          user: {
            id: 'u-emp-1',
            user_metadata: { must_change_password: true },
          },
        },
      },
      error: null,
    });

    // Finance approver on /admin/dashboard cannot access /admin/settings -> link MUST go to /employee/settings
    const { unmount } = render(
      <AuthContext.Provider
        value={makeAuth({
          permissions: FINANCE_COMPANY_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten Finance</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Ganti Kata Sandi/i })).toHaveAttribute(
        'href',
        '/employee/settings',
      );
    });
    unmount();

    // Company admin with access_control.manage CAN access /admin/settings -> link goes to /admin/settings
    render(
      <AuthContext.Provider
        value={makeAuth({
          permissions: MULTI_COMPANY_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten Admin</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Ganti Kata Sandi/i })).toHaveAttribute(
        'href',
        '/admin/settings',
      );
    });
  });

  it('4a. [AUD-P1-04/P1-05] AdminEmployeesPage skips list_account_statuses & listProvisionedProfiles for department_manager and skips list_account_statuses for hr_manager', async () => {
    // Department manager: only employee.view -> neither listEmployeeAccountStatuses nor listProvisionedProfiles should be called
    const { unmount } = render(
      <AuthContext.Provider
        value={makeAuth({
          permissions: DEPT_MGR_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/employees']}>
          <AdminEmployeesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(listEmployeesMock).toHaveBeenCalledTimes(1);
    });
    expect(listProvisionedProfilesMock).not.toHaveBeenCalled();
    expect(listEmployeeAccountStatusesMock).not.toHaveBeenCalled();
    unmount();

    // HR Manager: has employee.manage but NOT company_admin -> calls listProvisionedProfiles, NOT listEmployeeAccountStatuses
    vi.clearAllMocks();
    listEmployeesMock.mockResolvedValue([]);
    listDepartmentsMock.mockResolvedValue([]);
    listProvisionedProfilesMock.mockResolvedValue([]);

    render(
      <AuthContext.Provider
        value={makeAuth({
          permissions: HR_MGR_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/employees']}>
          <AdminEmployeesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(listEmployeesMock).toHaveBeenCalledTimes(1);
      expect(listProvisionedProfilesMock).toHaveBeenCalledTimes(1);
    });
    expect(listEmployeeAccountStatusesMock).not.toHaveBeenCalled();
  });

  it('4b. [AUD-P1-05] AdminAnalyticsPage skips getHrReport(attendance_summary) for finance_approver without attendance.view', async () => {
    render(
      <AuthContext.Provider
        value={makeAuth({
          permissions: FINANCE_COMPANY_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/analytics']}>
          <AdminAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(getHrAnalyticsMock).toHaveBeenCalledTimes(1);
    });
    expect(getHrReportMock).not.toHaveBeenCalled();
  });

  it('4c. [AUD-P2-02] Department manager on AdminDashboardPage does NOT invoke company-scoped get_hr_analytics or get_approval_monitoring, and sidebar/routes hide Analitik & Monitoring', async () => {
    const { unmount } = render(
      <AuthContext.Provider
        value={makeAuth({
          permissions: DEPT_MGR_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AdminDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(listEmployeesMock).toHaveBeenCalledTimes(1);
    });
    expect(getHrAnalyticsMock).not.toHaveBeenCalled();
    expect(getApprovalMonitoringMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: /Analitik & Laporan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Monitoring Persetujuan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Buka analitik/i })).not.toBeInTheDocument();
    unmount();

    // Direct navigation to company-scoped /admin/analytics -> 403 for department_manager
    render(
      <AuthContext.Provider
        value={makeAuth({
          permissions: DEPT_MGR_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/analytics']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermissions={['reports.view']} scope="company" />}>
              <Route path="/admin/analytics" element={<div>Analitik Rahasia</div>} />
            </Route>
            <Route path="/403" element={<ForbiddenPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByText(/403 · Akses ditolak/i)).toBeInTheDocument();
    expect(screen.queryByText('Analitik Rahasia')).not.toBeInTheDocument();
  });

  it('5. [AUD-P2-01/P2-03] Role label updates dynamically per active company in AppShell footer and displays RBAC role (not Karyawan) in SettingsPage', async () => {
    expect(resolveActiveCompanyRoleLabel(MULTI_COMPANY_PERMS, CO_HQ_ID, 'employee')).toBe(
      'Admin Perusahaan',
    );
    expect(resolveActiveCompanyRoleLabel(MULTI_COMPANY_PERMS, CO_B_ID, 'employee')).toBe(
      'Approver Keuangan',
    );

    const { rerender, unmount } = render(
      <AuthContext.Provider
        value={makeAuth({
          permissions: MULTI_COMPANY_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getAllByText('Admin Perusahaan').length).toBeGreaterThanOrEqual(1);

    rerender(
      <AuthContext.Provider
        value={makeAuth({
          permissions: MULTI_COMPANY_PERMS,
          activeCompanyId: CO_B_ID,
          companySwitchNonce: 1,
        })}
      >
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getAllByText('Approver Keuangan').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Admin Perusahaan')).not.toBeInTheDocument();
    unmount();

    // SettingsPage for employee-linked company_admin shows "Admin Perusahaan", NOT "Karyawan"
    render(
      <AuthContext.Provider
        value={makeAuth({
          context: { ...BASE_EMP_CTX, role: 'employee' },
          permissions: MULTI_COMPANY_PERMS,
          activeCompanyId: CO_HQ_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/settings']}>
          <SettingsPage role="admin" />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByText(/Simpan lokasi kantor/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Peran akun:/i).textContent).toContain('Admin Perusahaan');
    expect(screen.getByText(/Peran akun:/i).textContent).not.toContain('Karyawan');
  });
});
