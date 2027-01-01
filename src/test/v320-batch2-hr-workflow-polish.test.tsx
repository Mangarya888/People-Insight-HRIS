import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { slugifyWorkflowCode } from '@/features/approvals/approvalEngineSchemas';
import { AdminApprovalWorkflowsPage } from '@/features/approvals/AdminApprovalWorkflowsPage';
import { AuthContext, type AuthState } from '@/features/auth/authContextObject';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { AdminCompaniesPage } from '@/features/companies/AdminCompaniesPage';
import { shouldShowYearHolidayReminder } from '@/features/dashboard/components/todayAttendanceHelpers';
import { YearHolidayReminderBanner } from '@/features/dashboard/components/YearHolidayReminderBanner';
import { EmployeeAccountModal } from '@/features/employees/components/EmployeeAccountModal';
import { EmployeeDeactivateModal } from '@/features/employees/components/EmployeeDeactivateModal';
import { EmployeeDetailDrawer } from '@/features/employees/components/EmployeeDetailDrawer';
import { EmployeeFormModal } from '@/features/employees/components/EmployeeFormModal';
import {
  employeeSchema,
  normalizePhoneNumber,
  validateAndNormalizeOptionalPhone,
} from '@/features/employees/employeeSchemas';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import { computeLeaveTeamOverlapMap } from '@/features/leaves/leaveOverlapHelpers';
import { AdminSchedulingPage } from '@/features/workforce/AdminSchedulingPage';
import type { EmployeeAccountStatus } from '@/services/accountLifecycleService';
import type { Department, Employee, LeaveRequest } from '@/types/domain';

const mockUpsertEmployee = vi.fn();
const mockGetEmployeeLifecycle = vi.fn();
const mockListAdminLeaves = vi.fn();
const mockSetEmployeeAccountStatus = vi.fn();
const mockListApprovalWorkflows = vi.fn();
const mockGetMyCompanies = vi.fn();
const mockListCompanyGroups = vi.fn();
const mockListCompanyHolidays = vi.fn();

vi.mock('@/features/employees/employeeService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/employees/employeeService')>();
  return {
    ...actual,
    upsertEmployee: (...args: unknown[]) => mockUpsertEmployee(...args),
    getEmployeeLifecycle: (...args: unknown[]) => mockGetEmployeeLifecycle(...args),
    listEmployees: vi.fn().mockResolvedValue([]),
    listDepartments: vi.fn().mockResolvedValue([]),
    listProvisionedProfiles: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('@/features/leaves/leaveService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/leaves/leaveService')>();
  return {
    ...actual,
    listAdminLeaves: (...args: unknown[]) => mockListAdminLeaves(...args),
    getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('@/services/accountLifecycleService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/accountLifecycleService')>();
  return {
    ...actual,
    setEmployeeAccountStatus: (...args: unknown[]) => mockSetEmployeeAccountStatus(...args),
  };
});

vi.mock('@/features/approvals/approvalEngineService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/approvals/approvalEngineService')>();
  return {
    ...actual,
    listApprovalWorkflows: (...args: unknown[]) => mockListApprovalWorkflows(...args),
    upsertApprovalWorkflow: vi.fn().mockResolvedValue({
      workflow_id: 'wf-1',
      workflow_code: 'cuti_khusus_direksi',
      version: 1,
      step_count: 1,
    }),
  };
});

vi.mock('@/features/organization/organizationService', () => ({
  adminGetOrganizationTree: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/features/companies/companyService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/companies/companyService')>();
  return {
    ...actual,
    getMyCompanies: (...args: unknown[]) => mockGetMyCompanies(...args),
    listCompanyGroups: (...args: unknown[]) => mockListCompanyGroups(...args),
    upsertCompany: vi.fn(),
    upsertCompanyGroup: vi.fn(),
  };
});

vi.mock('@/features/workforce/companyHolidayService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/workforce/companyHolidayService')>();
  return {
    ...actual,
    listCompanyHolidays: (...args: unknown[]) => mockListCompanyHolidays(...args),
  };
});

