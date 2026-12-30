import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthState } from '@/features/auth/useAuth';
import type { MyPermissionsResponse, SessionContext } from '@/types/domain';

interface FilterCall {
  table: string;
  op: string;
  col: string;
  val: unknown;
}

const recordedFilters: FilterCall[] = [];

function createQueryChain(table: string) {
  const chain = {
    select: () => chain,
    eq: (col: string, val: unknown) => {
      recordedFilters.push({ table, op: 'eq', col, val });
      return chain;
    },
    is: (col: string, val: unknown) => {
      recordedFilters.push({ table, op: 'is', col, val });
      return chain;
    },
    lte: (col: string, val: unknown) => {
      recordedFilters.push({ table, op: 'lte', col, val });
      return chain;
    },
    gte: (col: string, val: unknown) => {
      recordedFilters.push({ table, op: 'gte', col, val });
      return chain;
    },
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return chain;
}

const mockFrom = vi.fn((table: string) => createQueryChain(table));

vi.mock('@/lib/supabase', () => {
  const client = {
    from: (table: string) => mockFrom(table),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
  };
  return {
    isSupabaseConfigured: true,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

vi.mock('@/features/companies/AdminGroupDashboardPage', () => ({
  AdminGroupDashboardPage: () => {
    const loc = useLocation();
    return <div data-testid="group-dashboard-page">Group Dashboard ({loc.pathname})</div>;
  },
}));

vi.mock('@/app/layouts/AppShell', () => ({
  PersistentAppShell: ({ role }: { role: string }) => (
    <div data-testid={`shell-${role}`}>
      <OutletPassthrough />
    </div>
  ),
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { Outlet } from 'react-router-dom';
function OutletPassthrough() {
  return <Outlet />;
}

import { AppRouter } from '@/app/router';
import {
  getMyTodayApprovedLeave,
  getMyTodayAttendance,
} from '@/features/attendance/attendanceService';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AuthContext } from '@/features/auth/useAuth';
import { EtlPipelineTab } from '@/features/data-management/components/EtlPipelineTab';
import { PayrollOffcyclePanel } from '@/features/payroll/PayrollExpansionPanels';
import { getTodayInTimezoneISO } from '@/lib/geo';

const CO_A_ID = '00000000-0000-4000-8000-000000000001';
const CO_B_ID = '00000000-0000-4000-8000-000000000002';

const ADMIN_CTX: SessionContext = {
  user_id: 'user-admin-1',
  role: 'admin',
  employee_id: 'emp-admin-1',
  employee_code: 'PI-001',
  full_name: 'Admin Utama',
  employee_status: 'active',
  department_name: 'SDM',
};

const EMPLOYEE_CTX: SessionContext = {
  user_id: 'user-emp-1',
  role: 'employee',
  employee_id: 'emp-1',
  employee_code: 'PI-002',
  full_name: 'Budi Karyawan',
  employee_status: 'active',
  department_name: 'Operasional',
};

const CO_A_ONLY_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 80,
  roles: [
    {
      assignment_id: 'assign-1',
      role_code: 'company_admin',
      role_name: 'Admin Perusahaan',
      hierarchy_rank: 80,
      scope_type: 'company',
      scope_id: CO_A_ID,
      company_id: CO_A_ID,
    },
  ],
  grants: [
    {
      permission_code: 'payroll.manage',
      scope_type: 'company',
      scope_id: CO_A_ID,
      company_id: CO_A_ID,
      source: 'role',
    },
    {
      permission_code: 'reports.view',
      scope_type: 'company',
      scope_id: CO_A_ID,
      company_id: CO_A_ID,
      source: 'role',
    },
  ],
  delegated_grants: [],
};

const CO_B_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 80,
  roles: [
    {
      assignment_id: 'assign-2',
      role_code: 'company_admin',
      role_name: 'Admin Perusahaan',
      hierarchy_rank: 80,
      scope_type: 'company',
      scope_id: CO_B_ID,
      company_id: CO_B_ID,
    },
  ],
  grants: [
    {
      permission_code: 'payroll.manage',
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

function buildAuthState(overrides: Partial<AuthState> = {}): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: ADMIN_CTX,
    permissions: CO_A_ONLY_PERMS,
    permissionsError: null,
    companies: [
      {
        id: CO_A_ID,
        group_id: 'grp-1',
        group_name: 'PeopleInsight Group',
        code: 'PI-HQ',
        legal_name: 'PT PeopleInsight HQ',
        display_name: 'PeopleInsight HQ',
        registration_number_demo: null,
        tax_id_demo: null,
        address: null,
        city: 'Jakarta',
        logo_url: null,
        timezone: 'Asia/Jakarta',
        currency: 'IDR',
        is_active: true,
        is_default: true,
        is_current: true,
        membership_role: 'company_admin',
        employee_code_prefix: 'PI',
        default_work_start: '08:00:00',
        default_work_end: '17:00:00',
        default_late_grace_minutes: 10,
        allow_cross_dept_assignments: false,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
      {
        id: CO_B_ID,
        group_id: 'grp-1',
        group_name: 'PeopleInsight Group',
        code: 'PI-SG',
        legal_name: 'PeopleInsight SG Pte Ltd',
        display_name: 'PeopleInsight SG',
        registration_number_demo: null,
        tax_id_demo: null,
        address: null,
        city: 'Singapore',
        logo_url: null,
        timezone: 'Asia/Singapore',
        currency: 'SGD',
        is_active: true,
        is_default: false,
        is_current: false,
        membership_role: 'company_admin',
        employee_code_prefix: 'SG',
        default_work_start: '09:00:00',
        default_work_end: '18:00:00',
        default_late_grace_minutes: 10,
        allow_cross_dept_assignments: false,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    companiesLoaded: true,
    membershipRevoked: false,
    activeCompanyId: CO_A_ID,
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

describe('v2.9.0 Wave 3 — Timezone, ProtectedRoute Switch Guard, Routing, Chart & Repo Hygiene', () => {
  beforeEach(() => {
    recordedFilters.length = 0;
    mockFrom.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('1. queries today attendance and approved leave in the provided company timezone (defaulting to Asia/Makassar)', async () => {
    // 2026-12-30 16:30 UTC:
    // - Asia/Jakarta (+07:00)  -> 2026-12-30 23:30 (2026-12-30)
    // - Asia/Makassar (+08:00) -> 2026-12-31 00:30 (2026-12-31)
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T16:30:00Z'));

    await getMyTodayApprovedLeave('emp-wib', 'Asia/Jakarta');
    expect(recordedFilters).toContainEqual({
      table: 'leave_requests',
      op: 'lte',
      col: 'start_date',
      val: '2026-12-30',
    });
    expect(recordedFilters).toContainEqual({
      table: 'leave_requests',
      op: 'gte',
      col: 'end_date',
      val: '2026-12-30',
    });

    recordedFilters.length = 0;
    await getMyTodayAttendance('emp-wib', 'Asia/Jakarta');
    expect(recordedFilters).toContainEqual({
      table: 'attendances',
      op: 'gte',
      col: 'work_date',
      val: '2026-12-29',
    });
    expect(recordedFilters).toContainEqual({
      table: 'attendances',
      op: 'eq',
      col: 'work_date',
      val: '2026-12-30',
    });

    // Backward-compatible default when timezone is omitted -> Asia/Makassar (2026-12-31)
    recordedFilters.length = 0;
    await getMyTodayAttendance('emp-wita');
    expect(recordedFilters).toContainEqual({
      table: 'attendances',
      op: 'eq',
      col: 'work_date',
      val: '2026-12-31',
    });

    recordedFilters.length = 0;
    await getMyTodayApprovedLeave('emp-wita');
    expect(recordedFilters).toContainEqual({
      table: 'leave_requests',
      op: 'lte',
      col: 'start_date',
      val: '2026-12-31',
    });
  });

  it('2. holds ProtectedRoute in loading state during company switch and permission refresh (prevents stale /403 flash)', () => {
    // Stale permissions from CO_A while activeCompanyId is already CO_B and switchingCompany=true
    const switchingAuth = buildAuthState({
      activeCompanyId: CO_B_ID,
      permissions: CO_A_ONLY_PERMS,
      switchingCompany: true,
      permissionsLoading: true,
    });

    const { rerender } = render(
      <AuthContext.Provider value={switchingAuth}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <Routes>
            <Route path="/403" element={<div data-testid="forbidden-page">403 Forbidden</div>} />
            <Route
              element={
                <ProtectedRoute requiredPermissions={['payroll.manage']} scope="company" />
              }
            >
              <Route path="/admin/payroll" element={<div data-testid="payroll-page">Payroll</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/Memeriksa sesi dan hak akses/i)).toBeInTheDocument();
    expect(screen.queryByTestId('forbidden-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('payroll-page')).not.toBeInTheDocument();

    // Even if switchingCompany flips false while permissionsLoading is still true on a requiredPermissions route
    rerender(
      <AuthContext.Provider
        value={buildAuthState({
          activeCompanyId: CO_B_ID,
          permissions: CO_A_ONLY_PERMS,
          switchingCompany: false,
          permissionsLoading: true,
        })}
      >
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <Routes>
            <Route path="/403" element={<div data-testid="forbidden-page">403 Forbidden</div>} />
            <Route
              element={
                <ProtectedRoute requiredPermissions={['payroll.manage']} scope="company" />
              }
            >
              <Route path="/admin/payroll" element={<div data-testid="payroll-page">Payroll</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/Memeriksa sesi dan hak akses/i)).toBeInTheDocument();
    expect(screen.queryByTestId('forbidden-page')).not.toBeInTheDocument();

    // Once new permissions for CO_B finish loading, allowed page renders cleanly
    rerender(
      <AuthContext.Provider
        value={buildAuthState({
          activeCompanyId: CO_B_ID,
          permissions: CO_B_PERMS,
          switchingCompany: false,
          permissionsLoading: false,
        })}
      >
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <Routes>
            <Route path="/403" element={<div data-testid="forbidden-page">403 Forbidden</div>} />
            <Route
              element={
                <ProtectedRoute requiredPermissions={['payroll.manage']} scope="company" />
              }
            >
              <Route path="/admin/payroll" element={<div data-testid="payroll-page">Payroll</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByTestId('payroll-page')).toBeInTheDocument();
    expect(screen.queryByTestId('forbidden-page')).not.toBeInTheDocument();
  });

  it('3. redirects /admin/group to /admin/group-dashboard for authorized admins and enforces auth/RBAC guards', async () => {
    // 3a. Authorized admin -> redirected to /admin/group-dashboard
    const adminAuth = buildAuthState();
    const { unmount } = render(
      <AuthContext.Provider value={adminAuth}>
        <MemoryRouter initialEntries={['/admin/group']}>
          <AppRouter />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('group-dashboard-page')).toHaveTextContent(
        'Group Dashboard (/admin/group-dashboard)',
      );
    });
    unmount();

    // 3b. Unauthenticated visitor -> redirected to /login
    const unauth = buildAuthState({ context: null, permissions: null });
    const { unmount: unmountUnauth } = render(
      <AuthContext.Provider value={unauth}>
        <MemoryRouter initialEntries={['/admin/group']}>
          <AppRouter />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Email/i)).toBeInTheDocument();
    });
    unmountUnauth();

    // 3c. Employee without group dashboard permission -> redirected to /403
    const empAuth = buildAuthState({
      context: EMPLOYEE_CTX,
      permissions: {
        is_legacy_admin_fallback: false,
        max_rank: 10,
        roles: [
          {
            role_code: 'employee_self',
            role_name: 'Karyawan',
            hierarchy_rank: 10,
            scope_type: 'company',
            scope_id: CO_A_ID,
            company_id: CO_A_ID,
          },
        ],
        grants: [],
        delegated_grants: [],
      },
    });
    render(
      <AuthContext.Provider value={empAuth}>
        <MemoryRouter initialEntries={['/admin/group']}>
          <AppRouter />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/403|Akses Ditolak/i)).toBeInTheDocument();
    });
  });

  it('4. uses dynamic default dates in EtlPipelineTab and PayrollOffcyclePanel', () => {
    const { unmount } = render(
      <EtlPipelineTab
        etlRuns={[]}
        activeTimezone="Asia/Jakarta"
        todayIso="2027-03-18"
        onRefreshRuns={vi.fn().mockResolvedValue(undefined)}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Mode eksekusi/i), { target: { value: 'full' } });
    const startInput = screen.getByLabelText(/Mulai tanggal/i) as HTMLInputElement;
    expect(startInput.value).toBe('2027-03-01');
    unmount();

    const expectedTodayWib = getTodayInTimezoneISO('Asia/Jakarta');
    render(
      <AuthContext.Provider value={buildAuthState()}>
        <PayrollOffcyclePanel
          companyId={CO_A_ID}
          currency="IDR"
          canManage={true}
          canApprove={true}
          runs={[]}
          offboardings={[]}
          onRefresh={vi.fn().mockResolvedValue(undefined)}
          onError={vi.fn()}
          onToast={vi.fn()}
        />
      </AuthContext.Provider>,
    );

    const thrDateInput = screen.getByLabelText(/Tanggal efektif THR/i) as HTMLInputElement;
    expect(thrDateInput.value).toBe(expectedTodayWib);
  });

  it('5. enforces mobile chart tickMargin, requireSupabaseClient consistency, and repo hygiene', () => {
    const root = process.cwd();

    // Chart XAxis tickMargin=8 on weekly attendance trend charts
    for (const rel of [
      'src/features/analytics/AdminAnalyticsPage.tsx',
      'src/features/analytics/AttendanceAnalytics.tsx',
      'src/features/dashboard/AdminDashboardPage.tsx',
    ]) {
      const src = readFileSync(resolve(root, rel), 'utf8');
      expect(src).toContain('tickMargin={8}');
    }

    // Direct supabase imports removed in favor of requireSupabaseClient() in target modules
    for (const rel of [
      'src/features/auth/AuthContext.tsx',
      'src/features/approvals/approvalHistoryService.ts',
      'src/features/notifications/notificationService.ts',
      'src/features/settings/SettingsPage.tsx',
      'src/hooks/useSidebarPendingCounts.ts',
    ]) {
      const src = readFileSync(resolve(root, rel), 'utf8');
      expect(src).toContain('requireSupabaseClient');
      expect(src).not.toMatch(/import\s*\{[^}]*\bsupabase\b[^}]*\}\s*from\s*['"]@\/lib\/supabase['"]/);
    }

    // Repo hygiene: graphify-out/ ignored and unused @fontsource/inter removed from package.json
    const gitignore = readFileSync(resolve(root, '.gitignore'), 'utf8');
    expect(gitignore).toContain('graphify-out/');

    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['@fontsource/inter']).toBeUndefined();
    expect(pkg.devDependencies?.['@fontsource/inter']).toBeUndefined();
  });
});
