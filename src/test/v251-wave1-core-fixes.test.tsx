import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { LoginPage } from '@/features/auth/LoginPage';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import { EmployeeFormModal } from '@/features/employees/components/EmployeeFormModal';
import { SalaryComponentsTab } from '@/features/payroll/components/SalaryComponentsTab';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type {
  CompanySummary,
  Department,
  Employee,
  MyPermissionsResponse,
  SalaryComponent,
  SessionContext,
} from '@/types/domain';

const upsertEmployeeMock = vi.fn();

vi.mock('@/lib/supabase', () => {
  const client = {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  };
  return {
    isSupabaseConfigured: true,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

vi.mock('@/features/employees/employeeService', () => ({
  upsertEmployee: (...args: unknown[]) => upsertEmployeeMock(...args),
  listEmployees: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/services/accountLifecycleService', () => ({
  formatEffectiveAccountRole: vi.fn((r: string) => r),
  isValidAccountEmail: vi.fn(() => true),
  provisionEmployeeAccount: vi.fn(),
}));

vi.mock('@/features/dashboard/useAdminDashboardData', () => ({
  useAdminDashboardData: vi.fn(() => ({
    todayLocal: '2026-12-27',
    monthStart: '2026-12-01',
    loading: false,
    refreshing: false,
    errorMsg: null,
    activeEmployeesList: [
      {
        id: 'emp-1',
        company_id: '00000000-0000-4000-8000-000000000010',
        profile_id: null,
        employee_code: 'E2E-001',
        full_name: 'Andi Uji E2E',
        department_id: 'dept-eng',
        manager_id: null,
        position: 'Engineer',
        hire_date: '2025-10-01',
        end_date: null,
        employment_type: 'permanent',
        status: 'active',
        phone: null,
        address: null,
        birth_date: null,
        emergency_contact: null,
        nik_demo: null,
        created_at: '2025-10-01T00:00:00Z',
        updated_at: '2025-10-01T00:00:00Z',
      },
    ],
    totalEmployees: 1,
    todayAttendances: [
      {
        id: 'att-1',
        employee_id: 'emp-1',
        work_date: '2026-12-27',
        check_in_at: '2026-12-27T01:30:00Z',
        check_out_at: null,
        late_minutes: 30,
        status: 'late',
      },
    ],
    pendingLeaves: [],
    approvedLeavesToday: [],
    pendingOvertimeCount: 0,
    pendingCorrectionCount: 0,
    overdueSlaCount: 0,
    totalPendingCount: 0,
    analytics: null,
    headcountRows: [],
    activeHeadcount: {
      company_id: '00000000-0000-4000-8000-000000000010',
      company_code: 'PI-HQ',
      company_name: 'PeopleInsight HQ',
      unique_active_individuals: 1,
      total_active_contracts: 1,
      active_employee_records: 1,
      rehire_contract_count: 0,
    },
    weeklyTrendData: [],
    weeklyAttendanceSparkline: [100],
    realtimeStatus: 'live',
    isGuideCollapsed: true,
    handleToggleGuide: vi.fn(),
    handleRefreshEtl: vi.fn(),
  })),
}));

vi.mock('@/components/common/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));
vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const DEPT_ENG_ID = '00000000-0000-4000-8000-000000000101';

const BASE_COMPANY: CompanySummary = {
  id: CO_HQ_ID,
  group_id: 'grp-1',
  group_name: 'PeopleInsight Group',
  code: 'PI-HQ',
  legal_name: 'PT PeopleInsight Nusantara',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: null,
  tax_id_demo: null,
  address: null,
  city: null,
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'company_admin',
  employee_code_prefix: 'PI',
  default_work_start: '08:00',
  default_work_end: '17:00',
  default_late_grace_minutes: 0,
  allow_cross_dept_assignments: false,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

const BASE_DEPARTMENTS: Department[] = [
  {
    id: DEPT_ENG_ID,
    code: 'ENG',
    name: 'Engineering',
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

function makeEmployee(overrides: Partial<Employee> & { id: string; employee_code: string; full_name: string }): Employee {
  return {
    company_id: CO_HQ_ID,
    profile_id: null,
    department_id: DEPT_ENG_ID,
    manager_id: null,
    position: 'Software Engineer',
    hire_date: '2026-01-10',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2026-01-10T00:00:00Z',
    updated_at: '2026-01-10T00:00:00Z',
    ...overrides,
  };
}

function makeAuthState(overrides: Partial<AuthState> = {}): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: null,
    permissions: null,
    permissionsError: null,
    companies: [BASE_COMPANY],
    activeCompanyId: CO_HQ_ID,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true, role: 'employee', hasAdminPortalAccess: false }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
    ...overrides,
  };
}

const COMPANY_ADMIN_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 80,
  roles: [
    {
      role_code: 'company_admin',
      role_name: 'Admin Perusahaan',
      hierarchy_rank: 80,
      scope_type: 'company',
      scope_id: CO_HQ_ID,
    },
  ],
  grants: [
    {
      permission_code: 'employee.view',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      source: 'role',
    },
    {
      permission_code: 'attendance.view',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      source: 'role',
    },
  ],
  delegated_grants: [],
};

const EMPLOYEE_SELF_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 10,
  roles: [
    {
      role_code: 'employee_self',
      role_name: 'Karyawan (Self-Service)',
      hierarchy_rank: 10,
      scope_type: 'company',
      scope_id: CO_HQ_ID,
    },
  ],
  grants: [
    {
      permission_code: 'attendance.self',
      scope_type: 'company',
      scope_id: CO_HQ_ID,
      source: 'role',
    },
  ],
  delegated_grants: [],
};

describe('v2.5.1 Wave 1 Audit Closure Fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  // 1. [BUG-P0-01] friendlyErrors extracts MISSING_SALARY employee details
  describe('BUG-P0-01: friendlyErrors MISSING_SALARY extraction', () => {
    it('preserves specific employee codes and names from MISSING_SALARY RPC error', () => {
      const msg = mapFriendlyError(
        new Error('MISSING_SALARY: E2E-003 (Karyawan Nonaktif), E2E-004 (Budi)'),
      );
      expect(msg).toBe(
        'Komponen gaji belum lengkap untuk karyawan yang aktif pada periode tersebut: E2E-003 (Karyawan Nonaktif), E2E-004 (Budi). Lengkapi di tab Komponen Gaji terlebih dahulu.',
      );
    });

    it('falls back to safe generic message when MISSING_SALARY has no detail or technical leak', () => {
      expect(mapFriendlyError(new Error('MISSING_SALARY'))).toContain('Komponen gaji belum lengkap');
      const sanitized = mapFriendlyError(
        new Error('MISSING_SALARY: violates foreign key constraint stack trace'),
      );
      expect(sanitized).not.toContain('foreign key constraint');
      expect(sanitized).toContain('Komponen gaji belum lengkap');
    });
  });

  // 2. [BUG-P0-01] SalaryComponentsTab labels inactive employees & shows missing summary
  describe('BUG-P0-01: SalaryComponentsTab inactive indicator & missing summary', () => {
    it('labels inactive employees with (Nonaktif) and lists employees missing salary components', () => {
      const empActive = makeEmployee({
        id: 'emp-1',
        employee_code: 'E2E-001',
        full_name: 'Andi Aktif',
        status: 'active',
      });
      const empInactive = makeEmployee({
        id: 'emp-3',
        employee_code: 'E2E-003',
        full_name: 'Dewi Nonaktif',
        status: 'inactive',
        end_date: '2026-12-27',
      });
      const existingComp: SalaryComponent = {
        id: 'sc-1',
        employee_id: 'emp-1',
        effective_from: '2026-11-01',
        base_salary: 8000000,
        fixed_allowance: 1000000,
        meal_rate: 50000,
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
        employee: { id: 'emp-1', employee_code: 'E2E-001', full_name: 'Andi Aktif' },
      };

      render(
        <SalaryComponentsTab
          employees={[empActive, empInactive]}
          components={[existingComp]}
          taxProfiles={[]}
          activeCurrency="IDR"
          onSaved={vi.fn().mockResolvedValue(undefined)}
          onError={vi.fn()}
          onToast={vi.fn()}
        />,
      );

      const select = screen.getByLabelText(/^Karyawan$/i);
      const options = Array.from(select.querySelectorAll('option')).map((o) => o.textContent);
      expect(options).toContain('E2E-001 · Andi Aktif');
      expect(options.some((t) => t?.includes('E2E-003') && t.includes('(Nonaktif)'))).toBe(true);

      // Summary indicator highlights employees still missing a salary component & allows 1-click select
      expect(screen.getByText(/Belum memiliki komponen gaji/i)).toBeInTheDocument();
      const missingBtn = screen.getByRole('button', {
        name: /E2E-003 · Dewi Nonaktif \(Nonaktif\)/i,
      });
      expect(missingBtn).toBeInTheDocument();
      fireEvent.click(missingBtn);
      expect((select as HTMLSelectElement).value).toBe('emp-3');
    });
  });

  // 3. [BUG-P1-01] LoginPage redirects company_admin (even with profiles.role === 'employee') to /admin/dashboard
  describe('BUG-P1-01: LoginPage company_admin redirect', () => {
    it('redirects authenticated company_admin with profiles.role === employee to /admin/dashboard', () => {
      const ctx: SessionContext = {
        user_id: 'u-budi',
        role: 'employee',
        employee_id: 'emp-2',
        employee_code: 'E2E-002',
        full_name: 'Budi Admin Perusahaan',
        employee_status: 'active',
        department_name: 'Engineering',
      };

      render(
        <AuthContext.Provider
          value={makeAuthState({
            context: ctx,
            permissions: COMPANY_ADMIN_PERMS,
          })}
        >
          <MemoryRouter initialEntries={['/login']}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/admin/dashboard" element={<div>ADMIN_DASHBOARD_LANDING</div>} />
              <Route path="/employee/dashboard" element={<div>EMPLOYEE_DASHBOARD_LANDING</div>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      expect(screen.getByText('ADMIN_DASHBOARD_LANDING')).toBeInTheDocument();
      expect(screen.queryByText('EMPLOYEE_DASHBOARD_LANDING')).toBeNull();
    });

    it('navigates to /admin/dashboard after form signIn when company_admin has admin portal access', async () => {
      const signInMock = vi.fn().mockResolvedValue({
        ok: true,
        role: 'employee',
        hasAdminPortalAccess: true,
      });

      render(
        <AuthContext.Provider value={makeAuthState({ signIn: signInMock })}>
          <MemoryRouter initialEntries={['/login']}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/admin/dashboard" element={<div>ADMIN_DASHBOARD_POST_LOGIN</div>} />
              <Route path="/employee/dashboard" element={<div>EMPLOYEE_DASHBOARD_POST_LOGIN</div>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      fireEvent.change(screen.getByLabelText(/Email perusahaan/i), {
        target: { value: 'e2e.budi@peopleinsight.demo' },
      });
      fireEvent.change(screen.getByLabelText(/^Kata sandi$/i), {
        target: { value: 'SecretPass!2026' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Masuk ke Ruang Kerja/i }));

      await waitFor(() => {
        expect(screen.getByText('ADMIN_DASHBOARD_POST_LOGIN')).toBeInTheDocument();
      });
    });

    it('keeps pure employee (employee_self) redirected to /employee/dashboard', () => {
      const ctx: SessionContext = {
        user_id: 'u-andi',
        role: 'employee',
        employee_id: 'emp-1',
        employee_code: 'E2E-001',
        full_name: 'Andi Karyawan',
        employee_status: 'active',
        department_name: 'Engineering',
      };

      render(
        <AuthContext.Provider
          value={makeAuthState({
            context: ctx,
            permissions: EMPLOYEE_SELF_PERMS,
          })}
        >
          <MemoryRouter initialEntries={['/login']}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/admin/dashboard" element={<div>ADMIN_DASHBOARD_LANDING</div>} />
              <Route path="/employee/dashboard" element={<div>EMPLOYEE_DASHBOARD_LANDING</div>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      expect(screen.getByText('EMPLOYEE_DASHBOARD_LANDING')).toBeInTheDocument();
    });
  });

  // 4. [BUG-P1-05] AdminDashboardPage KPI "Hadir hari ini" drill-down omits &status=present
  describe('BUG-P1-05: AdminDashboardPage Hadir hari ini KPI drill-down', () => {
    it('links Hadir hari ini KPI card to /admin/attendance?date=2026-12-27 without &status=present', () => {
      const adminCtx: SessionContext = {
        user_id: 'u-admin',
        role: 'admin',
        employee_id: null,
        employee_code: null,
        full_name: 'Super Admin',
        employee_status: null,
        department_name: null,
      };

      render(
        <AuthContext.Provider
          value={makeAuthState({
            context: adminCtx,
            permissions: COMPANY_ADMIN_PERMS,
          })}
        >
          <MemoryRouter initialEntries={['/admin/dashboard']}>
            <AdminDashboardPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      const hadirLink = screen.getByRole('link', { name: /Hadir hari ini/i });
      expect(hadirLink).toHaveAttribute('href', '/admin/attendance?date=2026-12-27');
      expect(hadirLink.getAttribute('href')).not.toContain('status=present');
    });
  });

  // 5. [BUG-P1-04] EmployeeFormModal double-submit guard calls upsertEmployee only once
  describe('BUG-P1-04: EmployeeFormModal synchronous double-submit guard', () => {
    it('invokes upsertEmployee only once when submit is triggered twice synchronously', async () => {
      let resolveUpsert!: (value: Employee) => void;
      upsertEmployeeMock.mockImplementation(
        () =>
          new Promise<Employee>((resolve) => {
            resolveUpsert = resolve;
          }),
      );

      const onClose = vi.fn();
      const onSaved = vi.fn().mockResolvedValue(undefined);

      render(
        <EmployeeFormModal
          open={true}
          companyId={CO_HQ_ID}
          editingEmployee={null}
          employees={[]}
          departments={BASE_DEPARTMENTS}
          profiles={[]}
          onClose={onClose}
          onSaved={onSaved}
        />,
      );

      fireEvent.change(screen.getByLabelText(/Kode karyawan/i), { target: { value: 'E2E-099' } });
      fireEvent.change(screen.getByLabelText(/Nama lengkap/i), {
        target: { value: 'Siti Guard Uji' },
      });
      fireEvent.change(screen.getByLabelText(/Jabatan/i), { target: { value: 'QA Engineer' } });
      fireEvent.change(screen.getByLabelText(/Tanggal bergabung/i), {
        target: { value: '2026-11-01' },
      });

      const form = screen.getByRole('button', { name: /^Simpan$/i }).closest('form')!;
      // Trigger two synchronous submits in the same tick (simulating rapid double-click before React re-renders disabled state)
      fireEvent.submit(form);
      fireEvent.submit(form);

      expect(upsertEmployeeMock).toHaveBeenCalledTimes(1);

      resolveUpsert(
        makeEmployee({
          id: 'emp-99',
          employee_code: 'E2E-099',
          full_name: 'Siti Guard Uji',
        }),
      );

      await waitFor(() => {
        expect(onSaved).toHaveBeenCalledTimes(1);
      });
    });
  });
});
