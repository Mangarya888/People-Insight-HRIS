import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { Button } from '@/components/ui/button';
import { EmployeeAttendancePage } from '@/features/attendance/EmployeeAttendancePage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { EmployeeScheduleView } from '@/features/workforce/EmployeeScheduleView';
import type { EmployeeSchedule, SessionContext } from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  getActiveOfficeLocation: vi.fn().mockResolvedValue(null),
  getMyTodayAttendance: vi.fn().mockResolvedValue(null),
  getMyTodayApprovedLeave: vi.fn().mockResolvedValue(null),
  listMyAttendances: vi.fn().mockResolvedValue([
    {
      id: 'att-1',
      employee_id: 'emp-1',
      work_date: '2026-12-20',
      check_in_at: '2026-12-20T00:05:00Z',
      check_out_at: '2026-12-20T09:10:00Z',
      late_minutes: 5,
      in_distance_m: 12,
      out_distance_m: 15,
      in_photo_path: 'p/in.jpg',
      out_photo_path: 'p/out.jpg',
      scheduled_start: '08:00:00',
      scheduled_end: '17:00:00',
    },
  ]),
  uploadAttendancePhoto: vi.fn(),
  submitCheckIn: vi.fn(),
  submitCheckOut: vi.fn(),
}));

vi.mock('@/features/workforce/workforceService', () => ({
  listMySchedules: vi.fn().mockResolvedValue([]),
}));

function makeEmployeeAuth(): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-emp-1',
    role: 'employee',
    employee_id: 'emp-1',
    employee_code: 'PI-001',
    full_name: 'Andi Pratama',
    employee_status: 'active',
    department_name: 'TI',
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies: [],
    activeCompanyId: null,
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

describe('Sprint 3A — [MOBILE-P2-1] 390px Mobile ESS Touch Targets, Bottom Nav & Stacked Cards', () => {
  it('enforces 44px mobile touch targets on Button (default & sm) and 12px labels on employee bottom navigation', () => {
    const { rerender } = render(<Button>Simpan</Button>);
    const defaultBtn = screen.getByRole('button', { name: 'Simpan' });
    expect(defaultBtn.className).toContain('min-h-[44px]');
    expect(defaultBtn.className).toContain('md:min-h-[40px]');

    rerender(<Button size="sm">Detail</Button>);
    const smBtn = screen.getByRole('button', { name: 'Detail' });
    expect(smBtn.className).toContain('min-h-[44px]');
    expect(smBtn.className).toContain('md:min-h-[36px]');

    rerender(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter initialEntries={['/employee/dashboard']}>
          <AppShell role="employee" pageTitle="Beranda">
            <div>Isi</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const bottomNav = screen.getByRole('navigation', { name: 'Navigasi bawah karyawan' });
    const links = bottomNav.querySelectorAll('a');
    expect(links.length).toBe(4);
    for (const link of links) {
      expect(link.className).toContain('text-[12px]');
      expect(link.className).not.toContain('text-[11px]');
      expect(link.className).not.toMatch(/\btext-xs\b/);
    }
  });

  it('renders mobile stacked cards (sm:hidden) + desktop table (hidden sm:block) in EmployeeScheduleView and EmployeeAttendancePage history', async () => {
    const schedules: EmployeeSchedule[] = [
      {
        id: 'sch-1',
        employee_id: 'emp-1',
        work_date: '2026-12-26',
        shift_id: 'sh-1',
        template_id: null,
        is_day_off: false,
        source_type: 'manual',
        scheduled_start_at: '2026-12-26T00:00:00Z',
        scheduled_end_at: '2026-12-26T09:00:00Z',
        version: 1,
        note: 'Shift pagi rutin',
        shift: {
          id: 'sh-1',
          code: 'SH_PAGI',
          name: 'Shift Pagi',
          start_time: '08:00:00',
          end_time: '17:00:00',
          is_overnight: false,
          is_flexible: false,
          flex_window_minutes: 0,
          break_minutes: 60,
          break_is_paid: false,
          grace_minutes: 15,
          expected_work_minutes: 480,
          is_active: true,
        },
      },
    ];

    const { container: schContainer, unmount } = render(
      <EmployeeScheduleView schedules={schedules} loading={false} />,
    );
    expect(schContainer.querySelector('[data-testid="mobile-schedule-cards"]')).toBeTruthy();
    expect(schContainer.querySelector('[data-testid="mobile-schedule-cards"]')?.className).toContain(
      'sm:hidden',
    );
    expect(schContainer.querySelector('table')?.closest('.hidden.sm\\:block')).toBeTruthy();
    unmount();

    const { container: attContainer } = render(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter initialEntries={['/employee/attendance']}>
          <EmployeeAttendancePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Riwayat/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Riwayat/i }));

    await waitFor(() => {
      expect(attContainer.querySelector('[data-testid="mobile-attendance-cards"]')).toBeTruthy();
    });
    expect(
      attContainer.querySelector('[data-testid="mobile-attendance-cards"]')?.className,
    ).toContain('sm:hidden');
    expect(attContainer.querySelector('table')?.closest('.hidden.sm\\:block')).toBeTruthy();
  });
});

