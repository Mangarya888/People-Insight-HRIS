import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import type { GroupDashboardResponse, SessionContext } from '@/types/domain';

const mockGetGroupDashboard = vi.fn();
const mockGetMyCompanies = vi.fn();
const mockListCompanyGroups = vi.fn();

vi.mock('@/features/companies/companyService', () => ({
  getGroupDashboard: (...args: unknown[]) => mockGetGroupDashboard(...args),
  getMyCompanies: (...args: unknown[]) => mockGetMyCompanies(...args),
  listCompanyGroups: (...args: unknown[]) => mockListCompanyGroups(...args),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  logReportExport: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

function makeAuth(): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-grp-admin',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Group Admin',
    employee_status: null,
    department_name: null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies: [],
    activeCompanyId: 'co-hq',
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

const SAMPLE_GROUP_RESPONSE: GroupDashboardResponse = {
  total_companies: 2,
  total_employees: 25,
  total_active_employees: 25,
  pending_approvals: 2,
  date_range: { start_date: '2027-02-14', end_date: '2027-03-15' },
  payroll_by_currency: [
    { currency: 'IDR', company_count: 1, total_finalized_net: 120000000 },
    { currency: 'SGD', company_count: 1, total_finalized_net: 24000 },
  ],
  attendance_summary: {
    expected_days: 500,
    present_days: 450,
    late_days: 45,
    absent_days: 50,
    presence_rate_pct: 90,
  },
  leave_summary: { approved_requests: 3, approved_working_days: 6 },
  companies: [
    {
      company_id: 'co-hq',
      company_code: 'PI-HQ',
      display_name: 'PeopleInsight HQ',
      currency: 'IDR',
      timezone: 'Asia/Makassar',
      active_employees: 20,
      present_days_30d: 360,
      late_days_30d: 36,
      absent_days_30d: 40,
      approved_leave_days_30d: 4,
      approved_overtime_hours_30d: 12,
      pending_approvals: 1,
      finalized_payroll_net: 120000000,
    },
    {
      company_id: 'co-sg',
      company_code: 'PI-SG',
      display_name: 'PeopleInsight SG',
      currency: 'SGD',
      timezone: 'Asia/Singapore',
      active_employees: 5,
      present_days_30d: 90,
      late_days_30d: 9,
      absent_days_30d: 10,
      approved_leave_days_30d: 2,
      approved_overtime_hours_30d: 3,
      pending_approvals: 1,
      finalized_payroll_net: 24000,
    },
  ],
  department_comparison: [
    {
      company_code: 'PI-HQ',
      department_id: 'dept-1',
      department_name: 'Teknologi Informasi',
      active_employees: 10,
      present_days: 180,
      late_days: 18,
    },
    {
      company_code: 'PI-SG',
      department_id: 'dept-2',
      department_name: 'Operasional SG',
      active_employees: 5,
      present_days: 90,
      late_days: 9,
    },
  ],
  monthly_trends: [{ month: '2027-03', present_days: 450, absent_days: 50, late_days: 45 }],
  filter_options: {
    departments: [],
    branches: [],
    business_units: [],
  },
};

describe('Sprint 2A — [BI-P1-1] Group Dashboard BI Normalization, Dynamic Years & MetricCard Skeletons', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetMyCompanies.mockResolvedValue({ active_company_id: 'co-hq', companies: [] });
    mockListCompanyGroups.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders MetricCard loading skeletons (no ellipsis), dynamic year presets for 2027 & 2026, normalized Presence % / Late % columns, period badges, and segregated IDR/SGD payroll', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-03-15T00:00:00Z'));

    let resolveDashboard!: (val: GroupDashboardResponse) => void;
    mockGetGroupDashboard.mockImplementation(
      () =>
        new Promise<GroupDashboardResponse>((resolve) => {
          resolveDashboard = resolve;
        }),
    );

    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/group-dashboard']}>
          <AdminGroupDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // 1. While loading, MetricCard uses loading={true} skeleton shimmer instead of '…'
    expect(screen.getByLabelText('Memuat Total Perusahaan')).toBeInTheDocument();
    expect(screen.getByLabelText('Memuat Kehadiran Grup')).toBeInTheDocument();
    expect(screen.queryByText('…')).toBeNull();

    // 2. Dynamic year preset dropdown includes 2027 & 2026 when system clock is 2027-03-15
    const yearSelect = screen.getByLabelText(/Preset tahun/i) as HTMLSelectElement;
    const optionValues = Array.from(yearSelect.options).map((o) => o.value);
    expect(optionValues).toContain('2027');
    expect(optionValues).toContain('2026');

    // Resolve dashboard payload
    resolveDashboard(SAMPLE_GROUP_RESPONSE);

    await waitFor(() => {
      expect(screen.getByText('PeopleInsight HQ')).toBeInTheDocument();
    });

    // 3. Normalized Presence % & Late % columns exist on BOTH company & department comparison tables
    expect(screen.getAllByText(/Kehadiran \(%\)/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/Keterlambatan \(%\)/i).length).toBeGreaterThanOrEqual(2);

    // Presence % (90% / 89,1%) and Late % (10,0% = 36/360 and 9/90) displayed fairly across 20 vs 5 headcount
    expect(screen.getAllByText(/10,0%|10%/).length).toBeGreaterThanOrEqual(2);

    // 4. Active period badge shown on comparison table headers
    expect(screen.getAllByText(/Periode:/i).length).toBeGreaterThanOrEqual(2);

    // 5. Currency-segregated IDR vs SGD payroll cards preserved
    expect(screen.getByText(/Mata Uang IDR/i)).toBeInTheDocument();
    expect(screen.getByText(/Mata Uang SGD/i)).toBeInTheDocument();
  });
});
