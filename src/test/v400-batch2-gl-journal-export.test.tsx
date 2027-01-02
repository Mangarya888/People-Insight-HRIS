import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PayrollGlJournalTab } from '@/components/payroll/PayrollGlJournalTab';
import {
  buildPayrollGlCsv,
  PAYROLL_GL_CSV_HEADERS,
  sanitizeCsvFormulaText,
  type PayrollGlJournalResponse,
  type PayrollGlMapping,
} from '@/services/payrollGlService';
import type { PayrollPeriod } from '@/types/domain';

const {
  mockGetPayrollGlJournal,
  mockGetPayrollGlMappings,
  mockUpsertPayrollGlMapping,
  mockDownloadPayrollGlCsv,
} = vi.hoisted(() => ({
  mockGetPayrollGlJournal: vi.fn(),
  mockGetPayrollGlMappings: vi.fn(),
  mockUpsertPayrollGlMapping: vi.fn(),
  mockDownloadPayrollGlCsv: vi.fn(),
}));

vi.mock('@/services/payrollGlService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/payrollGlService')>();
  return {
    ...actual,
    getPayrollGlJournal: (...args: unknown[]) => mockGetPayrollGlJournal(...args),
    getPayrollGlMappings: (...args: unknown[]) => mockGetPayrollGlMappings(...args),
    upsertPayrollGlMapping: (...args: unknown[]) => mockUpsertPayrollGlMapping(...args),
    downloadPayrollGlCsv: (...args: unknown[]) => mockDownloadPayrollGlCsv(...args),
  };
});

const SAMPLE_IDR_JOURNAL: PayrollGlJournalResponse = {
  period_id: 'pp-hq-202607',
  company_id: 'co-hq',
  company_code: 'PI-HQ',
  period_code: '2026-07',
  period_start: '2026-07-01',
  period_end: '2026-07-31',
  journal_date: '2026-07-31',
  status: 'finalized',
  is_preview: false,
  currency: 'IDR',
  employee_count: 2,
  cost_center_count: 2,
  line_count: 8,
  total_debit: 23107246,
  total_credit: 23107246,
  imbalance: 0,
  is_balanced: true,
  lines: [
    {
      cost_center: 'CC-OPS',
      account_code: '5101',
      account_name: 'Beban Gaji Pokok',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Beban Gaji Pokok (CC-OPS)',
      debit: 10000000,
      credit: 0,
      employee_count: 1,
      line_categories: ['base_salary'],
    },
    {
      cost_center: 'CC-OPS',
      account_code: '5102',
      account_name: 'Beban Tunjangan',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Beban Tunjangan (CC-OPS)',
      debit: 1000000,
      credit: 0,
      employee_count: 1,
      line_categories: ['allowance'],
    },
    {
      cost_center: 'CC-OPS',
      account_code: '2101',
      account_name: 'Utang Gaji',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - Utang Gaji (CC-OPS)',
      debit: 0,
      credit: 10750000,
      employee_count: 1,
      line_categories: ['net_pay_payable'],
    },
    {
      cost_center: 'CC-OPS',
      account_code: '2104',
      account_name: 'Potongan Karyawan',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - Potongan Karyawan (CC-OPS)',
      debit: 0,
      credit: 250000,
      employee_count: 1,
      line_categories: ['custom_deduction'],
    },
    {
      cost_center: 'CC-RND',
      account_code: '5101',
      account_name: 'Beban Gaji Pokok',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Beban Gaji Pokok (CC-RND)',
      debit: 11000000,
      credit: 0,
      employee_count: 1,
      line_categories: ['base_salary'],
    },
    {
      cost_center: 'CC-RND',
      account_code: '5105',
      account_name: 'Beban BPJS Perusahaan',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Beban BPJS Perusahaan (CC-RND)',
      debit: 1107246,
      credit: 0,
      employee_count: 1,
      line_categories: ['bpjs_company'],
    },
    {
      cost_center: 'CC-RND',
      account_code: '2101',
      account_name: 'Utang Gaji',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - Utang Gaji (CC-RND)',
      debit: 0,
      credit: 10167098,
      employee_count: 1,
      line_categories: ['net_pay_payable'],
    },
    {
      cost_center: 'CC-RND',
      account_code: '2102',
      account_name: 'Utang PPh 21',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - Utang PPh 21 (CC-RND)',
      debit: 0,
      credit: 402479,
      employee_count: 1,
      line_categories: ['tax_pph21'],
    },
    {
      cost_center: 'CC-RND',
      account_code: '2103',
      account_name: 'Utang BPJS',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - Utang BPJS (CC-RND)',
      debit: 0,
      credit: 1537669,
      employee_count: 1,
      line_categories: ['bpjs_company_payable', 'bpjs_employee'],
    },
  ],
};

