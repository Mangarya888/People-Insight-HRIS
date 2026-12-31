import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminCompaniesPage } from '@/features/companies/AdminCompaniesPage';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import {
  DEFAULT_COMPANY_ID,
  evaluateOperationalPermissions,
  evaluateUiPermission,
  hasOperationalConsoleAccess,
} from '@/features/rbac/usePermission';
import type {
  CompanySummary,
  MyPermissionsResponse,
  SessionContext,
} from '@/types/domain';

const getMyCompaniesMock = vi.fn();
const listGroupsMock = vi.fn();
const getGroupDashMock = vi.fn();

vi.mock('@/features/companies/companyService', () => ({
  getMyCompanies: (...args: unknown[]) => getMyCompaniesMock(...args),
  listCompanyGroups: (...args: unknown[]) => listGroupsMock(...args),
  getGroupDashboard: (...args: unknown[]) => getGroupDashMock(...args),
  manageCompanyMembership: vi.fn().mockResolvedValue({ is_active: true }),
  upsertCompanyGroup: vi.fn().mockResolvedValue({}),
  upsertCompany: vi.fn().mockResolvedValue({}),
  updateCompanyConfig: vi.fn().mockResolvedValue({}),
}));

const CO_A_ID = DEFAULT_COMPANY_ID;
const CO_B_ID = '00000000-0000-4000-8000-000000000020';

const CO_A: CompanySummary = {
  id: CO_A_ID,
  group_id: '00000000-0000-4000-8000-000000000001',
  group_name: 'PeopleInsight Group',
  code: 'PI-HQ',
  legal_name: 'PT PeopleInsight Demo Indonesia',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: 'NIB-001',
  tax_id_demo: 'NPWP-001',
  address: 'Denpasar',
  city: 'Denpasar',
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'company_admin',
  employee_code_prefix: 'PI-',
  default_work_start: '08:00:00',
  default_work_end: '17:00:00',
  default_late_grace_minutes: 15,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

const CO_B: CompanySummary = {
  ...CO_A,
  id: CO_B_ID,
  code: 'PI-SG',
  legal_name: 'PeopleInsight SG Pte Ltd',
  display_name: 'PeopleInsight SG',
  timezone: 'Asia/Singapore',
  currency: 'SGD',
  is_default: false,
  is_current: false,
  membership_role: 'member',
};

const LEGACY_ADMIN_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: true,
  max_rank: 80,
  roles: [
    {
      role_code: 'company_admin',
      role_name: 'Company Admin (Legacy PI-HQ Fallback)',
      hierarchy_rank: 80,
      scope_type: 'company',
      scope_id: CO_A_ID,
    },
  ],
  grants: [
    {
      permission_code: 'employee.manage',
      scope_type: 'company',
      scope_id: CO_A_ID,
      source: 'legacy_admin_fallback',
    },
  ],
  delegated_grants: [],
};

const CO_A_ADMIN_ONLY_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 80,
  roles: [
    {
      role_code: 'company_admin',
      role_name: 'Company Admin',
      hierarchy_rank: 80,
      scope_type: 'company',
      scope_id: CO_A_ID,
    },
  ],
  grants: [
    { permission_code: 'payroll.manage', scope_type: 'company', scope_id: CO_A_ID, source: 'role' },
    { permission_code: 'organization.manage', scope_type: 'company', scope_id: CO_A_ID, source: 'role' },
    { permission_code: 'access_control.manage', scope_type: 'company', scope_id: CO_A_ID, source: 'role' },
  ],
  delegated_grants: [],
};

const SUPER_ADMIN_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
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
    { permission_code: 'organization.manage', scope_type: 'global', scope_id: null, source: 'role' },
  ],
  delegated_grants: [],
};

