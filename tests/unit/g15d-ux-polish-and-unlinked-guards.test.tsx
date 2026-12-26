import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { EmployeeDashboardPage } from '@/features/dashboard/EmployeeDashboardPage';
import { EmployeeProfilePage } from '@/features/ess/EmployeeProfilePage';
import { EmployeePayrollPage } from '@/features/payroll/EmployeePayrollPage';
import { extractErrorCode, mapFriendlyError } from '@/lib/friendlyErrors';
import type { CompanySummary, MyPermissionsResponse, SessionContext } from '@/types/domain';

const getMyProfileMock = vi.fn();
const listMyDocumentsMock = vi.fn();
const getMyPayslipsMock = vi.fn();
const getMySummaryMock = vi.fn();
const getMyTodayAttendanceMock = vi.fn();

vi.mock('@/features/ess/essService', () => ({
  getMyProfile: (...args: unknown[]) => getMyProfileMock(...args),
  updateMyProfile: vi.fn(),
  getMySummary: (...args: unknown[]) => getMySummaryMock(...args),
}));

vi.mock('@/features/documents/documentService', () => ({
  listMyDocuments: (...args: unknown[]) => listMyDocumentsMock(...args),
  uploadAndRegisterDocument: vi.fn(),
  createDocumentSignedUrl: vi.fn(),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  getMyPayslips: (...args: unknown[]) => getMyPayslipsMock(...args),
  getMyStatutoryBreakdown: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  getMyTodayAttendance: (...args: unknown[]) => getMyTodayAttendanceMock(...args),
}));

vi.mock('@/features/notifications/notificationService', () => ({
  getMyNotifications: vi.fn().mockResolvedValue({ unread_count: 0, items: [] }),
  markAllNotificationsRead: vi.fn(),
  markNotificationRead: vi.fn(),
}));

