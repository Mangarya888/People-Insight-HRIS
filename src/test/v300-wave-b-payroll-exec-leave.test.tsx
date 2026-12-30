import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import { EmployeeLeavesPage } from '@/features/leaves/EmployeeLeavesPage';
import { shiftIsoDate } from '@/features/leaves/leaveService';
import { PayrollPeriodsTab } from '@/features/payroll/components/PayrollPeriodsTab';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  AttendanceCorrectionRequest,
  CompanySummary,
  Employee,
  EmployeeTaxProfile,
  GroupDashboardResponse,
  LeaveBalanceSummary,
  LeaveRequest,
  LeaveTypeConfig,
  OvertimeRequest,
  PayrollPeriod,
  PayrollRecord,
  SalaryComponent,
  SessionContext,
} from '@/types/domain';

const mockListAdminLeaves = vi.fn();
const mockListAdminOvertime = vi.fn();
const mockListAdminCorrections = vi.fn();
const mockListIncompleteAttendances = vi.fn();
const mockListPayrollRecordsByPeriod = vi.fn();

const mockGetGroupDashboard = vi.fn();
const mockGetMyCompanies = vi.fn();
const mockListCompanyGroups = vi.fn();
const mockGetGroupRadar = vi.fn();

const mockListMyLeaves = vi.fn();
const mockGetManagerLeaves = vi.fn();
const mockListLeaveTypes = vi.fn();
const mockGetMyLeaveBalances = vi.fn();
const mockListMyPolicyAssignments = vi.fn();
const mockListLeaveLedger = vi.fn();
const mockCreateLeaveRequest = vi.fn();

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/lib/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: () => ({ status: 'disabled', retryCount: 0 }),
}));

vi.mock('@/features/leaves/leaveService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/leaves/leaveService')>();
  return {
    ...actual,
    listAdminLeaves: (...args: unknown[]) => mockListAdminLeaves(...args),
    listMyLeaves: (...args: unknown[]) => mockListMyLeaves(...args),
    getManagerLeaveRequests: (...args: unknown[]) => mockGetManagerLeaves(...args),
    getMyLeaveBalances: (...args: unknown[]) => mockGetMyLeaveBalances(...args),
    createLeaveRequest: (...args: unknown[]) => mockCreateLeaveRequest(...args),
  };
});

vi.mock('@/features/leaves/leaveTypeService', () => ({
  listLeaveTypes: (...args: unknown[]) => mockListLeaveTypes(...args),
}));

vi.mock('@/features/leaves/employeeLeavePolicyService', () => ({
  listMyLeavePolicyAssignments: (...args: unknown[]) => mockListMyPolicyAssignments(...args),
}));

vi.mock('@/features/leaves/leaveOperationsService', () => ({
  listEmployeeLeaveLedger: (...args: unknown[]) => mockListLeaveLedger(...args),
}));

vi.mock('@/features/overtime/overtimeService', () => ({
  listAdminOvertimeRequests: (...args: unknown[]) => mockListAdminOvertime(...args),
}));

vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  listAdminAttendanceCorrections: (...args: unknown[]) => mockListAdminCorrections(...args),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listIncompleteAttendancesInRange: (...args: unknown[]) => mockListIncompleteAttendances(...args),
  listPayrollRecordsByPeriod: (...args: unknown[]) => mockListPayrollRecordsByPeriod(...args),
  getPayrollRecordLineItems: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/companies/companyService', () => ({
  getGroupDashboard: (...args: unknown[]) => mockGetGroupDashboard(...args),
  getMyCompanies: (...args: unknown[]) => mockGetMyCompanies(...args),
  listCompanyGroups: (...args: unknown[]) => mockListCompanyGroups(...args),
  getGroupExpiringContractsRadar: (...args: unknown[]) => mockGetGroupRadar(...args),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  logReportExport: vi.fn().mockResolvedValue(undefined),
}));

