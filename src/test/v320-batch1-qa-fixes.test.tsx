import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANALYTICS_REVERSED_DATE_MSG,
  isAnalyticsDateRangeValid,
} from '@/features/analytics/analyticsBiHelpers';
import { CustomPayrollComponentsTab } from '@/features/payroll/components/CustomPayrollComponentsTab';
import {
  CUSTOM_PAYROLL_POSITIVE_MSG,
  isCustomAssignmentPeriodLocked,
  sanitizeCustomPayrollAmountInput,
  validateCustomPayrollAmount,
} from '@/features/payroll/components/payrollHelpers';
import type {
  Department,
  Employee,
  EmployeeCustomPayrollComponent,
  PayrollComponentDefinition,
  PayrollPeriod,
} from '@/types/domain';

const {
  bulkAssignMock,
  deleteAssignMock,
  mockGetHrAnalytics,
  mockGetHrReport,
  mockListDepartments,
} = vi.hoisted(() => ({
  bulkAssignMock: vi.fn(),
  deleteAssignMock: vi.fn(),
  mockGetHrAnalytics: vi.fn(),
  mockGetHrReport: vi.fn(),
  mockListDepartments: vi.fn(),
}));

vi.mock('@/features/payroll/payrollService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/payroll/payrollService')>();
  return {
    ...actual,
    bulkAssignCustomPayrollComponent: (...args: unknown[]) => bulkAssignMock(...args),
    deleteEmployeeCustomPayrollComponent: (...args: unknown[]) => deleteAssignMock(...args),
  };
});

vi.mock('@/features/auth/useAuth', () => ({
  useAuth: () => ({
    loading: false,
    permissionsLoading: false,
    switchingCompany: false,
    activeCompanyId: 'comp-hq',
    companies: [
      {
        id: 'comp-hq',
        code: 'PI-HQ',
        display_name: 'PeopleInsight HQ',
        legal_name: 'PT PeopleInsight HQ',
        currency: 'IDR',
        timezone: 'Asia/Makassar',
        country_code: 'ID',
        is_active: true,
        is_default: true,
        enable_enterprise_approval_engine: true,
      },
    ],
    context: {
      user_id: 'u-admin',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Admin HR',
    },
    permissions: {
      is_super_admin: true,
      is_suspended: false,
      permissions: ['attendance.view', 'attendance.manage', 'reports.export', 'employee.view'],
      company_permissions: {},
      department_ids: [],
    },
    switchCompany: vi.fn(),
    signOut: vi.fn(),
  }),
}));

vi.mock('@/features/rbac/usePermission', () => ({
  usePermission: () => ({ allowed: true, loading: false }),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: (...args: unknown[]) => mockGetHrAnalytics(...args),
  getHrReport: (...args: unknown[]) => mockGetHrReport(...args),
  logReportExport: vi.fn().mockResolvedValue(undefined),
  refreshAttendanceFacts: vi.fn().mockResolvedValue({ rows_written: 0 }),
}));

vi.mock('@/features/analytics/contractRadarService', () => ({
  listExpiringContractsRadar: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: (...args: unknown[]) => mockListDepartments(...args),
}));

