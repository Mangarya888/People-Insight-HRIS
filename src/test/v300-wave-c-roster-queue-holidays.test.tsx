import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApprovalMonitoringPage } from '@/features/approvals/AdminApprovalMonitoringPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { TodayAttendanceExceptionPanel } from '@/features/dashboard/components/TodayAttendanceExceptionPanel';
import { CompanyHolidaysTab } from '@/features/workforce/components/CompanyHolidaysTab';
import { ScheduleCalendar } from '@/features/workforce/ScheduleCalendar';
import type {
  AttendanceCorrectionRequest,
  CompanyHoliday,
  CompanySummary,
  Department,
  Employee,
  EmployeeSchedule,
  LeaveRequest,
  OvertimeRequest,
  SessionContext,
  Shift,
} from '@/types/domain';

const mockAssignEmployeeSchedule = vi.fn();
const mockGetApprovalMonitoring = vi.fn();
const mockGetMyApprovalInbox = vi.fn();
const mockGetMyApprovalHistory = vi.fn();
const mockProcessApprovalAction = vi.fn();
const mockListDepartments = vi.fn();
const mockListEmployees = vi.fn();
const mockListAdminLeaves = vi.fn();
const mockReviewLeaveRequest = vi.fn();
const mockListAdminOvertime = vi.fn();
const mockReviewOvertimeRequest = vi.fn();
const mockListAdminCorrections = vi.fn();
const mockReviewAttendanceCorrection = vi.fn();
const mockUpsertHoliday = vi.fn();
const mockBulkUpsertHolidays = vi.fn();
const mockDeleteHoliday = vi.fn();

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/lib/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: () => ({ status: 'disabled', retryCount: 0 }),
}));

vi.mock('@/features/workforce/workforceService', () => ({
  assignEmployeeSchedule: (...args: unknown[]) => mockAssignEmployeeSchedule(...args),
}));

vi.mock('@/features/workforce/companyHolidayService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/workforce/companyHolidayService')>();
  return {
    ...actual,
    upsertCompanyHoliday: (...args: unknown[]) => mockUpsertHoliday(...args),
    bulkUpsertCompanyHolidays: (...args: unknown[]) => mockBulkUpsertHolidays(...args),
    deleteCompanyHoliday: (...args: unknown[]) => mockDeleteHoliday(...args),
  };
});

vi.mock('@/features/approvals/approvalEngineService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/approvals/approvalEngineService')>();
  return {
    ...actual,
    getApprovalMonitoring: (...args: unknown[]) => mockGetApprovalMonitoring(...args),
    getMyApprovalInbox: (...args: unknown[]) => mockGetMyApprovalInbox(...args),
    processApprovalAction: (...args: unknown[]) => mockProcessApprovalAction(...args),
  };
});

vi.mock('@/features/approvals/approvalHistoryService', () => ({
  getMyApprovalHistory: (...args: unknown[]) => mockGetMyApprovalHistory(...args),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: (...args: unknown[]) => mockListDepartments(...args),
  listEmployees: (...args: unknown[]) => mockListEmployees(...args),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  listAdminLeaves: (...args: unknown[]) => mockListAdminLeaves(...args),
  reviewLeaveRequest: (...args: unknown[]) => mockReviewLeaveRequest(...args),
}));

vi.mock('@/features/overtime/overtimeService', () => ({
  listAdminOvertimeRequests: (...args: unknown[]) => mockListAdminOvertime(...args),
  reviewOvertimeRequest: (...args: unknown[]) => mockReviewOvertimeRequest(...args),
}));

vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  listAdminAttendanceCorrections: (...args: unknown[]) => mockListAdminCorrections(...args),
  reviewAttendanceCorrection: (...args: unknown[]) => mockReviewAttendanceCorrection(...args),
}));

const CO_HQ: CompanySummary = {
  id: 'co-hq',
  group_id: 'grp-1',
  group_name: 'PeopleInsight Group',
  code: 'PI-HQ',
  legal_name: 'PT PeopleInsight Nusantara',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: 'NIB-001',
  tax_id_demo: 'NPWP-001',
  address: 'Denpasar',
  city: 'Denpasar',
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'group_admin',
  employee_code_prefix: 'PI-',
  default_work_start: '08:00:00',
  default_work_end: '17:00:00',
  default_late_grace_minutes: 15,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: false,
};

