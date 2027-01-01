import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { PayrollConfirmationModals } from '@/features/payroll/components/PayrollConfirmationModals';
import { EmployeePayrollPage } from '@/features/payroll/EmployeePayrollPage';
import * as payrollService from '@/features/payroll/payrollService';
import * as payslipPdf from '@/features/payroll/payslipPdf';
import type {
  EmployeePayslip,
  PayrollPeriod,
  PayrollRecord,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';

const SAMPLE_SLIP: EmployeePayslip = {
  id: 'rec-1',
  period_id: 'per-1',
  period_start: '2026-07-01',
  period_end: '2026-07-31',
  finalized_at: '2026-08-01T00:00:00Z',
  employee_code_snapshot: 'SIM-004',
  name_snapshot: 'Ayu Lestari',
  department_name_snapshot: 'Operations',
  base_salary: 7_500_000,
  fixed_allowance: 500_000,
  meal_rate: 25_000,
  present_days: 20,
  meal_total: 500_000,
  overtime: 200_000,
  bonus: 300_000,
  deduction: 650_000,
  gross: 9_000_000,
  net: 8_350_000,
  payment_status: 'paid',
  paid_at: '2026-08-02T00:00:00Z',
};

const SAMPLE_LINE_ITEMS: PayrollRecordLineItem[] = [
  {
    id: 'li-earn-1',
    company_id: CO_HQ_ID,
    payroll_record_id: 'rec-1',
    component_definition_id: 'def-1',
    code: 'TUNJ_JABATAN',
    name: 'Tunjangan Jabatan',
    category: 'earning',
    calc_mode: 'fixed',
    is_taxable: true,
    is_bpjs_basis: true,
    quantity: 1,
    unit_amount: 300_000,
    total_amount: 300_000,
    created_at: '2026-08-01T00:00:00Z',
  },
  {
    id: 'li-ded-1',
    company_id: CO_HQ_ID,
    payroll_record_id: 'rec-1',
    component_definition_id: 'def-2',
    code: 'POT_KASBON',
    name: 'Potongan Kasbon',
    category: 'deduction',
    calc_mode: 'one_time',
    is_taxable: false,
    is_bpjs_basis: false,
    quantity: 1,
    unit_amount: 250_000,
    total_amount: 250_000,
    created_at: '2026-08-01T00:00:00Z',
  },
];

const SAMPLE_BREAKDOWN: PayrollStatutoryBreakdown = {
  id: 'st-1',
  company_id: CO_HQ_ID,
  period_id: 'per-1',
  payroll_record_id: 'rec-1',
  employee_id: 'emp-4',
  prorata_factor: 1,
  active_contract_days: 31,
  total_period_days: 31,
  prorated_base_salary: 7_500_000,
  prorated_fixed_allowance: 500_000,
  attendance_locked_period_id: null,
  post_lock_adjustments_applied: 0,
  country_code: 'ID',
  ter_category: 'A',
  tax_rate_pct: 1.5,
  pph21_amount: 100_000,
  bpjs_kes_employee: 75_000,
  bpjs_kes_employer: 300_000,
  bpjs_tk_jht_employee: 150_000,
  bpjs_tk_jht_employer: 277_500,
  bpjs_tk_jp_employee: 75_000,
  bpjs_tk_jp_employer: 150_000,
  bpjs_tk_jkk_employer: 18_000,
  bpjs_tk_jkm_employer: 22_500,
  sg_cpf_employee: 0,
  sg_cpf_employer: 0,
  total_employee_statutory: 400_000,
  total_employer_statutory: 768_000,
};

function makeEmployeeAuth(): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: {
      user_id: 'u-emp-4',
      role: 'employee',
      employee_id: 'emp-4',
      employee_code: 'SIM-004',
      full_name: 'Ayu Lestari',
      employee_status: 'active',
      department_name: 'Operations',
    },
    permissions: null,
    permissionsError: null,
    companies: [
      {
        id: CO_HQ_ID,
        group_id: '00000000-0000-4000-8000-000000000001',
        group_name: 'PeopleInsight Enterprise Group',
        code: 'PI-HQ',
        legal_name: 'PT PeopleInsight Nusantara',
        display_name: 'PeopleInsight HQ',
        registration_number_demo: null,
        tax_id_demo: null,
        address: null,
        city: 'Makassar',
        logo_url: null,
        currency: 'IDR',
        timezone: 'Asia/Makassar',
        membership_role: 'member',
        is_default: true,
        is_current: true,
        is_active: true,
        employee_code_prefix: 'PI',
        default_work_start: '08:00:00',
        default_work_end: '17:00:00',
        default_late_grace_minutes: 15,
        allow_cross_dept_assignments: false,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    activeCompanyId: CO_HQ_ID,
    companySwitchNonce: 0,
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  } as AuthState;
}

describe('Responsive HTML Payslip Preview (desktop & mobile without iframe)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('EmployeePayrollPage renders HTML payslip preview across all viewports with Open-in-New-Tab & Download buttons', async () => {
    const previewUrl = 'blob:https://peopleinsight.test/emp-slip.pdf';
    vi.spyOn(payrollService, 'getMyPayslips').mockResolvedValue([SAMPLE_SLIP]);
    vi.spyOn(payrollService, 'getMyStatutoryBreakdown').mockResolvedValue(SAMPLE_BREAKDOWN);
    vi.spyOn(payrollService, 'getPayrollRecordLineItems').mockResolvedValue(SAMPLE_LINE_ITEMS);
    vi.spyOn(payslipPdf, 'createPayslipPdfPreviewUrl').mockReturnValue(previewUrl);
    const dlSpy = vi.spyOn(payslipPdf, 'downloadPayslipPdf').mockImplementation(() => {});
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter>
          <EmployeePayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Pratinjau Slip/i })).toBeInTheDocument();
    });
    // Ensure details loaded
    await waitFor(() => {
      expect(screen.getByText(/Potongan Kasbon/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Pratinjau Slip/i }));
    const dialog = screen.getByRole('dialog');

    expect(within(dialog).queryByTitle('Pratinjau Slip Gaji PDF')).not.toBeInTheDocument();
    expect(dialog.querySelector('iframe')).toBeNull();

    const preview = within(dialog).getByTestId('mobile-payslip-preview');
    expect(preview.className).not.toContain('md:hidden');
    expect(within(preview).getByText('PeopleInsight HQ')).toBeInTheDocument();
    expect(within(preview).getByText(/Periode 2026-07 · IDR/i)).toBeInTheDocument();
    expect(within(preview).getByText('Ayu Lestari')).toBeInTheDocument();
    expect(within(preview).getByText(/SIM-004 · Operations/i)).toBeInTheDocument();
    expect(within(preview).getByText('Tunjangan Jabatan')).toBeInTheDocument();
    expect(within(preview).getByText('Potongan Kasbon')).toBeInTheDocument();
    expect(within(preview).getByText(/PPh 21 TER/i)).toBeInTheDocument();
    expect(within(preview).getByText(/BPJS Kesehatan/i)).toBeInTheDocument();
    expect(within(preview).getByText(/Gaji Bersih Diterima \(IDR\)/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Buka PDF di Tab Baru/i }));
    expect(openSpy).toHaveBeenCalledWith(previewUrl, '_blank', 'noopener,noreferrer');

    fireEvent.click(within(dialog).getByRole('button', { name: /Unduh PDF/i }));
    expect(dlSpy).toHaveBeenCalledTimes(1);
  });

  it('PayrollConfirmationModals renders HTML preview across all viewports for admin without iframe', () => {
    const period: PayrollPeriod = {
      id: 'per-1',
      period_start: '2026-07-01',
      period_end: '2026-07-31',
      status: 'finalized',
      finalized_by: 'u-admin',
      finalized_at: '2026-08-01T00:00:00Z',
      created_at: '2026-08-01T00:00:00Z',
      updated_at: '2026-08-01T00:00:00Z',
    };
    const record: PayrollRecord = {
      id: 'rec-1',
      period_id: 'per-1',
      employee_id: 'emp-4',
      employee_code_snapshot: 'SIM-004',
      name_snapshot: 'Ayu Lestari',
      department_id: 'dept-ops',
      department_name_snapshot: 'Operations',
      base_salary: 7_500_000,
      fixed_allowance: 500_000,
      meal_rate: 25_000,
      present_days: 20,
      meal_total: 500_000,
      overtime: 200_000,
      bonus: 300_000,
      deduction: 650_000,
      gross: 9_000_000,
      net: 8_350_000,
      payment_status: 'paid',
      paid_at: '2026-08-02T00:00:00Z',
    };
    const blobUrl = 'blob:https://peopleinsight.test/admin-slip.pdf';

    render(
      <PayrollConfirmationModals
        monthInput="2026-07"
        showRegenerateConfirm={false}
        generating={false}
        onCancelRegenerate={vi.fn()}
        onConfirmRegenerate={vi.fn()}
        showFinalizeConfirm={false}
        finalizing={false}
        selectedPeriod={period}
        recordsCount={1}
        totalNet={8_350_000}
        activeCurrency="IDR"
        entityName="PeopleInsight HQ"
        onCancelFinalize={vi.fn()}
        onConfirmFinalize={vi.fn()}
        previewUrl={blobUrl}
        selectedRecord={record}
        selectedBreakdown={SAMPLE_BREAKDOWN}
        selectedLineItems={SAMPLE_LINE_ITEMS}
        onClosePreview={vi.fn()}
      />,
    );

    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const dialog = screen.getByRole('dialog', { name: /Pratinjau slip gaji PDF/i });
    expect(within(dialog).queryByTitle('Pratinjau Slip Gaji PDF')).not.toBeInTheDocument();
    expect(dialog.querySelector('iframe')).toBeNull();

    const preview = within(dialog).getByTestId('mobile-payslip-preview');
    expect(preview.className).not.toContain('md:hidden');
    expect(within(preview).getByText('PeopleInsight HQ')).toBeInTheDocument();
    expect(within(preview).getByText('Potongan Kasbon')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Buka PDF di Tab Baru/i }));
    expect(openSpy).toHaveBeenCalledWith(blobUrl, '_blank', 'noopener,noreferrer');
  });
});
