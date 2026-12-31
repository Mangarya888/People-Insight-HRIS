import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import { AdminAttendancePage } from '@/features/attendance/AdminAttendancePage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type { AttendanceRecord, LeaveRequest, SessionContext } from '@/types/domain';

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
      active_headcount: 5,
      expected_workdays: 100,
      present_days: 90,
      late_days: 5,
      absent_days: 5,
      leave_days: 2,
      pending_days: 0,
      incomplete_days: 1,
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
      approved_leave_days: 1,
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

const { SAMPLE_ATTENDANCES, SAMPLE_LEAVES } = vi.hoisted(() => ({
  SAMPLE_ATTENDANCES: [
    {
      id: 'att-a',
      employee_id: 'e1',
      work_date: '2026-12-20',
      check_in_at: '2026-12-20T00:00:00Z',
      check_out_at: '2026-12-20T09:00:00Z',
      late_minutes: 0,
      in_distance_m: 10,
      out_distance_m: 10,
      in_photo_path: 'a.jpg',
      out_photo_path: 'b.jpg',
      scheduled_start: '08:00:00',
      scheduled_end: '17:00:00',
      employee: { id: 'e1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
      department: { id: 'd1', code: 'ENG', name: 'Teknologi Informasi' },
    },
    {
      id: 'att-b',
      employee_id: 'e2',
      work_date: '2026-12-20',
      check_in_at: '2026-12-20T00:35:00Z',
      check_out_at: '2026-12-20T09:00:00Z',
      late_minutes: 35,
      in_distance_m: 10,
      out_distance_m: 10,
      in_photo_path: 'c.jpg',
      out_photo_path: 'd.jpg',
      scheduled_start: '08:00:00',
      scheduled_end: '17:00:00',
      employee: { id: 'e2', employee_code: 'PI-002', full_name: 'Siti Rahmawati' },
      department: { id: 'd2', code: 'FIN', name: 'Keuangan' },
    },
  ] as AttendanceRecord[],
  SAMPLE_LEAVES: [
    {
      id: 'lv-1',
      employee_id: 'e1',
      leave_type: 'annual_leave',
      start_date: '2026-12-22',
      end_date: '2026-12-23',
      reason: 'Cuti keluarga akhir tahun',
      evidence_path: null,
      status: 'pending',
      assigned_manager_id: null,
      approval_stage: 'hr',
      manager_reviewed_by: null,
      manager_reviewed_at: null,
      manager_note: null,
      reviewed_by: null,
      reviewed_at: null,
      review_note: null,
      created_at: '2026-12-20T01:00:00Z',
      employee: { id: 'e1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
    },
    {
      id: 'lv-2',
      employee_id: 'e2',
      leave_type: 'sick',
      start_date: '2026-12-24',
      end_date: '2026-12-24',
      reason: 'Demam ringan',
      evidence_path: null,
      status: 'pending',
      assigned_manager_id: null,
      approval_stage: 'hr',
      manager_reviewed_by: null,
      manager_reviewed_at: null,
      manager_note: null,
      reviewed_by: null,
      reviewed_at: null,
      review_note: null,
      created_at: '2026-12-20T02:00:00Z',
      employee: { id: 'e2', employee_code: 'PI-002', full_name: 'Siti Rahmawati' },
    },
  ] as LeaveRequest[],
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  listAdminAttendances: vi.fn().mockResolvedValue(SAMPLE_ATTENDANCES),
  createAttendancePhotoSignedUrl: vi.fn().mockResolvedValue('https://example.test/signed'),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  listAdminLeaves: vi.fn().mockResolvedValue(SAMPLE_LEAVES),
  getLeaveDisplayStatus: () => ({ label: 'Menunggu HR', tone: 'warning' as const }),
  getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  createLeaveEvidenceSignedUrl: vi.fn().mockResolvedValue('https://example.test/signed'),
  reviewLeaveRequest: vi.fn(),
  adminEscalateLeaveToHr: vi.fn(),
}));

function makeAdminAuth(): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-admin',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Admin Nav',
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

describe('Sprint 3A — [UX-P2-1] Slimmer Collapsible Sidebar, Merged Analytics Tab & Attendance/Leave Filters', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it('removes separate Analitik Tenaga Kerja sidebar link and supports collapsing/auto-expanding Sistem & Pengaturan', () => {
    const { unmount } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan SDM">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.queryByRole('link', { name: 'Analitik Tenaga Kerja' })).toBeNull();

    const sysToggle = screen.getByRole('button', { name: /Sistem & Pengaturan/i });
    expect(sysToggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(sysToggle);
    expect(sysToggle).toHaveAttribute('aria-expanded', 'true');
    unmount();

    // Auto-expands when active route is inside Sistem & Pengaturan
    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/settings']}>
          <AppShell role="admin" pageTitle="Pengaturan Kantor">
            <div>Settings</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('button', { name: /Sistem & Pengaturan/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('redirects /admin/workforce-analytics to /admin/analytics?tab=workforce and activates Analitik Tenaga Kerja tab', async () => {
    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/workforce-analytics']}>
          <Routes>
            <Route
              path="/admin/workforce-analytics"
              element={<Navigate to="/admin/analytics?tab=workforce" replace />}
            />
            <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      const wfTab = screen.getByRole('tab', { name: /Tenaga Kerja & Organisasi/i });
      expect(wfTab).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('button', { name: /Analitik Tenaga Kerja/i })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
  });

  it('filters AdminAttendancePage and AdminLeavesPage by employee search, department, and status', async () => {
    const { unmount } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/attendance']}>
          <AdminAttendancePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Andi Pratama/)).toBeInTheDocument();
      expect(screen.getByText(/Siti Rahmawati/)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Cari karyawan absensi/i), {
      target: { value: 'PI-002' },
    });
    expect(screen.queryByText(/Andi Pratama/)).toBeNull();
    expect(screen.getByText(/Siti Rahmawati/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Cari karyawan absensi/i), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/Filter status absensi/i), {
      target: { value: 'late' },
    });
    expect(screen.queryByText(/Andi Pratama/)).toBeNull();
    expect(screen.getByText(/Siti Rahmawati/)).toBeInTheDocument();
    unmount();

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/leaves']}>
          <AdminLeavesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Andi Pratama/)).toBeInTheDocument();
      expect(screen.getByText(/Siti Rahmawati/)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Cari karyawan izin/i), {
      target: { value: 'Siti' },
    });
    expect(screen.queryByText(/Andi Pratama/)).toBeNull();
    expect(screen.getByText(/Siti Rahmawati/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Cari karyawan izin/i), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/Filter jenis izin/i), {
      target: { value: 'annual_leave' },
    });
    expect(screen.getByText(/Andi Pratama/)).toBeInTheDocument();
    expect(screen.queryByText(/Siti Rahmawati/)).toBeNull();
  });
});
