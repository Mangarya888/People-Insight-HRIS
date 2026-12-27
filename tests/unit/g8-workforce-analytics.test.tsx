import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import {
  formatOptionalCoverage,
  formatOptionalHours,
  getMyWorkforceSummary,
  getWorkforceAnalytics,
  type WorkforceAnalyticsResponse,
} from '@/features/analytics/workforceAnalyticsService';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';

const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockTriggerCsvDownload = vi.fn();
let mockRole: 'admin' | 'employee' = 'admin';

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <div style={{ width: 640, height: 260 }}>{children}</div>
    ),
  };
});

vi.mock('@/lib/csv', async () => {
  const actual = await vi.importActual<typeof import('@/lib/csv')>('@/lib/csv');
  return {
    ...actual,
    triggerCsvDownload: (...args: unknown[]) => mockTriggerCsvDownload(...args),
  };
});

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
    auth: {
      getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } }, error: null }),
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}; return { ...mocked, requireSupabaseClient: () => mocked.supabase }; });

vi.mock('@/features/auth/useAuth', () => ({
  useAuth: () => ({
    loading: false,
    context: {
      user_id: 'user-1',
      role: mockRole,
      employee_id: 'emp-1',
      employee_code: 'PI-001',
      full_name: mockRole === 'admin' ? 'HR Admin' : 'Andi Pratama',
      employee_status: 'active',
      department_name: 'Operasional',
    },
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    clearNotice: vi.fn(),
  }),
}));

const SAMPLE_ANALYTICS: WorkforceAnalyticsResponse = {
  summary: {
    scheduled_working_days: 20,
    present_count: 17,
    late_arrivals: 2,
    early_departures: 1,
    absences: 1,
    approved_leave_days: 2,
    scheduled_shifts: 18,
    filled_shifts: 15,
    unfilled_shifts: 2,
    schedule_conflicts: 1,
    scheduled_hours: 144,
    actual_hours: 136.5,
    total_overtime_hours: 12.5,
    total_overtime_cost: 625000,
    weekday_overtime_hours: 8.5,
    holiday_overtime_hours: 4,
    total_corrections: 5,
    approved_corrections: 3,
    rejected_corrections: 1,
    pending_corrections: 1,
    missing_checkin_count: 2,
    missing_checkout_count: 2,
  },
  attendance_trends: [
    { week: '2026-12-07', present: 9, late: 1, early_departure: 0, absent: 1, leave: 1 },
    { week: '2026-12-14', present: 8, late: 1, early_departure: 1, absent: 0, leave: 1 },
  ],
  department_metrics: [
    {
      department_id: 'dept-1',
      department_name: 'Teknologi Informasi',
      scheduled_days: 10,
      present_days: 9,
      late_days: 1,
      absent_days: 0,
      scheduled_shifts: 10,
      filled_shifts: 9,
      scheduled_hours: 80,
      actual_hours: 76,
      overtime_hours: 12.5,
      overtime_cost: 625000,
    },
    {
      department_id: 'dept-2',
      department_name: '=SUM(1+1) Ops',
      scheduled_days: 10,
      present_days: 8,
      late_days: 1,
      absent_days: 1,
      scheduled_shifts: 0,
      filled_shifts: 0,
      scheduled_hours: null,
      actual_hours: 60.5,
      overtime_hours: 0,
      overtime_cost: 0,
    },
  ],
  overtime_trends: [
    { month: '2026-12', weekday_hours: 8.5, holiday_hours: 4, total_hours: 12.5, total_cost: 625000 },
  ],
  overtime_by_employee: [
    {
      employee_code: 'PI-002',
      full_name: 'Budi Santoso',
      department_name: 'Teknologi Informasi',
      approved_hours: 12.5,
      total_cost: 625000,
      request_count: 2,
    },
  ],
  correction_patterns: [
    {
      employee_code: 'PI-003',
      full_name: 'Citra Dewi',
      total_requests: 3,
      missing_checkin: 2,
      missing_checkout: 1,
      approved: 2,
      rejected: 0,
      pending: 1,
    },
  ],
};

