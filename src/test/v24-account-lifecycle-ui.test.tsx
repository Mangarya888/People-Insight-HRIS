import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { EmployeeAccountModal } from '@/features/employees/components/EmployeeAccountModal';
import { EmployeesDirectoryTab } from '@/features/employees/components/EmployeesDirectoryTab';
import { SettingsPage } from '@/features/settings/SettingsPage';
import {
  listEmployeeAccountStatuses,
  provisionEmployeeAccount,
  resetEmployeePassword,
  setEmployeeAccountStatus,
  updateEmployeeAccountRole,
  type EmployeeAccountStatus,
} from '@/services/accountLifecycleService';
import type { CompanySummary, Department, Employee, SessionContext } from '@/types/domain';

const invokeMock = vi.fn();
const updateUserMock = vi.fn();
const getSessionMock = vi.fn();
const onAuthStateChangeMock = vi.fn();

vi.mock('@/lib/supabase', () => {
  const client = {
    functions: {
      invoke: (...args: unknown[]) => invokeMock(...args),
    },
    auth: {
      updateUser: (...args: unknown[]) => updateUserMock(...args),
      getSession: (...args: unknown[]) => getSessionMock(...args),
      onAuthStateChange: (...args: unknown[]) => onAuthStateChangeMock(...args),
    },
  };
  return {
    isSupabaseConfigured: true,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  getActiveOffice: vi.fn().mockResolvedValue(null),
  adminSetOffice: vi.fn().mockResolvedValue({}),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const DEPT_ENG_ID = '00000000-0000-4000-8000-000000000101';

const SAMPLE_DEPARTMENTS: Department[] = [
  {
    id: DEPT_ENG_ID,
    code: 'ENG',
    name: 'Engineering',
    is_active: true,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
];

function makeEmployee(overrides: Partial<Employee>): Employee {
  return {
    id: overrides.id ?? 'emp-1',
    company_id: CO_HQ_ID,
    profile_id: overrides.profile_id !== undefined ? overrides.profile_id : null,
    employee_code: overrides.employee_code ?? 'PI-010',
    full_name: overrides.full_name ?? 'Rina Kusuma',
    department_id: DEPT_ENG_ID,
    manager_id: null,
    department: { id: DEPT_ENG_ID, code: 'ENG', name: 'Engineering' },
    position: 'Product Analyst',
    hire_date: '2026-01-10',
    end_date: null,
    employment_type: 'permanent',
    status: overrides.status ?? 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2026-01-10T00:00:00Z',
    updated_at: '2026-01-10T00:00:00Z',
  };
}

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

function makeAuth(role: 'admin' | 'employee' = 'employee'): AuthState {
  const ctx: SessionContext = {
    user_id: role === 'admin' ? 'u-admin-1' : 'u-emp-1',
    role,
    employee_id: role === 'employee' ? 'emp-1' : null,
    employee_code: role === 'employee' ? 'PI-001' : null,
    full_name: role === 'admin' ? 'HR Admin' : 'Andi Pratama',
    employee_status: role === 'employee' ? 'active' : null,
    department_name: role === 'employee' ? 'Engineering' : null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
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

describe('v2.4 Fase 2B — Account Lifecycle Service, Modal, Directory Badges & First-Login Banner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionMock.mockResolvedValue({ data: { session: null }, error: null });
    onAuthStateChangeMock.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
  });

  it('accountLifecycleService invokes admin-account-lifecycle Edge Function with exact payloads for all 5 actions', async () => {
    invokeMock.mockResolvedValueOnce({
      data: {
        'u-1': {
          email: 'andi@peopleinsight.demo',
          is_suspended: false,
          banned_until: null,
          last_sign_in_at: '2026-12-20T08:00:00Z',
          must_change_password: false,
          role: 'employee',
        },
      },
      error: null,
    });
    const statuses = await listEmployeeAccountStatuses(CO_HQ_ID);
    expect(statuses['u-1']?.email).toBe('andi@peopleinsight.demo');
    expect(invokeMock).toHaveBeenCalledWith('admin-account-lifecycle', {
      body: { action: 'list_account_statuses', company_id: CO_HQ_ID },
    });

    invokeMock.mockResolvedValueOnce({
      data: {
        user_id: 'u-new-1',
        email: 'rina@peopleinsight.demo',
        temporary_password: 'Abc9!Def2@Gh',
        role: 'employee',
      },
      error: null,
    });
    const prov = await provisionEmployeeAccount({
      companyId: CO_HQ_ID,
      employeeId: 'emp-10',
      email: ' RINA@peopleinsight.demo ',
      role: 'employee',
    });
    expect(prov.temporary_password).toBe('Abc9!Def2@Gh');
    expect(invokeMock).toHaveBeenCalledWith('admin-account-lifecycle', {
      body: {
        action: 'provision_account',
        company_id: CO_HQ_ID,
        employee_id: 'emp-10',
        email: 'rina@peopleinsight.demo',
        role: 'employee',
      },
    });

    invokeMock.mockResolvedValueOnce({
      data: {
        user_id: 'u-new-1',
        email: 'rina@peopleinsight.demo',
        temporary_password: 'Xyz4#Klm7$Np',
      },
      error: null,
    });
    const resetRes = await resetEmployeePassword({
      companyId: CO_HQ_ID,
      employeeId: 'emp-10',
    });
    expect(resetRes.temporary_password).toBe('Xyz4#Klm7$Np');
    expect(invokeMock).toHaveBeenCalledWith('admin-account-lifecycle', {
      body: {
        action: 'reset_password',
        company_id: CO_HQ_ID,
        employee_id: 'emp-10',
      },
    });

    invokeMock.mockResolvedValueOnce({
      data: { user_id: 'u-new-1', is_suspended: true },
      error: null,
    });
    const suspendRes = await setEmployeeAccountStatus({
      companyId: CO_HQ_ID,
      employeeId: 'emp-10',
      suspended: true,
    });
    expect(suspendRes.is_suspended).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith('admin-account-lifecycle', {
      body: {
        action: 'set_account_status',
        company_id: CO_HQ_ID,
        employee_id: 'emp-10',
        suspended: true,
      },
    });

    invokeMock.mockResolvedValueOnce({
      data: { user_id: 'u-new-1', role: 'company_admin' },
      error: null,
    });
    const roleRes = await updateEmployeeAccountRole({
      companyId: CO_HQ_ID,
      employeeId: 'emp-10',
      role: 'company_admin',
    });
    expect(roleRes.role).toBe('company_admin');
    expect(invokeMock).toHaveBeenCalledWith('admin-account-lifecycle', {
      body: {
        action: 'update_account_role',
        company_id: CO_HQ_ID,
        employee_id: 'emp-10',
        role: 'company_admin',
      },
    });
  });

  it('EmployeeAccountModal mode Buat Akun renders one-time credential card with Copy button', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const empWithoutAccount = makeEmployee({ id: 'emp-10', profile_id: null, full_name: 'Rina Baru' });
    const onChanged = vi.fn().mockResolvedValue(undefined);

    invokeMock.mockResolvedValueOnce({
      data: {
        user_id: 'u-new-10',
        email: 'rina.baru@peopleinsight.demo',
        temporary_password: 'Tmp9!Pass2@Q',
        role: 'employee',
      },
      error: null,
    });

    render(
      <EmployeeAccountModal
        open={true}
        companyId={CO_HQ_ID}
        employee={empWithoutAccount}
        accountStatus={null}
        currentUserId="u-admin-1"
        onClose={vi.fn()}
        onChanged={onChanged}
      />,
    );

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Email login/i), {
      target: { value: 'rina.baru@peopleinsight.demo' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Buat Akun & Generate Kata Sandi/i }));

    await waitFor(() => {
      expect(within(dialog).getByText('Tmp9!Pass2@Q')).toBeInTheDocument();
    });
    expect(within(dialog).getByText('rina.baru@peopleinsight.demo')).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: /Salin Email & Kata Sandi/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('Tmp9!Pass2@Q'));
      expect(within(dialog).getByText(/Tersalin!/i)).toBeInTheDocument();
    });
  });

  it('EmployeeAccountModal mode Kelola Akun supports Reset Password, Update Role, Suspend, and enforces Anti-Self-Lockout', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const otherEmp = makeEmployee({
      id: 'emp-2',
      profile_id: 'u-emp-2',
      full_name: 'Budi Santoso',
    });
    const status: EmployeeAccountStatus = {
      email: 'budi@peopleinsight.demo',
      is_suspended: false,
      banned_until: null,
      last_sign_in_at: null,
      must_change_password: false,
      role: 'employee',
    };
    const onChanged = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <EmployeeAccountModal
        open={true}
        companyId={CO_HQ_ID}
        employee={otherEmp}
        accountStatus={status}
        currentUserId="u-admin-1"
        onClose={vi.fn()}
        onChanged={onChanged}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('budi@peopleinsight.demo')).toBeInTheDocument();
    expect(within(dialog).getByText(/Belum pernah login/i)).toBeInTheDocument();

    // 1. Update role -> company_admin
    invokeMock.mockResolvedValueOnce({
      data: { user_id: 'u-emp-2', role: 'company_admin' },
      error: null,
    });
    fireEvent.change(within(dialog).getByLabelText(/Peran akses portal/i), {
      target: { value: 'company_admin' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Simpan Peran/i }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('admin-account-lifecycle', {
        body: {
          action: 'update_account_role',
          company_id: CO_HQ_ID,
          employee_id: 'emp-2',
          role: 'company_admin',
        },
      });
    });

    // 2. Suspend account (inline 2-click confirmation + immediate Status Akses update)
    invokeMock.mockResolvedValueOnce({
      data: { user_id: 'u-emp-2', is_suspended: true },
      error: null,
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Tangguhkan Akses Login/i }));
    expect(
      within(dialog).getByRole('button', { name: /Ya, Tangguhkan Akses/i }),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Ya, Tangguhkan Akses/i }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('admin-account-lifecycle', {
        body: {
          action: 'set_account_status',
          company_id: CO_HQ_ID,
          employee_id: 'emp-2',
          suspended: true,
        },
      });
    });
    expect(within(dialog).getByText('Ditangguhkan')).toBeInTheDocument();

    // 3. Inline 2-click Reset Password (0 window.confirm) -> shows credential card
    invokeMock.mockResolvedValueOnce({
      data: {
        user_id: 'u-emp-2',
        email: 'budi@peopleinsight.demo',
        temporary_password: 'Rst8#Pwd5$Lm',
      },
      error: null,
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Reset Kata Sandi$/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Ya, Reset Kata Sandi/i }));
    await waitFor(() => {
      expect(within(dialog).getByText('Rst8#Pwd5$Lm')).toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();

    // 4. Anti-Self-Lockout when employee.profile_id === currentUserId
    const selfEmp = makeEmployee({
      id: 'emp-self',
      profile_id: 'u-admin-1',
      full_name: 'Admin Sendiri',
    });
    rerender(
      <EmployeeAccountModal
        open={true}
        companyId={CO_HQ_ID}
        employee={selfEmp}
        accountStatus={{ ...status, role: 'company_admin' }}
        currentUserId="u-admin-1"
        onClose={vi.fn()}
        onChanged={onChanged}
      />,
    );

    const selfDialog = screen.getByRole('dialog');
    expect(within(selfDialog).getByText(/Ini adalah akun Anda sendiri/i)).toBeInTheDocument();
    expect(within(selfDialog).getByRole('button', { name: /Reset Kata Sandi/i })).toBeDisabled();
    expect(within(selfDialog).getByRole('button', { name: /Simpan Peran/i })).toBeDisabled();
    expect(
      within(selfDialog).getByRole('button', { name: /Tangguhkan Akses Login/i }),
    ).toBeDisabled();

    confirmSpy.mockRestore();
  });

  it('EmployeesDirectoryTab renders Belum Ada Akun, Aktif, and Ditangguhkan account status badges and action triggers', () => {
    const empNoAcct = makeEmployee({ id: 'e-1', employee_code: 'PI-001', full_name: 'Tanpa Akun', profile_id: null });
    const empActive = makeEmployee({ id: 'e-2', employee_code: 'PI-002', full_name: 'Akun Aktif', profile_id: 'u-2' });
    const empSuspended = makeEmployee({ id: 'e-3', employee_code: 'PI-003', full_name: 'Akun Tangguh', profile_id: 'u-3' });

    const accountStatuses: Record<string, EmployeeAccountStatus> = {
      'u-2': {
        email: 'aktif@peopleinsight.demo',
        is_suspended: false,
        banned_until: null,
        last_sign_in_at: '2026-12-20T08:00:00Z',
        must_change_password: false,
        role: 'company_admin',
      },
      'u-3': {
        email: 'tangguh@peopleinsight.demo',
        is_suspended: true,
        banned_until: '2126-12-20T08:00:00Z',
        last_sign_in_at: null,
        must_change_password: true,
        role: 'employee',
      },
    };

    const onManageAccount = vi.fn();

    render(
      <EmployeesDirectoryTab
        employees={[empNoAcct, empActive, empSuspended]}
        departments={SAMPLE_DEPARTMENTS}
        canCreateEmployee={true}
        canManageAccounts={true}
        accountStatuses={accountStatuses}
        pageMeta={{ totalCount: 3, page: 1, pageSize: 100, hasMore: false }}
        loadingMore={false}
        onLoadMore={vi.fn()}
        onOpenCreate={vi.fn()}
        onSelectDetail={vi.fn()}
        onOpenEdit={vi.fn()}
        onManageAccount={onManageAccount}
      />,
    );

    expect(screen.getByText('Belum Ada Akun')).toBeInTheDocument();
    expect(screen.getByText('Ditangguhkan')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Buat Akun/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Kelola Akun/i })).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: /Buat Akun/i }));
    expect(onManageAccount).toHaveBeenCalledWith(empNoAcct);
  });

  it('SettingsPage sends data: { must_change_password: false } when changing password, and AppShell shows/hides first-login password banner', async () => {
    getSessionMock.mockResolvedValue({
      data: {
        session: {
          user: {
            id: 'u-emp-1',
            user_metadata: { must_change_password: true },
          },
        },
      },
      error: null,
    });

    // 1. AppShell on /employee/dashboard shows banner when must_change_password === true
    const { unmount } = render(
      <AuthContext.Provider value={makeAuth('employee')}>
        <MemoryRouter initialEntries={['/employee/dashboard']}>
          <AppShell role="employee" pageTitle="Beranda">
            <div>Konten Beranda</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Anda masuk dengan kata sandi sementara dari HR/i),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Ganti Kata Sandi/i })).toHaveAttribute(
      'href',
      '/employee/settings',
    );
    unmount();

    // 2. SettingsPage hides banner on /employee/settings and clears must_change_password on password update
    updateUserMock.mockResolvedValueOnce({ data: { user: { id: 'u-emp-1' } }, error: null });

    render(
      <AuthContext.Provider value={makeAuth('employee')}>
        <MemoryRouter initialEntries={['/employee/settings']}>
          <SettingsPage role="employee" />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.queryByText(/Anda masuk dengan kata sandi sementara dari HR/i),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Kata sandi baru \(minimal 8 karakter\)/i), {
      target: { value: 'NewStrongPass9!' },
    });
    fireEvent.change(screen.getByLabelText(/Konfirmasi kata sandi baru/i), {
      target: { value: 'NewStrongPass9!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan kata sandi/i }));

    await waitFor(() => {
      expect(updateUserMock).toHaveBeenCalledWith({
        password: 'NewStrongPass9!',
        data: { must_change_password: false },
      });
    });
  });
});
