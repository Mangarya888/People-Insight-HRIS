import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { SIDEBAR_COLLAPSE_STORAGE_KEY } from '@/app/layouts/navigationConfig';
import { AppRouter } from '@/app/router';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type { CompanySummary, SessionContext } from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/features/dashboard/AdminDashboardPage', () => ({
  AdminDashboardPage: () => (
    <AppShell role="admin" pageTitle="Ringkasan SDM">
      <div data-testid="page-dashboard">
        <h1>Ringkasan SDM</h1>
      </div>
    </AppShell>
  ),
}));

vi.mock('@/features/settings/SettingsPage', () => ({
  SettingsPage: ({ role }: { role: 'admin' | 'employee' }) => (
    <AppShell role={role} pageTitle={role === 'admin' ? 'Pengaturan Kantor' : 'Pengaturan'}>
      <div data-testid="page-settings">
        <h1>{role === 'admin' ? 'Pengaturan Kantor' : 'Pengaturan'}</h1>
      </div>
    </AppShell>
  ),
}));

vi.mock('@/features/employees/AdminEmployeesPage', () => ({
  AdminEmployeesPage: () => (
    <AppShell role="admin" pageTitle="Karyawan">
      <div data-testid="page-employees">
        <h1>Karyawan</h1>
      </div>
    </AppShell>
  ),
}));

vi.mock('@/features/integrations/AdminIntegrationsPage', () => ({
  AdminIntegrationsPage: () => (
    <AppShell role="admin" pageTitle="Integrasi & Reliabilitas">
      <div data-testid="page-integrations">
        <h1>Integrasi &amp; Reliabilitas</h1>
      </div>
    </AppShell>
  ),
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

function makeAdminAuth(): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-admin-1',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'HR Admin',
    employee_status: null,
    department_name: null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies: [CO_HQ],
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

describe('PersistentAppShell — Sidebar DOM Identity, Scroll Retention, Mini-Rail & Pass-Through', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.removeItem(SIDEBAR_COLLAPSE_STORAGE_KEY);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  it('preserves the exact <nav aria-label="Navigasi utama"> DOM node and scrollTop=320 when navigating from /admin/dashboard to /admin/settings', async () => {
    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/dashboard']} useTransitions={false}>
          <AppRouter />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('page-dashboard')).toBeInTheDocument();
    });

    const navBefore = screen.getByRole('navigation', { name: 'Navigasi utama' });
    // Expand collapsible "Sistem & Pengaturan" group so /admin/settings link is visible
    fireEvent.click(screen.getByRole('button', { name: /Sistem & Pengaturan/i }));
    navBefore.scrollTop = 320;
    expect(navBefore.scrollTop).toBe(320);

    fireEvent.click(within(navBefore).getByRole('link', { name: /Pengaturan Kantor/i }));

    await waitFor(() => {
      expect(screen.getByTestId('page-settings')).toBeInTheDocument();
    });

    const navAfter = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(navAfter).toBe(navBefore);
    expect(navAfter.scrollTop).toBe(320);
  });

  it('keeps mini-rail mode (lg:w-[72px]) mounted on the same <aside> DOM node without unmount across /admin/employees -> /admin/integrations', async () => {
    const { container } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/employees']} useTransitions={false}>
          <AppRouter />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('page-employees')).toBeInTheDocument();
    });

    const asideBefore = container.querySelector('aside');
    expect(asideBefore).toBeTruthy();

    // Collapse desktop sidebar into mini-rail mode (72px)
    fireEvent.click(screen.getByRole('button', { name: /Ciutkan sidebar navigasi/i }));
    expect(asideBefore?.className).toContain('lg:w-[72px]');

    // Navigate directly from mini-rail icon link to /admin/integrations
    fireEvent.click(screen.getByRole('link', { name: 'Integrasi & Reliabilitas' }));

    await waitFor(() => {
      expect(screen.getByTestId('page-integrations')).toBeInTheDocument();
    });

    const asideAfter = container.querySelector('aside');
    expect(asideAfter).toBe(asideBefore);
    expect(asideAfter?.className).toContain('lg:w-[72px]');
  });

  it('enforces pass-through with exactly 1 <aside>, 1 <nav aria-label="Navigasi utama">, and renders "Pengaturan Kantor" in header on /admin/settings', async () => {
    const { container } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/settings']} useTransitions={false}>
          <AppRouter />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('page-settings')).toBeInTheDocument();
    });

    expect(container.querySelectorAll('aside')).toHaveLength(1);
    expect(screen.getAllByRole('navigation', { name: 'Navigasi utama' })).toHaveLength(1);

    const header = container.querySelector('header');
    expect(header).toBeTruthy();
    expect(within(header as HTMLElement).getAllByText('Pengaturan Kantor').length).toBeGreaterThanOrEqual(1);
  });
});