function setupDefaultFromMock() {
  mockFrom.mockImplementation((table: string) => {
    if (table === 'departments') {
      return {
        select: () => ({
          order: () =>
            Promise.resolve({
              data: [
                {
                  id: 'dept-1',
                  code: 'IT',
                  name: 'Teknologi Informasi',
                  is_active: true,
                  created_at: '2026-01-01',
                  updated_at: '2026-01-01',
                },
              ],
              error: null,
            }),
        }),
      };
    }
    return {
      select: () => Promise.resolve({ data: [], error: null }),
    };
  });
}

describe('G8 Workforce Analytics', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockTriggerCsvDownload.mockReset();
    mockRole = 'admin';
    setupDefaultFromMock();
  });

  it('calls get_workforce_analytics & get_my_workforce_summary with exact RPC signatures', async () => {
    mockRpc.mockResolvedValueOnce({ data: SAMPLE_ANALYTICS, error: null });
    const res = await getWorkforceAnalytics('2026-12-01', '2026-12-18', 'dept-1');
    expect(mockRpc).toHaveBeenCalledWith('get_workforce_analytics', {
      p_start_date: '2026-12-01',
      p_end_date: '2026-12-18',
      p_department_id: 'dept-1',
    });
    expect(res.summary.total_overtime_hours).toBe(12.5);

    mockRpc.mockResolvedValueOnce({
      data: { present_days: 10, late_days: 1, approved_overtime_hours: 4, pending_corrections: 0 },
      error: null,
    });
    const mySummary = await getMyWorkforceSummary('2026-12-01', '2026-12-18');
    expect(mockRpc).toHaveBeenLastCalledWith('get_my_workforce_summary', {
      p_start_date: '2026-12-01',
      p_end_date: '2026-12-18',
    });
    expect(mySummary.present_days).toBe(10);
  });

  it('displays unavailable scheduled hours and zero scheduled shifts as em-dash instead of fabricating 0%', () => {
    expect(formatOptionalHours(null)).toBe('—');
    expect(formatOptionalHours(12.5)).toBe('12,5 jam');
    expect(formatOptionalCoverage(0, 0)).toBe('—');
    expect(formatOptionalCoverage(15, 18)).toBe('83,3%');
  });

  it('renders Executive Workforce Analytics tab via /admin/workforce-analytics redirect with operational disclaimer, repeated correction badge, and safe CSV export', async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'get_workforce_analytics') {
        return Promise.resolve({ data: SAMPLE_ANALYTICS, error: null });
      }
      if (fn === 'get_hr_report') {
        return Promise.resolve({ data: [], error: null });
      }
      return Promise.resolve({
        data: {
          currency: 'IDR',
          freshness: { last_refreshed_at: null, is_stale: false, stale_reason: null, has_facts: true },
          kpis: { active_headcount: 2, expected_workdays: 20, present_days: 17, late_days: 2, absent_days: 1, leave_days: 2, pending_days: 0, incomplete_days: 0 },
          headcount_by_department: [],
          status_distribution: [],
          weekly_trend: [],
          late_by_department: [],
          monthly_payroll: [],
        },
        error: null,
      });
    });

    render(
      <MemoryRouter initialEntries={['/admin/workforce-analytics']}>
        <Routes>
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route
              path="/admin/workforce-analytics"
              element={<Navigate to="/admin/analytics?tab=workforce" replace />}
            />
            <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Analitik & Laporan' }),
      ).toBeInTheDocument();
      expect(screen.getByText('Budi Santoso')).toBeInTheDocument();
    });

    expect(screen.getAllByText('85,0%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('83,3%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('12,5 jam').length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(/bukan penilaian kinerja formal karyawan/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Citra Dewi')).toBeInTheDocument();
    expect(screen.getByText('Berulang')).toBeInTheDocument();

    const exportBtn = screen.getByRole('button', { name: /Ekspor CSV/i });
    fireEvent.click(exportBtn);

    expect(mockTriggerCsvDownload).toHaveBeenCalledTimes(1);
    const [filename, csvContent] = mockTriggerCsvDownload.mock.calls[0] as [string, string];
    expect(filename).toMatch(/^workforce-analytics-/);
    // CSV injection prevention prefixes '=' with single quote
    expect(csvContent).toContain("'=SUM(1+1) Ops");
    expect(csvContent).toContain('—');
  });

  it('renders unavailable historical schedules cleanly when scheduled_shifts = 0 and scheduled_hours = null', async () => {
    const noScheduleData: WorkforceAnalyticsResponse = {
      ...SAMPLE_ANALYTICS,
      summary: {
        ...SAMPLE_ANALYTICS.summary,
        scheduled_shifts: 0,
        filled_shifts: 0,
        unfilled_shifts: 0,
        scheduled_hours: null,
        actual_hours: null,
      },
    };
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'get_workforce_analytics') {
        return Promise.resolve({ data: noScheduleData, error: null });
      }
      if (fn === 'get_hr_report') {
        return Promise.resolve({ data: [], error: null });
      }
      return Promise.resolve({
        data: {
          currency: 'IDR',
          freshness: { last_refreshed_at: null, is_stale: false, stale_reason: null, has_facts: true },
          kpis: { active_headcount: 2, expected_workdays: 20, present_days: 17, late_days: 2, absent_days: 1, leave_days: 2, pending_days: 0, incomplete_days: 0 },
          headcount_by_department: [],
          status_distribution: [],
          weekly_trend: [],
          late_by_department: [],
          monthly_payroll: [],
        },
        error: null,
      });
    });

    render(
      <MemoryRouter initialEntries={['/admin/analytics?tab=workforce']}>
        <AdminAnalyticsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
    });
    expect(screen.getByText('Belum ada jadwal shift pada periode ini')).toBeInTheDocument();
  });

  it('re-queries RPC with department filter and blocks non-admin access via ProtectedRoute', async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'get_workforce_analytics') {
        return Promise.resolve({ data: SAMPLE_ANALYTICS, error: null });
      }
      if (fn === 'get_hr_report') {
        return Promise.resolve({ data: [], error: null });
      }
      return Promise.resolve({
        data: {
          currency: 'IDR',
          freshness: { last_refreshed_at: null, is_stale: false, stale_reason: null, has_facts: true },
          kpis: { active_headcount: 2, expected_workdays: 20, present_days: 17, late_days: 2, absent_days: 1, leave_days: 2, pending_days: 0, incomplete_days: 0 },
          headcount_by_department: [],
          status_distribution: [],
          weekly_trend: [],
          late_by_department: [],
          monthly_payroll: [],
        },
        error: null,
      });
    });

    render(
      <MemoryRouter initialEntries={['/admin/analytics?tab=workforce']}>
        <AdminAnalyticsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Teknologi Informasi' })).toBeInTheDocument();
      expect(mockRpc).toHaveBeenCalledWith(
        'get_workforce_analytics',
        expect.objectContaining({ p_department_id: null }),
      );
    });

    const deptSelect = screen.getByLabelText('Departemen');
    fireEvent.change(deptSelect, { target: { value: 'dept-1' } });

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'get_workforce_analytics',
        expect.objectContaining({ p_department_id: 'dept-1' }),
      );
    });

    mockRole = 'employee';
    render(
      <MemoryRouter initialEntries={['/admin/workforce-analytics']}>
        <Routes>
          <Route path="/403" element={<div>Akses Ditolak 403</div>} />
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route
              path="/admin/workforce-analytics"
              element={<Navigate to="/admin/analytics?tab=workforce" replace />}
            />
            <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Akses Ditolak 403')).toBeInTheDocument();
  });
});
