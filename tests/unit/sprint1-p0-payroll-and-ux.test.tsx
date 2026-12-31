import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import type { CompanySummary, Employee, SalaryComponent } from '@/types/domain';

const listEmployeesMock = vi.fn();
const listSalaryComponentsMock = vi.fn();
const listPayrollPeriodsMock = vi.fn();
const setSalaryComponentMock = vi.fn();

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: (...args: unknown[]) => listEmployeesMock(...args),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: (...args: unknown[]) => listSalaryComponentsMock(...args),
  listPayrollPeriods: (...args: unknown[]) => listPayrollPeriodsMock(...args),
  listPayrollRecordsByPeriod: vi.fn().mockResolvedValue([]),
  listPayrollStatutoryBreakdowns: vi.fn().mockResolvedValue([]),
  listEmployeeTaxProfiles: vi.fn().mockResolvedValue([]),
  listOffcycleRuns: vi.fn().mockResolvedValue([]),
  listExecutedOffboardings: vi.fn().mockResolvedValue([]),
  listRevisionRuns: vi.fn().mockResolvedValue([]),
  listBankBatches: vi.fn().mockResolvedValue([]),
  setSalaryComponent: (...args: unknown[]) => setSalaryComponentMock(...args),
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
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

function makeAdminAuth(): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: {
      user_id: 'admin-1',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'HR Admin',
      employee_status: null,
      department_name: null,
    },
    permissions: null,
    permissionsError: null,
    companies: [CO_HQ],
    activeCompanyId: CO_HQ.id,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    refreshPermissions: vi.fn(),
    switchCompany: vi.fn(),
    clearNotice: vi.fn(),
  };
}

const EMP_PI001: Employee = {
  id: 'emp-pi-001',
  company_id: CO_HQ.id,
  profile_id: 'prof-1',
  employee_code: 'PI-001',
  full_name: 'Andi Pratama',
  department_id: 'dept-1',
  manager_id: null,
  position: 'Software Engineer',
  hire_date: '2025-02-03',
  end_date: null,
  employment_type: 'permanent',
  status: 'active',
  phone: null,
  address: null,
  birth_date: null,
  emergency_contact: null,
  nik_demo: null,
  created_at: '2025-02-03T00:00:00Z',
  updated_at: '2025-02-03T00:00:00Z',
};

const EMP_NEW: Employee = {
  ...EMP_PI001,
  id: 'emp-pi-005',
  employee_code: 'PI-005',
  full_name: 'Rina Baru',
};

const COMP_PI001: SalaryComponent = {
  id: 'comp-1',
  employee_id: 'emp-pi-001',
  effective_from: '2026-01-01',
  base_salary: 7_500_000,
  fixed_allowance: 750_000,
  meal_rate: 35_000,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  employee: { id: 'emp-pi-001', employee_code: 'PI-001', full_name: 'Andi Pratama' },
};

describe('Sprint 1 — [UX-P0-1] Salary Component Form Overwrite Protection & Thousand Separator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listEmployeesMock.mockResolvedValue([EMP_PI001, EMP_NEW]);
    listSalaryComponentsMock.mockResolvedValue([COMP_PI001]);
    listPayrollPeriodsMock.mockResolvedValue([]);
    setSalaryComponentMock.mockResolvedValue(COMP_PI001);
  });

  it('starts with placeholder selection & disabled Save, populates formatted actual salary for PI-001, clears for unconfigured employee, and sends clean integer to RPC', async () => {
    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter>
          <AdminPayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Komponen & Pajak/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Komponen & Pajak/i }));

    const empSelect = screen.getByLabelText('Karyawan') as HTMLSelectElement;
    const baseInput = screen.getByLabelText(/Gaji pokok/i) as HTMLInputElement;
    const fixedInput = screen.getByLabelText(/Tunjangan tetap/i) as HTMLInputElement;
    const mealInput = screen.getByLabelText(/Rate makan/i) as HTMLInputElement;
    const saveBtn = screen.getByRole('button', { name: /Simpan komponen/i });

    // Initially unselected + Save button disabled + never prefilled with fake 4000000
    expect(empSelect.value).toBe('');
    expect(saveBtn).toBeDisabled();
    expect(baseInput.value).toBe('');

    // Selecting PI-001 loads actual 7.500.000 / 750.000 / 35.000 (NOT 4000000!)
    fireEvent.change(empSelect, { target: { value: 'emp-pi-001' } });
    expect(saveBtn).not.toBeDisabled();
    expect(baseInput.value).toBe('7.500.000');
    expect(fixedInput.value).toBe('750.000');
    expect(mealInput.value).toBe('35.000');

    // Selecting PI-005 (no salary component yet) clears inputs so PI-001's salary isn't copied/overwritten
    fireEvent.change(empSelect, { target: { value: 'emp-pi-005' } });
    expect(baseInput.value).toBe('');
    expect(fixedInput.value).toBe('');
    expect(mealInput.value).toBe('');

    // Typing raw digits formats with thousand separators and sends clean integers to RPC
    fireEvent.change(baseInput, { target: { value: '8250000' } });
    expect(baseInput.value).toBe('8.250.000');
    fireEvent.change(fixedInput, { target: { value: '500000' } });
    expect(fixedInput.value).toBe('500.000');
    fireEvent.change(mealInput, { target: { value: '40000' } });
    expect(mealInput.value).toBe('40.000');

    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(setSalaryComponentMock).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeId: 'emp-pi-005',
          baseSalary: 8_250_000,
          fixedAllowance: 500_000,
          mealRate: 40_000,
        }),
      );
    });
  });
});
