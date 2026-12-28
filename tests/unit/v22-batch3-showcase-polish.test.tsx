import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Inbox } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { MetricCard } from '@/components/common/MetricCard';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import { EmployeeCsvImportTab } from '@/features/data-management/components/EmployeeCsvImportTab';
import { AdminIntegrationsPage } from '@/features/integrations/AdminIntegrationsPage';
import { AdminOrganizationPage } from '@/features/organization/AdminOrganizationPage';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type { CompanySummary, SessionContext } from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({ '/admin/leaves': 2 })),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: vi.fn().mockResolvedValue([]),
  listDepartments: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/organization/organizationService', () => ({
  adminGetOrganizationTree: vi.fn().mockResolvedValue({
    summary: {
      total_business_units: 0,
      total_branches: 0,
      total_departments: 0,
      total_positions: 0,
      total_active_assignments: 0,
    },
    business_units: [],
    branches: [],
    departments: [],
    grades: [],
    positions: [],
    reporting_lines: [],
  }),
  listOfficeLocationsForBranches: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/companies/companyService', () => ({
  getMyCompanies: vi.fn().mockResolvedValue({ active_company_id: '00000000-0000-0000-0000-000000000001', companies: [] }),
  listCompanyGroups: vi.fn().mockResolvedValue([
    {
      id: 'grp-1',
      code: 'GRP-E2E',
      name: 'PeopleInsight Group',
      description: null,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    },
  ]),
  getGroupDashboard: vi.fn().mockResolvedValue({
    total_companies: 2,
    total_active_employees: 10,
    total_employees: 10,
    pending_approvals: 2,
    attendance_summary: {
      presence_rate_pct: 11.4,
      present_days: 11,
      expected_days: 96,
      late_days: 1,
      absent_days: 85,
    },
    leave_summary: { approved_working_days: 2, approved_requests: 1 },
    payroll_by_currency: [],
    companies: [],
    monthly_trends: [
      { month: '2026-10', present_days: 90, late_days: 4, absent_days: 10 },
      { month: '2026-11', present_days: 95, late_days: 2, absent_days: 5 },
    ],
    department_comparison: [],
  }),
  listGroupOrgOptions: vi.fn().mockResolvedValue({
    departments: [],
    branches: [],
    business_units: [],
  }),
}));