function makeAdminAuth(): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-admin',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Admin HR',
    employee_status: null,
    department_name: null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: {
      is_legacy_admin_fallback: false,
      max_rank: 90,
      roles: [
        {
          role_code: 'company_admin',
          role_name: 'Company Admin',
          hierarchy_rank: 90,
          scope_type: 'company',
          scope_id: 'co-hq',
          company_id: 'co-hq',
        },
      ],
      grants: [
        'access_control.manage',
        'leave.manage',
        'overtime.manage',
        'attendance.manage',
        'employee.view',
        'reports.view',
      ].map((permission_code) => ({
        permission_code,
        scope_type: 'company' as const,
        scope_id: 'co-hq',
        company_id: 'co-hq',
        source: 'role' as const,
      })),
      delegated_grants: [],
    },
    permissionsError: null,
    companies: [CO_HQ],
    activeCompanyId: 'co-hq',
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

const DEPARTMENTS: Department[] = [
  {
    id: 'dept-eng',
    code: 'ENG',
    name: 'Engineering',
    is_active: true,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
  {
    id: 'dept-hr',
    code: 'HR',
    name: 'Human Resources',
    is_active: true,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
];

const EMPLOYEES: Employee[] = [
  {
    id: 'emp-andi',
    profile_id: 'p-1',
    employee_code: 'PI-001',
    full_name: 'Andi Pratama',
    department_id: 'dept-eng',
    department: { id: 'dept-eng', code: 'ENG', name: 'Engineering' },
    manager_id: null,
    position: 'Engineer',
    hire_date: '2025-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: '081234567890',
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
  {
    id: 'emp-budi',
    profile_id: 'p-2',
    employee_code: 'PI-002',
    full_name: 'Budi Santoso',
    department_id: 'dept-eng',
    department: { id: 'dept-eng', code: 'ENG', name: 'Engineering' },
    manager_id: null,
    position: 'Engineer',
    hire_date: '2025-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: '081234567891',
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
  {
    id: 'emp-citra',
    profile_id: 'p-3',
    employee_code: 'PI-003',
    full_name: 'Citra Malam',
    department_id: 'dept-eng',
    department: { id: 'dept-eng', code: 'ENG', name: 'Engineering' },
    manager_id: null,
    position: 'SRE',
    hire_date: '2025-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
  {
    id: 'emp-dewi',
    profile_id: 'p-4',
    employee_code: 'PI-004',
    full_name: 'Dewi HR',
    department_id: 'dept-hr',
    department: { id: 'dept-hr', code: 'HR', name: 'Human Resources' },
    manager_id: null,
    position: 'HR Specialist',
    hire_date: '2025-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
];

const SHIFT_PAGI: Shift = {
  id: 'sh-pagi',
  code: 'PAGI',
  name: 'Shift Pagi',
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
};

const SHIFT_MALAM: Shift = {
  id: 'sh-malam',
  code: 'MALAM',
  name: 'Shift Malam',
  start_time: '22:00:00',
  end_time: '06:00:00',
  is_overnight: true,
  is_flexible: false,
  flex_window_minutes: 0,
  break_minutes: 60,
  break_is_paid: false,
  grace_minutes: 10,
  expected_work_minutes: 420,
  is_active: true,
};

describe('v3.0.0 Wave C — 7-Day Roster Matrix, Unified HR Queue, and Per-Company Holiday Calendar', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('[FEAT-2] renders 7-day Mon-Sun roster matrix with view toggle, prev/next week navigation, and fatigue-safe standby replacement picker', () => {
    const schedules: EmployeeSchedule[] = [
      {
        id: 'sc-andi-wed',
        employee_id: 'emp-andi',
        work_date: '2026-08-19',
        shift_id: 'sh-pagi',
        template_id: null,
        scheduled_start_at: null,
        scheduled_end_at: null,
        is_day_off: false,
        source_type: 'manual',
        version: 1,
        note: null,
        shift: SHIFT_PAGI,
      },
      {
        id: 'sc-budi-wed-off',
        employee_id: 'emp-budi',
        work_date: '2026-08-19',
        shift_id: null,
        template_id: null,
        scheduled_start_at: null,
        scheduled_end_at: null,
        is_day_off: true,
        source_type: 'manual',
        version: 1,
        note: 'Libur rotasi',
      },
      {
        id: 'sc-citra-tue-night',
        employee_id: 'emp-citra',
        work_date: '2026-08-18',
        shift_id: 'sh-malam',
        template_id: null,
        scheduled_start_at: null,
        scheduled_end_at: null,
        is_day_off: false,
        source_type: 'manual',
        version: 1,
        note: null,
        shift: SHIFT_MALAM,
      },
      {
        id: 'sc-dewi-wed-off',
        employee_id: 'emp-dewi',
        work_date: '2026-08-19',
        shift_id: null,
        template_id: null,
        scheduled_start_at: null,
        scheduled_end_at: null,
        is_day_off: true,
        source_type: 'manual',
        version: 1,
        note: null,
      },
    ];

    const onAnchorDateChange = vi.fn();

    render(
      <ScheduleCalendar
        schedules={schedules}
        employees={EMPLOYEES}
        departments={DEPARTMENTS}
        shifts={[SHIFT_PAGI, SHIFT_MALAM]}
        viewMode="week"
        anchorDate="2026-08-19"
        onViewModeChange={vi.fn()}
        onAnchorDateChange={onAnchorDateChange}
        loading={false}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    // 1. Matrix view renders Mon-Sun columns and shift/Libur cells
    const matrix = screen.getByRole('table', { name: /Matriks roster mingguan karyawan/i });
    expect(within(matrix).getByText('Sen')).toBeInTheDocument();
    expect(within(matrix).getByText('Min')).toBeInTheDocument();
    expect(within(matrix).getByText('PAGI')).toBeInTheDocument();
    expect(within(matrix).getAllByText('Libur').length).toBeGreaterThanOrEqual(2);

    // 2. Prev/Next week navigation shifts Monday 2026-08-17 -> 2026-08-10 / 2026-08-24
    fireEvent.click(screen.getByRole('button', { name: /Minggu sebelumnya/i }));
    expect(onAnchorDateChange).toHaveBeenCalledWith('2026-08-10');
    fireEvent.click(screen.getByRole('button', { name: /Minggu berikutnya/i }));
    expect(onAnchorDateChange).toHaveBeenCalledWith('2026-08-24');

    // 3. Clicking Andi's Wednesday cell opens modal with Rekomendasi Pengganti Hari Ini
    fireEvent.click(
      screen.getByRole('button', { name: /Atur jadwal Andi Pratama Rab 2026-08-19/i }),
    );
    const dialog = screen.getByRole('dialog');
    const standbyRegion = within(dialog).getByLabelText(/Rekomendasi Pengganti Hari Ini/i);

    // Budi (same dept, day off, no night shift yesterday) is recommended
    expect(within(standbyRegion).getByRole('button', { name: /Budi Santoso/i })).toBeInTheDocument();
    // Citra (worked night shift yesterday 2026-08-18) & Dewi (different dept HR) are excluded
    expect(within(standbyRegion).queryByRole('button', { name: /Citra Malam/i })).toBeNull();
    expect(within(standbyRegion).queryByRole('button', { name: /Dewi HR/i })).toBeNull();

    // Clicking Budi chip switches modal employee selector to Budi and pre-fills replacement note
    fireEvent.click(within(standbyRegion).getByRole('button', { name: /Budi Santoso/i }));
    expect((within(dialog).getByLabelText(/^Karyawan$/i) as HTMLSelectElement).value).toBe('emp-budi');
    expect((within(dialog).getByLabelText(/Catatan Perubahan/i) as HTMLInputElement).value).toContain(
      'Pengganti shift Andi Pratama',
    );

    // 4. Switching to Tabel Daftar works cleanly
    fireEvent.click(within(dialog).getByRole('button', { name: /^Batal$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Tabel Daftar/i }));
    expect(screen.getByText('Shift Pagi')).toBeInTheDocument();
  });

  it('[FEAT-4] aggregates HR-stage leaves, overtime, and attendance corrections in Antrean Tindakan HR with collision badge & bulk actions', async () => {
    mockGetApprovalMonitoring.mockResolvedValue([]);
    mockGetMyApprovalInbox.mockResolvedValue([]);
    mockGetMyApprovalHistory.mockResolvedValue([]);
    mockListDepartments.mockResolvedValue(DEPARTMENTS);
    mockListEmployees.mockResolvedValue(EMPLOYEES);

    const leaves: LeaveRequest[] = [
      {
        id: 'lv-hr-1',
        employee_id: 'emp-andi',
        leave_type: 'annual_leave',
        start_date: '2026-09-10',
        end_date: '2026-09-11',
        reason: 'Acara keluarga di luar kota',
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
        created_at: '2026-09-01T08:00:00Z',
        employee: { id: 'emp-andi', employee_code: 'PI-001', full_name: 'Andi Pratama' },
      },
      // Overlapping approved leave of same-dept peer Budi -> triggers Bentrok Tim badge!
      {
        id: 'lv-peer-approved',
        employee_id: 'emp-budi',
        leave_type: 'annual_leave',
        start_date: '2026-09-11',
        end_date: '2026-09-12',
        reason: 'Cuti bersama',
        evidence_path: null,
        status: 'approved',
        assigned_manager_id: null,
        approval_stage: 'completed',
        manager_reviewed_by: null,
        manager_reviewed_at: null,
        manager_note: null,
        reviewed_by: 'u-admin',
        reviewed_at: '2026-09-01T09:00:00Z',
        review_note: null,
        created_at: '2026-08-30T08:00:00Z',
        employee: { id: 'emp-budi', employee_code: 'PI-002', full_name: 'Budi Santoso' },
      },
    ];

    const overtimes: OvertimeRequest[] = [
      {
        id: 'ot-hr-1',
        employee_id: 'emp-budi',
        work_date: '2026-09-02',
        requested_start_at: '2026-09-02T17:00:00+08:00',
        requested_end_at: '2026-09-02T19:00:00+08:00',
        estimated_minutes: 120,
        reason: 'Rilis sistem malam',
        status: 'pending',
        assigned_manager_id: null,
        approval_stage: 'hr',
        manager_reviewed_by: null,
        manager_reviewed_at: null,
        manager_note: null,
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
        policy_id: null,
        attendance_id: null,
        is_holiday_rate: false,
        actual_verified_minutes: 120,
        approved_minutes: null,
        hourly_rate_snapshot: null,
        calculated_amount: 0,
        payroll_period_id: null,
        is_locked_in_payroll: false,
        created_at: '2026-09-02T10:00:00Z',
        employee: { id: 'emp-budi', employee_code: 'PI-002', full_name: 'Budi Santoso' },
      },
    ];

    const corrections: AttendanceCorrectionRequest[] = [
      {
        id: 'corr-hr-1',
        employee_id: 'emp-dewi',
        attendance_id: null,
        work_date: '2026-09-03',
        correction_type: 'missing_checkout',
        proposed_check_in_at: null,
        proposed_check_out_at: '2026-09-03T17:05:00+08:00',
        original_check_in_at: '2026-09-03T08:00:00+08:00',
        original_check_out_at: null,
        reason: 'Lupa tekan check-out saat rapat',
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
        applied_at: null,
        created_at: '2026-09-03T11:00:00Z',
        employee: { id: 'emp-dewi', employee_code: 'PI-004', full_name: 'Dewi HR' },
      },
    ];

    mockListAdminLeaves.mockResolvedValue(leaves);
    mockListAdminOvertime.mockResolvedValue(overtimes);
    mockListAdminCorrections.mockResolvedValue(corrections);
    mockReviewLeaveRequest.mockResolvedValue({ id: 'lv-hr-1' });
    mockReviewOvertimeRequest.mockResolvedValue({ id: 'ot-hr-1' });
    mockReviewAttendanceCorrection.mockResolvedValue({ id: 'corr-hr-1' });

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/approval-monitoring']}>
          <AdminApprovalMonitoringPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const queueTab = await screen.findByRole('tab', { name: /Antrean Tindakan HR \(3\)/i });
    fireEvent.click(queueTab);

    // All 3 modules rendered with module badges & collision alert
    expect(screen.getByText('Acara keluarga di luar kota')).toBeInTheDocument();
    expect(screen.getByText('Rilis sistem malam')).toBeInTheDocument();
    expect(screen.getByText('Lupa tekan check-out saat rapat')).toBeInTheDocument();
    expect(
      screen.getByText(/Bentrok Tim: 1 rekan se-departemen juga cuti\/mengajukan di tanggal ini/i),
    ).toBeInTheDocument();

    // Select 2 items (leave + overtime) and test Bulk Reject >= 3 char validation
    fireEvent.click(screen.getByLabelText('Pilih Izin & Cuti Andi Pratama'));
    fireEvent.click(screen.getByLabelText('Pilih Lembur Budi Santoso'));

    fireEvent.click(screen.getByRole('button', { name: /Tolak Terpilih \(2\)/i }));
    const bulkDialog = screen.getByRole('dialog');
    fireEvent.change(within(bulkDialog).getByRole('textbox'), { target: { value: 'no' } });
    fireEvent.click(within(bulkDialog).getByRole('button', { name: /Konfirmasi Tolak \(2\)/i }));
    expect(within(bulkDialog).getByRole('alert').textContent).toContain('minimal 3 karakter');
    expect(mockReviewLeaveRequest).not.toHaveBeenCalled();

    // Provide valid >= 3 char note and confirm bulk reject
    fireEvent.change(within(bulkDialog).getByRole('textbox'), {
      target: { value: 'Jadwal proyek padat minggu ini' },
    });
    fireEvent.click(within(bulkDialog).getByRole('button', { name: /Konfirmasi Tolak \(2\)/i }));

    await waitFor(() => {
      expect(mockReviewLeaveRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          leaveId: 'lv-hr-1',
          decision: 'rejected',
          note: 'Jadwal proyek padat minggu ini',
        }),
      );
      expect(mockReviewOvertimeRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          overtimeId: 'ot-hr-1',
          decision: 'rejected',
          note: 'Jadwal proyek padat minggu ini',
        }),
      );
    });
  });

  it('[FEAT-3] manages company holiday presets & CRUD, suppresses Belum Hadir on company holiday, and enforces 0044 SQL RLS/security contract', async () => {
    const sampleHoliday: CompanyHoliday = {
      id: 'hol-ri',
      company_id: 'co-hq',
      holiday_date: '2026-08-17',
      name: 'Hari Kemerdekaan Republik Indonesia',
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    };

    mockBulkUpsertHolidays.mockResolvedValue(16);
    mockUpsertHoliday.mockResolvedValue({
      id: 'hol-new',
      company_id: 'co-hq',
      holiday_date: '2026-12-26',
      name: 'Cuti Bersama Natal',
      is_active: true,
      created_at: '2026-01-02T00:00:00Z',
    });
    mockDeleteHoliday.mockResolvedValue(true);

    const onRefresh = vi.fn().mockResolvedValue(undefined);

    const { unmount } = render(
      <CompanyHolidaysTab
        holidays={[sampleHoliday]}
        defaultYear={2026}
        loading={false}
        onRefresh={onRefresh}
      />,
    );

    // 1. Preset Libur Nasional Indonesia & Preset Singapura
    fireEvent.click(screen.getByRole('button', { name: /Preset Libur Nasional Indonesia/i }));
    await waitFor(() => {
      expect(mockBulkUpsertHolidays).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ holiday_date: '2026-08-17' }),
        ]),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Preset Singapura/i }));
    await waitFor(() => {
      expect(mockBulkUpsertHolidays).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ holiday_date: '2026-08-09', name: 'National Day (Singapore)' }),
        ]),
      );
    });

    // 2. Add & Delete Holiday CRUD
    fireEvent.click(screen.getByRole('button', { name: /Tambah Hari Libur/i }));
    const addDialog = screen.getByRole('dialog');
    fireEvent.change(within(addDialog).getByLabelText(/Tanggal Libur/i), {
      target: { value: '2026-12-26' },
    });
    fireEvent.change(within(addDialog).getByLabelText(/Nama Hari Libur/i), {
      target: { value: 'Cuti Bersama Natal' },
    });
    fireEvent.click(within(addDialog).getByRole('button', { name: /Simpan Hari Libur/i }));
    await waitFor(() => {
      expect(mockUpsertHoliday).toHaveBeenCalledWith(
        expect.objectContaining({
          holidayDate: '2026-12-26',
          name: 'Cuti Bersama Natal',
          isActive: true,
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Hapus Hari Kemerdekaan Republik Indonesia/i }));
    const delDialog = screen.getByRole('dialog');
    fireEvent.click(within(delDialog).getByRole('button', { name: /Ya, Hapus/i }));
    await waitFor(() => {
      expect(mockDeleteHoliday).toHaveBeenCalledWith('hol-ri');
    });

    unmount();

    // 3. TodayAttendanceExceptionPanel suppresses Belum Hadir on active company holiday
    render(
      <MemoryRouter>
        <TodayAttendanceExceptionPanel
          activeEmployees={EMPLOYEES.slice(0, 2)}
          todayAttendances={[]}
          approvedLeavesToday={[]}
          todayHoliday={sampleHoliday}
          todayIso="2026-08-17"
          activeTimezone="Asia/Makassar"
        />
      </MemoryRouter>,
    );

    const banner = screen.getByTestId('company-holiday-banner');
    expect(banner).toHaveTextContent('Hari Libur Perusahaan: Hari Kemerdekaan Republik Indonesia');
    const notPresentTab = screen.getByRole('tab', { name: /Belum Hadir\s*0/i });
    expect(notPresentTab).toBeInTheDocument();
    fireEvent.click(notPresentTab);
    expect(screen.queryByText('Belum Masuk')).toBeNull();
    expect(
      screen.getByText(/Tidak ada peringatan Belum Hadir karena hari ini adalah Hari Libur Perusahaan/i),
    ).toBeInTheDocument();

    // 4. Migration 0044 RLS & SECURITY DEFINER contract verification + package.json version 3.0.0
    const sql0044 = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/0044_v300_company_holidays.sql'),
      'utf8',
    );
    expect(sql0044).toContain('CREATE TABLE IF NOT EXISTS public.company_holidays');
    expect(sql0044).toContain('UNIQUE (company_id, holiday_date)');
    expect(sql0044).toContain('ALTER TABLE public.company_holidays ENABLE ROW LEVEL SECURITY');
    expect(sql0044).toContain('company_holidays_select_authenticated');
    expect(sql0044).toContain('company_holidays_insert_admin');
    expect(sql0044).toContain('company_holidays_update_admin');
    expect(sql0044).toContain('company_holidays_delete_admin');
    expect(sql0044).toContain('SECURITY DEFINER');
    expect(sql0044).toContain("SET search_path = ''");
    expect(sql0044).toContain('FROM public.company_holidays ch');
    expect(sql0044).toContain(
      'REVOKE ALL ON FUNCTION public.admin_upsert_company_holiday(date, text, boolean, uuid) FROM PUBLIC, anon;',
    );
    expect(sql0044).toContain(
      'GRANT EXECUTE ON FUNCTION public.admin_upsert_company_holiday(date, text, boolean, uuid) TO authenticated;',
    );
    expect(sql0044).toContain(
      'REVOKE ALL ON FUNCTION public.count_leave_working_days(date, date) FROM PUBLIC, anon;',
    );
    expect(sql0044).toContain(
      'GRANT EXECUTE ON FUNCTION public.count_leave_working_days(date, date) TO authenticated;',
    );

    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('3.2.0');
  });
});
