import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { buildReportCatalog } from '@/features/data-management/components/reportCatalog';
import { ReportsExportTab } from '@/features/data-management/components/ReportsExportTab';
import { AdminLeaveManagementPage } from '@/features/leaves/AdminLeaveManagementPage';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import { EmployeeBalanceDashboard } from '@/features/leaves/components/EmployeeBalanceDashboard';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { PayrollPeriodsTab } from '@/features/payroll/components/PayrollPeriodsTab';
import { SalaryComponentsTab } from '@/features/payroll/components/SalaryComponentsTab';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  CompanySummary,
  Employee,
  EmployeeLeavePolicyAssignment,
  LeaveBalanceSummary,
  LeaveRequest,
  PayrollPeriod,
  PayrollRecord,
} from '@/types/domain';

const {
  mockGetHrReport,
  mockTriggerCsvDownload,
  mockListAdminLeaves,
  mockReviewLeaveRequest,
  mockListSalaryComponents,
  mockListPayrollPeriods,
  mockListPayrollRecordsByPeriod,
} = vi.hoisted(() => ({
  mockGetHrReport: vi.fn(),
  mockTriggerCsvDownload: vi.fn(),
  mockListAdminLeaves: vi.fn(),
  mockReviewLeaveRequest: vi.fn(),
  mockListSalaryComponents: vi.fn(),
  mockListPayrollPeriods: vi.fn(),
  mockListPayrollRecordsByPeriod: vi.fn(),
}));

vi.mock('@/lib/supabase', () => {
  const client = {
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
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

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: vi.fn(() => 'live'),
}));

vi.mock('@/features/analytics/analyticsService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/analytics/analyticsService')>();
  return {
    ...actual,
    getHrReport: (...args: unknown[]) => mockGetHrReport(...args),
    logReportExport: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/lib/csv', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/csv')>();
  return {
    ...actual,
    triggerCsvDownload: (...args: unknown[]) => mockTriggerCsvDownload(...args),
  };
});