const CO_HQ: CompanySummary = {
  id: 'co-hq',
  group_id: 'grp-1',
  group_name: 'PeopleInsight Group',
  code: 'PI-HQ',
  legal_name: 'PT PeopleInsight Nusantara',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: 'NIB-001',
  tax_id_demo: 'NPWP-001',
  address: 'Denpasar',
  city: 'Denpasar',
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'group_admin',
  employee_code_prefix: 'PI-',
  default_work_start: '08:00:00',
  default_work_end: '17:00:00',
  default_late_grace_minutes: 15,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: false,
};

function makeAuth(role: 'admin' | 'employee', overrides: Partial<AuthState> = {}): AuthState {
  const ctx: SessionContext =
    role === 'admin'
      ? {
          user_id: 'u-admin',
          role: 'admin',
          employee_id: null,
          employee_code: null,
          full_name: 'Admin Grup',
          employee_status: null,
          department_name: null,
        }
      : {
          user_id: 'u-emp',
          role: 'employee',
          employee_id: 'emp-1',
          employee_code: 'PI-001',
          full_name: 'Andi Pratama',
          employee_status: 'active',
          department_name: 'Engineering',
        };

  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions:
      role === 'admin'
        ? {
            is_legacy_admin_fallback: true,
            max_rank: 100,
            roles: [],
            grants: [],
            delegated_grants: [],
          }
        : null,
    permissionsError: null,
    companies: [CO_HQ],
    activeCompanyId: 'co-hq',
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
    ...overrides,
  };
}

function RouteProbe({ label }: { label: string }) {
  const location = useLocation();
  return (
    <div data-testid="route-probe">
      {label}:{location.pathname}
      {location.search}
    </div>
  );
}

