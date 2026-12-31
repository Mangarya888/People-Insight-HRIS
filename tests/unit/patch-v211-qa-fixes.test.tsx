import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { AppRouter } from '@/app/router';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type { PayrollPeriod, PayrollRecord, SessionContext } from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: () => 'live',
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: vi.fn().mockResolvedValue([]),
  listEmployees: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: vi.fn().mockResolvedValue({
    currency: 'IDR',
    freshness: { last_refreshed_at: null, is_stale: false, stale_reason: null, has_facts: true },
    kpis: {
      active_headcount: 4,
      expected_workdays: 84,
      present_days: 80,
      late_days: 8,
      absent_days: 4,
      leave_days: 0,
      pending_days: 0,
      incomplete_days: 0,
    },
    headcount_by_department: [],
    status_distribution: [],
    weekly_trend: [],
    late_by_department: [],
    monthly_payroll: [],
  }),
  getHrReport: vi.fn().mockResolvedValue([]),
  logReportExport: vi.fn().mockResolvedValue(undefined),
  refreshAttendanceFacts: vi.fn().mockResolvedValue({ rows_written: 0 }),
}));

vi.mock('@/features/analytics/workforceAnalyticsService', () => ({
  getWorkforceAnalytics: vi.fn().mockResolvedValue({
    currency: 'IDR',
    summary: {
      scheduled_working_days: 20,
      present_count: 18,
      late_arrivals: 1,
      early_departures: 0,
      absences: 1,
      approved_leave_days: 0,
      scheduled_shifts: 0,
      filled_shifts: 0,
      unfilled_shifts: 0,
      schedule_conflicts: 0,
      scheduled_hours: null,
      actual_hours: null,
      total_overtime_hours: 0,
      weekday_overtime_hours: 0,
      holiday_overtime_hours: 0,
      total_overtime_cost: 0,
      total_corrections: 0,
      approved_corrections: 0,
      rejected_corrections: 0,
      pending_corrections: 0,
      missing_checkin_count: 0,
      missing_checkout_count: 0,
    },
    attendance_trends: [],
    department_metrics: [],
    overtime_trends: [],
    overtime_by_employee: [],
    correction_patterns: [],
  }),
  formatOptionalHours: () => '—',
  formatOptionalCoverage: () => '—',
}));

