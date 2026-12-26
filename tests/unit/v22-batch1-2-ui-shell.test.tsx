import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import {
  ADMIN_GROUP_ORDER,
  ADMIN_NAV_ITEMS,
  EMPLOYEE_NAV_ITEMS,
  formatPendingBadgeCount,
} from '@/app/layouts/navigationConfig';
import { MetricCard } from '@/components/common/MetricCard';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type {
  CompanySummary,
  MyPermissionsResponse,
  PayrollPeriod,
  PayrollRecord,
  SessionContext,
} from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({
    '/admin/leaves': 3,
    '/admin/overtime': 120,
  })),
}));

const { MOCK_PERIOD, MOCK_RECORDS } = vi.hoisted(() => ({
  MOCK_PERIOD: {
    id: 'per-2026-11',
    company_id: '00000000-0000-0000-0000-000000000001',
    period_start: '2026-11-01',
    period_end: '2026-11-30',
    status: 'finalized',
    finalized_at: '2026-12-25T10:00:00Z',
    finalized_by: 'u-admin',
    approval_status: 'approved',
    approval_instance_id: null,
    created_at: '2026-12-25T09:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
  } as PayrollPeriod,
  MOCK_RECORDS: [
    {
      id: 'rec-1',
      period_id: 'per-2026-11',
      employee_id: 'emp-1',
      employee_code_snapshot: 'PI-001',
      name_snapshot: 'Andi Pratama',
      department_id: 'dept-it',
      department_name_snapshot: 'Teknologi Informasi',
      base_salary: 7500000,
      fixed_allowance: 750000,
      meal_rate: 35000,
      present_days: 20,
      meal_total: 700000,
      overtime: 0,
      bonus: 0,
      deduction: 493180,
      gross: 28100000,
      net: 26698771,
      payment_status: 'unpaid',
      paid_at: null,
    },
  ] as PayrollRecord[],
}));

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: vi.fn().mockResolvedValue([]),
  listPayrollPeriods: vi.fn().mockResolvedValue([MOCK_PERIOD]),
  listPayrollRecordsByPeriod: vi.fn().mockResolvedValue(MOCK_RECORDS),
  listPayrollStatutoryBreakdowns: vi.fn().mockResolvedValue([]),
  listEmployeeTaxProfiles: vi.fn().mockResolvedValue([]),
  listOffcycleRuns: vi.fn().mockResolvedValue([]),
  listExecutedOffboardings: vi.fn().mockResolvedValue([]),
  listRevisionRuns: vi.fn().mockResolvedValue([]),
  listBankBatches: vi.fn().mockResolvedValue([]),
  listRevisionItems: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/approvals/approvalEngineService', () => ({
  getApprovalInstanceHistory: vi.fn().mockResolvedValue([]),
}));

