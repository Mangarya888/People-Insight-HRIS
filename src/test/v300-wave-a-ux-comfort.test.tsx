import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthState } from '@/features/auth/useAuth';
import type {
  ApprovalInboxItem,
  AttendanceRecord,
  Employee,
  EmployeeSchedule,
  ManagerLeaveRequest,
  OfficeLocation,
  SessionContext,
} from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: vi.fn(() => 'idle'),
}));

const getActiveOfficeMock = vi.fn();
const getMyTodayAttendanceMock = vi.fn();
const getMyTodayApprovedLeaveMock = vi.fn();
const listMyAttendancesMock = vi.fn();
const listAdminAttendancesMock = vi.fn();

vi.mock('@/features/attendance/attendanceService', () => ({
  getActiveOffice: (...args: unknown[]) => getActiveOfficeMock(...args),
  getMyTodayAttendance: (...args: unknown[]) => getMyTodayAttendanceMock(...args),
  getMyTodayApprovedLeave: (...args: unknown[]) => getMyTodayApprovedLeaveMock(...args),
  listMyAttendances: (...args: unknown[]) => listMyAttendancesMock(...args),
  listAdminAttendances: (...args: unknown[]) => listAdminAttendancesMock(...args),
  submitAttendance: vi.fn(),
}));

const listEmployeeSchedulesMock = vi.fn();
vi.mock('@/features/workforce/workforceService', () => ({
  listEmployeeSchedules: (...args: unknown[]) => listEmployeeSchedulesMock(...args),
}));

const listMyAttendanceCorrectionsMock = vi.fn().mockResolvedValue([]);
const getManagerAttendanceCorrectionsMock = vi.fn().mockResolvedValue([]);
const listAdminAttendanceCorrectionsMock = vi.fn().mockResolvedValue([]);
vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  listMyAttendanceCorrections: (...args: unknown[]) => listMyAttendanceCorrectionsMock(...args),
  getManagerAttendanceCorrections: (...args: unknown[]) =>
    getManagerAttendanceCorrectionsMock(...args),
  listAdminAttendanceCorrections: (...args: unknown[]) =>
    listAdminAttendanceCorrectionsMock(...args),
  createAttendanceCorrectionRequest: vi.fn(),
  cancelAttendanceCorrectionRequest: vi.fn(),
  resubmitAttendanceCorrectionRequest: vi.fn(),
  getAttendanceCorrectionLogs: vi.fn().mockResolvedValue([]),
  managerReviewAttendanceCorrection: vi.fn(),
  createCorrectionEvidenceSignedUrl: vi.fn(),
}));

const getMyApprovalInboxMock = vi.fn();
const processApprovalActionMock = vi.fn();
const getApprovalMonitoringMock = vi.fn().mockResolvedValue([]);
vi.mock('@/features/approvals/approvalEngineService', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/approvals/approvalEngineService')
  >('@/features/approvals/approvalEngineService');
  return {
    ...actual,
    getMyApprovalInbox: (...args: unknown[]) => getMyApprovalInboxMock(...args),
    processApprovalAction: (...args: unknown[]) => processApprovalActionMock(...args),
    getApprovalInstanceHistory: vi.fn().mockResolvedValue([]),
    getApprovalMonitoring: (...args: unknown[]) => getApprovalMonitoringMock(...args),
  };
});

vi.mock('@/features/approvals/approvalHistoryService', () => ({
  getMyApprovalHistory: vi.fn().mockResolvedValue([]),
}));

const getManagerLeaveRequestsMock = vi.fn();
const listAdminLeavesMock = vi.fn().mockResolvedValue([]);
vi.mock('@/features/leaves/leaveService', async () => {
  const actual = await vi.importActual<typeof import('@/features/leaves/leaveService')>(
    '@/features/leaves/leaveService',
  );
  return {
    ...actual,
    getManagerLeaveRequests: (...args: unknown[]) => getManagerLeaveRequestsMock(...args),
    listAdminLeaves: (...args: unknown[]) => listAdminLeavesMock(...args),
    getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
    managerReviewLeaveRequest: vi.fn(),
  };
});

