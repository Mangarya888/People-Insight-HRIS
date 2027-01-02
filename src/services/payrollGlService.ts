import { mapFriendlyError } from '@/lib/friendlyErrors';
import { requireSupabaseClient } from '@/lib/supabase';

export type GlNormalSide = 'debit' | 'credit';

export type GlLineCategory =
  | 'base_salary'
  | 'allowance'
  | 'overtime'
  | 'custom_earning'
  | 'bpjs_company'
  | 'cpf_company'
  | 'net_pay_payable'
  | 'tax_pph21'
  | 'bpjs_employee'
  | 'bpjs_company_payable'
  | 'cpf_employee'
  | 'cpf_company_payable'
  | 'custom_deduction';

export interface PayrollGlMapping {
  id: string;
  company_id: string;
  line_category: GlLineCategory;
  component_code: string;
  account_code: string;
  account_name: string;
  normal_side: GlNormalSide;
  is_active: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface UpsertPayrollGlMappingInput {
  companyId: string;
  lineCategory: GlLineCategory;
  componentCode?: string;
  accountCode: string;
  accountName: string;
  normalSide: GlNormalSide;
}

export interface PayrollGlJournalLine {
  cost_center: string;
  account_code: string;
  account_name: string;
  normal_side: GlNormalSide;
  description: string;
  debit: number;
  credit: number;
  employee_count: number;
  line_categories: string[];
}

export interface PayrollGlJournalResponse {
  period_id: string;
  company_id: string;
  company_code: string;
  period_code: string;
  period_start: string;
  period_end: string;
  journal_date: string;
  status: string;
  is_preview: boolean;
  currency: string;
  employee_count: number;
  cost_center_count: number;
  line_count: number;
  total_debit: number;
  total_credit: number;
  imbalance: number;
  is_balanced: boolean;
  lines: PayrollGlJournalLine[];
}

export const GL_CATEGORY_LABELS: Record<GlLineCategory, string> = {
  base_salary: 'Gaji Pokok',
  allowance: 'Tunjangan & Bonus',
  overtime: 'Lembur',
  custom_earning: 'Komponen Tambahan (Pendapatan)',
  bpjs_company: 'Beban BPJS Perusahaan (ID)',
  cpf_company: 'Employer CPF Expense (SG)',
  net_pay_payable: 'Utang Gaji Bersih (Net Pay)',
  tax_pph21: 'Utang PPh 21 (ID)',
  bpjs_employee: 'Utang BPJS Karyawan (ID)',
  bpjs_company_payable: 'Utang BPJS Perusahaan (ID)',
  cpf_employee: 'Employee CPF Payable (SG)',
  cpf_company_payable: 'Employer CPF Payable (SG)',
  custom_deduction: 'Potongan Karyawan / Kustom',
};

export const GL_CATEGORIES_IDR: GlLineCategory[] = [
  'base_salary',
  'allowance',
  'overtime',
  'custom_earning',
  'bpjs_company',
  'net_pay_payable',
  'tax_pph21',
  'bpjs_employee',
  'bpjs_company_payable',
  'custom_deduction',
];

export const GL_CATEGORIES_SGD: GlLineCategory[] = [
  'base_salary',
  'allowance',
  'overtime',
  'custom_earning',
  'cpf_company',
  'net_pay_payable',
  'cpf_employee',
  'cpf_company_payable',
  'custom_deduction',
];

export const PAYROLL_GL_CSV_HEADERS = [
  'journal_date',
  'reference_no',
  'period_code',
  'cost_center',
  'account_code',
  'account_name',
  'description',
  'debit',
  'credit',
  'currency',
] as const;

interface RawGlJournalLine {
  cost_center?: unknown;
  account_code?: unknown;
  account_name?: unknown;
  normal_side?: unknown;
  description?: unknown;
  debit?: unknown;
  credit?: unknown;
  employee_count?: unknown;
  line_categories?: unknown;
}

interface RawGlJournalPayload {
  period_id?: unknown;
  company_id?: unknown;
  company_code?: unknown;
  period_code?: unknown;
  period_start?: unknown;
  period_end?: unknown;
  journal_date?: unknown;
  status?: unknown;
  is_preview?: unknown;
  currency?: unknown;
  employee_count?: unknown;
  cost_center_count?: unknown;
  line_count?: unknown;
  total_debit?: unknown;
  total_credit?: unknown;
  imbalance?: unknown;
  is_balanced?: unknown;
  lines?: unknown;
}

function toFiniteNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toStringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

/**
 * Neutralize spreadsheet formula-injection payloads (=, +, -, @, leading tab/CR)
 * on untrusted or user-editable text cells before RFC-4180 CSV escaping.
 */
export function sanitizeCsvFormulaText(value: string): string {
  if (!value) return '';
  if (/^[\t\r\n]/.test(value) || /^[\t\r ]*[=+\-@]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatCsvNumber(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency.toUpperCase() === 'IDR') {
    return Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
  }
  return safe.toFixed(2);
}

export function buildPayrollGlReferenceNo(companyCode: string, periodCode: string): string {
  const cleanCompany = companyCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'PI';
  const cleanPeriod = periodCode.trim().replace(/[^0-9]/g, '') || '000000';
  return `GL-${cleanCompany}-${cleanPeriod}`;
}

export function buildPayrollGlCsv(journal: PayrollGlJournalResponse): string {
  const referenceNo = buildPayrollGlReferenceNo(journal.company_code, journal.period_code);
  const currency = (journal.currency || 'IDR').toUpperCase();
  const rows: string[] = [PAYROLL_GL_CSV_HEADERS.join(',')];

  for (const line of journal.lines) {
    const cells = [
      escapeCsvCell(sanitizeCsvFormulaText(journal.journal_date)),
      escapeCsvCell(sanitizeCsvFormulaText(referenceNo)),
      escapeCsvCell(sanitizeCsvFormulaText(journal.period_code)),
      escapeCsvCell(sanitizeCsvFormulaText(line.cost_center)),
      escapeCsvCell(sanitizeCsvFormulaText(line.account_code)),
      escapeCsvCell(sanitizeCsvFormulaText(line.account_name)),
      escapeCsvCell(sanitizeCsvFormulaText(line.description)),
      formatCsvNumber(line.debit, currency),
      formatCsvNumber(line.credit, currency),
      escapeCsvCell(sanitizeCsvFormulaText(currency)),
    ];
    rows.push(cells.join(','));
  }

  return rows.join('\r\n');
}

export function downloadPayrollGlCsv(journal: PayrollGlJournalResponse): string {
  const csvBody = buildPayrollGlCsv(journal);
  const cleanCode = (journal.company_code || 'PI').replace(/[^A-Za-z0-9_-]/g, '');
  const cleanPeriod = (journal.period_code || 'period').replace(/[^0-9-]/g, '');
  const filename = `gl-journal-${cleanCode}-${cleanPeriod}.csv`;

  const blob = new Blob([`\uFEFF${csvBody}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return filename;
}

export async function getPayrollGlMappings(companyId: string): Promise<PayrollGlMapping[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_payroll_gl_mappings', {
    p_company_id: companyId,
  });
  if (error) {
    throw new Error(mapFriendlyError(error.message));
  }
  return Array.isArray(data) ? (data as PayrollGlMapping[]) : [];
}

export async function upsertPayrollGlMapping(
  input: UpsertPayrollGlMappingInput,
): Promise<PayrollGlMapping> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('upsert_payroll_gl_mapping', {
    p_company_id: input.companyId,
    p_line_category: input.lineCategory,
    p_component_code: (input.componentCode ?? '*').trim() || '*',
    p_account_code: input.accountCode.trim().toUpperCase(),
    p_account_name: input.accountName.trim(),
    p_normal_side: input.normalSide,
  });
  if (error) {
    throw new Error(mapFriendlyError(error.message));
  }
  return data as PayrollGlMapping;
}

export async function getPayrollGlJournal(periodId: string): Promise<PayrollGlJournalResponse> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_payroll_gl_journal', {
    p_period_id: periodId,
  });
  if (error) {
    throw new Error(mapFriendlyError(error.message));
  }

  const raw = (data ?? {}) as RawGlJournalPayload;
  const rawLines = Array.isArray(raw.lines) ? (raw.lines as RawGlJournalLine[]) : [];
  const lines: PayrollGlJournalLine[] = rawLines.map((item) => ({
    cost_center: toStringValue(item.cost_center, 'GEN-000'),
    account_code: toStringValue(item.account_code, '5999'),
    account_name: toStringValue(item.account_name, 'Akun Payroll'),
    normal_side: item.normal_side === 'credit' ? 'credit' : 'debit',
    description: toStringValue(item.description),
    debit: toFiniteNumber(item.debit),
    credit: toFiniteNumber(item.credit),
    employee_count: Math.max(0, Math.round(toFiniteNumber(item.employee_count))),
    line_categories: Array.isArray(item.line_categories)
      ? item.line_categories.filter((c): c is string => typeof c === 'string')
      : [],
  }));

  const totalDebit = toFiniteNumber(raw.total_debit);
  const totalCredit = toFiniteNumber(raw.total_credit);
  const imbalance =
    raw.imbalance !== undefined
      ? toFiniteNumber(raw.imbalance)
      : Math.round(Math.abs(totalDebit - totalCredit) * 100) / 100;

  return {
    period_id: toStringValue(raw.period_id, periodId),
    company_id: toStringValue(raw.company_id),
    company_code: toStringValue(raw.company_code, 'PI'),
    period_code: toStringValue(raw.period_code),
    period_start: toStringValue(raw.period_start),
    period_end: toStringValue(raw.period_end),
    journal_date: toStringValue(raw.journal_date, toStringValue(raw.period_end)),
    status: toStringValue(raw.status, 'draft'),
    is_preview: Boolean(raw.is_preview),
    currency: toStringValue(raw.currency, 'IDR').toUpperCase(),
    employee_count: Math.max(0, Math.round(toFiniteNumber(raw.employee_count))),
    cost_center_count: Math.max(0, Math.round(toFiniteNumber(raw.cost_center_count))),
    line_count: Math.max(lines.length, Math.round(toFiniteNumber(raw.line_count))),
    total_debit: totalDebit,
    total_credit: totalCredit,
    imbalance,
    is_balanced:
      typeof raw.is_balanced === 'boolean' ? raw.is_balanced : imbalance <= 0.01,
    lines,
  };
}