const CO_HQ: CompanySummary = {
  id: DEFAULT_COMPANY_ID,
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
  membership_role: 'company_admin',
  employee_code_prefix: 'PI-',
  default_work_start: '08:00:00',
  default_work_end: '17:00:00',
  default_late_grace_minutes: 15,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

const CO_SG: CompanySummary = {
  ...CO_HQ,
  id: '00000000-0000-0000-0000-000000000002',
  code: 'PI-SG',
  legal_name: 'PeopleInsight SG',
  display_name: 'PeopleInsight SG',
  city: 'Singapore',
  timezone: 'Asia/Singapore',
  currency: 'SGD',
  is_default: false,
};

function makeAuth(permissions: MyPermissionsResponse | null = null): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-admin',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Admin Utama',
    employee_status: null,
    department_name: null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions,
    permissionsError: null,
    companies: [CO_HQ, CO_SG],
    activeCompanyId: CO_HQ.id,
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

describe('v2.2.0 Batch 1 + Batch 2 — KPI Overflow Fixes & 6-Pillar Sidebar/Topbar Redesign', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('[Batch 1 / UI-P0-1 & UI-P0-2] MetricCard uses adaptive typography and renders delta badge on its own wrapped row below main value', () => {
    const { container } = render(
      <MetricCard
        label="Tingkat Kehadiran"
        value="Rp28.100.000"
        delta="0,0% vs minggu lalu"
        deltaTone="neutral"
        helper="80 / 84 hari kerja"
        target="Target >= 95%"
      />,
    );

    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain('min-w-0');

    const valueEl = screen.getByText('Rp28.100.000');
    expect(valueEl.className).toContain('text-xl');
    expect(valueEl.className).toContain('xl:text-2xl');
    expect(valueEl.className).toContain('tabular-nums');
    expect(valueEl.className).not.toContain('text-[28px]');

    const deltaEl = screen.getByText('0,0% vs minggu lalu');
    const deltaWrapper = deltaEl.parentElement as HTMLElement;
    expect(deltaWrapper.className).toContain('min-w-0');
    expect(deltaWrapper.className).toContain('flex-wrap');

    // Delta badge must appear AFTER the main value in DOM order (separate row below value)
    expect(
      valueEl.compareDocumentPosition(deltaEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('[Batch 1 / UI-P0-1] AdminPayrollPage uses responsive grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 and whitespace-nowrap on Hadir column', async () => {
    const { container } = render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <AdminPayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Total gross').length).toBeGreaterThan(0);
      expect(screen.getByText('20 hr')).toBeInTheDocument();
    });

    const kpiGrid = container.querySelector('.xl\\:grid-cols-5');
    expect(kpiGrid).toBeTruthy();
    expect(kpiGrid?.className).toContain('grid-cols-2');
    expect(kpiGrid?.className).toContain('lg:grid-cols-3');
    expect(kpiGrid?.className).not.toContain('lg:grid-cols-5');

    const hadirHeader = screen.getByRole('columnheader', { name: 'Hadir' });
    expect(hadirHeader.className).toContain('whitespace-nowrap');

    const hadirCell = screen.getByText('20 hr');
    expect(hadirCell.className).toContain('whitespace-nowrap');
  });

  it('[Batch 1 / Donut] disables Pie paddingAngle when <= 1 active slice exists in dashboard & analytics', () => {
    const dashSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/dashboard/AdminDashboardPage.tsx'),
      'utf8',
    );
    const anaSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/analytics/AdminAnalyticsPage.tsx'),
      'utf8',
    );

    expect(dashSrc).not.toContain('paddingAngle={2}');
    expect(dashSrc).toMatch(/paddingAngle=\{[^>]+>\s*1\s*\?\s*2\s*:\s*0\}/);
    expect(anaSrc).not.toContain('paddingAngle={2}');
    expect(anaSrc).toMatch(/paddingAngle=\{[^>]+>\s*1\s*\?\s*2\s*:\s*0\}/);
  });

  it('[Batch 2 / Pillars 1, 3, 4, 5] supports collapsible 248px<->72px mini-rail persisted in localStorage, 4 balanced groups, zero duplicate icons, active celadon bar & pending pills', () => {
    // 4 balanced admin groups (no standalone 1-item Penggajian group)
    expect(ADMIN_GROUP_ORDER).toEqual([
      'Utama',
      'Karyawan & Organisasi',
      'Operasional & Penggajian',
      'Sistem & Pengaturan',
    ]);

    // Zero duplicate Lucide icons across all admin and employee sidebar items
    const adminIcons = ADMIN_NAV_ITEMS.map((item) => item.icon);
    expect(new Set(adminIcons).size).toBe(adminIcons.length);
    const employeeIcons = EMPLOYEE_NAV_ITEMS.map((item) => item.icon);
    expect(new Set(employeeIcons).size).toBe(employeeIcons.length);

    // Pending badge formatting caps at 99+
    expect(formatPendingBadgeCount(0)).toBeNull();
    expect(formatPendingBadgeCount(7)).toBe('7');
    expect(formatPendingBadgeCount(120)).toBe('99+');

    // Custom dark scrollbar utility in index.css using CSS vars + overflow-x: clip
    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    expect(cssSrc).toContain('.sidebar-scroll');
    expect(cssSrc).toContain('overflow-x: clip');

    const { container, unmount } = render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const aside = container.querySelector('aside') as HTMLElement;
    expect(aside.className).toContain('lg:w-[248px]');

    // Active link uses bg-sidebar-accent + left celadon accent bar
    const activeLink = within(aside).getByRole('link', { name: /Ringkasan SDM/i });
    expect(activeLink.className).toContain('bg-sidebar-accent');
    expect(activeLink.querySelector('[data-active-indicator="true"]')).toBeTruthy();

    // Pending pill counters render for mocked counts (3 and 99+)
    expect(within(aside).getByText('3')).toBeInTheDocument();
    expect(within(aside).getByText('99+')).toBeInTheDocument();

    // Toggle collapse to 72px mini-rail and persist to localStorage
    const collapseBtn = within(aside).getByRole('button', { name: /Ciutkan sidebar navigasi/i });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(collapseBtn);

    expect(aside.className).toContain('lg:w-[72px]');
    expect(window.localStorage.getItem('pi_sidebar_collapsed')).toBe('1');
    expect(
      within(aside).getByRole('button', { name: /Perluas sidebar navigasi/i }),
    ).toHaveAttribute('aria-expanded', 'false');
    unmount();

    // Persisted collapsed state restored on remount
    const { container: container2 } = render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(container2.querySelector('aside')?.className).toContain('lg:w-[72px]');
  });

  it('[Batch 2 / Pillar 2] places workspace switcher & interactive profile footer in sidebar and keeps desktop topbar clean without duplicate company/role', () => {
    const { container } = render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const aside = container.querySelector('aside') as HTMLElement;
    const header = container.querySelector('header') as HTMLElement;

    // Workspace switcher lives in sidebar, NOT topbar
    const switcher = within(aside).getByLabelText('Pilih perusahaan aktif');
    expect(switcher).toHaveAttribute('id', 'active-company-switcher');
    expect(switcher).toHaveAttribute('name', 'active_company_id');
    expect(within(header).queryByLabelText('Pilih perusahaan aktif')).toBeNull();

    // Topbar has no duplicate role badge or company name
    expect(within(header).queryByText('PeopleInsight HQ')).toBeNull();
    expect(within(header).queryByText('HR Admin')).toBeNull();

    // Interactive profile popover opens from sidebar footer
    const profileTrigger = within(aside).getByRole('button', { name: /Menu profil/i });
    expect(profileTrigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(profileTrigger);
    expect(profileTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(within(aside).getByRole('menu')).toBeInTheDocument();
  });

  it('[Batch 2 / Pillar 6] opens Quick Jump Command Palette via Ctrl+K, filters by RBAC permissions, and navigates via keyboard', async () => {
    const financePerms: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 60,
      roles: [
        {
          role_code: 'finance_approver',
          role_name: 'Finance Approver',
          hierarchy_rank: 60,
          scope_type: 'company',
          scope_id: CO_HQ.id,
        },
      ],
      grants: [
        { permission_code: 'payroll.view', scope_type: 'company', scope_id: CO_HQ.id, source: 'role' },
        { permission_code: 'reports.view', scope_type: 'company', scope_id: CO_HQ.id, source: 'role' },
      ],
      delegated_grants: [],
    };

    render(
      <AuthContext.Provider value={makeAuth(financePerms)}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <Routes>
            <Route
              path="/admin/dashboard"
              element={
                <AppShell role="admin" pageTitle="Ringkasan SDM">
                  <div>Halaman Dashboard</div>
                </AppShell>
              }
            />
            <Route path="/admin/payroll" element={<div>Halaman Payroll Tujuan</div>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // Open Command Palette via Ctrl+K
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Navigasi Cepat/i)).toBeInTheDocument();

    // RBAC filtering: Finance Approver sees Payroll & Analitik, NOT Karyawan or Pengaturan Kantor
    expect(within(dialog).getByText(/Payroll & Pajak/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Analitik & Laporan/i)).toBeInTheDocument();
    expect(within(dialog).queryByText(/^Karyawan$/)).toBeNull();
    expect(within(dialog).queryByText(/Pengaturan Kantor/i)).toBeNull();

    // Search + Enter navigates to /admin/payroll
    const searchInput = within(dialog).getByRole('searchbox');
    fireEvent.change(searchInput, { target: { value: 'Payroll' } });
    fireEvent.keyDown(searchInput, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByText('Halaman Payroll Tujuan')).toBeInTheDocument();
    });
  });
});
