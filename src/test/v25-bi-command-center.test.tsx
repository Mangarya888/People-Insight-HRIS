import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MetricCard } from '@/components/common/MetricCard';
import { AdminAttendancePage } from '@/features/attendance/AdminAttendancePage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { TodayAttendanceExceptionPanel } from '@/features/dashboard/components/TodayAttendanceExceptionPanel';
import { ReportsExportTab } from '@/features/data-management/components/ReportsExportTab';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import type {
  AttendanceRecord,
  CompanySummary,
  Department,
  Employee,
  LeaveRequest,
  MyPermissionsResponse,
  SessionContext,
} from '@/types/domain';

const listAdminAttendancesMock = vi.fn();
const listAdminLeavesMock = vi.fn();

vi.mock('@/features/attendance/attendanceService', () => ({
  listAdminAttendances: (...args: unknown[]) => listAdminAttendancesMock(...args),
  createAttendancePhotoSignedUrl: vi.fn().mockResolvedValue('https://example.test/signed'),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  listAdminLeaves: (...args: unknown[]) => listAdminLeavesMock(...args),
  getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  getLeaveDisplayStatus: (status: string, stage?: string) => ({
    label: status === 'approved' ? 'Disetujui' : stage === 'hr' ? 'Menunggu HR' : status,
    tone: status === 'approved' ? 'success' : 'warning',
  }),
  reviewLeaveRequest: vi.fn(),
  adminEscalateLeaveToHr: vi.fn(),
  createLeaveEvidenceSignedUrl: vi.fn(),
}));

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: vi.fn(() => 'live'),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const DEPT_ENG: Department = {
  id: 'dept-eng',
  code: 'ENG',
  name: 'Engineering',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const CO_HQ: CompanySummary = {
  id: CO_HQ_ID,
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
  const perms: MyPermissionsResponse = {
    is_legacy_admin_fallback: true,
    max_rank: 100,
    roles: [],
    grants: [],
    delegated_grants: [],
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: perms,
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

function makeEmp(id: string, code: string, name: string): Employee {
  return {
    id,
    company_id: CO_HQ_ID,
    profile_id: `prof-${id}`,
    employee_code: code,
    full_name: name,
    department_id: DEPT_ENG.id,
    manager_id: null,
    department: { id: DEPT_ENG.id, code: DEPT_ENG.code, name: DEPT_ENG.name },
    position: 'Engineer',
    hire_date: '2026-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function makeAtt(
  id: string,
  emp: Employee,
  workDate: string,
  lateMinutes: number,
  checkInIso: string,
): AttendanceRecord {
  return {
    id,
    employee_id: emp.id,
    office_id: 'office-1',
    department_id: DEPT_ENG.id,
    work_date: workDate,
    check_in_at: checkInIso,
    check_out_at: `${workDate}T09:05:00Z`,
    in_distance_m: 12,
    in_accuracy_m: 10,
    out_distance_m: 14,
    out_accuracy_m: 10,
    in_photo_path: 'p/in.jpg',
    out_photo_path: 'p/out.jpg',
    late_minutes: lateMinutes,
    grace_minutes: 15,
    scheduled_start: '08:00:00',
    scheduled_end: '17:00:00',
    employee: { id: emp.id, employee_code: emp.employee_code, full_name: emp.full_name },
    department: { id: DEPT_ENG.id, code: DEPT_ENG.code, name: DEPT_ENG.name },
  };
}

function makeLeave(id: string, emp: Employee, startDate: string, endDate: string, status: LeaveRequest['status']): LeaveRequest {
  return {
    id,
    employee_id: emp.id,
    leave_type: 'annual_leave',
    start_date: startDate,
    end_date: endDate,
    reason: 'Keperluan keluarga',
    evidence_path: null,
    status,
    approval_stage: status === 'pending' ? 'hr' : 'completed',
    assigned_manager_id: null,
    manager_reviewed_by: null,
    manager_reviewed_at: null,
    manager_note: null,
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
    created_at: '2026-12-20T01:00:00Z',
    employee: { id: emp.id, employee_code: emp.employee_code, full_name: emp.full_name },
  };
}

describe('v2.5 Sprint BI-1 — Morning Command Center, KPI Drill-Down & Dynamic Export Presets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('[P0-1] TodayAttendanceExceptionPanel classifies Belum Hadir, Terlambat, Sedang Izin/Cuti, and Sudah Hadir cleanly without double-counting and defaults to Belum Hadir when > 0', () => {
    const todayIso = '2026-12-27';
    const empOnTime = makeEmp('e-1', 'PI-001', 'Andi Tepat Waktu');
    const empLate = makeEmp('e-2', 'PI-002', 'Budi Terlambat');
    const empLeave = makeEmp('e-3', 'PI-003', 'Citra Sedang Cuti');
    const empAbsent = makeEmp('e-4', 'PI-004', 'Dewi Belum Hadir');

    const attendances: AttendanceRecord[] = [
      makeAtt('att-1', empOnTime, todayIso, 0, '2026-12-27T00:00:00Z'), // 08:00 WITA
      makeAtt('att-2', empLate, todayIso, 25, '2026-12-27T00:25:00Z'), // 08:25 WITA
    ];
    const approvedLeaves: LeaveRequest[] = [
      makeLeave('lv-1', empLeave, '2026-12-26', '2026-12-28', 'approved'),
    ];

    render(
      <MemoryRouter>
        <TodayAttendanceExceptionPanel
          activeEmployees={[empOnTime, empLate, empLeave, empAbsent]}
          todayAttendances={attendances}
          approvedLeavesToday={approvedLeaves}
          todayIso={todayIso}
          activeTimezone="Asia/Makassar"
        />
      </MemoryRouter>,
    );

    // Verify all 4 tab badges (1 Belum Hadir, 1 Terlambat, 1 Sedang Izin/Cuti, 2 Sudah Hadir)
    const tabBelumHadir = screen.getByRole('tab', { name: /Belum Hadir.*1/i });
    const tabTerlambat = screen.getByRole('tab', { name: /Terlambat.*1/i });
    const tabCuti = screen.getByRole('tab', { name: /Sedang Izin\/Cuti.*1/i });
    const tabHadir = screen.getByRole('tab', { name: /Sudah Hadir.*2/i });

    // Default tab must be Belum Hadir because count > 0
    expect(tabBelumHadir).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Dewi Belum Hadir')).toBeInTheDocument();
    expect(screen.queryByText('Andi Tepat Waktu')).not.toBeInTheDocument();
    expect(screen.queryByText('Citra Sedang Cuti')).not.toBeInTheDocument();

    // Switch to Terlambat tab
    fireEvent.click(tabTerlambat);
    expect(screen.getByText('Budi Terlambat')).toBeInTheDocument();
    expect(screen.getByText(/\+25 mnt|Terlambat 25 mnt/i)).toBeInTheDocument();
    expect(screen.queryByText('Andi Tepat Waktu')).not.toBeInTheDocument();

    // Switch to Sedang Izin/Cuti tab
    fireEvent.click(tabCuti);
    expect(screen.getByText('Citra Sedang Cuti')).toBeInTheDocument();
    expect(screen.queryByText('Dewi Belum Hadir')).not.toBeInTheDocument();

    // Switch to Sudah Hadir tab -> shows BOTH checked-in employees (not truncated)
    fireEvent.click(tabHadir);
    expect(screen.getByText('Andi Tepat Waktu')).toBeInTheDocument();
    expect(screen.getByText('Budi Terlambat')).toBeInTheDocument();
    expect(screen.queryByText('Dewi Belum Hadir')).not.toBeInTheDocument();
  });

  it('[P0-2a] MetricCard navigates as a Link when `to` is provided and fires callback as a button when `onClick` is provided', () => {
    const onCardClick = vi.fn();

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route
            path="/admin/dashboard"
            element={
              <div>
                <MetricCard
                  label="Hadir hari ini"
                  value="18"
                  helper="Check-in tercatat"
                  to="/admin/attendance?date=2026-12-27&status=present"
                />
                <MetricCard
                  label="Aksi khusus"
                  value="3"
                  onClick={onCardClick}
                />
              </div>
            }
          />
          <Route
            path="/admin/attendance"
            element={<div data-testid="dest-attendance">Halaman Absensi</div>}
          />
        </Routes>
      </MemoryRouter>,
    );

    const linkCard = screen.getByRole('link', { name: /Hadir hari ini/i });
    expect(linkCard).toHaveAttribute('href', '/admin/attendance?date=2026-12-27&status=present');

    const btnCard = screen.getByRole('button', { name: /Aksi khusus/i });
    fireEvent.click(btnCard);
    expect(onCardClick).toHaveBeenCalledTimes(1);

    fireEvent.click(linkCard);
    expect(screen.getByTestId('dest-attendance')).toBeInTheDocument();
  });

  it('[P0-3] ReportsExportTab defaults repStart dynamically from todayIso (not hardcoded 2026-11-01) and applies Hari Ini / 7 Hari Terakhir / Bulan Ini / Bulan Lalu presets accurately', () => {
    render(
      <ReportsExportTab
        departments={[DEPT_ENG]}
        exportLogs={[]}
        activeCompanyName="PeopleInsight HQ"
        activeCurrency="IDR"
        activeTimezone="Asia/Makassar"
        todayIso="2026-12-27"
        canReportEmployees={true}
        canReportOrg={true}
        canReportAttendance={true}
        canReportLeave={true}
        canReportOvertime={true}
        canReportPayroll={true}
        canReportManagement={true}
        onRefreshLogs={vi.fn().mockResolvedValue(undefined)}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    const startInput = screen.getByLabelText(/Dari tanggal/i) as HTMLInputElement;
    const endInput = screen.getByLabelText(/Sampai tanggal/i) as HTMLInputElement;

    // Initial default must be start of active month (2026-12-01), NOT hardcoded 2026-11-01
    expect(startInput.value).toBe('2026-12-01');
    expect(endInput.value).toBe('2026-12-27');

    // Preset: Hari Ini
    fireEvent.click(screen.getByRole('button', { name: /^Hari Ini$/i }));
    expect(startInput.value).toBe('2026-12-27');
    expect(endInput.value).toBe('2026-12-27');

    // Preset: 7 Hari Terakhir
    fireEvent.click(screen.getByRole('button', { name: /^7 Hari Terakhir$/i }));
    expect(startInput.value).toBe('2026-12-21');
    expect(endInput.value).toBe('2026-12-27');

    // Preset: Bulan Lalu (Nov 2026 = 30 days)
    fireEvent.click(screen.getByRole('button', { name: /^Bulan Lalu$/i }));
    expect(startInput.value).toBe('2026-11-01');
    expect(endInput.value).toBe('2026-11-30');

    // Preset: Bulan Ini
    fireEvent.click(screen.getByRole('button', { name: /^Bulan Ini$/i }));
    expect(startInput.value).toBe('2026-12-01');
    expect(endInput.value).toBe('2026-12-27');
  });

  it('[P0-2b] AdminAttendancePage and AdminLeavesPage read URL query params (?date=...&status=...) as initial filters', async () => {
    const emp1 = makeEmp('e-1', 'PI-001', 'Andi Tepat');
    const emp2 = makeEmp('e-2', 'PI-002', 'Budi Telat');
    listAdminAttendancesMock.mockResolvedValue([
      makeAtt('att-1', emp1, '2026-12-15', 0, '2026-12-15T00:00:00Z'),
      makeAtt('att-2', emp2, '2026-12-15', 20, '2026-12-15T00:20:00Z'),
    ]);

    const { unmount } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/attendance?date=2026-12-15&status=late']}>
          <Routes>
            <Route path="/admin/attendance" element={<AdminAttendancePage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(listAdminAttendancesMock).toHaveBeenCalledWith('2026-12-15');
    });
    expect((screen.getByLabelText(/Filter tanggal absensi/i) as HTMLInputElement).value).toBe(
      '2026-12-15',
    );
    expect((screen.getByLabelText(/Filter status absensi/i) as HTMLSelectElement).value).toBe(
      'late',
    );
    expect(screen.getByText('Budi Telat')).toBeInTheDocument();
    expect(screen.queryByText('Andi Tepat')).not.toBeInTheDocument();
    unmount();

    // AdminLeavesPage with ?status=approved switches to history tab and filters approved leaves
    listAdminLeavesMock.mockResolvedValue([
      makeLeave('lv-app', emp1, '2026-12-27', '2026-12-27', 'approved'),
      makeLeave('lv-rej', emp2, '2026-12-27', '2026-12-27', 'rejected'),
    ]);

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/leaves?status=approved']}>
          <Routes>
            <Route path="/admin/leaves" element={<AdminLeavesPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(listAdminLeavesMock).toHaveBeenCalled();
    });
    expect((screen.getByLabelText(/Filter status izin/i) as HTMLSelectElement).value).toBe(
      'approved',
    );
    const table = screen.getByRole('table');
    expect(within(table).getByText(/Andi Tepat/)).toBeInTheDocument();
    expect(within(table).queryByText(/Budi Telat/)).not.toBeInTheDocument();
  });
});