const getManagerOvertimeRequestsMock = vi.fn().mockResolvedValue([]);
const listAdminOvertimeRequestsMock = vi.fn().mockResolvedValue([]);
vi.mock('@/features/overtime/overtimeService', () => ({
  getManagerOvertimeRequests: (...args: unknown[]) => getManagerOvertimeRequestsMock(...args),
  listAdminOvertimeRequests: (...args: unknown[]) => listAdminOvertimeRequestsMock(...args),
  getOvertimeApprovalLogs: vi.fn().mockResolvedValue([]),
  managerReviewOvertimeRequest: vi.fn(),
}));

const listEmployeesMock = vi.fn();
vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: (...args: unknown[]) => listEmployeesMock(...args),
}));

const listSalaryComponentsMock = vi.fn();
const listPayrollPeriodsMock = vi.fn();
vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: (...args: unknown[]) => listSalaryComponentsMock(...args),
  listPayrollPeriods: (...args: unknown[]) => listPayrollPeriodsMock(...args),
}));

const getHrAnalyticsMock = vi.fn().mockResolvedValue(null);
const getGroupWorkforceHeadcountMock = vi.fn().mockResolvedValue([]);
vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: (...args: unknown[]) => getHrAnalyticsMock(...args),
  getGroupWorkforceHeadcount: (...args: unknown[]) => getGroupWorkforceHeadcountMock(...args),
  refreshAttendanceFacts: vi.fn(),
}));

const requestBrowserLocationMock = vi.fn();
vi.mock('@/lib/geo', async () => {
  const actual = await vi.importActual<typeof import('@/lib/geo')>('@/lib/geo');
  return {
    ...actual,
    requestBrowserLocation: (...args: unknown[]) => requestBrowserLocationMock(...args),
  };
});

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    }),
  },
  requireSupabaseClient: () => ({}),
}));

import { DelegatedApprovalsPage } from '@/features/approvals/DelegatedApprovalsPage';
import {
  getAttendanceHistoryStatus,
  GPS_WARMUP_DELAY_MS,
} from '@/features/attendance/attendanceStatusHelpers';
import { EmployeeAttendancePage } from '@/features/attendance/EmployeeAttendancePage';
import { EmployeeAttendanceCorrectionsPage } from '@/features/attendance/EmployeeAttendanceCorrectionsPage';
import { AuthContext } from '@/features/auth/useAuth';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import { TodayAttendanceExceptionPanel } from '@/features/dashboard/components/TodayAttendanceExceptionPanel';
import { normalizeWhatsAppPhone } from '@/features/dashboard/components/todayAttendanceHelpers';
import { areAllQuickStartMilestonesComplete } from '@/features/dashboard/useAdminDashboardData';
import { getTodayInTimezoneISO } from '@/lib/geo';

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';