function makeAuth(overrides: Partial<AuthState>): AuthState {
  const defaultCtx: SessionContext = {
    user_id: 'u-test',
    role: 'employee',
    employee_id: 'e-1',
    employee_code: 'EMP-01',
    full_name: 'Multi Tenant Tester',
    employee_status: 'active',
    department_name: 'Engineering',
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: defaultCtx,
    permissions: CO_A_ADMIN_ONLY_PERMS,
    permissionsError: null,
    companies: [CO_A, CO_B],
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

describe('G14.1 — Enterprise Multi-Tenant Frontend Security Regression (Mocked)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMyCompaniesMock.mockResolvedValue({
      active_company_id: CO_A_ID,
      companies: [CO_A, CO_B],
    });
    listGroupsMock.mockResolvedValue([
      {
        id: CO_A.group_id,
        code: 'PI-GROUP',
        name: 'PeopleInsight Group',
        description: null,
        is_active: true,
        created_at: '2026-12-20T00:00:00Z',
      },
    ]);
  });

  it('F01 & F14: Legacy admin fallback is restricted to default company PI-HQ and NEVER satisfies global or Company B scope', () => {
    // Allowed on default PI-HQ
    expect(
      evaluateUiPermission(LEGACY_ADMIN_PERMS, 'admin', 'employee.manage', 'any', CO_A_ID),
    ).toBe(true);
    expect(
      evaluateUiPermission(
        LEGACY_ADMIN_PERMS,
        'admin',
        'employee.manage',
        { scopeType: 'company', scopeId: CO_A_ID },
        CO_A_ID,
      ),
    ).toBe(true);

    // Denied on global scope (cannot impersonate global super_admin)
    expect(
      evaluateUiPermission(
        LEGACY_ADMIN_PERMS,
        'admin',
        'access_control.manage',
        { scopeType: 'global' },
        CO_A_ID,
      ),
    ).toBe(false);

    // Denied on Company B
    expect(
      evaluateUiPermission(LEGACY_ADMIN_PERMS, 'admin', 'employee.manage', 'any', CO_B_ID),
    ).toBe(false);
    expect(hasOperationalConsoleAccess(LEGACY_ADMIN_PERMS, 'admin', CO_B_ID)).toBe(false);
  });

  it('F12: Company A company_admin permissions do NOT carry over into Company B in usePermission, ProtectedRoute, or AppShell', () => {
    // Active on Company A -> allowed
    expect(
      evaluateOperationalPermissions(CO_A_ADMIN_ONLY_PERMS, 'employee', ['payroll.manage'], {
        scope: 'any',
        activeCompanyId: CO_A_ID,
      }),
    ).toBe(true);

    // Switched to Company B (member only) -> DENIED!
    expect(
      evaluateOperationalPermissions(CO_A_ADMIN_ONLY_PERMS, 'employee', ['payroll.manage'], {
        scope: 'any',
        activeCompanyId: CO_B_ID,
      }),
    ).toBe(false);
    expect(hasOperationalConsoleAccess(CO_A_ADMIN_ONLY_PERMS, 'employee', CO_B_ID)).toBe(false);

    // ProtectedRoute blocks /admin/payroll -> redirects to /403 when activeCompanyId is Company B
    render(
      <AuthContext.Provider value={makeAuth({ activeCompanyId: CO_B_ID })}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermissions={['payroll.manage']} />}>
              <Route path="/admin/payroll" element={<div>Payroll Secret</div>} />
            </Route>
            <Route path="/403" element={<div>Akses Ditolak 403</div>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByText('Akses Ditolak 403')).toBeInTheDocument();
    expect(screen.queryByText('Payroll Secret')).not.toBeInTheDocument();
  });

  it('F12: AppShell hides Company A admin navigation links immediately after switching to Company B', () => {
    const { rerender } = render(
      <AuthContext.Provider value={makeAuth({ activeCompanyId: CO_A_ID })}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan">
            <div>Content</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getAllByText('Payroll').length).toBeGreaterThanOrEqual(1);

    rerender(
      <AuthContext.Provider value={makeAuth({ activeCompanyId: CO_B_ID, companySwitchNonce: 1 })}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan">
            <div>Content</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.queryByText('Payroll')).not.toBeInTheDocument();
  });

  it('F13: Single-company company_admin does NOT see Group Creation or New Company Creation forms (or group_admin role option)', async () => {
    render(
      <AuthContext.Provider value={makeAuth({ activeCompanyId: CO_A_ID })}>
        <MemoryRouter initialEntries={['/admin/companies']}>
          <AdminCompaniesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/PeopleInsight HQ \(PI-HQ\)/i)).toBeInTheDocument();
    });

    // New Company CTA hidden for single-company company_admin
    expect(screen.queryByRole('button', { name: /Tambah Perusahaan/i })).not.toBeInTheDocument();

    // New Group CTA hidden on Groups tab
    fireEvent.click(screen.getByRole('tab', { name: /Grup \(/i }));
    expect(screen.queryByRole('button', { name: /Tambah Grup/i })).not.toBeInTheDocument();

    // group_admin option hidden on Memberships tab
    fireEvent.click(screen.getByRole('tab', { name: /Keanggotaan Pengguna/i }));
    expect(screen.queryByRole('option', { name: 'Admin Grup' })).not.toBeInTheDocument();
  });

  it('F13: Explicit global super_admin DOES see Group Creation, Company Creation, and group_admin role assignment', async () => {
    render(
      <AuthContext.Provider
        value={makeAuth({
          context: {
            user_id: 'u-super',
            role: 'admin',
            employee_id: null,
            employee_code: null,
            full_name: 'Global Super Admin',
            employee_status: null,
            department_name: null,
          },
          permissions: SUPER_ADMIN_PERMS,
          activeCompanyId: CO_A_ID,
        })}
      >
        <MemoryRouter initialEntries={['/admin/companies']}>
          <AdminCompaniesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Tambah Perusahaan/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambah Perusahaan/i }));
    expect(screen.getByText('Tambah Perusahaan Baru')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Batal/i }));

    fireEvent.click(screen.getByRole('tab', { name: /Grup \(/i }));
    expect(screen.getByRole('button', { name: /Tambah Grup/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tambah Grup/i }));
    expect(screen.getByText('Tambah Grup Perusahaan')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Batal/i }));

    fireEvent.click(screen.getByRole('tab', { name: /Keanggotaan Pengguna/i }));
    const groupAdminOption = screen.getByRole('option', { name: 'Admin Grup' }) as HTMLOptionElement;
    expect(groupAdminOption).toBeInTheDocument();
    expect(groupAdminOption.value).toBe('group_admin');
  });

  it('F09: Group Dashboard renders "Terkunci" and hides currency payroll cards when backend masks payroll for non-payroll roles', async () => {
    getGroupDashMock.mockResolvedValue({
      total_companies: 1,
      total_active_employees: 8,
      pending_approvals: 2,
      payroll_by_currency: [],
      companies: [
        {
          company_id: CO_A_ID,
          company_code: 'PI-HQ',
          display_name: 'PeopleInsight HQ',
          currency: 'IDR',
          timezone: 'Asia/Makassar',
          active_employees: 8,
          present_days_30d: 160,
          late_days_30d: 4,
          approved_leave_days_30d: 3,
          approved_overtime_hours_30d: 10,
          pending_approvals: 2,
          finalized_payroll_net: null,
        },
      ],
    });

    render(
      <AuthContext.Provider value={makeAuth({ activeCompanyId: CO_A_ID })}>
        <MemoryRouter initialEntries={['/admin/group-dashboard']}>
          <AdminGroupDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Terkunci')).toBeInTheDocument();
    });
    expect(
      screen.queryByText('Total Biaya Payroll Final per Mata Uang'),
    ).not.toBeInTheDocument();
  });
});
