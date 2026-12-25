import * as React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminCompaniesPage } from '@/features/companies/AdminCompaniesPage';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import { companySchema } from '@/features/companies/companySchemas';
import type { CompanySummary, SessionContext } from '@/types/domain';

const getMyCompaniesMock = vi.fn();
const listGroupsMock = vi.fn();
const getGroupDashMock = vi.fn();
const manageMembershipMock = vi.fn();

vi.mock('@/features/companies/companyService', () => ({
  getMyCompanies: (...args: unknown[]) => getMyCompaniesMock(...args),
  listCompanyGroups: (...args: unknown[]) => listGroupsMock(...args),
  getGroupDashboard: (...args: unknown[]) => getGroupDashMock(...args),
  manageCompanyMembership: (...args: unknown[]) => manageMembershipMock(...args),
  upsertCompanyGroup: vi.fn().mockResolvedValue({}),
  upsertCompany: vi.fn().mockResolvedValue({}),
  updateCompanyConfig: vi.fn().mockResolvedValue({}),
}));

const CO_A: CompanySummary = {
  id: '00000000-0000-4000-8000-000000000010',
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
  membership_role: 'group_admin',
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
  id: '00000000-0000-4000-8000-000000000020',
  code: 'PI-SG',
  legal_name: 'PeopleInsight Singapore Pte Ltd',
  display_name: 'PeopleInsight SG',
  timezone: 'Asia/Singapore',
  currency: 'SGD',
  is_default: false,
  is_current: false,
};

const ADMIN_CTX: SessionContext = {
  user_id: 'u-super',
  role: 'admin',
  employee_id: null,
  employee_code: null,
  full_name: 'Group Admin',
  employee_status: null,
  department_name: null,
};

function makeAuth(overrides: Partial<AuthState>): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: ADMIN_CTX,
    permissions: {
      is_legacy_admin_fallback: true,
      max_rank: 100,
      roles: [],
      grants: [],
      delegated_grants: [],
    },
    permissionsError: null,
    companies: [CO_A, CO_B],
    activeCompanyId: CO_A.id,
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

describe('G14 — Enterprise Multi-Company & Group Management (Mocked Frontend)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMyCompaniesMock.mockResolvedValue({
      active_company_id: CO_A.id,
      companies: [CO_A, CO_B],
    });
    listGroupsMock.mockResolvedValue([
      {
        id: CO_A.group_id,
        code: 'PI-GROUP',
        name: 'PeopleInsight Group',
        description: 'Demo group',
        is_active: true,
        created_at: '2026-12-20T00:00:00Z',
      },
    ]);
    getGroupDashMock.mockResolvedValue({
      total_companies: 2,
      total_active_employees: 12,
      pending_approvals: 3,
      payroll_by_currency: [
        { currency: 'IDR', company_count: 1, total_finalized_net: 50000000 },
        { currency: 'SGD', company_count: 1, total_finalized_net: 18000 },
      ],
      companies: [
        {
          company_id: CO_A.id,
          company_code: 'PI-HQ',
          display_name: 'PeopleInsight HQ',
          currency: 'IDR',
          timezone: 'Asia/Makassar',
          active_employees: 8,
          present_days_30d: 160,
          late_days_30d: 4,
          approved_leave_days_30d: 5,
          approved_overtime_hours_30d: 12.5,
          pending_approvals: 2,
          finalized_payroll_net: 50000000,
        },
        {
          company_id: CO_B.id,
          company_code: 'PI-SG',
          display_name: 'PeopleInsight SG',
          currency: 'SGD',
          timezone: 'Asia/Singapore',
          active_employees: 4,
          present_days_30d: 80,
          late_days_30d: 1,
          approved_leave_days_30d: 2,
          approved_overtime_hours_30d: 4,
          pending_approvals: 1,
          finalized_payroll_net: 18000,
        },
      ],
    });
    manageMembershipMock.mockResolvedValue({ is_active: false });
  });

  it('validates 3-letter ISO currency code in companySchema', () => {
    const invalid = companySchema.safeParse({
      group_id: CO_A.group_id,
      code: 'PI-BAD',
      legal_name: 'PT Invalid Currency',
      display_name: 'Invalid',
      timezone: 'Asia/Makassar',
      currency: 'RUPIAH',
      is_active: true,
    });
    expect(invalid.success).toBe(false);
  });

  it('switches companies through AppShell switcher, clears cached component state, and surfaces unauthorized switch errors', async () => {
    const switchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'FORBIDDEN: Akses perusahaan ditolak.' });

    function StatefulChild() {
      const [localFilter, setLocalFilter] = React.useState('filter-awal');
      return (
        <div>
          <span data-testid="local-filter">{localFilter}</span>
          <button type="button" onClick={() => setLocalFilter('filter-terubah')}>
            Ubah Filter
          </button>
        </div>
      );
    }

    const { rerender } = render(
      <AuthContext.Provider value={makeAuth({ switchCompany: switchMock, companySwitchNonce: 0 })}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan">
            <StatefulChild />
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // Modify local filter state before company switch
    fireEvent.click(screen.getByRole('button', { name: 'Ubah Filter' }));
    expect(screen.getByTestId('local-filter')).toHaveTextContent('filter-terubah');

    // Attempt unauthorized switch -> displays server FORBIDDEN alert
    const switcher = screen.getByLabelText('Pilih perusahaan aktif');
    fireEvent.change(switcher, { target: { value: CO_B.id } });
    await waitFor(() => {
      expect(screen.getByText(/FORBIDDEN: Akses perusahaan ditolak/i)).toBeInTheDocument();
    });

    // When nonce increments after authorized switch, child state resets cleanly (cache isolation!)
    rerender(
      <AuthContext.Provider value={makeAuth({ switchCompany: switchMock, companySwitchNonce: 1, activeCompanyId: CO_B.id })}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan">
            <StatefulChild />
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByTestId('local-filter')).toHaveTextContent('filter-awal');
  });

  it('renders Group Management Dashboard with explicit currency-segregated payroll totals (IDR vs SGD)', async () => {
    render(
      <AuthContext.Provider value={makeAuth({})}>
        <MemoryRouter initialEntries={['/admin/group-dashboard']}>
          <AdminGroupDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Total Biaya Payroll Final per Mata Uang')).toBeInTheDocument();
      expect(screen.getByText(/Mata Uang IDR/i)).toBeInTheDocument();
      expect(screen.getByText(/Mata Uang SGD/i)).toBeInTheDocument();
      expect(screen.getAllByText('SGD 18.000').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders AdminCompaniesPage with company list, HR settings, and membership revocation flow', async () => {
    render(
      <AuthContext.Provider value={makeAuth({})}>
        <MemoryRouter initialEntries={['/admin/companies']}>
          <AdminCompaniesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/PeopleInsight HQ \(PI-HQ\)/i)).toBeInTheDocument();
      expect(screen.getByText(/PeopleInsight SG \(PI-SG\)/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Keanggotaan Pengguna/i }));
    fireEvent.change(screen.getByLabelText(/Profile UUID Pengguna/i), {
      target: { value: '11111111-1111-4111-8111-111111111111' },
    });
    fireEvent.click(screen.getByLabelText(/Status Aktif/i));
    fireEvent.click(screen.getByRole('button', { name: /Cabut Akses Perusahaan/i }));

    await waitFor(() => {
      expect(manageMembershipMock).toHaveBeenCalledWith(
        expect.objectContaining({
          profileId: '11111111-1111-4111-8111-111111111111',
          isActive: false,
        }),
      );
    });
  });
});