describe('v3.0.0 Wave B — Pre-Payroll Readiness & Variance, Group Radar & Drill-Down, and H-7 Backdated Leave', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('[UX-4] renders Pre-Payroll Readiness checklist counts and highlights > ±20% net salary variance vs previous finalized period', async () => {
    const periodJul: PayrollPeriod = {
      id: 'per-jul',
      period_start: '2026-07-01',
      period_end: '2026-07-31',
      status: 'finalized',
      finalized_by: 'u-admin',
      finalized_at: '2026-08-01T02:00:00Z',
      created_at: '2026-07-28T00:00:00Z',
      updated_at: '2026-08-01T02:00:00Z',
    };
    const periodAug: PayrollPeriod = {
      id: 'per-aug',
      period_start: '2026-08-01',
      period_end: '2026-08-31',
      status: 'draft',
      finalized_by: null,
      finalized_at: null,
      created_at: '2026-08-28T00:00:00Z',
      updated_at: '2026-08-28T00:00:00Z',
    };

    const employees: Employee[] = [
      {
        id: 'emp-1',
        profile_id: 'p-1',
        employee_code: 'PI-001',
        full_name: 'Andi Pratama',
        department_id: 'd-1',
        position: 'Engineer',
        hire_date: '2025-01-10',
        end_date: null,
        employment_type: 'permanent',
        status: 'active',
        manager_id: null,
        phone: null,
        address: null,
        birth_date: null,
        emergency_contact: null,
        nik_demo: null,
        created_at: '2025-01-10T00:00:00Z',
        updated_at: '2025-01-10T00:00:00Z',
      },
      {
        id: 'emp-2',
        profile_id: 'p-2',
        employee_code: 'PI-002',
        full_name: 'Budi Santoso',
        department_id: 'd-1',
        position: 'Analyst',
        hire_date: '2025-02-01',
        end_date: null,
        employment_type: 'permanent',
        status: 'active',
        manager_id: null,
        phone: null,
        address: null,
        birth_date: null,
        emergency_contact: null,
        nik_demo: null,
        created_at: '2025-02-01T00:00:00Z',
        updated_at: '2025-02-01T00:00:00Z',
      },
      {
        id: 'emp-3',
        profile_id: 'p-3',
        employee_code: 'PI-003',
        full_name: 'Citra Dewi',
        department_id: 'd-1',
        position: 'Designer',
        hire_date: '2026-05-01',
        end_date: null,
        employment_type: 'contract',
        status: 'active',
        manager_id: null,
        phone: null,
        address: null,
        birth_date: null,
        emergency_contact: null,
        nik_demo: null,
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-01T00:00:00Z',
      },
    ];

    const salaryComponents: SalaryComponent[] = [
      {
        id: 'sc-1',
        employee_id: 'emp-1',
        effective_from: '2026-01-01',
        base_salary: 5_000_000,
        fixed_allowance: 500_000,
        meal_rate: 25_000,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'sc-2',
        employee_id: 'emp-2',
        effective_from: '2026-01-01',
        base_salary: 5_000_000,
        fixed_allowance: 250_000,
        meal_rate: 25_000,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ];

    const taxProfiles = [{ employee_id: 'emp-1' }] as unknown as EmployeeTaxProfile[];

    mockListAdminLeaves.mockResolvedValue([
      {
        id: 'lv-1',
        employee_id: 'emp-1',
        start_date: '2026-08-12',
        end_date: '2026-08-13',
        status: 'pending',
      },
    ] as Partial<LeaveRequest>[]);

    mockListAdminOvertime.mockResolvedValue([
      {
        id: 'ot-1',
        employee_id: 'emp-2',
        work_date: '2026-08-15',
        status: 'pending',
      },
    ] as Partial<OvertimeRequest>[]);

    mockListAdminCorrections.mockResolvedValue([
      {
        id: 'corr-1',
        employee_id: 'emp-2',
        work_date: '2026-08-18',
        status: 'pending',
      },
    ] as Partial<AttendanceCorrectionRequest>[]);

    mockListIncompleteAttendances.mockResolvedValue([
      { id: 'att-inc-1', employee_id: 'emp-3', work_date: '2026-08-05' },
    ]);

    const augRecords: PayrollRecord[] = [
      {
        id: 'rec-aug-1',
        period_id: 'per-aug',
        employee_id: 'emp-1',
        employee_code_snapshot: 'PI-001',
        name_snapshot: 'Andi Pratama',
        department_id: 'd-1',
        department_name_snapshot: 'Engineering',
        base_salary: 5_000_000,
        fixed_allowance: 500_000,
        meal_rate: 25_000,
        present_days: 20,
        meal_total: 500_000,
        overtime: 0,
        bonus: 2_000_000,
        deduction: 500_000,
        gross: 8_000_000,
        net: 7_500_000, // +50.0% vs July 5,000,000 (> 20% anomaly)
        payment_status: 'unpaid',
        paid_at: null,
      },
      {
        id: 'rec-aug-2',
        period_id: 'per-aug',
        employee_id: 'emp-2',
        employee_code_snapshot: 'PI-002',
        name_snapshot: 'Budi Santoso',
        department_id: 'd-1',
        department_name_snapshot: 'Engineering',
        base_salary: 5_000_000,
        fixed_allowance: 250_000,
        meal_rate: 25_000,
        present_days: 20,
        meal_total: 500_000,
        overtime: 0,
        bonus: 0,
        deduction: 500_000,
        gross: 5_750_000,
        net: 5_250_000, // +5.0% vs July 5,000,000 (normal)
        payment_status: 'unpaid',
        paid_at: null,
      },
    ];

    mockListPayrollRecordsByPeriod.mockResolvedValue([
      {
        ...augRecords[0],
        id: 'rec-jul-1',
        period_id: 'per-jul',
        net: 5_000_000,
      },
      {
        ...augRecords[1],
        id: 'rec-jul-2',
        period_id: 'per-jul',
        net: 5_000_000,
      },
    ]);

    const onSwitchToComponents = vi.fn();

    render(
      <MemoryRouter>
        <PayrollPeriodsTab
          periods={[periodAug, periodJul]}
          selectedPeriod={periodAug}
          records={augRecords}
          breakdowns={[]}
          selectedRecord={augRecords[0]}
          approvalHistory={[]}
          employees={employees}
          salaryComponents={salaryComponents}
          taxProfiles={taxProfiles}
          hasComponents={true}
          activeCurrency="IDR"
          activeTimezone="Asia/Makassar"
          canManagePayroll={true}
          canApprovePayroll={true}
          kpiStrip={null}
          totalNet={12_750_000}
          onSelectPeriod={vi.fn().mockResolvedValue(undefined)}
          onSelectRecord={vi.fn()}
          onReloadAll={vi.fn().mockResolvedValue(undefined)}
          onReloadPeriodRecords={vi.fn().mockResolvedValue(undefined)}
          onSwitchToComponentsTab={onSwitchToComponents}
          onError={vi.fn()}
          onToast={vi.fn()}
        />
      </MemoryRouter>,
    );

    const readinessRegion = await screen.findByRole('region', {
      name: /Checklist Kesiapan Pra-Payroll/i,
    });
    await waitFor(() => {
      expect(within(readinessRegion).getByText('3 antrean')).toBeInTheDocument();
    });
    expect(within(readinessRegion).getByRole('link', { name: 'Izin (1)' })).toHaveAttribute(
      'href',
      '/admin/leaves',
    );
    expect(within(readinessRegion).getByRole('link', { name: 'Lembur (1)' })).toHaveAttribute(
      'href',
      '/admin/overtime',
    );
    expect(within(readinessRegion).getByRole('link', { name: 'Koreksi (1)' })).toHaveAttribute(
      'href',
      '/admin/attendance-corrections',
    );
    expect(within(readinessRegion).getByText('1 sesi')).toBeInTheDocument();
    expect(within(readinessRegion).getByText(/Tanpa gaji pokok: 1 · Tanpa PTKP: 2/i)).toBeInTheDocument();

    fireEvent.click(within(readinessRegion).getByRole('button', { name: /Lengkapi profil/i }));
    expect(onSwitchToComponents).toHaveBeenCalledTimes(1);

    // Net variance badges (> ±20% anomaly vs normal)
    await waitFor(() => {
      expect(screen.getByText('Δ +50,0% vs Periode Lalu')).toBeInTheDocument();
    });
    const anomalyChip = screen.getByText('Δ +50,0% vs Periode Lalu');
    const normalChip = screen.getByText('Δ +5,0% vs Periode Lalu');
    expect(anomalyChip.closest('[class*="warning"]')).not.toBeNull();
    expect(normalChip.closest('[class*="warning"]')).toBeNull();
    expect(screen.getByText('Δ +50,0% · Anomali >20%')).toBeInTheDocument();
  });

  it('[UX-6] hides 0-headcount entities by default, renders Group Contract Radar, and drills down contextually to Analitik & Payroll', async () => {
    const groupPayload: GroupDashboardResponse = {
      total_companies: 3,
      total_employees: 8,
      total_active_employees: 8,
      pending_approvals: 1,
      date_range: { start_date: '2026-07-01', end_date: '2026-07-31' },
      payroll_by_currency: [{ currency: 'IDR', company_count: 1, total_finalized_net: 48_000_000 }],
      attendance_summary: {
        expected_days: 176,
        present_days: 165,
        late_days: 8,
        absent_days: 11,
        presence_rate_pct: 93.8,
      },
      leave_summary: { approved_requests: 2, approved_working_days: 4 },
      companies: [
        {
          company_id: 'co-hq',
          company_code: 'PI-HQ',
          display_name: 'PeopleInsight HQ',
          currency: 'IDR',
          timezone: 'Asia/Makassar',
          active_employees: 6,
          present_days_30d: 125,
          late_days_30d: 6,
          absent_days_30d: 7,
          approved_leave_days_30d: 3,
          approved_overtime_hours_30d: 8,
          pending_approvals: 1,
          finalized_payroll_net: 48_000_000,
        },
        {
          company_id: 'co-sg',
          company_code: 'PI-SG',
          display_name: 'PeopleInsight SG',
          currency: 'SGD',
          timezone: 'Asia/Singapore',
          active_employees: 2,
          present_days_30d: 40,
          late_days_30d: 2,
          absent_days_30d: 4,
          approved_leave_days_30d: 1,
          approved_overtime_hours_30d: 2,
          pending_approvals: 0,
          finalized_payroll_net: 12_000,
        },
        {
          company_id: 'co-empty',
          company_code: 'PI-AUD',
          display_name: 'Entitas Kosong Uji',
          currency: 'IDR',
          timezone: 'Asia/Jakarta',
          active_employees: 0,
          present_days_30d: 0,
          late_days_30d: 0,
          absent_days_30d: 0,
          approved_leave_days_30d: 0,
          approved_overtime_hours_30d: 0,
          pending_approvals: 0,
          finalized_payroll_net: 0,
        },
      ],
      department_comparison: [],
      monthly_trends: [{ month: '2026-07', present_days: 165, absent_days: 11, late_days: 8 }],
      filter_options: { departments: [], branches: [], business_units: [] },
    };

    mockGetGroupDashboard.mockResolvedValue(groupPayload);
    mockGetMyCompanies.mockResolvedValue({ active_company_id: 'co-hq', companies: [CO_HQ] });
    mockListCompanyGroups.mockResolvedValue([]);
    mockGetGroupRadar.mockResolvedValue([
      {
        company_id: 'co-sg',
        company_code: 'PI-SG',
        company_name: 'PeopleInsight SG',
        employee_id: 'emp-sg-1',
        employee_code: 'SG-002',
        full_name: 'Siti Rahma',
        department_name: 'Product',
        contract_type: 'contract',
        contract_number: 'PKWT-SG-02',
        end_date: '2027-01-12',
        days_remaining: 12,
      },
    ]);

    const switchCompanyMock = vi.fn().mockResolvedValue({ ok: true });

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth('admin', { switchCompany: switchCompanyMock })}>
        <MemoryRouter initialEntries={['/admin/group-dashboard']}>
          <Routes>
            <Route path="/admin/group-dashboard" element={<AdminGroupDashboardPage />} />
            <Route path="/admin/analytics" element={<RouteProbe label="ANALYTICS" />} />
            <Route path="/admin/payroll" element={<RouteProbe label="PAYROLL" />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('PeopleInsight HQ')).toBeInTheDocument();
    });

    // 1. 0-headcount company hidden by default; toggle reveals it
    const hideEmptyCheckbox = screen.getByLabelText(
      /Sembunyikan entitas tanpa karyawan aktif/i,
    ) as HTMLInputElement;
    expect(hideEmptyCheckbox.checked).toBe(true);
    expect(screen.queryByText('Entitas Kosong Uji')).toBeNull();

    fireEvent.click(hideEmptyCheckbox);
    expect(screen.getByText('Entitas Kosong Uji')).toBeInTheDocument();
    fireEvent.click(hideEmptyCheckbox);
    expect(screen.queryByText('Entitas Kosong Uji')).toBeNull();

    // 2. Consolidated Group Contract Radar (<= 60 days)
    const radarSection = screen.getByRole('region', {
      name: /Radar Kontrak dan Probation Grup/i,
    });
    expect(within(radarSection).getByText('1 segera berakhir')).toBeInTheDocument();
    expect(within(radarSection).getByText('PI-SG')).toBeInTheDocument();
    expect(within(radarSection).getByText('Siti Rahma')).toBeInTheDocument();
    expect(within(radarSection).getByText('12 hari lagi')).toBeInTheDocument();

    // 3. Contextual drill-down preserves date range to Analitik
    fireEvent.change(screen.getByLabelText(/Preset bulan/i), { target: { value: '2026-07' } });
    await waitFor(() => {
      expect(mockGetGroupDashboard).toHaveBeenCalledWith(
        expect.objectContaining({ startDate: '2026-07-01', endDate: '2026-07-31' }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Analitik PeopleInsight SG' }));
    await waitFor(() => {
      expect(switchCompanyMock).toHaveBeenCalledWith('co-sg');
      expect(screen.getByTestId('route-probe')).toHaveTextContent(
        'ANALYTICS:/admin/analytics?start=2026-07-01&end=2026-07-31',
      );
    });

    unmount();

    // 4. Contextual drill-down preserves period month to Payroll
    switchCompanyMock.mockClear();
    render(
      <AuthContext.Provider value={makeAuth('admin', { switchCompany: switchCompanyMock })}>
        <MemoryRouter initialEntries={['/admin/group-dashboard']}>
          <Routes>
            <Route path="/admin/group-dashboard" element={<AdminGroupDashboardPage />} />
            <Route path="/admin/payroll" element={<RouteProbe label="PAYROLL" />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('PeopleInsight HQ')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Payroll PeopleInsight HQ' }));
    await waitFor(() => {
      expect(switchCompanyMock).toHaveBeenCalledWith('co-hq');
      expect(screen.getByTestId('route-probe')).toHaveTextContent(
        'PAYROLL:/admin/payroll?period=2026-07',
      );
    });
  });

  it('[FEAT-1] unlocks H-7 min date for sick/permission vs today for annual leave, shows inline quota pill, and enforces 0043 SQL security contract', async () => {
    const todayIso = getTodayInTimezoneISO('Asia/Makassar');
    const hMinus7 = shiftIsoDate(todayIso, -7);
    const hMinus3 = shiftIsoDate(todayIso, -3);

    const leaveTypes: LeaveTypeConfig[] = [
      {
        id: 'lt-perm',
        code: 'permission',
        name: 'Izin pribadi',
        description: 'Izin mendesak.',
        is_paid: true,
        deducts_balance: false,
        requires_evidence: false,
        evidence_required_after_days: null,
        max_days_per_request: 14,
        is_system: true,
        is_active: true,
      },
      {
        id: 'lt-sick',
        code: 'sick',
        name: 'Sakit',
        description: 'Izin sakit.',
        is_paid: true,
        deducts_balance: false,
        requires_evidence: true,
        evidence_required_after_days: null,
        max_days_per_request: 30,
        is_system: true,
        is_active: true,
      },
      {
        id: 'lt-annual',
        code: 'annual_leave',
        name: 'Cuti tahunan',
        description: 'Cuti tahunan berkuota.',
        is_paid: true,
        deducts_balance: true,
        requires_evidence: false,
        evidence_required_after_days: null,
        max_days_per_request: 12,
        is_system: true,
        is_active: true,
      },
    ];

    const balances: LeaveBalanceSummary[] = [
      {
        leave_type_id: 'lt-annual',
        leave_type_code: 'annual_leave',
        leave_type_name: 'Cuti tahunan',
        deducts_balance: true,
        total_credited: 12,
        total_deducted: 3,
        total_expired: 0,
        available_balance: 9,
        next_expiry_date: null,
      },
    ];

    mockListMyLeaves.mockResolvedValue([]);
    mockGetManagerLeaves.mockResolvedValue([]);
    mockListLeaveTypes.mockResolvedValue(leaveTypes);
    mockGetMyLeaveBalances.mockResolvedValue(balances);
    mockListMyPolicyAssignments.mockResolvedValue([]);
    mockListLeaveLedger.mockResolvedValue([]);
    mockCreateLeaveRequest.mockResolvedValue({
      id: 'lv-backdated-1',
      approval_stage: 'manager',
    });

    render(
      <AuthContext.Provider value={makeAuth('employee')}>
        <MemoryRouter initialEntries={['/employee/leaves']}>
          <EmployeeLeavesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // 1. Inline quota pill is visible prominently in form header even before selecting annual_leave
    await waitFor(() => {
      expect(screen.getByText('Sisa kuota tersedia: 9 hari kerja')).toBeInTheDocument();
    });

    // 2. Default 'permission' & 'sick' unlock min date to H-7 and show 7-day backdate reminder
    const startInput = screen.getByLabelText(/Tanggal mulai \*/i) as HTMLInputElement;
    expect(startInput.min).toBe(hMinus7);
    expect(screen.getByText(/Pengajuan susulan dibuka hingga H-7/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Jenis izin \*/i), { target: { value: 'sick' } });
    expect((screen.getByLabelText(/Tanggal mulai \*/i) as HTMLInputElement).min).toBe(hMinus7);

    // 3. Switching to 'annual_leave' locks min date back to today and blocks backdated H-3 submission
    fireEvent.change(screen.getByLabelText(/Jenis izin \*/i), {
      target: { value: 'annual_leave' },
    });
    expect((screen.getByLabelText(/Tanggal mulai \*/i) as HTMLInputElement).min).toBe(todayIso);

    fireEvent.change(screen.getByLabelText(/Tanggal mulai \*/i), { target: { value: hMinus3 } });
    fireEvent.change(screen.getByLabelText(/Tanggal selesai \*/i), { target: { value: hMinus3 } });
    fireEvent.change(screen.getByLabelText(/Alasan/i), { target: { value: 'Cuti rencana mundur' } });
    fireEvent.submit(screen.getByLabelText(/Tanggal mulai \*/i).closest('form')!);

    expect(screen.getByRole('alert').textContent).toMatch(/minimal hari ini/i);
    expect(mockCreateLeaveRequest).not.toHaveBeenCalled();

    // 4. Switching back to 'permission' allows submitting the H-3 backdated emergency leave
    fireEvent.change(screen.getByLabelText(/Jenis izin \*/i), { target: { value: 'permission' } });
    fireEvent.change(screen.getByLabelText(/Alasan/i), {
      target: { value: 'Keperluan keluarga mendadak 3 hari lalu' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Ajukan izin/i }));

    await waitFor(() => {
      expect(mockCreateLeaveRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          leaveType: 'permission',
          startDate: hMinus3,
          endDate: hMinus3,
        }),
      );
    });

    // 5. Verify additive SQL migration 0043 contract & security invariants
    const sql0043 = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/0043_v300_backdated_sick_leave.sql'),
      'utf8',
    );
    expect(sql0043).toContain("SET search_path = ''");
    expect(sql0043).toContain('SECURITY DEFINER');
    expect(sql0043).toContain("(now() AT TIME ZONE COALESCE(v_tz, 'Asia/Makassar'))::date");
    expect(sql0043).not.toMatch(/v_today\s*date\s*:=\s*public\.today_wita\(\)/i);
    expect(sql0043).toContain("lower(v_lt.code) IN ('sick', 'permission')");
    expect(sql0043).toContain('(v_today - 7)');
    expect(sql0043).toContain("RAISE EXCEPTION 'PERIOD_FINALIZED'");
    expect(sql0043).toContain("RAISE EXCEPTION 'PERIOD_LOCKED'");
    expect(sql0043).toContain(
      'REVOKE ALL ON FUNCTION public.create_leave_request(text, date, date, text, text) FROM PUBLIC, anon;',
    );
    expect(sql0043).toContain(
      'GRANT EXECUTE ON FUNCTION public.create_leave_request(text, date, date, text, text) TO authenticated;',
    );
    expect(sql0043).toContain(
      'REVOKE ALL ON FUNCTION public.get_group_expiring_contracts_radar(uuid, uuid, integer) FROM PUBLIC, anon;',
    );
    expect(sql0043).toContain(
      'GRANT EXECUTE ON FUNCTION public.get_group_expiring_contracts_radar(uuid, uuid, integer) TO authenticated;',
    );
  });
});
