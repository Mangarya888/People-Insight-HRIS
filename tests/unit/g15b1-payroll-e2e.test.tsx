import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { EmployeePayrollPage } from '@/features/payroll/EmployeePayrollPage';
import { formatCurrency, formatCurrencyCompact } from '@/lib/format';
import type {
  CompanySummary,
  EmployeePayslip,
  MyPermissionsResponse,
  PayrollPeriod,
  PayrollRecord,
  SessionContext,
} from '@/types/domain';

const PI_SG_ID = '00000000-0000-4000-8000-000000000099';

const listEmployeesMock = vi.fn();
const listSalaryComponentsMock = vi.fn();
const listPayrollPeriodsMock = vi.fn();
const listPayrollRecordsByPeriodMock = vi.fn();
const generatePayrollMock = vi.fn();
const updatePayrollDraftMock = vi.fn();
const finalizePayrollMock = vi.fn();
const markPayrollPaidMock = vi.fn();
const getMyPayslipsMock = vi.fn();
const submitApprovalMock = vi.fn();
const getApprovalHistoryMock = vi.fn();
const previewUrlMock = vi.fn().mockReturnValue('blob:http://127.0.0.1:5173/mock-payslip');
const downloadPdfMock = vi.fn();

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: (...args: unknown[]) => listEmployeesMock(...args),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: (...args: unknown[]) => listSalaryComponentsMock(...args),
  setSalaryComponent: vi.fn().mockResolvedValue({}),
  listPayrollPeriods: (...args: unknown[]) => listPayrollPeriodsMock(...args),
  listPayrollRecordsByPeriod: (...args: unknown[]) => listPayrollRecordsByPeriodMock(...args),
  generatePayroll: (...args: unknown[]) => generatePayrollMock(...args),
  updatePayrollDraft: (...args: unknown[]) => updatePayrollDraftMock(...args),
  finalizePayroll: (...args: unknown[]) => finalizePayrollMock(...args),
  markPayrollPaid: (...args: unknown[]) => markPayrollPaidMock(...args),
  getMyPayslips: (...args: unknown[]) => getMyPayslipsMock(...args),
}));

vi.mock('@/features/approvals/approvalEngineService', () => ({
  submitApprovalInstance: (...args: unknown[]) => submitApprovalMock(...args),
  getApprovalInstanceHistory: (...args: unknown[]) => getApprovalHistoryMock(...args),
}));

vi.mock('@/features/payroll/payslipPdf', () => ({
  createPayslipPdfPreviewUrl: (...args: unknown[]) => previewUrlMock(...args),
  downloadPayslipPdf: (...args: unknown[]) => downloadPdfMock(...args),
}));

const CO_SG: CompanySummary = {
  id: PI_SG_ID,
  group_id: 'grp-1',
  group_name: 'PeopleInsight Group',
  code: 'PI-SG',
  legal_name: 'PeopleInsight SG Pte Ltd',
  display_name: 'PeopleInsight SG',
  registration_number_demo: 'UEN-01',
  tax_id_demo: null,
  address: 'Singapore',
  city: 'Singapore',
  logo_url: null,
  timezone: 'Asia/Singapore',
  currency: 'SGD',
  is_active: true,
  is_default: false,
  is_current: true,
  membership_role: 'company_admin',
  employee_code_prefix: 'SG-',
  default_work_start: '09:00:00',
  default_work_end: '18:00:00',
  default_late_grace_minutes: 15,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

function makeSgAuth(role: 'admin' | 'employee' = 'admin'): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-sg',
    role,
    employee_id: 'e-sg-1',
    employee_code: 'SG-001',
    full_name: 'Evelyn Tan (Demo)',
    employee_status: 'active',
    department_name: 'Engineering Singapore',
  };
  const perms: MyPermissionsResponse = {
    is_legacy_admin_fallback: false,
    max_rank: role === 'admin' ? 80 : 10,
    roles: [
      {
        role_code: role === 'admin' ? 'company_admin' : 'employee_self',
        role_name: role === 'admin' ? 'Company Admin' : 'Employee',
        hierarchy_rank: role === 'admin' ? 80 : 10,
        scope_type: 'company',
        scope_id: PI_SG_ID,
      },
    ],
    grants:
      role === 'admin'
        ? [
            { permission_code: 'payroll.view', scope_type: 'company', scope_id: PI_SG_ID, source: 'role' },
            { permission_code: 'payroll.manage', scope_type: 'company', scope_id: PI_SG_ID, source: 'role' },
            { permission_code: 'payroll.approve', scope_type: 'company', scope_id: PI_SG_ID, source: 'role' },
          ]
        : [{ permission_code: 'payroll.view', scope_type: 'company', scope_id: PI_SG_ID, source: 'role' }],
    delegated_grants: [],
  };

  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: perms,
    permissionsError: null,
    companies: [CO_SG],
    activeCompanyId: PI_SG_ID,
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

function makeRecord(idx: number, overrides: Partial<PayrollRecord> = {}): PayrollRecord {
  return {
    id: `rec-${idx}`,
    period_id: 'per-sg-1',
    employee_id: `emp-${idx}`,
    employee_code_snapshot: `SG-${String(idx).padStart(3, '0')}`,
    name_snapshot: `Karyawan SG ${idx}`,
    department_id: idx % 2 === 0 ? 'd-ops' : 'd-eng',
    department_name_snapshot: idx % 2 === 0 ? 'Operations SG' : 'Engineering SG',
    base_salary: 4000,
    fixed_allowance: 300,
    meal_rate: 10,
    present_days: 20,
    meal_total: 200,
    overtime_auto: 100,
    overtime_manual_adjustment: 0,
    overtime: 100,
    bonus: 50,
    deduction: 50,
    gross: 4650,
    net: 4600,
    payment_status: 'unpaid',
    paid_at: null,
    ...overrides,
  };
}

