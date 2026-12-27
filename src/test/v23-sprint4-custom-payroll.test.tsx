import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomPayrollComponentsTab } from '@/features/payroll/components/CustomPayrollComponentsTab';
import { PayrollRecordInspector } from '@/features/payroll/components/PayrollRecordInspector';
import * as payrollService from '@/features/payroll/payrollService';
import { buildPayslipPdfDoc } from '@/features/payroll/payslipPdf';
import type {
  Department,
  Employee,
  EmployeeCustomPayrollComponent,
  EmployeePayslip,
  PayrollComponentDefinition,
  PayrollPeriod,
  PayrollRecord,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

const rpcMock = vi.fn();
const fromMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  requireSupabaseClient: () => ({
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: (...args: unknown[]) => fromMock(...args),
  }),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const DEPT_SALES_ID = '00000000-0000-4000-8000-000000000101';

const SAMPLE_DEPARTMENTS: Department[] = [
  {
    id: DEPT_SALES_ID,
    code: 'SLS',
    name: 'Sales & Commercial',
    is_active: true,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
];

const SAMPLE_EMPLOYEES: Employee[] = [
  {
    id: 'emp-1',
    company_id: CO_HQ_ID,
    profile_id: 'prof-1',
    employee_code: 'PI-001',
    full_name: 'Andi Pratama',
    department_id: DEPT_SALES_ID,
    manager_id: null,
    position: 'Account Executive',
    hire_date: '2025-01-02',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-02T00:00:00Z',
    updated_at: '2025-01-02T00:00:00Z',
  },
  {
    id: 'emp-2',
    company_id: CO_HQ_ID,
    profile_id: 'prof-2',
    employee_code: 'PI-002',
    full_name: 'Siti Rahmawati',
    department_id: DEPT_SALES_ID,
    manager_id: 'emp-1',
    position: 'Sales Specialist',
    hire_date: '2025-02-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-02-01T00:00:00Z',
    updated_at: '2025-02-01T00:00:00Z',
  },
];

const DEF_KOMISI: PayrollComponentDefinition = {
  id: 'def-komisi',
  company_id: CO_HQ_ID,
  code: 'KOMISI_SALES',
  name: 'Komisi Penjualan',
  category: 'earning',
  calc_mode: 'one_time',
  is_taxable: true,
  is_bpjs_basis: false,
  is_active: true,
  created_at: '2026-08-01T00:00:00Z',
  updated_at: '2026-08-01T00:00:00Z',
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
  created_at: '2026-08-01T00:00:00Z',
  updated_at: '2026-08-01T00:00:00Z',
};

const DEF_SUBSIDI: PayrollComponentDefinition = {
  id: 'def-subsidi',
  company_id: CO_HQ_ID,
  code: 'SUBSIDI_NONPAJAK',
  name: 'Subsidi Non-Pajak',
  category: 'earning',
  calc_mode: 'fixed',
  is_taxable: false,
  is_bpjs_basis: false,
  is_active: true,
  created_at: '2026-08-01T00:00:00Z',
  updated_at: '2026-08-01T00:00:00Z',
};

const SAMPLE_ASSIGNMENTS: EmployeeCustomPayrollComponent[] = [
  {
    id: 'assign-1',
    company_id: CO_HQ_ID,
    employee_id: 'emp-1',
    component_definition_id: 'def-kasbon',
    amount: 500_000,
    effective_from: null,
    effective_to: null,
    target_period_start: '2026-09-01',
    note: 'Cicilan 1/2',
    created_at: '2026-08-20T00:00:00Z',
    updated_at: '2026-08-20T00:00:00Z',
    employee: {
      id: 'emp-1',
      employee_code: 'PI-001',
      full_name: 'Andi Pratama',
      department_id: DEPT_SALES_ID,
    },
    component_definition: DEF_KASBON,
  },
];

const SAMPLE_LINE_ITEMS: PayrollRecordLineItem[] = [
  {
    id: 'li-1',
    company_id: CO_HQ_ID,
    payroll_record_id: 'rec-1',
    component_definition_id: 'def-komisi',
    code: 'KOMISI_SALES',
    name: 'Komisi Penjualan',
    category: 'earning',
    calc_mode: 'one_time',
    is_taxable: true,
    is_bpjs_basis: false,
    quantity: 1,
    unit_amount: 1_500_000,
    total_amount: 1_500_000,
    created_at: '2026-10-01T00:00:00Z',
  },
  {
    id: 'li-2',
    company_id: CO_HQ_ID,
    payroll_record_id: 'rec-1',
    component_definition_id: 'def-subsidi',
    code: 'SUBSIDI_NONPAJAK',
    name: 'Subsidi Non-Pajak',
    category: 'earning',
    calc_mode: 'fixed',
    is_taxable: false,
    is_bpjs_basis: false,
    quantity: 1,
    unit_amount: 250_000,
    total_amount: 250_000,
    created_at: '2026-10-01T00:00:00Z',
  },
  {
    id: 'li-3',
    company_id: CO_HQ_ID,
    payroll_record_id: 'rec-1',
    component_definition_id: 'def-kasbon',
    code: 'POT_KASBON',
    name: 'Potongan Kasbon',
    category: 'deduction',
    calc_mode: 'one_time',
    is_taxable: false,
    is_bpjs_basis: false,
    quantity: 1,
    unit_amount: 500_000,
    total_amount: 500_000,
    created_at: '2026-10-01T00:00:00Z',
  },
];

const SAMPLE_PERIOD: PayrollPeriod = {
  id: 'per-1',
  company_id: CO_HQ_ID,
  period_start: '2026-09-01',
  period_end: '2026-09-30',
  status: 'draft',
  approval_instance_id: null,
  finalized_by: null,
  finalized_at: null,
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-01T00:00:00Z',
};

const SAMPLE_RECORD: PayrollRecord = {
  id: 'rec-1',
  period_id: 'per-1',
  employee_id: 'emp-1',
  employee_code_snapshot: 'PI-001',
  name_snapshot: 'Andi Pratama',
  department_id: DEPT_SALES_ID,
  department_name_snapshot: 'Sales & Commercial',
  base_salary: 8_000_000,
  fixed_allowance: 1_000_000,
  meal_rate: 25_000,
  present_days: 20,
  meal_total: 500_000,
  overtime_auto: 0,
  overtime_manual_adjustment: 0,
  overtime: 0,
  custom_earning_total: 1_750_000,
  custom_deduction_total: 500_000,
  statutory_deduction_total: 750_000,
  tax_allowance_total: 0,
  manual_bonus: 0,
  manual_deduction: 0,
  bonus: 1_750_000,
  deduction: 1_250_000,
  gross: 11_250_000,
  net: 10_000_000,
  payment_status: 'unpaid',
  paid_at: null,
};

const SAMPLE_BREAKDOWN: PayrollStatutoryBreakdown = {
  id: 'psb-1',
  company_id: CO_HQ_ID,
  period_id: 'per-1',
  payroll_record_id: 'rec-1',
  employee_id: 'emp-1',
  prorata_factor: 1,
  active_contract_days: 30,
  total_period_days: 30,
  prorated_base_salary: 8_000_000,
  prorated_fixed_allowance: 1_000_000,
  attendance_locked_period_id: null,
  post_lock_adjustments_applied: 0,
  country_code: 'ID',
  ter_category: 'A',
  tax_rate_pct: 3.5,
  pph21_amount: 390_000,
  bpjs_kes_employee: 90_000,
  bpjs_kes_employer: 360_000,
  bpjs_tk_jht_employee: 180_000,
  bpjs_tk_jht_employer: 333_000,
  bpjs_tk_jp_employee: 90_000,
  bpjs_tk_jp_employer: 180_000,
  bpjs_tk_jkk_employer: 21_600,
  bpjs_tk_jkm_employer: 27_000,
  sg_cpf_employee: 0,
  sg_cpf_employer: 0,
  total_employee_statutory: 750_000,
  total_employer_statutory: 921_600,
};

describe('v2.3 Sprint 4 — Custom Payroll Components, Bulk Assign & Itemized Payslip PDF', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls all 5 migration 0037 custom payroll RPCs with exact parameter names and values', async () => {
    rpcMock.mockResolvedValueOnce({ data: DEF_KOMISI, error: null });
    const def = await payrollService.upsertPayrollComponentDefinition({
      code: 'komisi_sales',
      name: 'Komisi Penjualan',
      category: 'earning',
      calcMode: 'one_time',
      isTaxable: true,
      isBpjsBasis: false,
      isActive: true,
    });
    expect(def.code).toBe('KOMISI_SALES');
    expect(rpcMock).toHaveBeenCalledWith('admin_upsert_payroll_component_definition', {
      p_id: null,
      p_code: 'KOMISI_SALES',
      p_name: 'Komisi Penjualan',
      p_category: 'earning',
      p_calc_mode: 'one_time',
      p_is_taxable: true,
      p_is_bpjs_basis: false,
      p_is_active: true,
    });

    rpcMock.mockResolvedValueOnce({ data: { ...DEF_KOMISI, is_active: false }, error: null });
    await payrollService.togglePayrollComponentDefinition('def-komisi', false);
    expect(rpcMock).toHaveBeenCalledWith('admin_toggle_payroll_component_definition', {
      p_id: 'def-komisi',
      p_is_active: false,
    });

    rpcMock.mockResolvedValueOnce({
      data: { assigned: 2, updated: 0, skipped: 0 },
      error: null,
    });
    const bulkRes = await payrollService.bulkAssignCustomPayrollComponent({
      componentDefinitionId: 'def-komisi',
      departmentId: DEPT_SALES_ID,
      amount: 1_500_000,
      targetPeriodStart: '2026-09-01',
      note: 'Bonus Q3',
    });
    expect(bulkRes).toEqual({ assigned: 2, updated: 0, skipped: 0 });
    expect(rpcMock).toHaveBeenCalledWith('admin_bulk_assign_custom_payroll_component', {
      p_component_definition_id: 'def-komisi',
      p_employee_ids: null,
      p_department_id: DEPT_SALES_ID,
      p_amount: 1_500_000,
      p_effective_from: null,
      p_effective_to: null,
      p_target_period_start: '2026-09-01',
      p_note: 'Bonus Q3',
    });

    rpcMock.mockResolvedValueOnce({
      data: { deleted: true, id: 'assign-1' },
      error: null,
    });
    const delRes = await payrollService.deleteEmployeeCustomPayrollComponent('assign-1');
    expect(delRes).toEqual({ deleted: true, id: 'assign-1' });
    expect(rpcMock).toHaveBeenCalledWith('admin_delete_employee_custom_payroll_component', {
      p_id: 'assign-1',
    });

    rpcMock.mockResolvedValueOnce({ data: SAMPLE_LINE_ITEMS, error: null });
    const items = await payrollService.getPayrollRecordLineItems('rec-1');
    expect(items).toHaveLength(3);
    expect(rpcMock).toHaveBeenCalledWith('get_payroll_record_line_items', {
      p_payroll_record_id: 'rec-1',
    });
  });

  it('CustomPayrollComponentsTab fills 1-click presets accurately, converts one_time YYYY-MM to YYYY-MM-01, and renders bulk assign summary', async () => {
    const onReload = vi.fn().mockResolvedValue(undefined);
    const onError = vi.fn();
    const onToast = vi.fn();

    render(
      <CustomPayrollComponentsTab
        definitions={[DEF_KOMISI, DEF_KASBON, DEF_SUBSIDI]}
        assignments={SAMPLE_ASSIGNMENTS}
        employees={SAMPLE_EMPLOYEES}
        departments={SAMPLE_DEPARTMENTS}
        activeCurrency="IDR"
        onReload={onReload}
        onError={onError}
        onToast={onToast}
      />,
    );

    // 1. Open Add Component modal and test 1-click presets (Tunjangan Jabatan & Potongan Kasbon)
    fireEvent.click(screen.getByRole('button', { name: /Tambah Komponen/i }));
    const dialog = screen.getByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Tunjangan Jabatan' }));
    expect((within(dialog).getByLabelText(/Kode komponen/i) as HTMLInputElement).value).toBe(
      'TUNJ_JABATAN',
    );
    expect((within(dialog).getByLabelText(/Nama komponen/i) as HTMLInputElement).value).toBe(
      'Tunjangan Jabatan',
    );
    expect((within(dialog).getByLabelText(/Kategori/i) as HTMLSelectElement).value).toBe(
      'earning',
    );
    expect((within(dialog).getByLabelText(/Mode hitung/i) as HTMLSelectElement).value).toBe(
      'fixed',
    );
    expect((within(dialog).getByLabelText(/Objek PPh 21/i) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByLabelText(/Basis BPJS/i) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Potongan Kasbon' }));
    expect((within(dialog).getByLabelText(/Kode komponen/i) as HTMLInputElement).value).toBe(
      'POT_KASBON',
    );
    expect((within(dialog).getByLabelText(/Kategori/i) as HTMLSelectElement).value).toBe(
      'deduction',
    );
    expect((within(dialog).getByLabelText(/Mode hitung/i) as HTMLSelectElement).value).toBe(
      'one_time',
    );
    expect((within(dialog).getByLabelText(/Objek PPh 21/i) as HTMLInputElement).checked).toBe(
      false,
    );
    expect((within(dialog).getByLabelText(/Basis BPJS/i) as HTMLInputElement).checked).toBe(false);

    // Close modal
    fireEvent.click(within(dialog).getByRole('button', { name: /Batal/i }));

    // 2. Bulk Assign one_time component (Komisi Penjualan) with month 2026-09 -> target_period_start: '2026-09-01'
    fireEvent.change(screen.getByLabelText(/Komponen kustom aktif/i), {
      target: { value: 'def-komisi' },
    });
    fireEvent.change(screen.getByLabelText(/Departemen target/i), {
      target: { value: DEPT_SALES_ID },
    });
    fireEvent.change(screen.getByLabelText(/Nominal komponen/i), {
      target: { value: '1500000' },
    });
    fireEvent.change(screen.getByLabelText(/Bulan periode/i), {
      target: { value: '2026-09' },
    });

    rpcMock.mockResolvedValueOnce({
      data: { assigned: 2, updated: 1, skipped: 0 },
      error: null,
    });

    fireEvent.click(screen.getByRole('button', { name: /Terapkan Massal/i }));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'admin_bulk_assign_custom_payroll_component',
        expect.objectContaining({
          p_component_definition_id: 'def-komisi',
          p_department_id: DEPT_SALES_ID,
          p_employee_ids: null,
          p_amount: 1_500_000,
          p_effective_from: null,
          p_effective_to: null,
          p_target_period_start: '2026-09-01',
        }),
      );
    });

    expect(screen.getByText(/Ditambahkan: 2/i)).toBeInTheDocument();
    expect(screen.getByText(/Diperbarui: 1/i)).toBeInTheDocument();
    expect(screen.getByText(/Dilewati: 0/i)).toBeInTheDocument();
    expect(onReload).toHaveBeenCalled();
  });

  it('PayrollRecordInspector loads and renders Rincian Komponen Kustom (Komisi Penjualan & Potongan Kasbon)', async () => {
    rpcMock.mockResolvedValueOnce({ data: SAMPLE_LINE_ITEMS, error: null });

    render(
      <PayrollRecordInspector
        selectedPeriod={SAMPLE_PERIOD}
        selectedRecord={SAMPLE_RECORD}
        selectedBreakdown={SAMPLE_BREAKDOWN}
        activeCurrency="IDR"
        canManagePayroll={true}
        canApprovePayroll={true}
        onDraftUpdated={vi.fn().mockResolvedValue(undefined)}
        onMarkPaid={vi.fn().mockResolvedValue(undefined)}
        onOpenPreview={vi.fn()}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Rincian Komponen Kustom/i)).toBeInTheDocument();
    });

    expect(screen.getByText('Komisi Penjualan')).toBeInTheDocument();
    expect(screen.getByText('Subsidi Non-Pajak')).toBeInTheDocument();
    expect(screen.getByText('Potongan Kasbon')).toBeInTheDocument();
    expect(screen.getByText('Non-Pajak')).toBeInTheDocument();
    expect(screen.getByText(/terpisah dari potongan wajib/i)).toBeInTheDocument();
  });

  it('CustomPayrollComponentsTab deletes an assignment via accessible Modal confirmation without window.confirm', async () => {
    const onReload = vi.fn().mockResolvedValue(undefined);
    const confirmSpy = vi.spyOn(window, 'confirm');

    render(
      <CustomPayrollComponentsTab
        definitions={[DEF_KASBON]}
        assignments={SAMPLE_ASSIGNMENTS}
        employees={SAMPLE_EMPLOYEES}
        departments={SAMPLE_DEPARTMENTS}
        activeCurrency="IDR"
        onReload={onReload}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Hapus penugasan Potongan Kasbon/i }));
    const confirmDialog = screen.getByRole('dialog');
    expect(within(confirmDialog).getByText(/Hapus Penugasan Komponen Kustom/i)).toBeInTheDocument();

    rpcMock.mockResolvedValueOnce({ data: { deleted: true, id: 'assign-1' }, error: null });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Ya, Hapus/i }));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('admin_delete_employee_custom_payroll_component', {
        p_id: 'assign-1',
      });
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(onReload).toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('payslipPdf builds clean historical PDF when lineItems=[] and itemized PDF when lineItems contains custom earnings & deductions', () => {
    const slip: EmployeePayslip = {
      id: 'rec-1',
      period_id: 'per-1',
      period_start: '2026-09-01',
      period_end: '2026-09-30',
      finalized_at: '2026-10-02T00:00:00Z',
      employee_code_snapshot: 'PI-001',
      name_snapshot: 'Andi Pratama',
      department_name_snapshot: 'Sales & Commercial',
      base_salary: 8_000_000,
      fixed_allowance: 1_000_000,
      meal_rate: 25_000,
      present_days: 20,
      meal_total: 500_000,
      overtime: 0,
      bonus: 1_750_000,
      deduction: 1_250_000,
      gross: 11_250_000,
      net: 10_000_000,
      payment_status: 'paid',
      paid_at: '2026-10-03T00:00:00Z',
    };

    const legacyDoc = buildPayslipPdfDoc(slip, 'IDR', SAMPLE_BREAKDOWN, []);
    expect(legacyDoc.output('datauristring')).toContain('data:application/pdf');
    const legacyPages = (legacyDoc as unknown as { internal: { pages: string[][] } }).internal.pages
      .flat()
      .join('\n');
    expect(legacyPages).toContain('Bonus / Tunjangan Tambahan');
    expect(legacyPages).not.toContain('Komisi Penjualan');
    expect(legacyPages).not.toContain('Potongan Kasbon');

    const itemizedDoc = buildPayslipPdfDoc(slip, 'IDR', SAMPLE_BREAKDOWN, SAMPLE_LINE_ITEMS);
    expect(itemizedDoc.output('datauristring')).toContain('data:application/pdf');
    const itemizedPages = (
      itemizedDoc as unknown as { internal: { pages: string[][] } }
    ).internal.pages
      .flat()
      .join('\n');
    expect(itemizedPages).toContain('Komisi Penjualan');
    expect(itemizedPages).toContain('Subsidi Non-Pajak');
    expect(itemizedPages).toContain('Non-Pajak');
    expect(itemizedPages).toContain('Potongan Kasbon');
    expect(itemizedPages).toContain('PPh 21 TER');
    expect(itemizedPages).not.toContain('Potongan Lainnya');
  });
});
