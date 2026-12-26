import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { EmployeePayrollPage } from '@/features/payroll/EmployeePayrollPage';
import {
  buildPayslipPdfDoc,
  PAYSLIP_SIMULATION_DISCLAIMER,
} from '@/features/payroll/payslipPdf';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type {
  CompanySummary,
  EmployeePayslip,
  MyPermissionsResponse,
  PayrollBankBatch,
  PayrollOffcycleRun,
  PayrollPeriod,
  PayrollRecord,
  PayrollRevisionRun,
  PayrollStatutoryBreakdown,
  SessionContext,
} from '@/types/domain';

const PI_HQ_ID = '00000000-0000-4000-8000-000000000010';
const PI_SG_ID = '00000000-0000-4000-8000-000000000099';

const listEmployeesMock = vi.fn();
const listSalaryComponentsMock = vi.fn();
const listPayrollPeriodsMock = vi.fn();
const listPayrollRecordsByPeriodMock = vi.fn();
const listPayrollStatutoryBreakdownsMock = vi.fn();
const getMyStatutoryBreakdownMock = vi.fn();
const computePayrollPeriodStatutoryMock = vi.fn();
const listEmployeeTaxProfilesMock = vi.fn();
const listOffcycleRunsMock = vi.fn();
const listOffcycleItemsMock = vi.fn();
const generateThrOffcycleRunMock = vi.fn();
const generateFinalSettlementRunMock = vi.fn();
const finalizeOffcycleRunMock = vi.fn();
const listExecutedOffboardingsMock = vi.fn();
const listRevisionRunsMock = vi.fn();
const listRevisionItemsMock = vi.fn();
const createPayrollRevisionRunMock = vi.fn();
const approveAndFinalizeRevisionRunMock = vi.fn();
const listBankBatchesMock = vi.fn();
const generateSyntheticBankBatchMock = vi.fn();
const getMyPayslipsMock = vi.fn();

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: (...args: unknown[]) => listEmployeesMock(...args),
}));

vi.mock('@/features/approvals/approvalEngineService', () => ({
  submitApprovalInstance: vi.fn().mockResolvedValue({}),
  getApprovalInstanceHistory: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: (...args: unknown[]) => listSalaryComponentsMock(...args),
  setSalaryComponent: vi.fn().mockResolvedValue({}),
  listPayrollPeriods: (...args: unknown[]) => listPayrollPeriodsMock(...args),
  listPayrollRecordsByPeriod: (...args: unknown[]) => listPayrollRecordsByPeriodMock(...args),
  generatePayroll: vi.fn().mockResolvedValue({}),
  updatePayrollDraft: vi.fn().mockResolvedValue({}),
  finalizePayroll: vi.fn().mockResolvedValue({}),
  markPayrollPaid: vi.fn().mockResolvedValue({}),
  getMyPayslips: (...args: unknown[]) => getMyPayslipsMock(...args),
  listEmployeeTaxProfiles: (...args: unknown[]) => listEmployeeTaxProfilesMock(...args),
  listPayrollStatutoryBreakdowns: (...args: unknown[]) =>
    listPayrollStatutoryBreakdownsMock(...args),
  getMyStatutoryBreakdown: (...args: unknown[]) => getMyStatutoryBreakdownMock(...args),
  computePayrollPeriodStatutory: (...args: unknown[]) =>
    computePayrollPeriodStatutoryMock(...args),
  listOffcycleRuns: (...args: unknown[]) => listOffcycleRunsMock(...args),
  listOffcycleItems: (...args: unknown[]) => listOffcycleItemsMock(...args),
  generateThrOffcycleRun: (...args: unknown[]) => generateThrOffcycleRunMock(...args),
  generateFinalSettlementRun: (...args: unknown[]) => generateFinalSettlementRunMock(...args),
  finalizeOffcycleRun: (...args: unknown[]) => finalizeOffcycleRunMock(...args),
  listExecutedOffboardings: (...args: unknown[]) => listExecutedOffboardingsMock(...args),
  listRevisionRuns: (...args: unknown[]) => listRevisionRunsMock(...args),
  listRevisionItems: (...args: unknown[]) => listRevisionItemsMock(...args),
  createPayrollRevisionRun: (...args: unknown[]) => createPayrollRevisionRunMock(...args),
  approveAndFinalizeRevisionRun: (...args: unknown[]) =>
    approveAndFinalizeRevisionRunMock(...args),
  listBankBatches: (...args: unknown[]) => listBankBatchesMock(...args),
  generateSyntheticBankBatch: (...args: unknown[]) => generateSyntheticBankBatchMock(...args),
}));

