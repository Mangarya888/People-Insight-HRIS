import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '@/components/ui/modal';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { EmployeeAccountModal } from '@/features/employees/components/EmployeeAccountModal';
import { EmployeeFormModal } from '@/features/employees/components/EmployeeFormModal';
import { CustomPayrollComponentsTab } from '@/features/payroll/components/CustomPayrollComponentsTab';
import { PayrollConfirmationModals } from '@/features/payroll/components/PayrollConfirmationModals';
import { PayrollPeriodsTab } from '@/features/payroll/components/PayrollPeriodsTab';
import { EmployeePayrollPage } from '@/features/payroll/EmployeePayrollPage';
import * as payrollService from '@/features/payroll/payrollService';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type { EmployeeAccountStatus } from '@/services/accountLifecycleService';
import type {
  CompanySummary,
  Department,
  Employee,
  PayrollComponentDefinition,
  PayrollPeriod,
  PayrollRecord,
  SessionContext,
} from '@/types/domain';

const invokeMock = vi.fn();
const upsertEmployeeMock = vi.fn();

vi.mock('@/lib/supabase', () => {
  const client = {
    functions: {
      invoke: (...args: unknown[]) => invokeMock(...args),
    },
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
  };
  return {
    isSupabaseConfigured: true,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

vi.mock('@/features/employees/employeeService', () => ({
  upsertEmployee: (...args: unknown[]) => upsertEmployeeMock(...args),
}));

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/features/payroll/payslipPdf', () => ({
  createPayslipPdfPreviewUrl: vi.fn(() => 'blob:https://peopleinsight.test/mock-pdf'),
  downloadPayslipPdf: vi.fn(),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const CO_SG_ID = '00000000-0000-4000-8000-000000000099';
const CO_JKT_ID = '00000000-0000-4000-8000-000000000020';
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

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: overrides.id ?? 'emp-e2e-2',
    company_id: CO_HQ_ID,
    profile_id: overrides.profile_id !== undefined ? overrides.profile_id : null,
    employee_code: overrides.employee_code ?? 'E2E-002',
    full_name: overrides.full_name ?? 'Sari Dewi E2E',
    department_id: DEPT_ENG_ID,
    manager_id: null,
    department: { id: DEPT_ENG_ID, code: 'ENG', name: 'Engineering' },
    position: 'Finance Specialist',
    hire_date: '2026-10-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
  };
}

const SAMPLE_PERIOD: PayrollPeriod = {
  id: 'per-2026-11',
  company_id: CO_HQ_ID,
  period_start: '2026-11-01',
  period_end: '2026-11-30',
  status: 'draft',
  approval_instance_id: null,
  finalized_by: null,
  finalized_at: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const SAMPLE_RECORD: PayrollRecord = {
  id: 'rec-e2e-1',
  period_id: 'per-2026-11',
  employee_id: 'emp-e2e-1',
  employee_code_snapshot: 'E2E-001',
  name_snapshot: 'Budi Santoso E2E',
  department_id: DEPT_ENG_ID,
  department_name_snapshot: 'Engineering',
  base_salary: 8_000_000,
  fixed_allowance: 0,
  meal_rate: 25_000,
  present_days: 0,
  meal_total: 0,
  overtime: 0,
  bonus: 1_000_000,
  deduction: 250_000,
  gross: 9_000_000,
  net: 8_750_000,
  payment_status: 'unpaid',
  paid_at: null,
};

const DEF_KASBON: PayrollComponentDefinition = {
  id: 'def-kasbon',
  company_id: CO_HQ_ID,
  code: 'POT_KASBON',
  name: 'Potongan Kasbon',
  category: 'deduction',
  calc_mode: 'one_time',
  is_taxable: false,
  is_bpjs_basis: false,
  is_active: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
};

function makeCompany(overrides: Partial<CompanySummary>): CompanySummary {
  return {
    id: overrides.id ?? CO_HQ_ID,
    group_id: 'grp-1',
    group_name: 'GRP-E2E',
    code: overrides.code ?? 'PI-HQ',
    legal_name: overrides.legal_name ?? 'PeopleInsight HQ',
    display_name: overrides.display_name ?? 'PeopleInsight HQ',
    registration_number_demo: null,
    tax_id_demo: null,
    address: null,
    city: 'Makassar',
    logo_url: null,
    timezone: overrides.timezone ?? 'Asia/Makassar',
    currency: overrides.currency ?? 'IDR',
    is_active: true,
    is_default: overrides.is_default ?? true,
    is_current: overrides.is_current ?? true,
    membership_role: 'member',
    employee_code_prefix: 'PI-',
    default_work_start: '08:00:00',
    default_work_end: '17:00:00',
    default_late_grace_minutes: 15,
    allow_cross_dept_assignments: true,
    require_finance_overtime_approval: false,
    enable_enterprise_approval_engine: true,
  };
}

function makeEmployeeAuth(
  companies: CompanySummary[],
  activeCompanyId: string | null,
): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-emp-1',
    role: 'employee',
    employee_id: 'emp-e2e-1',
    employee_code: 'E2E-001',
    full_name: 'Budi Santoso E2E',
    employee_status: 'active',
    department_name: 'Engineering',
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies,
    activeCompanyId,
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

describe('v2.4.1 E2E Polish Regression Suite (E2E-P1-01 .. E2E-P3-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('[E2E-P1-01] keeps One-Time Credential Card visible in EmployeeAccountModal when parent reloads employee & accountStatus after provision_account', async () => {
    invokeMock.mockResolvedValueOnce({
      data: {
        user_id: 'u-sari-99',
        email: 'e2e.sari@peopleinsight.demo',
        temporary_password: 'Tmp9!Sari2@Z',
        role: 'employee',
      },
      error: null,
    });

    function ParentHarness() {
      const [open, setOpen] = React.useState(true);
      const [emp, setEmp] = React.useState<Employee>(() =>
        makeEmployee({ id: 'emp-e2e-2', profile_id: null }),
      );
      const [status, setStatus] = React.useState<EmployeeAccountStatus | null>(null);

      const [reloadDone, setReloadDone] = React.useState(false);

      const handleChanged = async () => {
        // Simulate real async AdminEmployeesPage.loadData() reloading fresh employee + accountStatuses
        await new Promise((r) => setTimeout(r, 30));
        setEmp((prev) => ({ ...prev, profile_id: 'u-sari-99' }));
        setStatus({
          email: 'e2e.sari@peopleinsight.demo',
          is_suspended: false,
          banned_until: null,
          last_sign_in_at: null,
          must_change_password: true,
          role: 'employee',
        });
        setReloadDone(true);
      };

      return (
        <>
          <span data-testid="reload-done">{reloadDone ? 'yes' : 'no'}</span>
          <EmployeeAccountModal
            open={open}
            companyId={CO_HQ_ID}
            employee={emp}
            accountStatus={status}
            currentUserId="u-admin-1"
            onClose={() => setOpen(false)}
            onChanged={handleChanged}
          />
        </>
      );
    }

    render(<ParentHarness />);

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Email login/i), {
      target: { value: 'e2e.sari@peopleinsight.demo' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: /Buat Akun & Generate Kata Sandi/i }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('reload-done')).toHaveTextContent('yes');
    });
    // Allow post-reload effects in EmployeeAccountModal to flush
    await new Promise((r) => setTimeout(r, 50));
    // Credential card must persist even after async parent reload updated employee.profile_id & accountStatus.role
    expect(within(dialog).getByText('Tmp9!Sari2@Z')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /Salin Email & Kata Sandi/i }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/Tangguhkan Akses Login/i)).not.toBeInTheDocument();
  });

  it('[E2E-P1-02] renders <Modal> directly into document.body via React portal and ensures .pi-fade-in leaves no permanent transform', () => {
    render(
      <div data-testid="transformed-parent" style={{ transform: 'translateY(0px)' }}>
        <Modal open={true} onClose={vi.fn()} title="Modal Portal Uji">
          <p>Isi modal</p>
        </Modal>
      </div>,
    );

    const parent = screen.getByTestId('transformed-parent');
    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement).toBe(document.body);
    expect(parent.contains(dialog)).toBe(false);

    const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    expect(css).toMatch(/@keyframes pi-fade-in[\s\S]*?100%\s*\{[\s\S]*?transform:\s*none;/);
    expect(css).toMatch(/\.pi-fade-in\s*\{[\s\S]*?backwards;/);
  });

  it('[E2E-P2-01] preserves user inputs in EmployeeFormModal when departments finish loading asynchronously while open', () => {
    const { rerender } = render(
      <EmployeeFormModal
        open={true}
        companyId={CO_HQ_ID}
        editingEmployee={null}
        employees={[]}
        departments={[]}
        profiles={[]}
        onClose={vi.fn()}
        onSaved={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Kode karyawan/i), {
      target: { value: 'E2E-001' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Nama lengkap/i), {
      target: { value: 'Budi Santoso E2E' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Jabatan/i), {
      target: { value: 'Software Engineer' },
    });
    fireEvent.click(within(dialog).getByLabelText(/Sekaligus buat akun login portal/i));
    fireEvent.change(within(dialog).getByLabelText(/Email login/i), {
      target: { value: 'e2e.budi@peopleinsight.demo' },
    });

    // Simulate async departments load completing while modal is still open
    rerender(
      <EmployeeFormModal
        open={true}
        companyId={CO_HQ_ID}
        editingEmployee={null}
        employees={[]}
        departments={SAMPLE_DEPARTMENTS}
        profiles={[]}
        onClose={vi.fn()}
        onSaved={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect((within(dialog).getByLabelText(/Kode karyawan/i) as HTMLInputElement).value).toBe(
      'E2E-001',
    );
    expect((within(dialog).getByLabelText(/Nama lengkap/i) as HTMLInputElement).value).toBe(
      'Budi Santoso E2E',
    );
    expect((within(dialog).getByLabelText(/Jabatan/i) as HTMLInputElement).value).toBe(
      'Software Engineer',
    );
    expect(
      (within(dialog).getByLabelText(/Sekaligus buat akun login portal/i) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect((within(dialog).getByLabelText(/Email login/i) as HTMLInputElement).value).toBe(
      'e2e.budi@peopleinsight.demo',
    );
    // Default department should still be populated safely because it was empty
    expect((within(dialog).getByLabelText(/Departemen/i) as HTMLSelectElement).value).toBe(
      DEPT_ENG_ID,
    );
  });

  it('[E2E-P2-02] disables Generate, Ajukan persetujuan, and Finalisasi periode while Hitung Prorata & Statutory is running', async () => {
    let resolveStatutory!: (val: {
      period_id: string;
      company_id: string;
      records_computed: number;
      attendance_locked_period_id: string | null;
      total_post_lock_adjustments_applied: number;
      total_employee_statutory: number;
      total_employer_statutory: number;
    }) => void;

    const statutorySpy = vi
      .spyOn(payrollService, 'computePayrollPeriodStatutory')
      .mockImplementation(
        () =>
          new Promise((resolvePromise) => {
            resolveStatutory = resolvePromise;
          }),
      );
    vi.spyOn(payrollService, 'getPayrollRecordLineItems').mockResolvedValue([]);

    render(
      <PayrollPeriodsTab
        periods={[SAMPLE_PERIOD]}
        selectedPeriod={SAMPLE_PERIOD}
        records={[SAMPLE_RECORD]}
        breakdowns={[]}
        selectedRecord={SAMPLE_RECORD}
        approvalHistory={[]}
        hasComponents={true}
        activeCurrency="IDR"
        activeTimezone="Asia/Makassar"
        canManagePayroll={true}
        canApprovePayroll={true}
        kpiStrip={null}
        totalNet={8_750_000}
        onSelectPeriod={vi.fn().mockResolvedValue(undefined)}
        onSelectRecord={vi.fn()}
        onReloadAll={vi.fn().mockResolvedValue(undefined)}
        onReloadPeriodRecords={vi.fn().mockResolvedValue(undefined)}
        onSwitchToComponentsTab={vi.fn()}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    const generateBtn = screen.getByRole('button', { name: /Generate draft payroll/i });
    const statutoryBtn = screen.getByRole('button', { name: /Hitung Prorata & Statutory/i });
    const submitApprovalBtn = screen.getByRole('button', { name: /Ajukan persetujuan/i });
    const finalizeBtn = screen.getByRole('button', { name: /Finalisasi periode/i });

    expect(finalizeBtn).not.toBeDisabled();
    fireEvent.click(statutoryBtn);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Menghitung…/i })).toBeDisabled();
    });

    expect(generateBtn).toBeDisabled();
    expect(submitApprovalBtn).toBeDisabled();
    expect(finalizeBtn).toBeDisabled();

    resolveStatutory({
      period_id: SAMPLE_PERIOD.id,
      company_id: CO_HQ_ID,
      records_computed: 1,
      attendance_locked_period_id: null,
      total_post_lock_adjustments_applied: 0,
      total_employee_statutory: 524_651,
      total_employer_statutory: 921_600,
    });

    await waitFor(() => {
      expect(finalizeBtn).not.toBeDisabled();
      expect(generateBtn).not.toBeDisabled();
      expect(submitApprovalBtn).not.toBeDisabled();
    });

    statutorySpy.mockRestore();
  });

  it('[E2E-P3-01] closes PDF preview modal on Escape key in PayrollConfirmationModals and EmployeePayrollPage', async () => {
    const onClosePreview = vi.fn();

    const { unmount } = render(
      <PayrollConfirmationModals
        monthInput="2026-11"
        showRegenerateConfirm={false}
        generating={false}
        onCancelRegenerate={vi.fn()}
        onConfirmRegenerate={vi.fn()}
        showFinalizeConfirm={false}
        finalizing={false}
        selectedPeriod={SAMPLE_PERIOD}
        recordsCount={1}
        totalNet={8_750_000}
        activeCurrency="IDR"
        onCancelFinalize={vi.fn()}
        onConfirmFinalize={vi.fn()}
        previewUrl="blob:https://peopleinsight.test/admin-preview"
        selectedRecord={SAMPLE_RECORD}
        selectedBreakdown={null}
        onClosePreview={onClosePreview}
      />,
    );

    const adminDialog = screen.getByRole('dialog', { name: /Pratinjau slip gaji PDF/i });
    expect(adminDialog.parentElement).toBe(document.body);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClosePreview).toHaveBeenCalledTimes(1);

    unmount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClosePreview).toHaveBeenCalledTimes(1);

    // Employee ESS PDF preview modal also closes on Escape
    const slipsSpy = vi.spyOn(payrollService, 'getMyPayslips').mockResolvedValue([
      {
        id: 'rec-e2e-1',
        period_id: 'per-2026-11',
        period_start: '2026-11-01',
        period_end: '2026-11-30',
        finalized_at: '2026-12-01T00:00:00Z',
        employee_code_snapshot: 'E2E-001',
        name_snapshot: 'Budi Santoso E2E',
        department_name_snapshot: 'Engineering',
        base_salary: 8_000_000,
        fixed_allowance: 0,
        meal_rate: 25_000,
        present_days: 0,
        meal_total: 0,
        overtime: 0,
        bonus: 1_000_000,
        deduction: 774_651,
        gross: 9_000_000,
        net: 8_225_349,
        payment_status: 'unpaid',
        paid_at: null,
      },
    ]);
    vi.spyOn(payrollService, 'getMyStatutoryBreakdown').mockResolvedValue(null);
    vi.spyOn(payrollService, 'getPayrollRecordLineItems').mockResolvedValue([]);

    render(
      <AuthContext.Provider value={makeEmployeeAuth([makeCompany({})], CO_HQ_ID)}>
        <MemoryRouter>
          <EmployeePayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Pratinjau Slip/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Pratinjau Slip/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    slipsSpy.mockRestore();
  });

  it('[E2E-P3-02] defaults CustomPayrollComponentsTab effective date and period month to current active calendar month (not hardcoded 2026-09)', () => {
    const expectedMonth = getTodayInTimezoneISO('Asia/Makassar').slice(0, 7);
    const expectedEffFrom = `${expectedMonth}-01`;

    render(
      <CustomPayrollComponentsTab
        definitions={[DEF_KASBON]}
        assignments={[]}
        employees={[]}
        departments={SAMPLE_DEPARTMENTS}
        activeCurrency="IDR"
        onReload={vi.fn().mockResolvedValue(undefined)}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    const effInput = screen.getByLabelText(/Berlaku mulai/i) as HTMLInputElement;
    expect(effInput.value).toBe(expectedEffFrom);
    expect(effInput.value).not.toBe('2026-09-01');

    // Switch to one_time component to inspect period month default
    fireEvent.change(screen.getByLabelText(/Komponen kustom aktif/i), {
      target: { value: DEF_KASBON.id },
    });
    const monthInput = screen.getByLabelText(/Bulan periode/i) as HTMLInputElement;
    expect(monthInput.value).toBe(expectedMonth);
    expect(monthInput.value).not.toBe('2026-09');
  });

  it('[E2E-P3-03] dynamically renders currency & timezone short label on EmployeePayrollPage (SGD · SGT and IDR · WIB fallback)', async () => {
    const slipsSpy = vi.spyOn(payrollService, 'getMyPayslips').mockResolvedValue([]);

    const sgCompany = makeCompany({
      id: CO_SG_ID,
      code: 'PI-SG',
      display_name: 'PeopleInsight SG',
      currency: 'SGD',
      timezone: 'Asia/Singapore',
    });

    const { unmount } = render(
      <AuthContext.Provider value={makeEmployeeAuth([sgCompany], CO_SG_ID)}>
        <MemoryRouter>
          <EmployeePayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/\(SGD · SGT\)/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/\(IDR · WITA\)/)).not.toBeInTheDocument();
    unmount();

    const jktCompany = makeCompany({
      id: CO_JKT_ID,
      code: 'PI-JKT',
      display_name: 'PeopleInsight Jakarta',
      currency: 'IDR',
      timezone: 'Asia/Jakarta',
      is_current: true,
    });

    render(
      <AuthContext.Provider value={makeEmployeeAuth([jktCompany], null)}>
        <MemoryRouter>
          <EmployeePayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/\(IDR · WIB\)/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/\(IDR · WITA\)/)).not.toBeInTheDocument();

    slipsSpy.mockRestore();
  });
});