vi.mock('@/app/layouts/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';

const DEPT_OPS: Department = {
  id: 'dept-ops',
  code: 'OPS',
  name: 'Operations',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const EMP_AYU: Employee = {
  id: 'emp-ayu',
  employee_code: 'SIM-004',
  full_name: 'Ayu Lestari',
  department_id: 'dept-ops',
  position: 'Supervisor',
  hire_date: '2025-01-01',
  end_date: null,
  employment_type: 'permanent',
  status: 'active',
  profile_id: null,
  manager_id: null,
  phone: null,
  address: null,
  birth_date: null,
  emergency_contact: null,
  nik_demo: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const DEF_TUNJ: PayrollComponentDefinition = {
  id: 'def-tunj',
  company_id: 'comp-hq',
  code: 'TUNJ_JABATAN',
  name: 'Tunjangan Jabatan',
  category: 'earning',
  calc_mode: 'fixed',
  is_taxable: true,
  is_bpjs_basis: true,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const DEF_KASBON: PayrollComponentDefinition = {
  id: 'def-kasbon',
  company_id: 'comp-hq',
  code: 'POT_KASBON',
  name: 'Potongan Kasbon',
  category: 'deduction',
  calc_mode: 'one_time',
  is_taxable: false,
  is_bpjs_basis: false,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const PERIODS_FIXTURE: PayrollPeriod[] = [
  {
    id: 'per-2026-07',
    company_id: 'comp-hq',
    period_start: '2026-07-01',
    period_end: '2026-07-31',
    status: 'finalized',
    finalized_by: 'u-admin',
    finalized_at: '2026-08-01T00:00:00Z',
    created_at: '2026-07-31T00:00:00Z',
    updated_at: '2026-08-01T00:00:00Z',
  },
  {
    id: 'per-2026-08',
    company_id: 'comp-hq',
    period_start: '2026-08-01',
    period_end: '2026-08-31',
    status: 'draft',
    finalized_by: null,
    finalized_at: null,
    created_at: '2026-08-31T00:00:00Z',
    updated_at: '2026-08-31T00:00:00Z',
  },
];

describe('v3.2.0 Batch 1 — Bug & Trust Patch Regression Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListDepartments.mockResolvedValue([DEPT_OPS]);
    mockGetHrAnalytics.mockResolvedValue({
      currency: 'IDR',
      kpis: {
        active_employees: 5,
        attendance_rate_pct: 95,
        late_count: 1,
        pending_leaves: 0,
        finalized_payroll_total: 0,
      },
      status_distribution: [],
      weekly_trend: [],
      late_by_department: [],
      monthly_payroll: [],
    });
    mockGetHrReport.mockResolvedValue([]);
  });

  describe('[QA-HIGH-01] Strict Custom Payroll Amount Validation', () => {
    it('rejects negative input without silently stripping minus sign, rejects 0, and enforces IDR/SGD caps', () => {
      const negSanitized = sanitizeCustomPayrollAmountInput('-50000');
      expect(negSanitized.display).toBe('-50000');
      expect(negSanitized.error).toBe(CUSTOM_PAYROLL_POSITIVE_MSG);

      const negValidated = validateCustomPayrollAmount('-50000', 'IDR');
      expect(negValidated.error).toBe(CUSTOM_PAYROLL_POSITIVE_MSG);

      const zeroValidated = validateCustomPayrollAmount('0', 'IDR');
      expect(zeroValidated.error).toBe(CUSTOM_PAYROLL_POSITIVE_MSG);

      const hugeIdr = validateCustomPayrollAmount('999.999.999.999.999', 'IDR');
      expect(hugeIdr.error).toMatch(/melebihi batas maksimal/i);

      const validMaxIdr = validateCustomPayrollAmount('10.000.000.000', 'IDR');
      expect(validMaxIdr.error).toBeNull();
      expect(validMaxIdr.value).toBe(10_000_000_000);
      expect(validMaxIdr.requiresHighAmountConfirm).toBe(true);

      const overCapSgd = validateCustomPayrollAmount('1.000.001', 'SGD');
      expect(overCapSgd.error).toMatch(/melebihi batas maksimal/i);

      const highSgd = validateCustomPayrollAmount('15.000', 'SGD');
      expect(highSgd.error).toBeNull();
      expect(highSgd.requiresHighAmountConfirm).toBe(true);

      const normalIdr = validateCustomPayrollAmount('500.000', 'IDR');
      expect(normalIdr.error).toBeNull();
      expect(normalIdr.requiresHighAmountConfirm).toBe(false);
    });

    it('blocks negative/zero/over-cap submit in CustomPayrollComponentsTab and requires confirmation modal above Rp100.000.000', async () => {
      const onError = vi.fn();
      const onReload = vi.fn().mockResolvedValue(undefined);
      bulkAssignMock.mockResolvedValue({ assigned: 1, updated: 0, skipped: 0 });

      render(
        <CustomPayrollComponentsTab
          definitions={[DEF_TUNJ]}
          assignments={[]}
          periods={PERIODS_FIXTURE}
          employees={[EMP_AYU]}
          departments={[DEPT_OPS]}
          activeCurrency="IDR"
          onReload={onReload}
          onError={onError}
          onToast={vi.fn()}
        />,
      );

      fireEvent.change(screen.getByLabelText(/Komponen kustom aktif/i), {
        target: { value: 'def-tunj' },
      });
      fireEvent.change(screen.getByLabelText(/Departemen target/i), {
        target: { value: 'dept-ops' },
      });

      const amountInput = screen.getByLabelText(/Nominal komponen/i) as HTMLInputElement;
      const submitBtn = screen.getByRole('button', { name: /Terapkan Massal/i });

      // Negative value is preserved verbatim and blocks RPC
      fireEvent.change(amountInput, { target: { value: '-50000' } });
      expect(amountInput.value).toBe('-50000');
      expect(screen.getByText(CUSTOM_PAYROLL_POSITIVE_MSG)).toBeInTheDocument();
      fireEvent.click(submitBtn);
      expect(bulkAssignMock).not.toHaveBeenCalled();

      // Zero value blocks RPC
      fireEvent.change(amountInput, { target: { value: '0' } });
      fireEvent.click(submitBtn);
      expect(bulkAssignMock).not.toHaveBeenCalled();

      // Extreme value (999 trillion) blocks RPC
      fireEvent.change(amountInput, { target: { value: '999999999999999' } });
      fireEvent.click(submitBtn);
      expect(bulkAssignMock).not.toHaveBeenCalled();

      // High value > 100.000.000 opens confirmation modal first
      fireEvent.change(amountInput, { target: { value: '150000000' } });
      fireEvent.click(submitBtn);
      expect(bulkAssignMock).not.toHaveBeenCalled();

      const confirmDialog = await screen.findByRole('dialog');
      expect(within(confirmDialog).getByText(/Konfirmasi Nominal Besar/i)).toBeInTheDocument();

      fireEvent.click(within(confirmDialog).getByRole('button', { name: /Ya, Terapkan Nominal Ini/i }));
      await waitFor(() => {
        expect(bulkAssignMock).toHaveBeenCalledWith(
          expect.objectContaining({
            componentDefinitionId: 'def-tunj',
            amount: 150_000_000,
          }),
        );
      });
    });

    it('migration 0045 hardens admin_bulk_assign_custom_payroll_component with SET search_path = ""', () => {
      const sql = readFileSync(
        resolve(process.cwd(), 'supabase/migrations/0045_v320_custom_payroll_amount_cap.sql'),
        'utf8',
      );
      expect(sql).toContain("SET search_path = ''");
      expect(sql).toContain('SECURITY DEFINER');
      expect(sql).toContain('10000000000');
      expect(sql).toContain('1000000');
      expect(sql).toContain('REVOKE ALL ON FUNCTION');
      expect(sql).toContain('GRANT EXECUTE ON FUNCTION');
    });
  });

  describe('[QA-MED-04] Lock Delete Action on Finalized/Paid Custom Payroll Assignments', () => {
    it('disables Hapus and shows Terkunci (Final) for finalized period assignments', () => {
      const lockedAssign: EmployeeCustomPayrollComponent = {
        id: 'assign-final',
        company_id: 'comp-hq',
        employee_id: 'emp-ayu',
        component_definition_id: 'def-kasbon',
        amount: 250_000,
        effective_from: null,
        effective_to: null,
        target_period_start: '2026-07-01',
        note: 'Kasbon Jul 2026',
        created_at: '2026-07-01T00:00:00Z',
        updated_at: '2026-07-01T00:00:00Z',
        employee: { id: 'emp-ayu', employee_code: 'SIM-004', full_name: 'Ayu Lestari' },
        component_definition: DEF_KASBON,
      };
      const draftAssign: EmployeeCustomPayrollComponent = {
        ...lockedAssign,
        id: 'assign-draft',
        target_period_start: '2026-08-01',
      };

      expect(isCustomAssignmentPeriodLocked(lockedAssign, PERIODS_FIXTURE)).toBe(true);
      expect(isCustomAssignmentPeriodLocked(draftAssign, PERIODS_FIXTURE)).toBe(false);

      render(
        <CustomPayrollComponentsTab
          definitions={[DEF_KASBON]}
          assignments={[lockedAssign, draftAssign]}
          periods={PERIODS_FIXTURE}
          employees={[EMP_AYU]}
          departments={[DEPT_OPS]}
          activeCurrency="IDR"
          onReload={vi.fn().mockResolvedValue(undefined)}
          onError={vi.fn()}
          onToast={vi.fn()}
        />,
      );

      const lockedBtn = screen.getByRole('button', { name: /terkunci \(final\)/i });
      expect(lockedBtn).toBeDisabled();
      expect(screen.getByRole('button', { name: /Hapus penugasan Potongan Kasbon/i })).toBeEnabled();
    });
  });

  describe('[QA-HIGH-02] Analytics Reversed Date Range Guard', () => {
    it('validates date ordering helper accurately', () => {
      expect(isAnalyticsDateRangeValid('2026-12-01', '2026-12-25')).toBe(true);
      expect(isAnalyticsDateRangeValid('2026-12-15', '2026-12-15')).toBe(true);
      expect(isAnalyticsDateRangeValid('2026-12-25', '2026-12-01')).toBe(false);
    });

    it('blocks getHrAnalytics and getHrReport calls and renders inline warning when endDate < startDate', async () => {
      render(
        <MemoryRouter initialEntries={['/admin/analytics?start=2026-12-25&end=2026-12-01']}>
          <AdminAnalyticsPage />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(ANALYTICS_REVERSED_DATE_MSG);
      });
      expect(mockGetHrAnalytics).not.toHaveBeenCalled();
      expect(mockGetHrReport).not.toHaveBeenCalled();

      const endInput = document.getElementById('ana-end') as HTMLInputElement;
      expect(endInput.getAttribute('min')).toBe('2026-12-25');
    });
  });
});