const OFFICE: OfficeLocation = {
  id: 'off-1',
  name: 'Kantor Pusat Makassar',
  latitude: -5.147665,
  longitude: 119.432731,
  radius_m: 100,
  work_start: '08:00:00',
  work_end: '17:00:00',
  late_grace_minutes: 10,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

function makeAuth(role: 'admin' | 'employee' = 'employee'): AuthState {
  const ctx: SessionContext =
    role === 'admin'
      ? {
          user_id: 'u-admin',
          role: 'admin',
          employee_id: null,
          employee_code: null,
          full_name: 'HR Admin',
          employee_status: null,
          department_name: null,
        }
      : {
          user_id: 'u-emp-1',
          role: 'employee',
          employee_id: 'emp-1',
          employee_code: 'PI-001',
          full_name: 'Budi Santoso',
          employee_status: 'active',
          department_name: 'Operations',
        };

  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions:
      role === 'admin'
        ? {
            is_legacy_admin_fallback: true,
            max_rank: 100,
            roles: [],
            grants: [],
            delegated_grants: [],
          }
        : null,
    permissionsError: null,
    companies: [
      {
        id: CO_HQ_ID,
        group_id: 'grp-1',
        group_name: 'PeopleInsight Group',
        code: 'PI-HQ',
        legal_name: 'PT PeopleInsight HQ',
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
        membership_role: role === 'admin' ? 'company_admin' : 'member',
        employee_code_prefix: 'PI',
        default_work_start: '08:00:00',
        default_work_end: '17:00:00',
        default_late_grace_minutes: 10,
        allow_cross_dept_assignments: false,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    companiesLoaded: true,
    membershipRevoked: false,
    activeCompanyId: CO_HQ_ID,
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

function makeEmp(
  id: string,
  code: string,
  name: string,
  deptName = 'Operations',
  phone: string | null = '0812-3456-7890',
): Employee {
  return {
    id,
    company_id: CO_HQ_ID,
    profile_id: null,
    employee_code: code,
    full_name: name,
    department_id: 'dept-ops',
    manager_id: null,
    department: { id: 'dept-ops', code: 'OPS', name: deptName },
    position: 'Staff',
    hire_date: '2025-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  };
}

describe('v3.0.0 Wave A — Real-User Daily Comfort & Morning Triage (UX-1, UX-2, UX-3, UX-5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    getActiveOfficeMock.mockResolvedValue(OFFICE);
    getMyTodayApprovedLeaveMock.mockResolvedValue(null);
    listEmployeeSchedulesMock.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('[UX-1] disambiguates yesterday unclosed check-out with overnight vs pre-filled correction actions and marks past unclosed rows as Belum Check-out', async () => {
    const todayIso = getTodayInTimezoneISO('Asia/Makassar');
    const yesterdayIso = new Date(Date.parse(`${todayIso}T00:00:00Z`) - 86_400_000)
      .toISOString()
      .slice(0, 10);

    const unclosedYesterday: AttendanceRecord = {
      id: 'att-yest-1',
      employee_id: 'emp-1',
      work_date: yesterdayIso,
      office_id: OFFICE.id,
      department_id: 'dept-ops',
      check_in_at: `${yesterdayIso}T00:02:00Z`, // 08:02 WITA (on time, late_minutes = 0)
      check_out_at: null,
      in_photo_path: 'u/in.jpg',
      out_photo_path: null,
      in_accuracy_m: 12,
      in_distance_m: 15,
      out_accuracy_m: null,
      out_distance_m: null,
      scheduled_start: '08:00:00',
      scheduled_end: '17:00:00',
      grace_minutes: 10,
      late_minutes: 0,
    };

    expect(getAttendanceHistoryStatus(unclosedYesterday, todayIso)).toBe('belum_pulang');

    getMyTodayAttendanceMock.mockResolvedValue(unclosedYesterday);
    listMyAttendancesMock.mockResolvedValue([unclosedYesterday]);

    render(
      <AuthContext.Provider value={makeAuth('employee')}>
        <MemoryRouter initialEntries={['/employee/attendance']}>
          <Routes>
            <Route path="/employee/attendance" element={<EmployeeAttendancePage />} />
            <Route path="/employee/corrections" element={<EmployeeAttendanceCorrectionsPage />} />
            <Route
              path="/employee/attendance-corrections"
              element={<EmployeeAttendanceCorrectionsPage />}
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const banner = await screen.findByTestId('past-unclosed-banner');
    expect(banner).toHaveTextContent(/Sesi kemarin .* belum check-out/i);
    expect(
      within(banner).getByRole('button', { name: /Check-out Shift Malam/i }),
    ).toBeInTheDocument();

    const corrLink = within(banner).getByRole('link', {
      name: /Lupa Check-out Kemarin → Ajukan Koreksi/i,
    });
    expect(corrLink.getAttribute('href')).toBe(
      `/employee/corrections?date=${yesterdayIso}&type=missing_checkout`,
    );

    // Switch to Riwayat tab -> must show Belum Check-out (NOT Hadir) and expose Ajukan koreksi
    fireEvent.click(screen.getByRole('tab', { name: /Riwayat/i }));
    const cards = screen.getByTestId('mobile-attendance-cards');
    expect(within(cards).getByText('Belum Check-out')).toBeInTheDocument();
    expect(within(cards).queryByText('Hadir')).not.toBeInTheDocument();
    expect(within(cards).getByRole('link', { name: /Ajukan koreksi/i })).toHaveAttribute(
      'href',
      `/employee/attendance-corrections?date=${yesterdayIso}&type=missing_checkout`,
    );

    // Switch back to clock tab and click the correction shortcut -> pre-fills date & type
    fireEvent.click(screen.getByRole('tab', { name: /Absen hari ini/i }));
    fireEvent.click(
      screen.getByRole('link', { name: /Lupa Check-out Kemarin → Ajukan Koreksi/i }),
    );

    await waitFor(() => {
      const dateInput = screen.getByLabelText(/Tanggal Absensi/i) as HTMLInputElement;
      const typeSelect = screen.getByLabelText(/Jenis Koreksi/i) as HTMLSelectElement;
      expect(dateInput.value).toBe(yesterdayIso);
      expect(typeSelect.value).toBe('missing_checkout');
    });
  });

  it('[UX-2] excludes Day Off, separates future shifts (Belum Mulai Shift), exposes WhatsApp/Salin HP actions, and auto-collapses Quick Start Guide when all 4 milestones exist', async () => {
    expect(normalizeWhatsAppPhone('0812-3456-7890')).toBe('6281234567890');
    expect(normalizeWhatsAppPhone('+65 9123 4567')).toBe('6591234567');

    const todayIso = '2026-12-30';
    const empMorningOverdue = makeEmp('e-1', 'PI-001', 'Agung Pagi', 'Operations', '0812-3456-7890');
    const empAfternoonFuture = makeEmp('e-2', 'PI-002', 'Rina Siang', 'Operations', '0813-9999-0000');
    const empDayOff = makeEmp('e-3', 'PI-003', 'Dodi Libur', 'Operations', null);

    const schedules: EmployeeSchedule[] = [
      {
        id: 'sch-1',
        employee_id: 'e-1',
        work_date: todayIso,
        shift_id: 'sh-morning',
        template_id: null,
        scheduled_start_at: null,
        scheduled_end_at: null,
        is_day_off: false,
        source_type: 'manual',
        version: 1,
        note: null,
        shift: {
          id: 'sh-morning',
          code: 'PAGI',
          name: 'Pagi',
          start_time: '08:00:00',
          end_time: '17:00:00',
          is_overnight: false,
          is_flexible: false,
          flex_window_minutes: 0,
          break_minutes: 60,
          break_is_paid: false,
          grace_minutes: 10,
          expected_work_minutes: 480,
          is_active: true,
        },
      },
      {
        id: 'sch-2',
        employee_id: 'e-2',
        work_date: todayIso,
        shift_id: 'sh-afternoon',
        template_id: null,
        scheduled_start_at: null,
        scheduled_end_at: null,
        is_day_off: false,
        source_type: 'manual',
        version: 1,
        note: null,
        shift: {
          id: 'sh-afternoon',
          code: 'SIANG',
          name: 'Siang',
          start_time: '14:00:00',
          end_time: '22:00:00',
          is_overnight: false,
          is_flexible: false,
          flex_window_minutes: 0,
          break_minutes: 60,
          break_is_paid: false,
          grace_minutes: 10,
          expected_work_minutes: 420,
          is_active: true,
        },
      },
      {
        id: 'sch-3',
        employee_id: 'e-3',
        work_date: todayIso,
        shift_id: null,
        template_id: null,
        scheduled_start_at: null,
        scheduled_end_at: null,
        is_day_off: true,
        source_type: 'manual',
        version: 1,
        note: 'Libur rotasi',
      },
    ];

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const { unmount } = render(
      <MemoryRouter>
        <TodayAttendanceExceptionPanel
          activeEmployees={[empMorningOverdue, empAfternoonFuture, empDayOff]}
          todayAttendances={[]}
          approvedLeavesToday={[]}
          todaySchedules={schedules}
          nowLocalTimeHHMM="08:30"
          todayIso={todayIso}
          activeTimezone="Asia/Makassar"
        />
      </MemoryRouter>,
    );

    // Only Agung Pagi is counted in Belum Hadir alert badge (1), NOT Rina Siang or Dodi Libur
    expect(screen.getByRole('tab', { name: /Belum Hadir.*1/i })).toBeInTheDocument();
    expect(screen.getByText('Agung Pagi')).toBeInTheDocument();
    expect(screen.getByText('Belum Masuk')).toBeInTheDocument();

    const upcomingSection = screen.getByTestId('upcoming-shift-group');
    expect(within(upcomingSection).getByText('Rina Siang')).toBeInTheDocument();
    expect(within(upcomingSection).getByText('Belum Mulai Shift')).toBeInTheDocument();

    const dayOffSection = screen.getByTestId('day-off-group');
    expect(within(dayOffSection).getByText('Dodi Libur')).toBeInTheDocument();
    expect(within(dayOffSection).getByText('Libur Shift')).toBeInTheDocument();

    // Dead-end Periksa CTA is gone; WhatsApp + Salin HP + Ubah Shift + Izin are present
    expect(screen.queryByRole('link', { name: /Periksa/i })).not.toBeInTheDocument();
    const waLink = screen.getByRole('link', { name: /Hubungi Agung Pagi via WhatsApp/i });
    expect(waLink).toHaveAttribute('href', 'https://wa.me/6281234567890');
    expect(waLink).toHaveAttribute('rel', 'noopener noreferrer');

    fireEvent.click(screen.getByRole('button', { name: /Salin nomor HP Agung Pagi/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith('0812-3456-7890');
      expect(screen.getByText('Tersalin')).toBeInTheDocument();
    });
    unmount();

    // Auto-collapse HrQuickStartGuide when all 4 milestones exist even with 0 attendances today
    expect(
      areAllQuickStartMilestonesComplete({
        hasOffice: true,
        hasEmployees: true,
        hasSalaryComponents: true,
        hasPayrollOrAnalytics: true,
      }),
    ).toBe(true);

    listEmployeesMock.mockResolvedValue([empMorningOverdue]);
    listAdminAttendancesMock.mockResolvedValue([]);
    listSalaryComponentsMock.mockResolvedValue([{ id: 'sc-1' }]);
    listPayrollPeriodsMock.mockResolvedValue([{ id: 'pp-1' }]);

    render(
      <AuthContext.Provider value={makeAuth('admin')}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AdminDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Panduan mulai cepat/i }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('region', { name: /Panduan Mulai Cepat HR/i }),
    ).not.toBeInTheDocument();

    // Manual expand toggle still works
    fireEvent.click(screen.getByRole('button', { name: /Panduan mulai cepat/i }));
    expect(
      screen.getByRole('region', { name: /Panduan Mulai Cepat HR/i }),
    ).toBeInTheDocument();
  });

  it('[UX-3] hydrates Manager Inbox cards with dates/reason/balance, shows Bentrok Tim overlap alert, and supports 1-click Setujui Cepat + bulk Setujui Terpilih', async () => {
    const inboxItems: ApprovalInboxItem[] = [
      {
        instance_id: 'inst-lv-1',
        module_type: 'leave',
        entity_id: 'lv-1',
        department_id: 'dept-ops',
        department_name: 'Operations',
        workflow_code: 'WF_LEAVE',
        workflow_name: 'Alur Cuti Standar',
        workflow_version: 1,
        step_id: 'step-1',
        step_order: 1,
        step_name: 'Atasan Langsung',
        approver_type: 'solid_manager',
        approval_mode: 'any',
        requester_name: 'Ayu Lestari',
        requester_code: 'PI-004',
        overall_status: 'pending',
        current_step_due_at: '2027-01-05T01:00:00Z',
        is_overdue: false,
        via_delegation_id: null,
        escalated_count: 0,
        created_at: '2026-12-30T01:00:00Z',
      },
      {
        instance_id: 'inst-lv-2',
        module_type: 'leave',
        entity_id: 'lv-2',
        department_id: 'dept-ops',
        department_name: 'Operations',
        workflow_code: 'WF_LEAVE',
        workflow_name: 'Alur Cuti Standar',
        workflow_version: 1,
        step_id: 'step-2',
        step_order: 1,
        step_name: 'Atasan Langsung',
        approver_type: 'solid_manager',
        approval_mode: 'any',
        requester_name: 'Dimas Saputra',
        requester_code: 'PI-005',
        overall_status: 'pending',
        current_step_due_at: '2027-01-05T01:00:00Z',
        is_overdue: false,
        via_delegation_id: null,
        escalated_count: 0,
        created_at: '2026-12-30T02:00:00Z',
      },
    ];

    const leaveQueue: Array<ManagerLeaveRequest & { remaining_balance?: number }> = [
      {
        id: 'lv-1',
        employee_id: 'emp-4',
        employee_code: 'PI-004',
        full_name: 'Ayu Lestari',
        leave_type: 'annual_leave',
        start_date: '2027-01-06',
        end_date: '2027-01-07',
        reason: 'Acara keluarga di luar kota',
        evidence_path: null,
        status: 'pending',
        approval_stage: 'manager',
        manager_note: null,
        created_at: '2026-12-30T01:00:00Z',
        remaining_balance: 9,
      },
      {
        id: 'lv-2',
        employee_id: 'emp-5',
        employee_code: 'PI-005',
        full_name: 'Dimas Saputra',
        leave_type: 'annual_leave',
        start_date: '2027-01-07',
        end_date: '2027-01-08',
        reason: 'Perjalanan keluarga tahun baru',
        evidence_path: null,
        status: 'pending',
        approval_stage: 'manager',
        manager_note: null,
        created_at: '2026-12-30T02:00:00Z',
      },
      {
        // Different department — must NOT inflate Operations collision count
        id: 'lv-fin',
        employee_id: 'emp-9',
        employee_code: 'PI-009',
        full_name: 'Nadia Finance',
        leave_type: 'annual_leave',
        start_date: '2027-01-07',
        end_date: '2027-01-07',
        reason: 'Urusan bank',
        evidence_path: null,
        status: 'approved',
        approval_stage: 'hr',
        manager_note: null,
        created_at: '2026-12-29T02:00:00Z',
        department_id: 'dept-fin',
      } as ManagerLeaveRequest & { department_id: string },
    ];

    getMyApprovalInboxMock.mockResolvedValue(inboxItems);
    getManagerLeaveRequestsMock.mockResolvedValue(leaveQueue);
    processApprovalActionMock.mockResolvedValue({});

    render(
      <AuthContext.Provider value={makeAuth('employee')}>
        <MemoryRouter initialEntries={['/employee/approvals']}>
          <DelegatedApprovalsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // Hydrated payload details visible directly inside Kotak Masuk Persetujuan without switching tabs
    expect(await screen.findByText(/Acara keluarga di luar kota/i)).toBeInTheDocument();
    expect(screen.getByText(/Sisa saldo: 9 hari/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Cuti tahunan/i).length).toBeGreaterThanOrEqual(2);

    // Overlap badge accurately counts 1 same-department colleague (not Finance)
    const overlapBadges = screen.getAllByText(
      /Bentrok Tim: 1 rekan se-departemen juga cuti\/mengajukan di tanggal ini/i,
    );
    expect(overlapBadges).toHaveLength(2);

    // 1-click Setujui Cepat approves immediately without opening modal
    const quickBtns = screen.getAllByRole('button', { name: /Setujui Cepat/i });
    fireEvent.click(quickBtns[0]);
    await waitFor(() => {
      expect(processApprovalActionMock).toHaveBeenCalledWith({
        instanceId: 'inst-lv-1',
        action: 'approved',
        stepId: 'step-1',
      });
    });

    // Multi-select bulk Setujui Terpilih works cleanly
    processApprovalActionMock.mockClear();
    fireEvent.click(screen.getByLabelText(/Pilih semua pengajuan kotak masuk/i));
    fireEvent.click(screen.getByRole('button', { name: /Setujui Terpilih \(2\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Setujui \(2\)/i }));

    await waitFor(() => {
      expect(processApprovalActionMock).toHaveBeenCalledTimes(2);
    });
  });

  it('[UX-5] performs 1 indoor GPS warm-up retry when initial accuracy > 50m and renders Koreksi Absensi fallback link on GPS failure', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const todayIso = getTodayInTimezoneISO('Asia/Makassar');
    getMyTodayAttendanceMock.mockResolvedValue(null);
    listMyAttendancesMock.mockResolvedValue([]);

    // Scenario A: first GPS read is 74m (> 50m), warm-up retry returns 18m (<= 50m) -> succeeds!
    requestBrowserLocationMock
      .mockResolvedValueOnce({
        latitude: OFFICE.latitude,
        longitude: OFFICE.longitude,
        accuracy: 74,
        capturedAtMs: Date.now(),
      })
      .mockResolvedValueOnce({
        latitude: OFFICE.latitude,
        longitude: OFFICE.longitude,
        accuracy: 18,
        capturedAtMs: Date.now(),
      });

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth('employee')}>
        <MemoryRouter initialEntries={['/employee/attendance']}>
          <EmployeeAttendancePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const checkBtn = await screen.findByRole('button', { name: /Periksa lokasi & Check-in/i });
    fireEvent.click(checkBtn);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Menstabilkan sinyal GPS…/i }),
      ).toBeInTheDocument();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(GPS_WARMUP_DELAY_MS + 50);
    });

    await waitFor(() => {
      expect(requestBrowserLocationMock).toHaveBeenCalledTimes(2);
      expect(screen.getByText(/Lokasi memenuhi syarat absensi/i)).toBeInTheDocument();
    });
    unmount();

    // Scenario B: both samples exceed 50m -> shows accuracy error + empathetic Koreksi fallback link
    requestBrowserLocationMock.mockReset();
    requestBrowserLocationMock.mockResolvedValue({
      latitude: OFFICE.latitude,
      longitude: OFFICE.longitude,
      accuracy: 68,
      capturedAtMs: Date.now(),
    });

    render(
      <AuthContext.Provider value={makeAuth('employee')}>
        <MemoryRouter initialEntries={['/employee/attendance']}>
          <EmployeeAttendancePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const checkBtn2 = await screen.findByRole('button', { name: /Periksa lokasi & Check-in/i });
    fireEvent.click(checkBtn2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(GPS_WARMUP_DELAY_MS + 50);
    });

    await waitFor(() => {
      expect(requestBrowserLocationMock).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('alert')).toHaveTextContent(/belum cukup akurat/i);
    });

    const fallbackLink = screen.getByRole('link', {
      name: /Kendala GPS di gedung\? Ajukan Koreksi Absensi/i,
    });
    expect(fallbackLink).toHaveAttribute('href', `/employee/corrections?date=${todayIso}`);
  });
});