const CO_HQ: CompanySummary = {
  id: PI_HQ_ID,
  group_id: 'grp-1',
  group_name: 'GRP-E2E',
  code: 'PI-HQ',
  legal_name: 'PI-HQ Entity',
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

const CO_SG: CompanySummary = {
  ...CO_HQ,
  id: PI_SG_ID,
  code: 'PI-SG',
  legal_name: 'PI-SG Entity',
  display_name: 'PI-SG',
  timezone: 'Asia/Singapore',
  currency: 'SGD',
  is_default: false,
};

function makeAuth(company: CompanySummary, role: 'admin' | 'employee' = 'admin'): AuthState {
  const ctx: SessionContext = {
    user_id: 'user-p1',
    role,
    employee_id: 'emp-1',
    employee_code: company.code === 'PI-SG' ? 'SG-001' : 'PI-001',
    full_name: 'Synthetic Tester',
    employee_status: 'active',
    department_name: 'Operations',
  };
  const perms: MyPermissionsResponse = {
    is_legacy_admin_fallback: false,
    max_rank: role === 'admin' ? 80 : 10,
    roles: [],
    grants:
      role === 'admin'
        ? [
            { permission_code: 'payroll.view', scope_type: 'company', scope_id: company.id, source: 'role' },
            { permission_code: 'payroll.manage', scope_type: 'company', scope_id: company.id, source: 'role' },
            { permission_code: 'payroll.approve', scope_type: 'company', scope_id: company.id, source: 'role' },
          ]
        : [{ permission_code: 'payroll.view', scope_type: 'company', scope_id: company.id, source: 'role' }],
    delegated_grants: [],
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: perms,
    permissionsError: null,
    companies: [CO_HQ, CO_SG],
    activeCompanyId: company.id,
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

const SAMPLE_SLIP_ID: EmployeePayslip = {
  id: 'rec-id-1',
  period_id: 'per-id-1',
  period_start: '2026-12-01',
  period_end: '2026-12-31',
  finalized_at: '2027-01-02T00:00:00Z',
  employee_code_snapshot: 'PI-001',
  name_snapshot: 'Persona P4',
  department_name_snapshot: 'Engineering',
  base_salary: 10_000_000,
  fixed_allowance: 2_000_000,
  meal_rate: 25_000,
  present_days: 20,
  meal_total: 500_000,
  overtime: 0,
  bonus: 0,
  deduction: 980_423,
  gross: 12_500_000,
  net: 11_519_577,
  payment_status: 'paid',
  paid_at: '2027-01-03T00:00:00Z',
};

const SAMPLE_BREAKDOWN_ID: PayrollStatutoryBreakdown = {
  id: 'psb-id-1',
  company_id: PI_HQ_ID,
  period_id: 'per-id-1',
  payroll_record_id: 'rec-id-1',
  employee_id: 'emp-1',
  prorata_factor: 1.0,
  active_contract_days: 31,
  total_period_days: 31,
  prorated_base_salary: 10_000_000,
  prorated_fixed_allowance: 2_000_000,
  attendance_locked_period_id: 'lock-1',
  post_lock_adjustments_applied: 1,
  country_code: 'ID',
  ter_category: 'B',
  tax_rate_pct: 4.0,
  pph21_amount: 520_000,
  bpjs_kes_employee: 120_000,
  bpjs_kes_employer: 480_000,
  bpjs_tk_jht_employee: 240_000,
  bpjs_tk_jht_employer: 444_000,
  bpjs_tk_jp_employee: 100_423,
  bpjs_tk_jp_employer: 200_846,
  bpjs_tk_jkk_employer: 28_800,
  bpjs_tk_jkm_employer: 36_000,
  sg_cpf_employee: 0,
  sg_cpf_employer: 0,
  total_employee_statutory: 980_423,
  total_employer_statutory: 1_189_646,
};

const SAMPLE_BREAKDOWN_SG: PayrollStatutoryBreakdown = {
  ...SAMPLE_BREAKDOWN_ID,
  id: 'psb-sg-1',
  company_id: PI_SG_ID,
  country_code: 'SG',
  ter_category: null,
  tax_rate_pct: 0,
  pph21_amount: 0,
  bpjs_kes_employee: 0,
  bpjs_kes_employer: 0,
  bpjs_tk_jht_employee: 0,
  bpjs_tk_jht_employer: 0,
  bpjs_tk_jp_employee: 0,
  bpjs_tk_jp_employer: 0,
  bpjs_tk_jkk_employer: 0,
  bpjs_tk_jkm_employer: 0,
  sg_cpf_employee: 1_480,
  sg_cpf_employer: 1_258,
  total_employee_statutory: 1_480,
  total_employer_statutory: 1_258,
};

describe('G15-B.5 Payroll Expansion UI & Payslip PDF v2', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listEmployeesMock.mockResolvedValue([]);
    listSalaryComponentsMock.mockResolvedValue([]);
    listEmployeeTaxProfilesMock.mockResolvedValue([]);
    listPayrollStatutoryBreakdownsMock.mockResolvedValue([]);
    getMyStatutoryBreakdownMock.mockResolvedValue(null);
    listOffcycleRunsMock.mockResolvedValue([]);
    listOffcycleItemsMock.mockResolvedValue([]);
    listExecutedOffboardingsMock.mockResolvedValue([]);
    listRevisionRunsMock.mockResolvedValue([]);
    listRevisionItemsMock.mockResolvedValue([]);
    listBankBatchesMock.mockResolvedValue([]);
    getMyPayslipsMock.mockResolvedValue([]);
  });

  it('builds Payslip PDF v2 with Prussian & Celadon branding, neutral disclaimer, and ID vs SG statutory breakdown', () => {
    const idDoc = buildPayslipPdfDoc(SAMPLE_SLIP_ID, 'IDR', SAMPLE_BREAKDOWN_ID);
    const idOutput = idDoc.output('datauristring');
    expect(idOutput).toContain('data:application/pdf');

    // Inspect generated internal PDF page stream text & Prussian/Celadon color vectors
    const idPages = (idDoc as unknown as { internal: { pages: string[][] } }).internal.pages
      .flat()
      .join('\n');
    expect(idPages).toContain(PAYSLIP_SIMULATION_DISCLAIMER);
    expect(idPages).toContain('0.075 0.133 0.18 rg'); // Prussian #13222E
    expect(idPages).toContain('0.184 0.4 0.376 rg'); // Deep Teal #2F6660
    expect(idPages).not.toMatch(/simulasi akademik/i);
    expect(idPages).toContain('PPh 21 TER');
    expect(idPages).toContain('BPJS Kesehatan');
    expect(idPages).toContain('Prorata Kontrak: 31/31 hari');

    const sgDoc = buildPayslipPdfDoc(
      { ...SAMPLE_SLIP_ID, deduction: 1_480, gross: 8_000, net: 6_520 },
      'SGD',
      SAMPLE_BREAKDOWN_SG,
    );
    const sgPages = (sgDoc as unknown as { internal: { pages: string[][] } }).internal.pages
      .flat()
      .join('\n');
    expect(sgPages).toContain('SG Statutory Sim');
    expect(sgPages).not.toContain('PPh 21 TER');
    expect(sgPages).not.toMatch(/simulasi akademik/i);
  });

  it('maps G15-B.5 PostgreSQL error codes into safe Indonesian messages', () => {
    expect(mapFriendlyError(new Error('SOD_VIOLATION: self approve'))).toMatch(/Segregation of Duties/i);
    expect(mapFriendlyError(new Error('SOURCE_NOT_FINALIZED: draft'))).toMatch(/berstatus final/i);
    expect(mapFriendlyError(new Error('DUPLICATE_SETTLEMENT: dup'))).toMatch(/final settlement/i);
  });

  it('renders AdminPayrollPage with dynamic timezone, statutory compute, Off-Cycle, Controlled Revision SoD & Bank Batch CSV tabs', async () => {
    const draftPeriod: PayrollPeriod = {
      id: 'per-sg-draft',
      company_id: PI_SG_ID,
      period_start: '2026-12-01',
      period_end: '2026-12-31',
      status: 'draft',
      approval_instance_id: null,
      finalized_by: null,
      finalized_at: null,
      created_at: '2026-12-31T00:00:00Z',
      updated_at: '2026-12-31T00:00:00Z',
    };
    const finalPeriod: PayrollPeriod = {
      ...draftPeriod,
      id: 'per-sg-final',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      status: 'finalized',
      finalized_at: '2026-12-01T00:00:00Z',
    };
    const rec: PayrollRecord = {
      id: 'rec-sg-1',
      period_id: 'per-sg-draft',
      employee_id: 'emp-sg-1',
      employee_code_snapshot: 'SG-001',
      name_snapshot: 'Persona P8',
      department_id: 'dept-1',
      department_name_snapshot: 'Engineering SG',
      base_salary: 6000,
      fixed_allowance: 500,
      meal_rate: 10,
      present_days: 20,
      meal_total: 200,
      overtime: 0,
      bonus: 0,
      deduction: 1300,
      gross: 6700,
      net: 5400,
      payment_status: 'unpaid',
      paid_at: null,
    };

    const existingRev: PayrollRevisionRun = {
      id: 'rev-1',
      company_id: PI_SG_ID,
      source_period_id: 'per-sg-final',
      revision_no: 1,
      revision_type: 'supplement',
      reason: 'Koreksi tunjangan pasca-finalisasi',
      status: 'draft',
      requested_by: 'user-p1',
      approved_by: null,
      approved_at: null,
      idempotency_key: 'REV-UNIT-1',
      total_delta_gross: 200,
      total_delta_deduction: 0,
      total_delta_net: 200,
      created_at: '2026-12-10T00:00:00Z',
      updated_at: '2026-12-10T00:00:00Z',
    };

    const existingBatch: PayrollBankBatch = {
      id: 'batch-1',
      company_id: PI_SG_ID,
      source_type: 'regular',
      source_id: 'per-sg-final',
      currency: 'SGD',
      row_count: 2,
      total_transfer_amount: 10800,
      csv_payload: 'mode,company_code\nSIMULATION_ONLY,PI-SG',
      payload_sha256: 'a'.repeat(64),
      simulation_only: true,
      idempotency_key: 'BANK-UNIT-1',
      generated_by: 'user-p1',
      created_at: '2026-12-10T00:00:00Z',
    };

    const offRun: PayrollOffcycleRun = {
      id: 'off-1',
      company_id: PI_SG_ID,
      run_type: 'thr',
      effective_date: '2026-12-20',
      status: 'draft',
      idempotency_key: 'THR-UNIT-1',
      note: 'Simulasi THR',
      total_gross: 6500,
      total_tax: 0,
      total_net: 6500,
      created_by: 'user-p1',
      finalized_by: null,
      finalized_at: null,
      created_at: '2026-12-10T00:00:00Z',
      updated_at: '2026-12-10T00:00:00Z',
    };

    listPayrollPeriodsMock.mockResolvedValue([draftPeriod, finalPeriod]);
    listPayrollRecordsByPeriodMock.mockResolvedValue([rec]);
    listPayrollStatutoryBreakdownsMock.mockResolvedValue([
      { ...SAMPLE_BREAKDOWN_SG, payroll_record_id: 'rec-sg-1', period_id: 'per-sg-draft' },
    ]);
    computePayrollPeriodStatutoryMock.mockResolvedValue({
      period_id: 'per-sg-draft',
      company_id: PI_SG_ID,
      records_computed: 1,
      attendance_locked_period_id: null,
      total_post_lock_adjustments_applied: 0,
      total_employee_statutory: 1300,
      total_employer_statutory: 1105,
    });
    listOffcycleRunsMock.mockResolvedValue([offRun]);
    generateThrOffcycleRunMock.mockResolvedValue({
      replayed: false,
      run_id: 'off-2',
      run_type: 'thr',
      status: 'draft',
      items_count: 1,
      total_gross: 6500,
      total_tax: 0,
      total_net: 6500,
    });
    listRevisionRunsMock.mockResolvedValue([existingRev]);
    approveAndFinalizeRevisionRunMock.mockRejectedValue(
      new Error(mapFriendlyError(new Error('SOD_VIOLATION'))),
    );
    listBankBatchesMock.mockResolvedValue([existingBatch]);

    render(
      <AuthContext.Provider value={makeAuth(CO_SG, 'admin')}>
        <MemoryRouter>
          <AdminPayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Bulan kalender selesai (Asia/Singapore)')).toBeInTheDocument();
    });

    // Zero hardcoded WITA or "simulasi akademik"
    expect(screen.queryByText(/simulasi akademik/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\(WITA\)/)).not.toBeInTheDocument();

    // Statutory breakdown rendered & compute button works
    expect(screen.getByText(/SG Statutory Sim \(CPF\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Hitung Prorata & Statutory/i }));
    await waitFor(() => {
      expect(computePayrollPeriodStatutoryMock).toHaveBeenCalledWith('per-sg-draft');
    });

    // Off-Cycle tab
    fireEvent.click(screen.getByRole('tab', { name: /Off-Cycle/i }));
    expect(screen.getByText(/Generate Off-Cycle THR Proporsional/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Generate draft THR/i }));
    await waitFor(() => {
      expect(generateThrOffcycleRunMock).toHaveBeenCalled();
    });

    // Controlled Revision tab + SoD error surfacing
    fireEvent.click(screen.getByRole('tab', { name: /Revisi Terkontrol/i }));
    expect(screen.getByText(/Segregation of Duties/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Setujui & Finalisasi \(SoD\)/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Segregation of Duties/i);
    });

    // Bank Batch CSV tab
    fireEvent.click(screen.getByRole('tab', { name: /Bank Batch CSV/i }));
    expect(screen.getByText(/BANK-UNIT-1/i)).toBeInTheDocument();
    expect(screen.getAllByText('SIMULATION_ONLY').length).toBeGreaterThanOrEqual(1);
  });

  it('renders EmployeePayrollPage with Prorata & PPh 21 TER / BPJS breakdown without akademik label', async () => {
    getMyPayslipsMock.mockResolvedValue([SAMPLE_SLIP_ID]);
    getMyStatutoryBreakdownMock.mockResolvedValue(SAMPLE_BREAKDOWN_ID);

    render(
      <AuthContext.Provider value={makeAuth(CO_HQ, 'employee')}>
        <MemoryRouter>
          <EmployeePayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Rincian Prorata & Statutory Simulasi/i)).toBeInTheDocument();
    });

    expect(screen.queryByText(/simulasi akademik/i)).not.toBeInTheDocument();
    expect(screen.getByText(/PPh 21 TER B/i)).toBeInTheDocument();
    expect(screen.getByText(/BPJS Kesehatan \(Karyawan\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Prorata: 31\/31 hr/i)).toBeInTheDocument();
  });
});