describe('G15-B.1 Payroll Management Frontend Audit & Remediation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listEmployeesMock.mockResolvedValue([]);
    listSalaryComponentsMock.mockResolvedValue([]);
    getApprovalHistoryMock.mockResolvedValue([]);
    submitApprovalMock.mockResolvedValue({ id: 'inst-1', overall_status: 'pending', current_step_order: 1 });
  });

  it('formats IDR and SGD currencies cleanly without mixing symbols', () => {
    expect(formatCurrency(28_100_000, 'IDR')).toBe('Rp28.100.000');
    expect(formatCurrency(4_600, 'SGD')).toBe('SGD 4.600');
    expect(formatCurrency(-150, 'SGD')).toBe('-SGD 150');
    expect(formatCurrency(null, 'SGD')).toBe('—');
    expect(formatCurrencyCompact(4_500, 'SGD')).toBe('SGD 5 rb');
    expect(formatCurrencyCompact(1_500_000, 'SGD')).toBe('SGD 1,5 jt');
  });

  it('renders AdminPayrollPage in SGD with dept summary, search, pagination, PAY-04 regenerate confirm, validation & approval submit', async () => {
    const draftPeriod: PayrollPeriod = {
      id: 'per-sg-1',
      company_id: PI_SG_ID,
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      status: 'draft',
      approval_instance_id: null,
      finalized_by: null,
      finalized_at: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    };
    const records12 = Array.from({ length: 12 }, (_, i) => makeRecord(i + 1));
    listPayrollPeriodsMock.mockResolvedValue([draftPeriod]);
    listPayrollRecordsByPeriodMock.mockResolvedValue(records12);
    generatePayrollMock.mockResolvedValue(draftPeriod);

    render(
      <AuthContext.Provider value={makeSgAuth('admin')}>
        <MemoryRouter>
          <AdminPayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(within(screen.getByRole('table')).getByText('Karyawan SG 1')).toBeInTheDocument();
    });

    const main = screen.getByRole('main');
    // SGD currency formatted (never IDR label)
    expect(within(main).getByText('Integer SGD')).toBeInTheDocument();
    expect(within(main).getByText('Ringkasan per Departemen (SGD)')).toBeInTheDocument();
    // Pagination active for 12 rows (10/page -> Hal 1/2)
    expect(within(main).getByText('Hal 1/2')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).queryByText('Karyawan SG 12')).not.toBeInTheDocument();

    fireEvent.click(within(main).getByRole('button', { name: 'Berikutnya' }));
    expect(within(screen.getByRole('table')).getByText('Karyawan SG 12')).toBeInTheDocument();

    // Search filters records cleanly
    fireEvent.change(screen.getByLabelText('Cari karyawan payroll'), {
      target: { value: 'SG-005' },
    });
    expect(within(screen.getByRole('table')).getByText('Karyawan SG 5')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).queryByText('Karyawan SG 12')).not.toBeInTheDocument();

    // PAY-04: Clicking Generate on existing draft opens confirmation modal instead of immediately wiping edits
    fireEvent.change(screen.getByLabelText(/Bulan kalender selesai/i), {
      target: { value: '2026-11' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate draft payroll' }));
    expect(screen.getByRole('dialog', { name: 'Konfirmasi generate ulang draft payroll' })).toBeInTheDocument();
    expect(generatePayrollMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));

    // Client-side validation rejects deduction > gross before calling RPC
    fireEvent.change(screen.getByLabelText('Potongan'), { target: { value: '999999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan penyesuaian' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/tidak boleh melebihi total gross/i);
    });
    expect(updatePayrollDraftMock).not.toHaveBeenCalled();

    // Submit for Enterprise Approval
    fireEvent.click(screen.getByRole('button', { name: /Ajukan persetujuan/i }));
    await waitFor(() => {
      expect(submitApprovalMock).toHaveBeenCalledWith(
        expect.objectContaining({ moduleType: 'payroll', entityId: 'per-sg-1' }),
      );
    });
  });

  it('renders EmployeePayrollPage in SGD with PDF Preview modal and Download trigger', async () => {
    const slip: EmployeePayslip = {
      id: 'rec-sg-1',
      period_id: 'per-sg-1',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      finalized_at: '2026-12-02T00:00:00Z',
      employee_code_snapshot: 'SG-001',
      name_snapshot: 'Daniel Lim (Demo)',
      department_name_snapshot: 'Engineering Singapore',
      base_salary: 4000,
      fixed_allowance: 300,
      meal_rate: 10,
      present_days: 20,
      meal_total: 200,
      overtime: 0,
      bonus: 0,
      deduction: 0,
      gross: 4500,
      net: 4500,
      payment_status: 'paid',
      paid_at: '2026-12-03T00:00:00Z',
    };
    getMyPayslipsMock.mockResolvedValue([slip]);

    render(
      <AuthContext.Provider value={makeSgAuth('employee')}>
        <MemoryRouter>
          <EmployeePayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Gaji Bersih Diterima \(SGD\)/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Pratinjau Slip/i }));
    expect(previewUrlMock).toHaveBeenCalledWith(slip, 'SGD');
    expect(screen.queryByTitle('Pratinjau Slip Gaji PDF')).not.toBeInTheDocument();
    expect(screen.getByTestId('mobile-payslip-preview')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Buka PDF di Tab Baru/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Unduh slip PDF/i }));
    expect(downloadPdfMock).toHaveBeenCalledWith(slip, 'SGD');
  });
});