const CO_HQ: CompanySummary = {
  id: '00000000-0000-4000-8000-000000000010',
  group_id: 'grp-1',
  group_name: 'GRP-E2E',
  code: 'PI-HQ',
  legal_name: 'PeopleInsight HQ',
  display_name: 'PI-HQ',
  registration_number_demo: 'REG-HQ',
  tax_id_demo: null,
  address: 'Makassar',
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
  allow_cross_dept_assignments: false,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

function makeAuthState(
  overrides: Partial<SessionContext>,
  permissions: MyPermissionsResponse | null = null,
): AuthState {
  const ctx: SessionContext = {
    user_id: 'uid-demo-1',
    role: 'employee',
    employee_id: null,
    employee_code: null,
    full_name: 'Andi Pratama',
    employee_status: null,
    department_name: null,
    ...overrides,
  };

  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions,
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

describe('v2.0-rc2 Beginner-Friendly UX Polish, Error Mapper & Unlinked Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('translates technical RPC/PostgreSQL error codes into clear, actionable Indonesian messages without SQL leaks', () => {
    expect(mapFriendlyError(new Error('SOD_VIOLATION'))).toMatch(/Segregation of Duties/i);
    expect(mapFriendlyError(new Error('SELF_APPROVAL_FORBIDDEN'))).toMatch(/milik sendiri/i);
    expect(mapFriendlyError(new Error('OUTSIDE_RADIUS'))).toMatch(/di luar radius/i);
    expect(mapFriendlyError(new Error('PERIOD_LOCKED'))).toMatch(/dikunci/i);
    expect(mapFriendlyError(new Error('USE_APPROVAL_ENGINE'))).toMatch(
      /Enterprise Approval Engine/i,
    );
    expect(mapFriendlyError(new Error('CROSS_COMPANY_FORBIDDEN'))).toMatch(/Company Switcher/i);
    expect(mapFriendlyError(new Error('FORBIDDEN'))).toMatch(/tidak memiliki akses/i);
    expect(mapFriendlyError(new Error('KEY_REVOKED'))).toMatch(/dicabut/i);
    expect(
      mapFriendlyError(new Error('VALIDATION_FAILED: Tanggal efektif wajib diisi.')),
    ).toBe('Tanggal efektif wajib diisi.');

    // Raw SQL / PostgREST internals must be scrubbed into friendly fallback
    const sqlLeak = new Error(
      'PGRST116: JSON object requested, multiple (or no) rows returned; relation "employees" violates foreign key constraint',
    );
    expect(extractErrorCode(sqlLeak)).toBe('NOT_FOUND');
    const scrubbed = mapFriendlyError(sqlLeak, 'Data belum tersedia.');
    expect(scrubbed).toBe('Data belum tersedia.');
    expect(scrubbed).not.toMatch(/PGRST116|relation|constraint/i);
  });

  it('renders friendly unlinked empty state on /employee/profile without HTTP 406 alert or stuck loading spinner', async () => {
    const unlinkedAuth = makeAuthState({ employee_id: null, employee_code: null });

    render(
      <AuthContext.Provider value={unlinkedAuth}>
        <MemoryRouter>
          <EmployeeProfilePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Akun Anda belum tertaut ke data master karyawan\. Hubungi HR\./i),
      ).toBeInTheDocument();
    });

    expect(getMyProfileMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Memuat data profil/i)).not.toBeInTheDocument();
  });

  it(' also handles getMyProfile() returning null (.maybeSingle) cleanly on /employee/profile', async () => {
    getMyProfileMock.mockResolvedValueOnce(null);
    // Simulate context not yet populated or stale employee_id where DB returns 0 rows
    const staleAuth = makeAuthState({ employee_id: 'emp-missing' });

    render(
      <AuthContext.Provider value={staleAuth}>
        <MemoryRouter>
          <EmployeeProfilePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Akun Anda belum tertaut ke data master karyawan\. Hubungi HR\./i),
      ).toBeInTheDocument();
    });

    expect(getMyProfileMock).toHaveBeenCalledTimes(1);
    expect(listMyDocumentsMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Memuat data profil/i)).not.toBeInTheDocument();
  });

  it('skips getMyPayslips RPC on /employee/payroll when employee_id is null (0 HTTP 400)', async () => {
    const unlinkedAuth = makeAuthState({ employee_id: null });

    render(
      <AuthContext.Provider value={unlinkedAuth}>
        <MemoryRouter>
          <EmployeePayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Akun Anda belum tertaut ke data master karyawan\. Hubungi HR\./i),
      ).toBeInTheDocument();
    });

    expect(getMyPayslipsMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders mobile-friendly Quick Actions on EmployeeDashboardPage and RBAC-filtered sidebar groups in AppShell', () => {
    const empAuth = makeAuthState({ employee_id: null });
    const { unmount } = render(
      <AuthContext.Provider value={empAuth}>
        <MemoryRouter>
          <EmployeeDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText('Absen Hari Ini')).toBeInTheDocument();
    expect(screen.getByText('Ajukan Izin/Cuti')).toBeInTheDocument();
    expect(screen.getByText('Lihat Slip Gaji')).toBeInTheDocument();
    expect(screen.getByText('Profil & Dokumen')).toBeInTheDocument();
    unmount();

    // Finance Approver only has payroll + reports -> Karyawan & Organisasi and Kehadiran & Cuti group headers must be hidden
    const financePerms: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 60,
      roles: [
        {
          role_code: 'finance_approver',
          role_name: 'Finance Approver',
          hierarchy_rank: 60,
          scope_type: 'company',
          scope_id: CO_HQ.id,
        },
      ],
      grants: [
        { permission_code: 'payroll.view', scope_type: 'company', scope_id: CO_HQ.id, source: 'role' },
        { permission_code: 'payroll.approve', scope_type: 'company', scope_id: CO_HQ.id, source: 'role' },
        { permission_code: 'reports.view', scope_type: 'company', scope_id: CO_HQ.id, source: 'role' },
      ],
      delegated_grants: [],
    };
    const finAuth = makeAuthState({ role: 'admin', full_name: 'Finance Approver' }, financePerms);

    render(
      <AuthContext.Provider value={finAuth}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <AppShell role="admin" pageTitle="Payroll">
            <div>Isi</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText('Utama')).toBeInTheDocument();
    expect(screen.getAllByText('Operasional & Penggajian').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Karyawan & Organisasi')).not.toBeInTheDocument();
    expect(screen.queryByText('Absensi')).not.toBeInTheDocument();

    // Mobile drawer toggle also opens cleanly without errors
    fireEvent.click(screen.getByLabelText(/Buka menu navigasi/i));
    expect(screen.getAllByText('Operasional & Penggajian').length).toBeGreaterThanOrEqual(2);
  });
});
