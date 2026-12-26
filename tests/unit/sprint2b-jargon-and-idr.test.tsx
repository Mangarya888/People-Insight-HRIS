import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type { CompanySummary, SessionContext } from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: vi.fn().mockResolvedValue([]),
  listEmployees: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: vi.fn().mockResolvedValue({
    currency: 'IDR',
    freshness: {
      last_refreshed_at: '2026-12-25T02:00:00Z',
      is_stale: false,
      stale_reason: null,
      has_facts: true,
    },
    kpis: {
      active_headcount: 5,
      expected_workdays: 100,
      present_days: 90,
      late_days: 5,
      absent_days: 5,
      leave_days: 3,
      pending_days: 0,
      incomplete_days: 1,
    },
    headcount_by_department: [{ departemen: 'TI', aktif: 5 }],
    status_distribution: [{ status: 'present', total: 90 }],
    weekly_trend: [{ minggu: '2026-12-07', expected_days: 50, present_days: 45, late_days: 2 }],
    late_by_department: [{ departemen: 'TI', telat: 5, hadir: 90 }],
    monthly_payroll: [],
  }),
  getHrReport: vi.fn().mockResolvedValue([]),
  logReportExport: vi.fn().mockResolvedValue(undefined),
  refreshAttendanceFacts: vi.fn().mockResolvedValue({ rows_written: 0 }),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: vi.fn().mockResolvedValue([]),
  listPayrollPeriods: vi.fn().mockResolvedValue([]),
  listPayrollRecords: vi.fn().mockResolvedValue([]),
  listPayrollApprovalHistory: vi.fn().mockResolvedValue([]),
  listEmployeeTaxProfiles: vi.fn().mockResolvedValue([]),
  listPayrollStatutoryBreakdowns: vi.fn().mockResolvedValue([]),
  listOffcycleRuns: vi.fn().mockResolvedValue([]),
  listPayrollRevisionRuns: vi.fn().mockResolvedValue([]),
  listPayrollBankBatches: vi.fn().mockResolvedValue([]),
  listEmployeeOffboardings: vi.fn().mockResolvedValue([]),
  setSalaryComponent: vi.fn(),
  generatePayroll: vi.fn(),
  computePayrollPeriodStatutory: vi.fn(),
  updatePayrollDraft: vi.fn(),
  finalizePayroll: vi.fn(),
  markPayrollPaid: vi.fn(),
  submitPayrollForApproval: vi.fn(),
}));

function collectTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsxFiles(full));
    } else if (full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

const CO_IDR: CompanySummary = {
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

function makeAuth(withLegacyFallbackRole = false): AuthState {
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
    permissions: withLegacyFallbackRole
      ? {
          is_legacy_admin_fallback: true,
          max_rank: 90,
          roles: [
            {
              role_code: 'company_admin',
              role_name: 'Company Admin (Legacy PI-HQ Fallback)',
              hierarchy_rank: 90,
              scope_type: 'company',
              scope_id: DEFAULT_COMPANY_ID,
            },
          ],
          grants: [],
          delegated_grants: [],
        }
      : null,
    permissionsError: null,
    companies: [CO_IDR],
    activeCompanyId: CO_IDR.id,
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

describe('Sprint 2B — [UX-P1-1] Zero Internal Jargon, Indonesian KPIs & IDR Currency Hygiene', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it('has zero internal jargon ((G8), (G13C), PRD MVP, attendance_daily_facts, Legacy PI-HQ Fallback) across all TSX UI files', () => {
    const uiFiles = [
      ...collectTsxFiles(resolve(process.cwd(), 'src/features')),
      resolve(process.cwd(), 'src/app/layouts/AppShell.tsx'),
    ];
    const forbidden = [
      '(G8)',
      '(G13C)',
      'PRD MVP',
      'attendance_daily_facts',
      'Legacy PI-HQ Fallback',
      'Legacy Admin Fallback',
    ];

    for (const file of uiFiles) {
      const content = readFileSync(file, 'utf8');
      for (const token of forbidden) {
        expect(
          content.includes(token),
          `Found forbidden internal jargon "${token}" in ${file}`,
        ).toBe(false);
      }
    }
  });

  it('shortens "Company Admin (Legacy PI-HQ Fallback)" badge to "Admin Perusahaan" in AppShell', () => {
    render(
      <AuthContext.Provider value={makeAuth(true)}>
        <MemoryRouter>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <h1>Ringkasan SDM</h1>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getAllByText('Admin Perusahaan').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Legacy PI-HQ Fallback/i)).toBeNull();
  });

  it('hides "SG Statutory Sim" references on AdminPayrollPage when active company currency is IDR', async () => {
    render(
      <AuthContext.Provider value={makeAuth(false)}>
        <MemoryRouter>
          <AdminPayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/PPh 21 TER/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/SG Statutory Sim/i)).toBeNull();
  });

  it('renders 100% Indonesian KPI labels and matching sidebar title "Analitik & Laporan" in AdminAnalyticsPage', async () => {
    render(
      <AuthContext.Provider value={makeAuth(false)}>
        <MemoryRouter>
          <AdminAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Analitik & Laporan' })).toBeInTheDocument();
    });

    expect(screen.getByText('Karyawan Aktif')).toBeInTheDocument();
    expect(screen.getByText('Tingkat Kehadiran')).toBeInTheDocument();
    expect(screen.getByText('Tingkat Keterlambatan')).toBeInTheDocument();
    expect(screen.getByText('Tingkat Alpa')).toBeInTheDocument();
    expect(screen.getByText('Hari Cuti')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Cuti & Lembur/i }));
    expect(screen.getByText('Absensi Belum Lengkap')).toBeInTheDocument();
  });
});