vi.mock('@/features/workforce/workforceService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/workforce/workforceService')>();
  return {
    ...actual,
    listWorkforcePolicies: vi.fn().mockResolvedValue([]),
    listShifts: vi.fn().mockResolvedValue([]),
    listShiftTemplates: vi.fn().mockResolvedValue([]),
    listEmployeeSchedules: vi.fn().mockResolvedValue([]),
    listScheduleChangeLogs: vi.fn().mockResolvedValue([]),
    listAllActiveEmployeesForScheduling: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: () => 'live',
}));

const DEPT_ID = '11111111-1111-4111-8111-111111111111';
const DEPT_OTHER_ID = '22222222-2222-4222-8222-222222222222';
const CO_ID = '33333333-3333-4333-8333-333333333333';
const GRP_ID = '44444444-4444-4444-8444-444444444444';

function makeAuth(role: 'admin' | 'employee' = 'admin'): AuthState {
  const isAdmin = role === 'admin';
  const sampleCompany = {
    id: CO_ID,
    group_id: GRP_ID,
    group_name: 'PeopleInsight Group',
    code: 'PI-HQ',
    legal_name: 'PT PeopleInsight Indonesia',
    display_name: 'PeopleInsight HQ',
    registration_number_demo: null,
    tax_id_demo: null,
    address: null,
    city: 'Denpasar',
    logo_url: null,
    timezone: 'Asia/Makassar',
    currency: 'IDR',
    is_active: true,
    is_default: true,
    is_current: true,
    membership_role: isAdmin ? ('group_admin' as const) : ('member' as const),
    employee_code_prefix: 'PI-',
    default_work_start: '08:00:00',
    default_work_end: '17:00:00',
    default_late_grace_minutes: 15,
    allow_cross_dept_assignments: true,
    require_finance_overtime_approval: false,
    enable_enterprise_approval_engine: true,
  };
  return {
    context: {
      user_id: isAdmin ? 'admin-u-1' : 'emp-u-1',
      role,
      employee_id: isAdmin ? null : 'emp-1',
      employee_code: isAdmin ? null : 'PI-001',
      full_name: isAdmin ? 'Admin HR' : 'Karyawan Biasa',
      employee_status: 'active',
      department_name: 'R&D',
    },
    permissions: isAdmin
      ? {
          is_legacy_admin_fallback: false,
          is_suspended: false,
          max_rank: 100,
          roles: [
            {
              role_code: 'super_admin',
              role_name: 'Super Admin',
              hierarchy_rank: 100,
              scope_type: 'global',
              scope_id: null,
            },
          ],
          grants: [
            { permission_code: 'employee.manage', scope_type: 'global', scope_id: null, source: 'role' },
            { permission_code: 'leave.manage', scope_type: 'global', scope_id: null, source: 'role' },
            { permission_code: 'leave.approve', scope_type: 'global', scope_id: null, source: 'role' },
            { permission_code: 'attendance.manage', scope_type: 'global', scope_id: null, source: 'role' },
            { permission_code: 'access_control.manage', scope_type: 'global', scope_id: null, source: 'role' },
            { permission_code: 'organization.manage', scope_type: 'global', scope_id: null, source: 'role' },
          ],
          delegated_grants: [],
        }
      : {
          is_legacy_admin_fallback: false,
          is_suspended: false,
          max_rank: 10,
          roles: [],
          grants: [],
          delegated_grants: [],
        },
    permissionsLoading: false,
    companies: [sampleCompany],
    companiesLoaded: true,
    activeCompanyId: CO_ID,
    switchingCompany: false,
    companySwitchNonce: 0,
    membershipRevoked: false,
    loading: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: overrides.id ?? 'emp-1',
    profile_id: overrides.profile_id !== undefined ? overrides.profile_id : 'prof-1',
    employee_code: overrides.employee_code ?? 'PI-101',
    full_name: overrides.full_name ?? 'Budi Santoso',
    department_id: overrides.department_id ?? DEPT_ID,
    manager_id: overrides.manager_id ?? null,
    position: overrides.position ?? 'Software Engineer',
    hire_date: overrides.hire_date ?? '2026-01-10',
    end_date: overrides.end_date ?? null,
    employment_type: overrides.employment_type ?? 'permanent',
    status: overrides.status ?? 'active',
    phone: overrides.phone !== undefined ? overrides.phone : '+6281234567890',
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: '1234567890123456',
    created_at: '2026-01-10T00:00:00Z',
    updated_at: '2026-01-10T00:00:00Z',
    department: { id: DEPT_ID, code: 'RND', name: 'Research And Development' },
  };
}

