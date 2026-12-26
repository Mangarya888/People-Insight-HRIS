import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { MetricCard } from '@/components/common/MetricCard';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type { SessionContext } from '@/types/domain';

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
      active_headcount: 10,
      expected_workdays: 200,
      present_days: 190,
      late_days: 10,
      absent_days: 10,
      leave_days: 4,
      pending_days: 0,
      incomplete_days: 2,
    },
    headcount_by_department: [{ departemen: 'TI', aktif: 10 }],
    status_distribution: [{ status: 'present', total: 190 }],
    weekly_trend: [
      { minggu: '2026-12-07', expected_days: 100, present_days: 92, late_days: 5 },
      { minggu: '2026-12-14', expected_days: 100, present_days: 98, late_days: 5 },
    ],
    late_by_department: [{ departemen: 'TI', telat: 10, hadir: 190 }],
    monthly_payroll: [],
  }),
  getHrReport: vi.fn().mockResolvedValue([]),
  logReportExport: vi.fn().mockResolvedValue(undefined),
  refreshAttendanceFacts: vi.fn().mockResolvedValue({ rows_written: 0 }),
}));

function makeAuth(): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-admin',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Admin BI',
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

describe('Sprint 3A — [BI-P2-1] Executive Reading Flow (SCR), MetricCard Yardsticks & Group LineChart', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it('renders optional delta badge and target yardstick on MetricCard', () => {
    render(
      <MetricCard
        label="Tingkat Kehadiran"
        value="96,0%"
        helper="192 / 200 hari kerja"
        delta="+3,0% vs minggu lalu"
        deltaTone="positive"
        target="Target >= 95%"
      />,
    );

    expect(screen.getByText('+3,0% vs minggu lalu')).toBeInTheDocument();
    expect(screen.getByText('Target >= 95%')).toBeInTheDocument();
  });

  it('keeps <= 5 core KPIs in Tab 1 of AdminAnalyticsPage and renders Ringkasan berbasis aturan BEFORE the first chart', async () => {
    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/analytics']}>
          <AdminAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Tingkat Kehadiran')).toBeInTheDocument();
    });

    const kpiSection = screen.getByRole('region', { name: 'Ringkasan KPI analitik' });
    // Each MetricCard is a direct child div of the KPI grid section
    expect(kpiSection.children.length).toBeLessThanOrEqual(5);
    expect(kpiSection.children.length).toBeGreaterThanOrEqual(4);

    // Executive insight summary appears BEFORE first chart in DOM order (SCR flow)
    const insightHeading = screen.getByRole('heading', { name: 'Ringkasan berbasis aturan' });
    const firstChartHeading = screen.getByRole('heading', { name: 'Tren kehadiran mingguan' });
    const relation = insightHeading.compareDocumentPosition(firstChartHeading);
    expect(relation & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('uses LineChart or ComposedChart (not BarChart) for Tren Kehadiran Bulanan Grup in AdminGroupDashboardPage', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/features/companies/AdminGroupDashboardPage.tsx'),
      'utf8',
    );
    expect(src).toMatch(/<(LineChart|ComposedChart)\b/);
    expect(src).not.toMatch(/<BarChart\b/);
    expect(src).toMatch(/Rasio Lembur|Tingkat Turnover/i);
  });
});
