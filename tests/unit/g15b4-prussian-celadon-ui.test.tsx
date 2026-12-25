import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { StatusChip } from '@/components/common/StatusChip';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type { CompanySummary, SessionContext } from '@/types/domain';

const mockGetHeadcount = vi.fn().mockResolvedValue([
  {
    company_id: DEFAULT_COMPANY_ID,
    company_code: 'PI-HQ',
    company_name: 'PeopleInsight HQ',
    unique_active_individuals: 5,
    total_active_contracts: 6,
    active_employee_records: 5,
    rehire_contract_count: 1,
  },
]);

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  listAdminAttendances: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  listAdminLeaves: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: vi.fn().mockResolvedValue({
    freshness: { last_refreshed_at: '2026-12-25T02:00:00Z', is_stale: false, stale_reason: null, has_facts: true },
    kpis: {
      active_headcount: 5,
      expected_workdays: 100,
      present_days: 90,
      late_days: 5,
      absent_days: 5,
      leave_days: 5,
      pending_days: 0,
      incomplete_days: 0,
    },
    headcount_by_department: [],
    status_distribution: [
      { status: 'present', total: 90 },
      { status: 'leave', total: 5 },
      { status: 'absent', total: 5 },
    ],
    weekly_trend: [
      { minggu: '2026-12-07', expected_days: 50, present_days: 45, late_days: 2 },
      { minggu: '2026-12-14', expected_days: 50, present_days: 45, late_days: 3 },
    ],
    late_by_department: [],
    monthly_payroll: [],
  }),
  getGroupWorkforceHeadcount: (...args: unknown[]) => mockGetHeadcount(...args),
  refreshAttendanceFacts: vi.fn().mockResolvedValue({ rows_written: 0 }),
}));

const CO_SG: CompanySummary = {
  id: 'co-sg',
  group_id: 'grp-1',
  group_name: 'GRP-E2E',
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
  is_current: true,
  membership_role: 'company_admin',
  employee_code_prefix: 'SG-',
  default_work_start: '09:00:00',
  default_work_end: '18:00:00',
  default_late_grace_minutes: 10,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

const CO_HQ: CompanySummary = {
  ...CO_SG,
  id: DEFAULT_COMPANY_ID,
  code: 'PI-HQ',
  legal_name: 'PT PeopleInsight Demo Indonesia',
  display_name: 'PeopleInsight HQ',
  city: 'Makassar',
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_default: true,
};

function makeAuth(activeCompany: CompanySummary): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-admin',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Admin E2E',
    employee_status: null,
    department_name: null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies: [CO_HQ, CO_SG],
    activeCompanyId: activeCompany.id,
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

describe('G15-B.4 Batch 3 — Prussian & Celadon UI/UX Audit Fixes', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it('StatusChip renders Lucide SVG icon and semantic CSS variable border tokens without hardcoded hex', () => {
    const { container } = render(<StatusChip label="Terverifikasi" tone="success" />);
    const chip = container.querySelector('span');
    expect(chip?.className).toContain('border-[var(--success-border)]');
    expect(chip?.className).not.toMatch(/#[0-9A-Fa-f]{6}/);
    expect(chip?.querySelector('svg')).toBeTruthy();
  });

  it('MetricCard renders skeleton shimmer when loading instead of ellipsis text', () => {
    render(<MetricCard label="Karyawan aktif" value="5" helper="Dari 6 master" loading />);
    expect(screen.getByLabelText('Memuat Karyawan aktif')).toBeTruthy();
    expect(screen.queryByText('…')).toBeNull();
    expect(screen.queryByText('Memuat…')).toBeNull();
  });

  it('AppShell renders dynamic entity timezone context, single Keluar button, and removes legacy static label', () => {
    render(
      <AuthContext.Provider value={makeAuth(CO_SG)}>
        <MemoryRouter>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <h1>Ringkasan SDM</h1>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText('PI-SG · Asia/Singapore')).toBeTruthy();
    expect(screen.queryByText(/Mode simulasi akademik/i)).toBeNull();
    // Single Keluar button across sidebar + topbar
    expect(screen.getAllByRole('button', { name: /Keluar/i })).toHaveLength(1);
  });

  it('AdminDashboardPage displays EXP-1 unique individuals vs active contracts and analytics sections', async () => {
    render(
      <AuthContext.Provider value={makeAuth(CO_HQ)}>
        <MemoryRouter>
          <AdminDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Individu unik aktif')).toBeTruthy();
      expect(screen.getByText(/Total kontrak aktif: 6 \(rehire: 1\)/i)).toBeTruthy();
    });
    expect(screen.getByText('Tren kehadiran & keterlambatan mingguan')).toBeTruthy();
    expect(screen.getByText('Komposisi status')).toBeTruthy();
  });
});