const SAMPLE_SGD_JOURNAL: PayrollGlJournalResponse = {
  period_id: 'pp-sg-202607',
  company_id: 'co-sg',
  company_code: 'PI-SG',
  period_code: '2026-07',
  period_start: '2026-07-01',
  period_end: '2026-07-31',
  journal_date: '2026-07-31',
  status: 'finalized',
  is_preview: false,
  currency: 'SGD',
  employee_count: 2,
  cost_center_count: 2,
  line_count: 9,
  total_debit: 10355,
  total_credit: 10355,
  imbalance: 0,
  is_balanced: true,
  lines: [
    {
      cost_center: 'CC-OPS-SG',
      account_code: '5101',
      account_name: 'Salaries Expense',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Salaries Expense (CC-OPS-SG)',
      debit: 3500,
      credit: 0,
      employee_count: 1,
      line_categories: ['base_salary'],
    },
    {
      cost_center: 'CC-OPS-SG',
      account_code: '5102',
      account_name: 'Allowances Expense',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Allowances Expense (CC-OPS-SG)',
      debit: 300,
      credit: 0,
      employee_count: 1,
      line_categories: ['allowance'],
    },
    {
      cost_center: 'CC-OPS-SG',
      account_code: '5105',
      account_name: 'Employer CPF Expense',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Employer CPF Expense (CC-OPS-SG)',
      debit: 646,
      credit: 0,
      employee_count: 1,
      line_categories: ['cpf_company'],
    },
    {
      cost_center: 'CC-OPS-SG',
      account_code: '2101',
      account_name: 'Net Pay Payable',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - Net Pay Payable (CC-OPS-SG)',
      debit: 0,
      credit: 2940,
      employee_count: 1,
      line_categories: ['net_pay_payable'],
    },
    {
      cost_center: 'CC-OPS-SG',
      account_code: '2104',
      account_name: 'CPF Payable',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - CPF Payable (CC-OPS-SG)',
      debit: 0,
      credit: 1406,
      employee_count: 1,
      line_categories: ['cpf_company_payable', 'cpf_employee'],
    },
    {
      cost_center: 'CC-OPS-SG',
      account_code: '2105',
      account_name: 'Employee Deductions Payable',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - Employee Deductions Payable (CC-OPS-SG)',
      debit: 0,
      credit: 100,
      employee_count: 1,
      line_categories: ['custom_deduction'],
    },
    {
      cost_center: 'CC-TECH-SG',
      account_code: '5101',
      account_name: 'Salaries Expense',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Salaries Expense (CC-TECH-SG)',
      debit: 4500,
      credit: 0,
      employee_count: 1,
      line_categories: ['base_salary'],
    },
    {
      cost_center: 'CC-TECH-SG',
      account_code: '5102',
      account_name: 'Allowances Expense',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Allowances Expense (CC-TECH-SG)',
      debit: 300,
      credit: 0,
      employee_count: 1,
      line_categories: ['allowance'],
    },
    {
      cost_center: 'CC-TECH-SG',
      account_code: '5104',
      account_name: 'Custom Earnings Expense',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Custom Earnings Expense (CC-TECH-SG)',
      debit: 250,
      credit: 0,
      employee_count: 1,
      line_categories: ['custom_earning'],
    },
    {
      cost_center: 'CC-TECH-SG',
      account_code: '5105',
      account_name: 'Employer CPF Expense',
      normal_side: 'debit',
      description: 'Payroll 2026-07 - Employer CPF Expense (CC-TECH-SG)',
      debit: 859,
      credit: 0,
      employee_count: 1,
      line_categories: ['cpf_company'],
    },
    {
      cost_center: 'CC-TECH-SG',
      account_code: '2101',
      account_name: 'Net Pay Payable',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - Net Pay Payable (CC-TECH-SG)',
      debit: 0,
      credit: 4040,
      employee_count: 1,
      line_categories: ['net_pay_payable'],
    },
    {
      cost_center: 'CC-TECH-SG',
      account_code: '2104',
      account_name: 'CPF Payable',
      normal_side: 'credit',
      description: 'Payroll 2026-07 - CPF Payable (CC-TECH-SG)',
      debit: 0,
      credit: 1869,
      employee_count: 1,
      line_categories: ['cpf_company_payable', 'cpf_employee'],
    },
  ],
};