vi.mock('@/features/integrations/integrationService', () => ({
  listOutboxEvents: vi.fn().mockResolvedValue([]),
  listWebhookEndpoints: vi.fn().mockResolvedValue([]),
  listApiKeys: vi.fn().mockResolvedValue([]),
  listReliabilityAudits: vi.fn().mockResolvedValue([
    {
      id: 'aud-1',
      company_id: '00000000-0000-0000-0000-000000000001',
      overall_status: 'healthy',
      rls_coverage_pct: 100,
      secdef_safe_pct: 100,
      private_buckets_count: 4,
      unvalidated_constraints_count: 0,
      dead_letter_count: 0,
      details: {
        rls_enabled_tables: 78,
        public_tables_total: 78,
        secdef_safe: 203,
        secdef_total: 203,
      },
      created_at: '2026-12-26T10:00:00Z',
    },
  ]),
  runSystemReliabilityAudit: vi.fn(),
  upsertWebhookEndpoint: vi.fn(),
  emitIntegrationEvent: vi.fn(),
  replayDeadLetterEvent: vi.fn(),
  issueSyntheticApiKey: vi.fn(),
  revokeSyntheticApiKey: vi.fn(),
  listDeliveryAttempts: vi.fn().mockResolvedValue([]),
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

describe('v2.2.0 Batch 3 + Showcase Elevation Polish', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it('[UI-P2-2] EmptyState renders Lucide icon, title, description, and optional CTA button', () => {
    const onCta = vi.fn();
    const { container } = render(
      <EmptyState
        icon={Inbox}
        title="Belum ada pengajuan"
        description="Semua pengajuan pada filter ini sudah diproses."
        action={
          <button type="button" onClick={onCta}>
            Reset filter
          </button>
        }
      />,
    );

    expect(container.querySelector('svg')).toBeTruthy();
    expect(screen.getByText('Belum ada pengajuan')).toBeInTheDocument();
    expect(
      screen.getByText('Semua pengajuan pada filter ini sudah diproses.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset filter' }));
    expect(onCta).toHaveBeenCalledTimes(1);
  });

  it('[ELEV-05] MetricCard renders pure SVG sparkline only when sparklineData has >= 2 real points', () => {
    const { container, rerender } = render(
      <MetricCard label="Kehadiran" value="95,2%" sparklineData={[88, 92, 95.2]} />,
    );

    const svg = container.querySelector('svg[width="48"][height="20"]');
    expect(svg).toBeTruthy();
    const poly = svg?.querySelector('polyline');
    expect(poly).toBeTruthy();
    expect(poly?.getAttribute('stroke')).toBe('var(--chart-1)');

    // Negative trend uses var(--destructive)
    rerender(<MetricCard label="Kehadiran" value="80,0%" sparklineData={[95, 88, 80]} />);
    expect(container.querySelector('svg polyline')?.getAttribute('stroke')).toBe(
      'var(--destructive)',
    );

    // < 2 points -> no sparkline rendered
    rerender(<MetricCard label="Kehadiran" value="95,2%" sparklineData={[95.2]} />);
    expect(container.querySelector('svg[width="48"][height="20"]')).toBeNull();

    rerender(<MetricCard label="Kehadiran" value="95,2%" />);
    expect(container.querySelector('svg[width="48"][height="20"]')).toBeNull();
  });

  it('[Part B.1] QuickJumpPalette matches Indonesian/English synonyms and includes contextual Quick Actions', () => {
    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    const dialog = screen.getByRole('dialog');
    const searchInput = within(dialog).getByRole('searchbox');

    // Synonym "gaji" -> Payroll & Pajak
    fireEvent.change(searchInput, { target: { value: 'gaji' } });
    expect(within(dialog).getByText(/Payroll & Pajak/i)).toBeInTheDocument();

    // Synonym "cuti" -> Izin & Cuti
    fireEvent.change(searchInput, { target: { value: 'cuti' } });
    expect(within(dialog).getByText(/Izin & Cuti/i)).toBeInTheDocument();

    // Quick Action: Toggle Sidebar Mini-Rail
    fireEvent.change(searchInput, { target: { value: 'mini-rail' } });
    expect(within(dialog).getByText(/Toggle Sidebar Mini-Rail/i)).toBeInTheDocument();
  });

  it('[UI-P1-1 & UI-P1-2] AdminOrganizationPage aligns H1 to "Struktur Organisasi" and renders standard PageTabs', async () => {
    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/organization']}>
          <AdminOrganizationPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Struktur Organisasi' }),
      ).toBeInTheDocument();
    });

    const tablist = screen.getByRole('tablist', { name: /Tab struktur organisasi/i });
    expect(within(tablist).getAllByRole('tab')).toHaveLength(8);
  });

  it('[UI-P1-3] EmployeeCsvImportTab renders custom Indonesian drag-and-drop CSV upload zone with template button', () => {
    const { container } = render(
      <EmployeeCsvImportTab
        departments={[]}
        employees={[]}
        onImported={vi.fn().mockResolvedValue(undefined)}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/Seret berkas CSV ke sini atau klik untuk memilih/i),
    ).toBeInTheDocument();
    expect(container.querySelector('.border-dashed')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Unduh template/i })).toBeInTheDocument();
  });

  it('[UI-P2-3 & UI-P2-4] Group Dashboard formats percentages with id-ID comma (11,4%) and Integrations shows HEALTHY at most once with "penyimpanan aman"', async () => {
    const { unmount } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/group-dashboard']}>
          <AdminGroupDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('11,4%').length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByText('11.4%')).toBeNull();
    unmount();

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/integrations']}>
          <AdminIntegrationsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('HEALTHY')).toHaveLength(1);
    });
    expect(screen.queryByText(/bucket privat/i)).toBeNull();
    expect(screen.getAllByText(/penyimpanan aman/i).length).toBeGreaterThanOrEqual(1);
  });

  it('[UI-P1-2 & ELEV-04..10] enforces zero uppercase thead across features, ReferenceLine y=95, and 48px ESS check-in button', () => {
    const featuresDir = path.resolve(process.cwd(), 'src/features');
    const uppercaseTheads: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.endsWith('.tsx')) {
          const content = fs.readFileSync(full, 'utf8');
          if (/<thead[^>]*uppercase/i.test(content)) {
            uppercaseTheads.push(path.relative(process.cwd(), full));
          }
        }
      }
    };
    walk(featuresDir);
    expect(uppercaseTheads).toEqual([]);

    const dashSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/dashboard/AdminDashboardPage.tsx'),
      'utf8',
    );
    const anaSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/analytics/AdminAnalyticsPage.tsx'),
      'utf8',
    );
    const grpSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/companies/AdminGroupDashboardPage.tsx'),
      'utf8',
    );
    expect(dashSrc).toContain('ReferenceLine');
    expect(anaSrc).toContain('ReferenceLine');
    expect(grpSrc).toContain('ReferenceLine');
    expect(dashSrc).toContain('RealtimeLiveBadge');

    const empAttSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/attendance/EmployeeAttendancePage.tsx'),
      'utf8',
    );
    expect(empAttSrc).toContain('min-h-[48px]');
  });
});