function makeLeave(overrides: Partial<LeaveRequest> = {}): LeaveRequest {
  return {
    id: overrides.id ?? 'lv-1',
    employee_id: overrides.employee_id ?? 'emp-1',
    leave_type: overrides.leave_type ?? 'annual_leave',
    start_date: overrides.start_date ?? '2027-01-02',
    end_date: overrides.end_date ?? '2027-01-04',
    reason: overrides.reason ?? 'Cuti keluarga',
    evidence_path: null,
    status: overrides.status ?? 'pending',
    assigned_manager_id: null,
    approval_stage: overrides.approval_stage ?? 'hr',
    manager_reviewed_by: null,
    manager_reviewed_at: null,
    manager_note: null,
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
    created_at: '2027-01-01T00:00:00Z',
    employee: overrides.employee ?? {
      id: overrides.employee_id ?? 'emp-1',
      employee_code: 'PI-001',
      full_name: 'Karyawan Satu',
      department_id: DEPT_ID,
    },
    assigned_manager: null,
  };
}

describe('v3.2.0-B Batch 2 — HR Onboarding/Offboarding UX, Team Overlap & Copy Polish', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmployeeLifecycle.mockResolvedValue({
      contracts: [
        {
          id: 'ctr-1',
          contract_number: 'CTR-001',
          contract_type: 'permanent',
          status: 'active',
          valid_from: '2026-01-10',
          valid_to: null,
          is_rehire: false,
        },
      ],
      assignments: [],
      invitations: [],
    });
    mockListApprovalWorkflows.mockResolvedValue([]);
    mockGetMyCompanies.mockResolvedValue({
      active_company_id: CO_ID,
      companies: [
        {
          id: CO_ID,
          group_id: GRP_ID,
          group_code: 'GRP-PI',
          group_name: 'PeopleInsight Group',
          code: 'PI-HQ',
          legal_name: 'PT PeopleInsight Indonesia',
          display_name: 'PeopleInsight HQ',
          timezone: 'Asia/Makassar',
          currency: 'IDR',
          is_active: true,
          membership_role: 'group_admin',
          is_current: true,
        },
      ],
    });
    mockListCompanyGroups.mockResolvedValue([
      {
        id: GRP_ID,
        code: 'GRP-PI',
        name: 'PeopleInsight Group',
        description: null,
        is_active: true,
      },
    ]);
    mockListCompanyHolidays.mockResolvedValue([]);
  });

  describe('[QA-HIGH-03] Phone normalization, validation, form input & detail display', () => {
    it('normalizes Indonesian & international phone inputs and rejects malformed numbers', () => {
      expect(validateAndNormalizeOptionalPhone('')).toEqual({ valid: true, normalized: null });
      expect(validateAndNormalizeOptionalPhone('   ')).toEqual({ valid: true, normalized: null });
      expect(normalizePhoneNumber('0812-3456-7890')).toBe('+6281234567890');
      expect(normalizePhoneNumber('+62 812 3456 7890')).toBe('+6281234567890');
      expect(normalizePhoneNumber('6281234567890')).toBe('+6281234567890');
      expect(normalizePhoneNumber('+65 8123 4567')).toBe('+6581234567');

      const tooShort = validateAndNormalizeOptionalPhone('08123');
      expect(tooShort.valid).toBe(false);
      expect(tooShort.error).toMatch(/8–15 digit|tidak valid/i);

      const letters = validateAndNormalizeOptionalPhone('0812-ABCD-999');
      expect(letters.valid).toBe(false);

      const validSchema = employeeSchema.safeParse({
        employee_code: 'PI-200',
        full_name: 'Siti Rahma',
        department_id: DEPT_ID,
        position: 'HR Generalist',
        hire_date: '2026-06-01',
        employment_type: 'permanent',
        phone: '0812 9988 7766',
      });
      expect(validSchema.success).toBe(true);

      const invalidSchema = employeeSchema.safeParse({
        employee_code: 'PI-200',
        full_name: 'Siti Rahma',
        department_id: DEPT_ID,
        position: 'HR Generalist',
        hire_date: '2026-06-01',
        employment_type: 'permanent',
        phone: 'abc123',
      });
      expect(invalidSchema.success).toBe(false);
    });

    it('submits normalized phone from EmployeeFormModal and renders clean Indonesian labels in form & drawer', async () => {
      const dept: Department = {
        id: DEPT_ID,
        code: 'RND',
        name: 'Research And Development',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      };
      mockUpsertEmployee.mockResolvedValueOnce(makeEmployee({ phone: '+6281234567890' }));
      const onSaved = vi.fn().mockResolvedValue(undefined);

      const { unmount } = render(
        <EmployeeFormModal
          open={true}
          companyId={CO_ID}
          editingEmployee={null}
          employees={[]}
          departments={[dept]}
          profiles={[]}
          onClose={vi.fn()}
          onSaved={onSaved}
        />,
      );

      const nameInput = screen.getByLabelText(/Nama lengkap \*/i);
      expect(nameInput).toHaveAttribute('placeholder', 'Nama lengkap karyawan');
      expect(screen.queryByPlaceholderText(/Nama sintetis karyawan/i)).toBeNull();

      fireEvent.change(screen.getByLabelText(/Kode karyawan \*/i), {
        target: { value: 'PI-301' },
      });
      fireEvent.change(nameInput, { target: { value: 'Dina Kusuma' } });
      fireEvent.change(screen.getByLabelText(/Nomor HP \/ WhatsApp/i), {
        target: { value: '0812-3456-7890' },
      });
      fireEvent.change(screen.getByLabelText(/Jabatan \*/i), {
        target: { value: 'Product Designer' },
      });
      fireEvent.change(screen.getByLabelText(/Tanggal bergabung \*/i), {
        target: { value: '2026-07-01' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^Simpan$/i }));

      await waitFor(() => {
        expect(mockUpsertEmployee).toHaveBeenCalledWith(
          expect.objectContaining({
            employee_code: 'PI-301',
            full_name: 'Dina Kusuma',
            phone: '+6281234567890',
          }),
        );
      });
      unmount();

      // Detail Drawer renders phone + cleaned labels (no "NIK demo (masked)", no "Akun Auth tertaut", no "Permanent")
      render(
        <EmployeeDetailDrawer
          selectedEmployee={makeEmployee({ phone: '+6281234567890' })}
          employeeById={new Map()}
          canUpdateEmployee={true}
          canManageEmployee={true}
          onClose={vi.fn()}
          onEditEmployee={vi.fn()}
          onRequestDeactivate={vi.fn()}
        />,
      );

      expect(screen.getByText('Nomor HP / WhatsApp')).toBeInTheDocument();
      expect(screen.getByText('+6281234567890')).toBeInTheDocument();
      expect(screen.getByText('NIK (disamarkan)')).toBeInTheDocument();
      expect(screen.getByText('Akun Login Tertaut')).toBeInTheDocument();
      expect(screen.queryByText(/NIK demo/i)).toBeNull();
      expect(screen.queryByText(/Akun Auth tertaut/i)).toBeNull();

      await waitFor(() => {
        expect(screen.getByText('Jenis: Tetap')).toBeInTheDocument();
      });
      expect(screen.queryByText(/Jenis: permanent/i)).toBeNull();
    });
  });

  describe('[QA-MED-05] Unified Offboarding checkbox & Kelola Akun suspend confirmation + instant status', () => {
    it('pre-checks suspend login checkbox in EmployeeDeactivateModal when employee has active login account', async () => {
      const onConfirm = vi.fn().mockResolvedValue(undefined);
      const activeStatus: EmployeeAccountStatus = {
        email: 'budi@peopleinsight.demo',
        is_suspended: false,
        banned_until: null,
        last_sign_in_at: null,
        must_change_password: false,
        role: 'employee',
      };

      render(
        <EmployeeDeactivateModal
          employee={makeEmployee()}
          accountStatus={activeStatus}
          currentUserId="admin-u-1"
          canManageAccounts={true}
          activeTimezone="Asia/Makassar"
          deactivating={false}
          error={null}
          onClose={vi.fn()}
          onConfirm={onConfirm}
        />,
      );

      const checkbox = screen.getByRole('checkbox', {
        name: /Sekaligus tangguhkan akses login portal karyawan ini/i,
      });
      expect(checkbox).toBeChecked();

      fireEvent.click(screen.getByRole('button', { name: /Ya, nonaktifkan/i }));
      await waitFor(() => {
        expect(onConfirm).toHaveBeenCalledWith({ suspendLogin: true });
      });
    });

    it('requires confirmation before suspending in EmployeeAccountModal and updates Status Akses immediately without waiting for parent props', async () => {
      mockSetEmployeeAccountStatus.mockResolvedValueOnce({
        user_id: 'prof-1',
        is_suspended: true,
      });
      // Keep parent accountStatus stale as is_suspended: false to prove instant local modal update!
      const staleStatus: EmployeeAccountStatus = {
        email: 'budi@peopleinsight.demo',
        is_suspended: false,
        banned_until: null,
        last_sign_in_at: null,
        must_change_password: false,
        role: 'employee',
      };

      render(
        <EmployeeAccountModal
          open={true}
          companyId={CO_ID}
          employee={makeEmployee()}
          accountStatus={staleStatus}
          currentUserId="admin-u-1"
          onClose={vi.fn()}
          onChanged={vi.fn().mockResolvedValue(undefined)}
        />,
      );

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Aktif')).toBeInTheDocument();

      // First click MUST NOT call API yet; shows inline confirmation
      fireEvent.click(within(dialog).getByRole('button', { name: /Tangguhkan Akses Login/i }));
      expect(mockSetEmployeeAccountStatus).not.toHaveBeenCalled();
      expect(
        within(dialog).getByRole('button', { name: /Ya, Tangguhkan Akses/i }),
      ).toBeInTheDocument();

      // Confirm click calls API and immediately flips badge to Ditangguhkan
      fireEvent.click(within(dialog).getByRole('button', { name: /Ya, Tangguhkan Akses/i }));
      await waitFor(() => {
        expect(mockSetEmployeeAccountStatus).toHaveBeenCalledWith({
          companyId: CO_ID,
          employeeId: 'emp-1',
          suspended: true,
        });
      });

      expect(within(dialog).getByText('Ditangguhkan')).toBeInTheDocument();
      expect(
        within(dialog).getByRole('button', { name: /Aktifkan Kembali Login/i }),
      ).toBeInTheDocument();
    });
  });

  describe('[QA-MED-06] Bentrok Tim helper & rendering in /admin/leaves', () => {
    it('counts same-department overlapping pending & approved leaves while ignoring other departments and non-active rows', () => {
      const target = makeLeave({
        id: 'lv-a',
        employee_id: 'emp-a',
        start_date: '2027-01-02',
        end_date: '2027-01-04',
        employee: { id: 'emp-a', employee_code: 'RND-1', full_name: 'Andi', department_id: DEPT_ID },
      });
      const peerPending = makeLeave({
        id: 'lv-b',
        employee_id: 'emp-b',
        start_date: '2026-12-31',
        end_date: '2027-01-04',
        employee: { id: 'emp-b', employee_code: 'RND-2', full_name: 'Siti', department_id: DEPT_ID },
      });
      const peerApproved = makeLeave({
        id: 'lv-c',
        employee_id: 'emp-c',
        status: 'approved',
        approval_stage: 'completed',
        start_date: '2027-01-03',
        end_date: '2027-01-05',
        employee: { id: 'emp-c', employee_code: 'RND-3', full_name: 'Dewi', department_id: DEPT_ID },
      });
      const otherDept = makeLeave({
        id: 'lv-d',
        employee_id: 'emp-d',
        start_date: '2027-01-02',
        end_date: '2027-01-04',
        employee: {
          id: 'emp-d',
          employee_code: 'OPS-1',
          full_name: 'Eko',
          department_id: DEPT_OTHER_ID,
        },
      });
      const rejectedPeer = makeLeave({
        id: 'lv-e',
        employee_id: 'emp-e',
        status: 'rejected',
        start_date: '2027-01-02',
        end_date: '2027-01-04',
        employee: { id: 'emp-e', employee_code: 'RND-4', full_name: 'Fajar', department_id: DEPT_ID },
      });

      const overlaps = computeLeaveTeamOverlapMap(
        [target, peerPending, otherDept],
        [target, peerPending, peerApproved, otherDept, rejectedPeer],
      );

      expect(overlaps.get('lv-a')).toBe(2);
      expect(overlaps.get('lv-b')).toBe(2);
      expect(overlaps.get('lv-d')).toBeUndefined();
    });

    it('renders Bentrok Tim warning badge on overlapping leave rows in AdminLeavesPage', async () => {
      const lv1 = makeLeave({
        id: 'lv-1',
        employee_id: 'emp-1',
        start_date: '2026-12-31',
        end_date: '2027-01-04',
        employee: {
          id: 'emp-1',
          employee_code: 'RND_001',
          full_name: 'Komang Arya',
          department_id: DEPT_ID,
        },
      });
      const lv2 = makeLeave({
        id: 'lv-2',
        employee_id: 'emp-2',
        start_date: '2027-01-02',
        end_date: '2027-01-04',
        employee: {
          id: 'emp-2',
          employee_code: 'QAT-902',
          full_name: 'Siti ESS',
          department_id: DEPT_ID,
        },
      });

      mockListAdminLeaves.mockImplementation(async (opts?: { status?: string }) =>
        opts?.status === 'approved' ? [] : [lv1, lv2],
      );

      render(
        <AuthContext.Provider value={makeAuth('admin')}>
          <MemoryRouter initialEntries={['/admin/leaves']}>
            <AdminLeavesPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(
          screen.getAllByText(
            /Bentrok Tim: 1 rekan se-departemen juga cuti\/mengajukan di tanggal ini/i,
          ).length,
        ).toBeGreaterThanOrEqual(2);
      });
    });
  });

  describe('[QA-LOW-05] Year holiday reminder helper, banner & ?tab=holidays deep-link', () => {
    it('evaluates holiday reminder visibility accurately and opens Holidays tab via ?tab=holidays', async () => {
      expect(
        shouldShowYearHolidayReminder({
          holidaysLoaded: false,
          yearHolidayCount: 0,
          canConfigureHolidays: true,
        }),
      ).toBe(false);
      expect(
        shouldShowYearHolidayReminder({
          holidaysLoaded: true,
          yearHolidayCount: 0,
          canConfigureHolidays: false,
        }),
      ).toBe(false);
      expect(
        shouldShowYearHolidayReminder({
          holidaysLoaded: true,
          yearHolidayCount: 16,
          canConfigureHolidays: true,
        }),
      ).toBe(false);
      expect(
        shouldShowYearHolidayReminder({
          holidaysLoaded: true,
          yearHolidayCount: 0,
          canConfigureHolidays: true,
        }),
      ).toBe(true);

      const { unmount } = render(
        <MemoryRouter>
          <YearHolidayReminderBanner year={2027} />
        </MemoryRouter>,
      );
      expect(screen.getByText(/Hari libur tahun 2027 belum dikonfigurasi/i)).toBeInTheDocument();
      const link = screen.getByRole('link', { name: /Atur Hari Libur/i });
      expect(link).toHaveAttribute('href', '/admin/workforce-scheduling?tab=holidays');
      unmount();

      render(
        <AuthContext.Provider value={makeAuth('admin')}>
          <MemoryRouter initialEntries={['/admin/workforce-scheduling?tab=holidays']}>
            <AdminSchedulingPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(
          screen.getByRole('tab', { name: /Hari Libur Perusahaan/i }),
        ).toHaveAttribute('aria-selected', 'true');
      });
    });
  });

  describe('[QA-LOW-03] Workflow code auto-slug & + Tambah Perusahaan inline validation', () => {
    it('slugifies workflow names into valid snake_case codes and auto-populates #wf-code until manually edited', async () => {
      expect(slugifyWorkflowCode('Persetujuan Cuti Multi-Tahap')).toBe(
        'persetujuan_cuti_multi_tahap',
      );
      expect(slugifyWorkflowCode('2027 Lembur Khusus (HQ)!', 'overtime')).toBe(
        'overtime_2027_lembur_khusus_hq',
      );
      expect(slugifyWorkflowCode('   ')).toBe('');

      render(
        <AuthContext.Provider value={makeAuth('admin')}>
          <MemoryRouter initialEntries={['/admin/approval-workflows']}>
            <AdminApprovalWorkflowsPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Buat Alur Baru/i })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /Buat Alur Baru/i }));

      const nameInput = screen.getByLabelText(/Nama Alur \*/i);
      const codeInput = screen.getByLabelText(/Kode Alur \*/i);

      fireEvent.change(nameInput, { target: { value: 'Cuti Khusus Direksi' } });
      expect(codeInput).toHaveValue('cuti_khusus_direksi');

      // Manual edit locks auto-slug so custom code isn't overwritten
      fireEvent.change(codeInput, { target: { value: 'leave_exec_v1' } });
      fireEvent.change(nameInput, { target: { value: 'Cuti Khusus Direksi Baru' } });
      expect(codeInput).toHaveValue('leave_exec_v1');
    });

    it('shows inline validation alert inside + Tambah Perusahaan modal when submitted empty', async () => {
      render(
        <AuthContext.Provider value={makeAuth('admin')}>
          <MemoryRouter initialEntries={['/admin/companies']}>
            <AdminCompaniesPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Tambah Perusahaan/i })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /Tambah Perusahaan/i }));

      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: /Simpan Perusahaan/i }));

      const alert = within(dialog).getByRole('alert');
      expect(alert).toHaveTextContent(/Lengkapi Kode, Nama Legal, dan Nama Tampilan/i);
    });
  });

  describe('[QA-LOW-02 & QA-LOW-04] /403 plain Indonesian message & /login clock reel a11y', () => {
    it('shows plain Indonesian message on /403 for regular employee without RBAC jargon', () => {
      render(
        <AuthContext.Provider value={makeAuth('employee')}>
          <MemoryRouter initialEntries={['/403']}>
            <ForbiddenPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      expect(
        screen.getByText('Halaman ini hanya dapat diakses oleh Admin HR atau Manajer berwenang.'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/cakupan \(scope\) RBAC/i)).toBeNull();
    });

    it('marks decorative 40-digit clock reels aria-hidden="true" and provides sr-only actual HH:MM on /login', () => {
      const { container } = render(
        <AuthContext.Provider
          value={{
            ...makeAuth('employee'),
            context: null,
          }}
        >
          <MemoryRouter initialEntries={['/login']}>
            <LoginPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      const clock = container.querySelector('.pi-at-slot-clock');
      expect(clock).not.toBeNull();
      const slots = container.querySelectorAll('.pi-at-digit-slot');
      expect(slots.length).toBe(4);
      for (const slot of slots) {
        expect(slot).toHaveAttribute('aria-hidden', 'true');
      }
      const srTime = clock?.querySelector('.sr-only');
      expect(srTime).not.toBeNull();
      expect(srTime?.textContent?.trim()).toMatch(/^\d{2}:\d{2}$/);
    });
  });
});