const SAMPLE_MAPPINGS: PayrollGlMapping[] = [
  {
    id: 'map-1',
    company_id: 'co-hq',
    line_category: 'base_salary',
    component_code: '*',
    account_code: '5101',
    account_name: 'Beban Gaji Pokok',
    normal_side: 'debit',
    is_active: true,
    updated_by: null,
    created_at: '2026-07-01T00:00:00Z',
    updated_at: '2026-07-01T00:00:00Z',
  },
  {
    id: 'map-2',
    company_id: 'co-hq',
    line_category: 'net_pay_payable',
    component_code: '*',
    account_code: '2101',
    account_name: 'Utang Gaji',
    normal_side: 'credit',
    is_active: true,
    updated_by: null,
    created_at: '2026-07-01T00:00:00Z',
    updated_at: '2026-07-01T00:00:00Z',
  },
];

const SAMPLE_PERIOD: PayrollPeriod = {
  id: 'pp-hq-202607',
  period_start: '2026-07-01',
  period_end: '2026-07-31',
  status: 'finalized',
  finalized_by: 'u-admin',
  finalized_at: '2026-08-01T00:00:00Z',
  created_at: '2026-07-31T00:00:00Z',
  updated_at: '2026-08-01T00:00:00Z',
  approval_instance_id: null,
};