const { FINAL_PERIOD, FINAL_RECORDS } = vi.hoisted(() => ({
  FINAL_PERIOD: {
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
  FINAL_RECORDS: [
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
      gross: 8950000,
      net: 8456820,
      payment_status: 'unpaid',
      paid_at: null,
    },
    {
      id: 'rec-2',
      period_id: 'per-2026-11',
      employee_id: 'emp-2',
      employee_code_snapshot: 'PI-002',
      name_snapshot: 'Siti Rahmawati',
      department_id: 'dept-ops',
      department_name_snapshot: 'Operasional',
      base_salary: 6500000,
      fixed_allowance: 650000,
      meal_rate: 35000,
      present_days: 19,
      meal_total: 665000,
      overtime: 0,
      bonus: 0,
      deduction: 406360,
      gross: 7835000,
      net: 7428640,
      payment_status: 'unpaid',
      paid_at: null,
    },
  ] as PayrollRecord[],
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: vi.fn().mockResolvedValue([]),
  listPayrollPeriods: vi.fn().mockResolvedValue([FINAL_PERIOD]),
  listPayrollRecordsByPeriod: vi.fn().mockResolvedValue(FINAL_RECORDS),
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

function makeAuth(role: 'admin' | 'employee' = 'admin'): AuthState {
  const ctx: SessionContext = {
    user_id: role === 'admin' ? 'u-admin' : 'u-emp',
    role,
    employee_id: role === 'employee' ? 'emp-1' : null,
    employee_code: role === 'employee' ? 'PI-001' : null,
    full_name: role === 'admin' ? 'HR Admin' : 'Andi Pratama',
    employee_status: role === 'employee' ? 'active' : null,
    department_name: role === 'employee' ? 'Teknologi Informasi' : null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies: [
      {
        id: DEFAULT_COMPANY_ID,
        group_id: 'grp-1',
        group_name: 'GRP-E2E',
        code: 'PI-HQ',
        legal_name: 'PeopleInsight HQ',
        display_name: 'PeopleInsight HQ',
        registration_number_demo: null,
        tax_id_demo: null,
        address: null,
        city: null,
        logo_url: null,
        currency: 'IDR',
        timezone: 'Asia/Makassar',
        is_active: true,
        is_default: true,
        is_current: true,
        membership_role: 'company_admin',
        employee_code_prefix: 'PI',
        default_work_start: '08:00:00',
        default_work_end: '17:00:00',
        default_late_grace_minutes: 0,
        allow_cross_dept_assignments: true,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    activeCompanyId: DEFAULT_COMPANY_ID,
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

function walkTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('Patch v2.1.1 — Live QA Findings Regression Suite (QA-V21-01..05)', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it('[QA-V21-01] navigates directly from /admin/workforce-analytics redirect to /admin/payroll without clicking another tab first', async () => {
    // 1. BrowserRouter must disable React 19 startTransition wrapping so lazy route switches never freeze on stale UI
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/app/App.tsx'), 'utf8');
    expect(appSource).toMatch(/<BrowserRouter[^>]*useTransitions=\{false\}/);

    // 2. Exact live QA repro: /admin/workforce-analytics -> /admin/analytics?tab=workforce -> IMMEDIATELY click sidebar /admin/payroll
    const { unmount } = render(
      <AuthContext.Provider value={makeAuth('admin')}>
        <MemoryRouter initialEntries={['/admin/workforce-analytics']} useTransitions={false}>
          <AppRouter />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(
      () => {
        const wfTab = screen.getByRole('tab', { name: /Tenaga Kerja & Organisasi/i });
        expect(wfTab).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('button', { name: /Analitik Tenaga Kerja/i })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
      },
      { timeout: 10000 },
    );

    // Directly click Payroll & Pajak in sidebar (without touching overview tab first)
    fireEvent.click(screen.getByRole('link', { name: /Payroll/i }));
    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { level: 1, name: /^Payroll & Pajak$/i }),
        ).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Periode payroll/i })).toBeInTheDocument();
      },
      { timeout: 10000 },
    );
    unmount();

    // 3. Also verify clicking sidebar "Analitik & Laporan" from ?tab=workforce resets active tab back to overview
    render(
      <AuthContext.Provider value={makeAuth('admin')}>
        <MemoryRouter initialEntries={['/admin/workforce-analytics']} useTransitions={false}>
          <AppRouter />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(
      () => {
        expect(screen.getByRole('tab', { name: /Tenaga Kerja & Organisasi/i })).toHaveAttribute(
          'aria-selected',
          'true',
        );
        expect(screen.getByRole('button', { name: /Analitik Tenaga Kerja/i })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
      },
      { timeout: 5000 },
    );

    fireEvent.click(screen.getByRole('link', { name: /Analitik & Laporan/i }));
    await waitFor(
      () => {
        expect(screen.getByRole('tab', { name: /Ringkasan & Absensi/i })).toHaveAttribute(
          'aria-selected',
          'true',
        );
      },
      { timeout: 5000 },
    );
  });

  it('[QA-V21-02] configures Zod jitless mode before rendering app and keeps strict CSP without unsafe-eval', () => {
    const mainSource = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');
    const zodConfigPath = path.resolve(process.cwd(), 'src/lib/zodConfig.ts');
    const hasInlineConfig = /z\.config\(\{\s*jitless:\s*true\s*\}\)/.test(mainSource);
    const hasSideEffectImport =
      /import\s+['"]@\/lib\/zodConfig['"]/.test(mainSource) &&
      fs.existsSync(zodConfigPath) &&
      /z\.config\(\{\s*jitless:\s*true\s*\}\)/.test(fs.readFileSync(zodConfigPath, 'utf8'));

    expect(hasInlineConfig || hasSideEffectImport).toBe(true);

    const vercelConfig = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8');
    expect(vercelConfig).not.toContain('unsafe-eval');
    expect(vercelConfig).toContain("script-src 'self'");
  });

  it('[QA-V21-03] renders employee mobile bottom navigation labels at explicit 12px (text-[12px]) instead of text-xs (10.5px)', () => {
    render(
      <AuthContext.Provider value={makeAuth('employee')}>
        <MemoryRouter initialEntries={['/employee/dashboard']}>
          <AppShell role="employee" pageTitle="Beranda">
            <div>Konten karyawan</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const bottomNav = screen.getByRole('navigation', { name: /Navigasi bawah karyawan/i });
    const links = bottomNav.querySelectorAll('a');
    expect(links.length).toBe(4);
    for (const link of links) {
      expect(link.className).toContain('text-[12px]');
      expect(link.className).not.toMatch(/\btext-xs\b/);
    }
  });

  it('[QA-V21-04] populates Karyawan dropdown immediately when opening Revisi Terkontrol with a finalized period selected', async () => {
    render(
      <AuthContext.Provider value={makeAuth('admin')}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <AdminPayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Revisi Terkontrol/i })).toBeInTheDocument();
      expect(screen.getAllByText(/Andi Pratama/).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('tab', { name: /Revisi Terkontrol/i }));

    const empSelect = screen.getByLabelText(/^Karyawan$/i) as HTMLSelectElement;
    // Immediately populated from already-loaded finalized period records without flashing "Tidak ada record"
    expect(empSelect.textContent).not.toContain('Tidak ada record');
    expect(empSelect.textContent).toContain('PI-001 · Andi Pratama');
    expect(empSelect.textContent).toContain('PI-002 · Siti Rahmawati');
    expect(empSelect.value).toBe('emp-1');
  });

  it('[QA-V21-05] ensures AppShell company switcher and every <select> across src/**/*.tsx has both id and name attributes', () => {
    render(
      <AuthContext.Provider value={makeAuth('admin')}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Dashboard</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const companySwitcher = screen.getByLabelText(/Pilih perusahaan aktif/i);
    expect(companySwitcher).toHaveAttribute('id');
    expect(companySwitcher.getAttribute('id')?.trim().length).toBeGreaterThan(0);
    expect(companySwitcher).toHaveAttribute('name');
    expect(companySwitcher.getAttribute('name')?.trim().length).toBeGreaterThan(0);

    const srcDir = path.resolve(process.cwd(), 'src');
    const missing: string[] = [];
    for (const file of walkTsxFiles(srcDir)) {
      const content = fs.readFileSync(file, 'utf8');
      const regex = /<select\b[^>]*>/gs;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(content)) !== null) {
        const tag = match[0];
        const hasId = /\bid\s*=/.test(tag);
        const hasName = /\bname\s*=/.test(tag);
        if (!hasId || !hasName) {
          const line = content.slice(0, match.index).split('\n').length;
          missing.push(
            `${path.relative(process.cwd(), file)}:${line} (id=${hasId}, name=${hasName})`,
          );
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