vi.mock('@/features/leaves/leaveService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/leaves/leaveService')>();
  return {
    ...actual,
    listAdminLeaves: (...args: unknown[]) => mockListAdminLeaves(...args),
    reviewLeaveRequest: (...args: unknown[]) => mockReviewLeaveRequest(...args),
    getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('@/features/leaves/leaveTypeService', () => ({
  listLeaveTypes: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/leavePolicyService', () => ({
  listLeavePolicies: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/employeeLeavePolicyService', () => ({
  listEmployeeLeavePolicies: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: vi.fn().mockResolvedValue([]),
  listDepartments: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: (...args: unknown[]) => mockListSalaryComponents(...args),
  listPayrollPeriods: (...args: unknown[]) => mockListPayrollPeriods(...args),
  listPayrollRecordsByPeriod: (...args: unknown[]) => mockListPayrollRecordsByPeriod(...args),
  listPayrollStatutoryBreakdowns: vi.fn().mockResolvedValue([]),
  listEmployeeTaxProfiles: vi.fn().mockResolvedValue([]),
  listOffcycleRuns: vi.fn().mockResolvedValue([]),
  listExecutedOffboardings: vi.fn().mockResolvedValue([]),
  listRevisionRuns: vi.fn().mockResolvedValue([]),
  listBankBatches: vi.fn().mockResolvedValue([]),
  listPayrollComponentDefinitions: vi.fn().mockResolvedValue([]),
  listEmployeeCustomPayrollComponents: vi.fn().mockResolvedValue([]),
  listPayrollDepartments: vi.fn().mockResolvedValue([]),
  setSalaryComponent: vi.fn().mockResolvedValue(undefined),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const BASE_COMPANY: CompanySummary = {
  id: CO_HQ_ID,
  group_id: 'grp-1',
  group_name: 'PeopleInsight Group',
  code: 'PI-HQ',
  legal_name: 'PT PeopleInsight Nusantara',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: null,
  tax_id_demo: null,
  address: null,
  city: null,
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'group_admin',
  employee_code_prefix: 'PI',
  default_work_start: '08:00',
  default_work_end: '17:00',
  default_late_grace_minutes: 0,
  allow_cross_dept_assignments: false,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

function makeAdminAuthState(): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: {
      user_id: 'admin-1',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Super Admin',
      employee_status: null,
      department_name: null,
    },
    permissions: {
      is_legacy_admin_fallback: true,
      max_rank: 100,
      roles: [],
      grants: [],
      delegated_grants: [],
    },
    permissionsError: null,
    companies: [BASE_COMPANY],
    activeCompanyId: CO_HQ_ID,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true, role: 'admin' }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

const SAMPLE_EMPLOYEE: Employee = {
  id: 'emp-1',
  company_id: CO_HQ_ID,
  profile_id: null,
  employee_code: 'PI-001',
  full_name: 'Andi Uji',
  department_id: 'dept-eng',
  manager_id: null,
  position: 'Engineer',
  hire_date: '2026-01-01',
  end_date: null,
  employment_type: 'permanent',
  status: 'active',
  phone: null,
  address: null,
  birth_date: null,
  emergency_contact: null,
  nik_demo: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

describe('v2.5.1 Wave 3 — P2 Audit Polish Findings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // 1. [BUG-P2-01] Dynamic default month in SalaryComponentsTab & PayrollPeriodsTab
  it('[BUG-P2-01] defaults month input dynamically to current YYYY-MM in activeTimezone instead of hardcoded 2026-11', () => {
    const expectedMonth = getTodayInTimezoneISO('Asia/Makassar').slice(0, 7);

    const { unmount } = render(
      <SalaryComponentsTab
        employees={[SAMPLE_EMPLOYEE]}
        components={[]}
        taxProfiles={[]}
        activeCurrency="IDR"
        activeTimezone="Asia/Makassar"
        onSaved={vi.fn().mockResolvedValue(undefined)}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    const compMonth = screen.getByLabelText(/Berlaku mulai/i) as HTMLInputElement;
    expect(compMonth.value).toBe(expectedMonth);
    unmount();

    render(
      <PayrollPeriodsTab
        periods={[]}
        selectedPeriod={null}
        records={[]}
        breakdowns={[]}
        selectedRecord={null}
        approvalHistory={[]}
        hasComponents={true}
        activeCurrency="IDR"
        activeTimezone="Asia/Makassar"
        canManagePayroll={true}
        canApprovePayroll={true}
        kpiStrip={null}
        totalNet={0}
        onSelectPeriod={vi.fn().mockResolvedValue(undefined)}
        onSelectRecord={vi.fn()}
        onReloadAll={vi.fn().mockResolvedValue(undefined)}
        onReloadPeriodRecords={vi.fn().mockResolvedValue(undefined)}
        onSwitchToComponentsTab={vi.fn()}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    const periodMonth = screen.getByLabelText(/Bulan kalender selesai/i) as HTMLInputElement;
    expect(periodMonth.value).toBe(expectedMonth);
  });

  // 2. [BUG-P2-02] Map raw DB enum tokens & Indonesian tab labels
  it('[BUG-P2-02] translates raw DB enum tokens in error messages, EmployeeBalanceDashboard, and AdminLeaveManagementPage tabs', async () => {
    const errMsg = mapFriendlyError(
      new Error('VALIDATION_FAILED: Data check-in belum ada; gunakan missing_checkin atau both_times.'),
    );
    expect(errMsg).not.toContain('missing_checkin');
    expect(errMsg).not.toContain('both_times');
    expect(errMsg).toContain('Lupa Check-in');
    expect(errMsg).toContain('Koreksi Jam Masuk & Pulang');

    const balances: LeaveBalanceSummary[] = [
      {
        leave_type_id: 'lt-1',
        leave_type_code: 'annual_leave',
        leave_type_name: 'Cuti Tahunan',
        deducts_balance: true,
        gross_credited: 12,
        carry_forward_credited: 0,
        total_credited: 12,
        total_deducted: 0,
        total_expired: 0,
        available_balance: 12,
        next_expiry_date: null,
      },
    ];
    const assignments: EmployeeLeavePolicyAssignment[] = [
      {
        id: 'as-1',
        employee_id: 'emp-1',
        leave_type_id: 'lt-1',
        policy_id: 'pol-1',
        effective_from: '2026-01-01',
        effective_to: null,
        created_at: '2026-01-01T00:00:00Z',
        policy: {
          id: 'pol-1',
          policy_code: 'annual_std',
          version: 1,
          name: 'Kebijakan Cuti Tahunan Standar',
          effective_from: '2026-01-01',
          effective_to: null,
          annual_entitlement_days: 12,
          accrual_method: 'upfront_annual',
          allow_carry_forward: false,
          max_carry_forward_days: 0,
          carry_forward_expiry_months: null,
        },
      },
    ];

    const { unmount } = render(
      <EmployeeBalanceDashboard
        balances={balances}
        assignments={assignments}
        leaves={[]}
        asOfDate="2026-12-27"
        onAsOfDateChange={vi.fn()}
        loading={false}
        errorMsg={null}
      />,
    );

    expect(screen.queryByText('upfront_annual')).toBeNull();
    expect(screen.getByText(/Kuota Penuh Awal Tahun/i)).toBeInTheDocument();
    unmount();

    mockListAdminLeaves.mockResolvedValue([]);
    render(
      <AuthContext.Provider value={makeAdminAuthState()}>
        <MemoryRouter initialEntries={['/admin/leave-management']}>
          <AdminLeaveManagementPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Operasi & Saldo/i })).toBeInTheDocument();
    });
    // [SIMP-02] Resolusi Data Lama stays hidden when legacyPendingCount === 0
    expect(screen.queryByRole('tab', { name: /Resolusi Data Lama/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Operasi & Saldo/i }));
    expect(screen.getByRole('button', { name: /Alokasi & Akrual/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sisa Cuti & Kedaluwarsa/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Penyesuaian & Pembatalan/i })).toBeInTheDocument();
  });

  // 3. [BUG-P2-03] Reject decimal & negative salary inputs instead of silent x100 / sign flip
  it('[BUG-P2-03] rejects decimal (8000000.55) and negative (-5000000) salary inputs with inline error', () => {
    render(
      <SalaryComponentsTab
        employees={[SAMPLE_EMPLOYEE]}
        components={[]}
        taxProfiles={[]}
        activeCurrency="IDR"
        activeTimezone="Asia/Makassar"
        onSaved={vi.fn().mockResolvedValue(undefined)}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    const baseInput = screen.getByLabelText(/Gaji pokok/i) as HTMLInputElement;

    // Decimal entry must NOT become 800.000.055
    fireEvent.change(baseInput, { target: { value: '8000000.55' } });
    expect(baseInput.value).not.toBe('800.000.055');
    expect(
      screen.getByText(/Nominal gaji harus berupa bilangan bulat positif tanpa desimal/i),
    ).toBeInTheDocument();

    // Negative entry must NOT silently become 5.000.000
    fireEvent.change(baseInput, { target: { value: '-5000000' } });
    expect(baseInput.value).not.toBe('5.000.000');
    expect(
      screen.getByText(/Nominal gaji harus berupa bilangan bulat positif tanpa desimal/i),
    ).toBeInTheDocument();

    // Clean positive integer clears error and formats with thousand separators
    fireEvent.change(baseInput, { target: { value: '8000000' } });
    expect(baseInput.value).toBe('8.000.000');
    expect(
      screen.queryByText(/Nominal gaji harus berupa bilangan bulat positif tanpa desimal/i),
    ).toBeNull();
  });

  // 4. [BUG-P2-05] Sidebar links have no duplicated sr-only legacy text
  it('[BUG-P2-05] renders clean single-label sidebar links without duplicate sr-only legacy aliases', () => {
    render(
      <AuthContext.Provider value={makeAdminAuthState()}>
        <MemoryRouter initialEntries={['/admin/approval-monitoring']}>
          <AppShell role="admin" pageTitle="Monitoring Persetujuan">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const monitoringLink = document.querySelector('aside a[href="/admin/approval-monitoring"]');
    const rbacLink = document.querySelector('aside a[href="/admin/access-control"]');
    expect(monitoringLink?.textContent?.trim()).toBe('Monitoring Persetujuan');
    expect(rbacLink?.textContent?.trim()).toBe('Hak Akses');
  });

  // 5. [BUG-P2-06] Payroll KPI Total potongan helper copy updated
  it('[BUG-P2-06] displays "Statutory, komponen kustom & manual" helper copy on Total potongan KPI', async () => {
    const period: PayrollPeriod = {
      id: 'per-1',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      status: 'finalized',
      finalized_by: 'admin-1',
      finalized_at: '2026-12-01T00:00:00Z',
      created_at: '2026-11-30T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    };
    const record: PayrollRecord = {
      id: 'rec-1',
      period_id: 'per-1',
      employee_id: 'emp-1',
      employee_code_snapshot: 'PI-001',
      name_snapshot: 'Andi Uji',
      department_id: 'dept-eng',
      department_name_snapshot: 'Engineering',
      base_salary: 8000000,
      fixed_allowance: 1000000,
      meal_rate: 50000,
      present_days: 20,
      meal_total: 1000000,
      overtime: 0,
      bonus: 1500000,
      deduction: 1294491,
      gross: 11500000,
      net: 10205509,
      payment_status: 'unpaid',
      paid_at: null,
    };

    mockListSalaryComponents.mockResolvedValue([]);
    mockListPayrollPeriods.mockResolvedValue([period]);
    mockListPayrollRecordsByPeriod.mockResolvedValue([record]);

    render(
      <AuthContext.Provider value={makeAdminAuthState()}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <AdminPayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Statutory, komponen kustom & manual')).toBeInTheDocument();
    });
    expect(screen.queryByText('Potongan simulasi manual')).toBeNull();
  });

  // 6. [BUG-P2-07] attendance_daily exports check_in_local & check_out_local headers (0 DDL)
  it('[BUG-P2-07] exports check_in_local and check_out_local CSV headers for attendance_daily across timezones', async () => {
    const catalog = buildReportCatalog({
      activeTimezone: 'Asia/Singapore',
      repStart: '2026-12-01',
      repEnd: '2026-12-27',
      canReportEmployees: true,
      canReportOrg: true,
      canReportAttendance: true,
      canReportLeave: true,
      canReportOvertime: true,
      canReportPayroll: true,
      canReportManagement: true,
    });
    const dailyDef = catalog.find((r) => r.type === 'attendance_daily')!;
    const keys = dailyDef.columns.map((c) => c.key);
    expect(keys).toContain('check_in_local');
    expect(keys).toContain('check_out_local');
    expect(keys).not.toContain('check_in_wita');
    expect(keys).not.toContain('check_out_wita');

    mockGetHrReport.mockResolvedValue([
      {
        work_date: '2026-12-27',
        employee_code: 'SG-001',
        full_name: 'Siti SG',
        department_name: 'Operations SG',
        status: 'present',
        check_in_wita: '08:05',
        check_out_wita: '17:02',
        late_minutes: 0,
        worked_minutes: 477,
      },
    ]);

    render(
      <ReportsExportTab
        departments={[]}
        exportLogs={[]}
        activeCompanyId={CO_HQ_ID}
        activeCompanyName="PeopleInsight SG"
        activeCurrency="SGD"
        activeTimezone="Asia/Singapore"
        todayIso="2026-12-27"
        canReportEmployees={false}
        canReportOrg={false}
        canReportAttendance={true}
        canReportLeave={false}
        canReportOvertime={false}
        canReportPayroll={false}
        canReportManagement={false}
        onRefreshLogs={vi.fn().mockResolvedValue(undefined)}
        onError={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    const dailyHeading = screen.getByRole('heading', { name: /Absensi Harian \(Asia\/Singapore\)/i });
    const card = dailyHeading.closest('div')?.parentElement as HTMLElement;
    const exportBtn = card.querySelector('button[aria-haspopup="menu"]') as HTMLElement;
    fireEvent.click(exportBtn);
    const csvItem = await screen.findByRole('menuitem', { name: /CSV/i });
    fireEvent.click(csvItem);

    await waitFor(() => {
      expect(mockTriggerCsvDownload).toHaveBeenCalledTimes(1);
    });
    const [, csvContent] = mockTriggerCsvDownload.mock.calls[0] as [string, string];
    expect(csvContent).toContain('check_in_local,check_out_local');
    expect(csvContent).toContain('08:05,17:02');
    expect(csvContent).not.toContain('check_in_wita');
  });

  // 7. [BUG-P2-08] Single consolidated status banner on bulk approve in AdminLeavesPage
  it('[BUG-P2-08] renders exactly one status summary banner upon bulk approve in AdminLeavesPage', async () => {
    const sampleLeave: LeaveRequest = {
      id: 'lv-1',
      employee_id: 'emp-1',
      leave_type: 'annual_leave',
      approval_instance_id: null,
      start_date: '2026-12-29',
      end_date: '2026-12-29',
      reason: 'Cuti tahunan uji',
      evidence_path: null,
      status: 'pending',
      approval_stage: 'hr',
      assigned_manager_id: null,
      manager_reviewed_by: null,
      manager_reviewed_at: null,
      manager_note: null,
      reviewed_by: null,
      reviewed_at: null,
      review_note: null,
      created_at: '2026-12-27T01:00:00Z',
      employee: { id: 'emp-1', employee_code: 'PI-001', full_name: 'Andi Uji' },
      assigned_manager: null,
    };

    mockListAdminLeaves.mockResolvedValue([sampleLeave]);
    mockReviewLeaveRequest.mockResolvedValue({ ...sampleLeave, status: 'approved' });

    render(
      <AuthContext.Provider value={makeAdminAuthState()}>
        <MemoryRouter initialEntries={['/admin/leaves']}>
          <AdminLeavesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Andi Uji/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText(/Pilih semua pengajuan/i));
    fireEvent.click(screen.getByRole('button', { name: /Setujui Terpilih \(1\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Setujui/i }));

    await waitFor(() => {
      expect(mockReviewLeaveRequest).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/1 dari 1 pengajuan izin & cuti berhasil diproses/i)).toBeInTheDocument();
    });

    const statusBanners = screen.getAllByRole('status');
    // Only BulkApprovalBar's single consolidated status banner should exist (no duplicate page toast)
    expect(statusBanners).toHaveLength(1);
  });
});