describe('v4.0.0 Batch 2 — Accounting GL Journal Export per Cost Center (ERP-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPayrollGlJournal.mockResolvedValue(SAMPLE_IDR_JOURNAL);
    mockGetPayrollGlMappings.mockResolvedValue(SAMPLE_MAPPINGS);
    mockUpsertPayrollGlMapping.mockResolvedValue({
      ...SAMPLE_MAPPINGS[0],
      account_code: '5110',
      account_name: 'Beban Gaji Pokok Produksi',
    });
    mockDownloadPayrollGlCsv.mockReturnValue('gl-journal-PI-HQ-2026-07.csv');
  });

  it('enforces migration 0049 security, RLS, IDR/SGD seeds, and 3 SECURITY DEFINER RPC contracts', () => {
    const sqlPath = resolve(
      process.cwd(),
      'supabase/migrations/0049_v400_gl_journal_export.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');

    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.payroll_gl_mappings/i);
    expect(sql).toMatch(/UNIQUE\s*\(company_id,\s*line_category,\s*component_code\)/i);
    expect(sql).toMatch(/ALTER TABLE public\.payroll_gl_mappings ENABLE ROW LEVEL SECURITY;/i);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.payroll_gl_mappings FROM PUBLIC, anon, authenticated;/i);

    // IDR & SGD default seeds
    expect(sql).toContain('Beban Gaji Pokok');
    expect(sql).toContain('Beban BPJS Perusahaan');
    expect(sql).toContain('Utang PPh 21');
    expect(sql).toContain('Utang BPJS');
    expect(sql).toContain('Salaries Expense');
    expect(sql).toContain('Employer CPF Expense');
    expect(sql).toContain('CPF Payable');
    expect(sql).toContain('Net Pay Payable');

    // 3 hardened SECURITY DEFINER RPCs with SET search_path = ''
    for (const fnName of [
      'get_payroll_gl_mappings',
      'upsert_payroll_gl_mapping',
      'get_payroll_gl_journal',
    ]) {
      expect(sql).toMatch(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fnName}\\b`, 'i'));
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fnName}\\([^)]*\\) FROM PUBLIC, anon;`, 'i'));
      expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fnName}\\([^)]*\\) TO authenticated;`, 'i'));
    }

    const searchPathMatches = sql.match(/SET search_path = ''/g) ?? [];
    expect(searchPathMatches.length).toBeGreaterThanOrEqual(3);
    expect(sql).toContain('public.employee_assignments');
    expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
  });

  it('maintains mathematical balance (Total Debit === Total Credit) for both IDR and SGD journals', () => {
    for (const journal of [SAMPLE_IDR_JOURNAL, SAMPLE_SGD_JOURNAL]) {
      const sumDebit = journal.lines.reduce((acc, row) => acc + row.debit, 0);
      const sumCredit = journal.lines.reduce((acc, row) => acc + row.credit, 0);
      expect(sumDebit).toBe(journal.total_debit);
      expect(sumCredit).toBe(journal.total_credit);
      expect(Math.abs(sumDebit - sumCredit)).toBeLessThanOrEqual(0.01);
      expect(journal.is_balanced).toBe(true);

      // Every individual cost center must also balance
      const byCostCenter = new Map<string, { debit: number; credit: number }>();
      for (const row of journal.lines) {
        const cur = byCostCenter.get(row.cost_center) ?? { debit: 0, credit: 0 };
        cur.debit += row.debit;
        cur.credit += row.credit;
        byCostCenter.set(row.cost_center, cur);
      }
      for (const [, totals] of byCostCenter) {
        expect(Math.abs(totals.debit - totals.credit)).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it('exports standard GL CSV format and neutralizes spreadsheet formula injection (= + - @)', () => {
    expect(sanitizeCsvFormulaText('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(sanitizeCsvFormulaText('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeCsvFormulaText('-1+1')).toBe("'-1+1");
    expect(sanitizeCsvFormulaText('@evil()')).toBe("'@evil()");
    expect(sanitizeCsvFormulaText('Beban Gaji Pokok')).toBe('Beban Gaji Pokok');

    const maliciousJournal: PayrollGlJournalResponse = {
      ...SAMPLE_SGD_JOURNAL,
      lines: [
        {
          cost_center: '=CC-HACK',
          account_code: '+5101',
          account_name: '@Salaries, "Exec"',
          normal_side: 'debit',
          description: '-cmd|calc',
          debit: 4500,
          credit: 0,
          employee_count: 1,
          line_categories: ['base_salary'],
        },
        {
          cost_center: '=CC-HACK',
          account_code: '2101',
          account_name: 'Net Pay Payable',
          normal_side: 'credit',
          description: 'Payroll 2026-07 - Net Pay Payable',
          debit: 0,
          credit: 4500,
          employee_count: 1,
          line_categories: ['net_pay_payable'],
        },
      ],
    };

    const csv = buildPayrollGlCsv(maliciousJournal);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(PAYROLL_GL_CSV_HEADERS.join(','));
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("'=CC-HACK");
    expect(lines[1]).toContain("'+5101");
    expect(lines[1]).toContain('"\'@Salaries, ""Exec"""');
    expect(lines[1]).toContain("'-cmd|calc");
    expect(lines[1]).toContain('GL-PI-SG-202607');
    expect(lines[1]).toContain(',4500.00,0.00,SGD');
  });

  it('renders balanced PayrollGlJournalTab UI, exports CSV, and edits GL mappings via accessible modal', async () => {
    const onError = vi.fn();
    const onToast = vi.fn();

    render(
      <PayrollGlJournalTab
        companyId="co-hq"
        period={SAMPLE_PERIOD}
        currency="IDR"
        canManagePayroll
        onError={onError}
        onToast={onToast}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Seimbang (Selisih 0)')).toBeInTheDocument();
    });
    expect(screen.getAllByText('CC-RND').length).toBeGreaterThan(0);
    expect(screen.getAllByText('CC-OPS').length).toBeGreaterThan(0);
    expect(screen.getByText('Beban BPJS Perusahaan')).toBeInTheDocument();

    // Filter by cost center
    fireEvent.change(screen.getByLabelText('Filter Cost Center Jurnal GL'), {
      target: { value: 'CC-RND' },
    });
    expect(screen.queryByText('Potongan Karyawan')).not.toBeInTheDocument();

    // Export CSV
    fireEvent.click(screen.getByRole('button', { name: /Ekspor Jurnal CSV/i }));
    expect(mockDownloadPayrollGlCsv).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenCalledWith(expect.stringContaining('gl-journal-PI-HQ-2026-07.csv'));

    // Open GL mapping modal & save
    const openModalBtn = screen.getByRole('button', { name: /Atur Pemetaan Akun/i });
    openModalBtn.focus();
    fireEvent.click(openModalBtn);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(mockGetPayrollGlMappings).toHaveBeenCalledWith('co-hq');

    fireEvent.change(screen.getByLabelText('Kode Akun GL'), { target: { value: '5110' } });
    fireEvent.change(screen.getByLabelText('Nama Akun GL'), {
      target: { value: 'Beban Gaji Pokok Produksi' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pemetaan/i }));

    await waitFor(() => {
      expect(mockUpsertPayrollGlMapping).toHaveBeenCalledWith(
        expect.objectContaining({
          companyId: 'co-hq',
          lineCategory: 'base_salary',
          accountCode: '5110',
          accountName: 'Beban Gaji Pokok Produksi',
          normalSide: 'debit',
        }),
      );
    });
    await waitFor(() => {
      expect(onToast).toHaveBeenCalledWith(expect.stringContaining('Pemetaan akun GL berhasil'));
      expect(screen.getByRole('button', { name: /Simpan Pemetaan/i })).not.toBeDisabled();
    });

    // Escape closes modal cleanly and returns focus to trigger button
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(openModalBtn);
  });

  it('shows Pratinjau Draft badge when period is not finalized', async () => {
    mockGetPayrollGlJournal.mockResolvedValueOnce({
      ...SAMPLE_SGD_JOURNAL,
      status: 'draft',
      is_preview: true,
    });

    render(
      <PayrollGlJournalTab
        companyId="co-sg"
        period={{ ...SAMPLE_PERIOD, id: 'pp-sg-draft', status: 'draft' }}
        currency="SGD"
        canManagePayroll={false}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Pratinjau Draft')).toBeInTheDocument();
    });
    expect(screen.getByText('Seimbang (Selisih 0)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Atur Pemetaan Akun/i })).not.toBeInTheDocument();
  });
});
