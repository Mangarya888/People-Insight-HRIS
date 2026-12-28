import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import {
  buildExpiringContractsRadar,
  computeOvertimePayrollRatio,
} from '@/features/analytics/analyticsBiHelpers';
import { AdminApprovalMonitoringPage } from '@/features/approvals/AdminApprovalMonitoringPage';
import {
  buildApprovalBottleneckByModule,
  computeApprovalMttaHours,
} from '@/features/approvals/approvalMonitoringHelpers';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type {
  ApprovalMonitoringRow,
  CompanySummary,
  GroupDashboardResponse,
  SessionContext,
} from '@/types/domain';

const mockGetHrAnalytics = vi.fn();
const mockGetHrReport = vi.fn();
const mockLogReportExport = vi.fn();
const mockRefreshAttendanceFacts = vi.fn();
const mockListExpiringContractsRadar = vi.fn();

const mockGetGroupDashboard = vi.fn();
const mockGetMyCompanies = vi.fn();
const mockListCompanyGroups = vi.fn();

const mockGetApprovalMonitoring = vi.fn();
const mockGetMyApprovalInbox = vi.fn();
const mockGetMyApprovalHistory = vi.fn();
const mockGetApprovalInstanceHistory = vi.fn();
const mockEscalateOverdueApprovals = vi.fn();

const mockTriggerCsvDownload = vi.fn();
const mockTriggerXlsxDownload = vi.fn();

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: vi.fn().mockResolvedValue([
    { id: 'dept-eng', code: 'ENG', name: 'ENG', is_active: true, created_at: '', updated_at: '' },
    { id: 'dept-ops', code: 'OPS', name: 'OPS', is_active: true, created_at: '', updated_at: '' },
  ]),
  listEmployees: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: (...args: unknown[]) => mockGetHrAnalytics(...args),
  getHrReport: (...args: unknown[]) => mockGetHrReport(...args),
  logReportExport: (...args: unknown[]) => mockLogReportExport(...args),
  refreshAttendanceFacts: (...args: unknown[]) => mockRefreshAttendanceFacts(...args),
}));

vi.mock('@/features/analytics/contractRadarService', () => ({
  listExpiringContractsRadar: (...args: unknown[]) => mockListExpiringContractsRadar(...args),
}));

vi.mock('@/features/companies/companyService', () => ({
  getGroupDashboard: (...args: unknown[]) => mockGetGroupDashboard(...args),
  getMyCompanies: (...args: unknown[]) => mockGetMyCompanies(...args),
  listCompanyGroups: (...args: unknown[]) => mockListCompanyGroups(...args),
}));

vi.mock('@/features/approvals/approvalEngineService', () => ({
  APPROVAL_MODULE_LABELS: {
    leave: 'Izin & Cuti',
    overtime: 'Lembur',
    attendance_correction: 'Koreksi Absensi',
    payroll: 'Payroll',
  },
  getApprovalMonitoring: (...args: unknown[]) => mockGetApprovalMonitoring(...args),
  getMyApprovalInbox: (...args: unknown[]) => mockGetMyApprovalInbox(...args),
  getApprovalInstanceHistory: (...args: unknown[]) => mockGetApprovalInstanceHistory(...args),
  escalateOverdueApprovals: (...args: unknown[]) => mockEscalateOverdueApprovals(...args),
  processApprovalAction: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/features/approvals/approvalHistoryService', () => ({
  getMyApprovalHistory: (...args: unknown[]) => mockGetMyApprovalHistory(...args),
}));

vi.mock('@/lib/csv', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/csv')>();
  return {
    ...actual,
    triggerCsvDownload: (...args: unknown[]) => mockTriggerCsvDownload(...args),
  };
});

vi.mock('@/lib/xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/xlsx')>();
  return {
    ...actual,
    triggerXlsxDownload: (...args: unknown[]) => mockTriggerXlsxDownload(...args),
  };
});

const CO_HQ: CompanySummary = {
  id: DEFAULT_COMPANY_ID,
  group_id: 'grp-1',
  group_name: 'GRP-E2E',
  code: 'PI-HQ',
  legal_name: 'PeopleInsight HQ',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: null,
  tax_id_demo: null,
  address: null,
  city: 'Makassar',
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
  enable_enterprise_approval_engine: true,
};

function makeAuth(overrides?: Partial<AuthState>): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-admin',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Admin BI',
    employee_status: null,
    department_name: null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies: [CO_HQ],
    activeCompanyId: CO_HQ.id,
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

const SAMPLE_ANALYTICS = {
  currency: 'IDR',
  freshness: {
    last_refreshed_at: '2026-12-27T02:00:00Z',
    is_stale: false,
    stale_reason: null,
    has_facts: true,
  },
  kpis: {
    active_headcount: 8,
    expected_workdays: 160,
    present_days: 148,
    late_days: 12,
    absent_days: 6,
    leave_days: 4,
    pending_days: 0,
    incomplete_days: 1,
  },
  headcount_by_department: [
    { departemen: 'ENG', aktif: 5 },
    { departemen: 'OPS', aktif: 3 },
  ],
  status_distribution: [
    { status: 'present', total: 148 },
    { status: 'absent', total: 6 },
  ],
  weekly_trend: [
    { minggu: '2026-12-07', expected_days: 80, present_days: 72, late_days: 6 },
    { minggu: '2026-12-14', expected_days: 80, present_days: 76, late_days: 6 },
  ],
  late_by_department: [
    { departemen: 'ENG', telat: 8, hadir: 95 },
    { departemen: 'OPS', telat: 4, hadir: 53 },
  ],
  monthly_payroll: [
    { bulan: '2026-10', gross: 90000000, net: 85000000 },
    { bulan: '2026-11', gross: 100000000, net: 94000000 },
  ],
  employee_analytics: {
    total_employees: 10,
    active_employees: 8,
    inactive_employees: 2,
    new_hires: 1,
    turnover_count: 1,
    turnover_rate_pct: 10,
    by_status: [{ status: 'active', total: 8 }],
    by_employment_type: [{ employment_type: 'contract', total: 3 }],
    monthly_growth: [
      { month: '2026-10', headcount: 10, new_hires: 0, exits: 1 },
      { month: '2026-11', headcount: 10, new_hires: 1, exits: 2 },
    ],
  },
  attendance_analytics: {
    total_attendance: 160,
    present: 148,
    absent: 6,
    late_arrival: 12,
    early_leave: 3,
    incomplete: 1,
    leave_days: 4,
    pending_days: 0,
    attendance_rate_pct: 92.5,
  },
  leave_analytics: {
    total_requests: 2,
    approved: 2,
    rejected: 0,
    pending: 0,
    cancelled: 0,
    by_type: [],
    balance_summary: [],
    monthly_trends: [],
  },
  overtime_analytics: {
    total_requests: 3,
    approved: 3,
    rejected: 0,
    pending: 0,
    approved_hours: 20,
    approved_cost: 2500000,
    monthly_trends: [
      { month: '2026-10', requests: 2, approved_hours: 16, approved_cost: 2000000 },
      { month: '2026-11', requests: 3, approved_hours: 20, approved_cost: 2500000 },
    ],
  },
  workforce_distribution: {
    by_branch: [],
    by_business_unit: [],
    by_position: [],
    by_job_grade: [],
    workforce_movement: [],
    department_indicators: [],
  },
  payroll_analytics: {
    currency: 'IDR',
    finalized_periods_count: 2,
    total_gross: 100000000,
    total_net: 94000000,
    total_allowances: 12000000,
    total_deductions: 6000000,
    by_department: [],
    latest_vs_previous: {
      latest_month: '2026-11',
      latest_net: 94000000,
      previous_month: '2026-10',
      previous_net: 85000000,
    },
  },
};

const SAMPLE_ATTENDANCE_SUMMARY = [
  { employee_code: 'PI-001', full_name: 'Andi Pratama', department_name: 'ENG', present_days: 18, late_days: 5, total_late_minutes: 95, leave_days: 0, absent_days: 2, incomplete_days: 0 },
  { employee_code: 'PI-002', full_name: 'Budi Santoso', department_name: 'ENG', present_days: 19, late_days: 3, total_late_minutes: 40, leave_days: 1, absent_days: 1, incomplete_days: 0 },
  { employee_code: 'PI-003', full_name: 'Citra Dewi', department_name: 'OPS', present_days: 20, late_days: 2, total_late_minutes: 25, leave_days: 0, absent_days: 1, incomplete_days: 0 },
  { employee_code: 'PI-004', full_name: 'Darma Putra', department_name: 'OPS', present_days: 19, late_days: 1, total_late_minutes: 15, leave_days: 0, absent_days: 1, incomplete_days: 0 },
  { employee_code: 'PI-005', full_name: 'Eka Lestari', department_name: 'ENG', present_days: 20, late_days: 1, total_late_minutes: 10, leave_days: 0, absent_days: 0, incomplete_days: 0 },
  { employee_code: 'PI-006', full_name: 'Fajar Hidayat', department_name: 'OPS', present_days: 20, late_days: 1, total_late_minutes: 5, leave_days: 0, absent_days: 0, incomplete_days: 0 },
  { employee_code: 'PI-007', full_name: 'Gita Purnama', department_name: 'ENG', present_days: 20, late_days: 0, total_late_minutes: 0, leave_days: 0, absent_days: 0, incomplete_days: 0 },
];

const SAMPLE_GROUP_DASHBOARD: GroupDashboardResponse = {
  total_companies: 2,
  total_employees: 25,
  total_active_employees: 25,
  pending_approvals: 3,
  date_range: { start_date: '2026-11-01', end_date: '2026-11-30' },
  payroll_by_currency: [
    { currency: 'IDR', company_count: 1, total_finalized_net: 120000000 },
    { currency: 'SGD', company_count: 1, total_finalized_net: 24000 },
  ],
  attendance_summary: {
    expected_days: 500,
    present_days: 465,
    late_days: 20,
    absent_days: 35,
    presence_rate_pct: 93,
  },
  leave_summary: { approved_requests: 2, approved_working_days: 4 },
  companies: [
    {
      company_id: 'co-hq',
      company_code: 'PI-HQ',
      display_name: 'PeopleInsight HQ',
      currency: 'IDR',
      timezone: 'Asia/Makassar',
      active_employees: 20,
      present_days_30d: 370,
      late_days_30d: 15,
      absent_days_30d: 30,
      approved_leave_days_30d: 3,
      approved_overtime_hours_30d: 12,
      pending_approvals: 2,
      finalized_payroll_net: 120000000,
    },
    {
      company_id: 'co-sg',
      company_code: 'PI-SG',
      display_name: 'PeopleInsight SG',
      currency: 'SGD',
      timezone: 'Asia/Singapore',
      active_employees: 5,
      present_days_30d: 95,
      late_days_30d: 5,
      absent_days_30d: 5,
      approved_leave_days_30d: 1,
      approved_overtime_hours_30d: 3,
      pending_approvals: 1,
      finalized_payroll_net: 24000,
    },
  ],
  department_comparison: [],
  monthly_trends: [{ month: '2026-11', present_days: 465, absent_days: 35, late_days: 20 }],
  filter_options: { departments: [], branches: [], business_units: [] },
};

const SAMPLE_APPROVAL_ROWS: ApprovalMonitoringRow[] = [
  {
    instance_id: 'inst-1',
    module_type: 'leave',
    entity_id: 'lv-1',
    department_id: 'dept-eng',
    department_name: 'ENG',
    workflow_code: 'leave_std',
    workflow_name: 'Cuti Standar',
    workflow_version: 1,
    overall_status: 'approved',
    current_step_order: 1,
    current_step_started_at: '2026-12-20T01:00:00Z',
    current_step_due_at: '2026-12-21T01:00:00Z',
    is_overdue: false,
    escalated_count: 0,
    last_escalated_at: null,
    completed_at: '2026-12-20T03:00:00Z', // 2 hours
    created_at: '2026-12-20T01:00:00Z',
    requester_name: 'Andi Pratama',
    requester_code: 'PI-001',
  },
  {
    instance_id: 'inst-2',
    module_type: 'overtime',
    entity_id: 'ot-1',
    department_id: 'dept-ops',
    department_name: 'OPS',
    workflow_code: 'ot_std',
    workflow_name: 'Lembur Standar',
    workflow_version: 1,
    overall_status: 'rejected',
    current_step_order: 1,
    current_step_started_at: '2026-12-20T01:00:00Z',
    current_step_due_at: '2026-12-21T01:00:00Z',
    is_overdue: false,
    escalated_count: 0,
    last_escalated_at: null,
    completed_at: '2026-12-20T07:00:00Z', // 6 hours -> avg with 2h = 4.0 jam
    created_at: '2026-12-20T01:00:00Z',
    requester_name: 'Budi Santoso',
    requester_code: 'PI-002',
  },
  {
    instance_id: 'inst-3',
    module_type: 'leave',
    entity_id: 'lv-2',
    department_id: 'dept-eng',
    department_name: 'ENG',
    workflow_code: 'leave_std',
    workflow_name: 'Cuti Standar',
    workflow_version: 1,
    overall_status: 'pending',
    current_step_order: 1,
    current_step_started_at: '2026-12-21T01:00:00Z',
    current_step_due_at: '2026-12-22T01:00:00Z',
    is_overdue: true,
    escalated_count: 1,
    last_escalated_at: '2026-12-22T02:00:00Z',
    completed_at: null,
    created_at: '2026-12-21T01:00:00Z',
    requester_name: 'Citra Dewi',
    requester_code: 'PI-003',
  },
];

describe('v2.5 Sprint BI-2 — Executive Analytics, Group Drill-Down & Approval MTTA/Export', () => {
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
    mockGetHrAnalytics.mockResolvedValue(SAMPLE_ANALYTICS);
    mockGetHrReport.mockResolvedValue(SAMPLE_ATTENDANCE_SUMMARY);
    mockLogReportExport.mockResolvedValue(undefined);
    mockRefreshAttendanceFacts.mockResolvedValue({ rows_written: 0 });
    mockListExpiringContractsRadar.mockResolvedValue([
      {
        employee_id: 'emp-1',
        employee_code: 'PI-001',
        full_name: 'Andi Pratama',
        department_name: 'ENG',
        contract_type: 'probation',
        contract_number: 'CTR-001',
        end_date: '2027-01-15',
        days_remaining: 19,
      },
    ]);
    mockGetGroupDashboard.mockResolvedValue(SAMPLE_GROUP_DASHBOARD);
    mockGetMyCompanies.mockResolvedValue({ active_company_id: 'co-hq', companies: [CO_HQ] });
    mockListCompanyGroups.mockResolvedValue([]);
    mockGetApprovalMonitoring.mockResolvedValue(SAMPLE_APPROVAL_ROWS);
    mockGetMyApprovalInbox.mockResolvedValue([]);
    mockGetMyApprovalHistory.mockResolvedValue([]);
    mockGetApprovalInstanceHistory.mockResolvedValue([]);
    mockEscalateOverdueApprovals.mockResolvedValue({ escalated_count: 1 });
  });

  it('1. AdminAnalyticsPage supports department cross-filter with 1-click reset, Top 5 Risk ranking, Overtime/Payroll ratio (%), MoM deltas, and Contract Radar', async () => {
    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/analytics']}>
          <AdminAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Top 5 Risiko Keterlambatan & Alpa')).toBeInTheDocument();
    });

    // Top 5 Risk ranking: strictly top 5 with score > 0 (Andi=7, Budi=4, Citra=3, Darma=2, Eka=1), excluding Gita (0) & 6th (Fajar)
    const riskSection = screen.getByRole('region', { name: /Top 5 Risiko Keterlambatan/i });
    const riskItems = within(riskSection).getAllByRole('listitem');
    expect(riskItems).toHaveLength(5);
    expect(riskItems[0]).toHaveTextContent('Andi Pratama');
    expect(riskItems[0]).toHaveTextContent(/5 telat/i);
    expect(riskItems[0]).toHaveTextContent(/2 alpa/i);
    expect(within(riskSection).queryByText('Gita Purnama')).toBeNull();

    // Overtime / Payroll Ratio (%) = (2,500,000 / 100,000,000) * 100 = 2,5%
    const ratioSection = screen.getByRole('region', { name: /Rasio Biaya Lembur \/ Payroll/i });
    expect(within(ratioSection).getByText('2,5%')).toBeInTheDocument();

    // Contract / Probation Radar <= 60 days displays Andi Pratama (Probation, H-19)
    const radarSection = screen.getByRole('region', { name: /Radar Kontrak/i });
    expect(within(radarSection).getByText('Andi Pratama')).toBeInTheDocument();
    expect(within(radarSection).getByText(/H-19/i)).toBeInTheDocument();

    // Department Cross-Filtering: click ENG filter control under "Keterlambatan per departemen"
    const recapSection = screen.getByRole('region', { name: /Rekap Absensi Karyawan/i });
    expect(within(recapSection).getByText('Citra Dewi')).toBeInTheDocument();
    expect(within(recapSection).getByText('Andi Pratama')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Filter departemen ENG/i }));

    // Active chip shown & OPS employee filtered out of recap table
    expect(screen.getByText(/Filter departemen:\s*ENG/i)).toBeInTheDocument();
    expect(within(recapSection).getByText('Andi Pratama')).toBeInTheDocument();
    expect(within(recapSection).queryByText('Citra Dewi')).toBeNull();

    // 1-click reset restores all employees
    fireEvent.click(screen.getByRole('button', { name: /Hapus filter departemen/i }));
    expect(screen.queryByText(/Filter departemen:\s*ENG/i)).toBeNull();
    expect(within(recapSection).getByText('Citra Dewi')).toBeInTheDocument();

    // Period deltas on Organization & Leave/Overtime tabs
    fireEvent.click(screen.getByRole('tab', { name: /Karyawan & Organisasi/i }));
    expect(screen.getByText(/\+10,0% vs bulan lalu/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Cuti & Lembur/i }));
    expect(screen.getByText(/\+25,0% vs bulan lalu/i)).toBeInTheDocument();
    expect(screen.getByText('2,5%')).toBeInTheDocument();
  });

  it('1b. AdminAnalyticsPage renders "—" for Overtime/Payroll ratio when gross payroll is 0 and positive empty state for 0 risk', async () => {
    mockGetHrAnalytics.mockResolvedValue({
      ...SAMPLE_ANALYTICS,
      monthly_payroll: [],
      payroll_analytics: {
        ...SAMPLE_ANALYTICS.payroll_analytics,
        total_gross: 0,
        total_net: 0,
      },
      overtime_analytics: {
        ...SAMPLE_ANALYTICS.overtime_analytics,
        approved_cost: 1500000,
        monthly_trends: [],
      },
    });
    mockGetHrReport.mockResolvedValue([
      {
        employee_code: 'PI-007',
        full_name: 'Gita Purnama',
        department_name: 'ENG',
        present_days: 20,
        late_days: 0,
        total_late_minutes: 0,
        leave_days: 0,
        absent_days: 0,
        incomplete_days: 0,
      },
    ]);
    mockListExpiringContractsRadar.mockResolvedValue([]);

    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/analytics']}>
          <AdminAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Top 5 Risiko Keterlambatan & Alpa')).toBeInTheDocument();
    });

    const riskSection = screen.getByRole('region', { name: /Top 5 Risiko Keterlambatan/i });
    expect(
      within(riskSection).getByText(/Tidak ada risiko keterlambatan atau alpa/i),
    ).toBeInTheDocument();

    const ratioSection = screen.getByRole('region', { name: /Rasio Biaya Lembur \/ Payroll/i });
    expect(within(ratioSection).getByText('—')).toBeInTheDocument();
  });

  it('2. AdminGroupDashboardPage renders horizontal company attendance comparison chart and drills down via switchCompany + navigate to /admin/dashboard', async () => {
    const switchCompanyMock = vi.fn().mockResolvedValue({ ok: true });

    render(
      <AuthContext.Provider value={makeAuth({ switchCompany: switchCompanyMock })}>
        <MemoryRouter initialEntries={['/admin/group-dashboard']}>
          <Routes>
            <Route path="/admin/group-dashboard" element={<AdminGroupDashboardPage />} />
            <Route path="/admin/dashboard" element={<div data-testid="entity-dashboard-page">Dashboard Entitas</div>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Komparasi Kehadiran Antar Perusahaan')).toBeInTheDocument();
    });

    // Click "Buka perusahaan" for PeopleInsight SG (co-sg)
    fireEvent.click(screen.getByRole('button', { name: /Buka perusahaan PeopleInsight SG/i }));

    await waitFor(() => {
      expect(switchCompanyMock).toHaveBeenCalledWith('co-sg');
      expect(screen.getByTestId('entity-dashboard-page')).toBeInTheDocument();
    });
  });

  it('3. AdminApprovalMonitoringPage computes MTTA (Hours) from decided timestamps, renders bottleneck chart, and exports filtered SLA rows to CSV & XLSX', async () => {
    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/approval-monitoring']}>
          <AdminApprovalMonitoringPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Rata-rata Waktu Persetujuan (MTTA · Jam)')).toBeInTheDocument();
    });

    // Average of 2h (approved) and 6h (rejected) = 4,0 jam; pending row ignored
    expect(screen.getByText('4,0 jam')).toBeInTheDocument();
    expect(screen.getByText(/Dari 2 pengajuan diputuskan/i)).toBeInTheDocument();

    // Bottleneck mini bar chart section rendered
    expect(screen.getByText('Distribusi Bottleneck Persetujuan per Modul')).toBeInTheDocument();

    // CSV & XLSX export buttons work on currently filtered rows
    const csvBtn = screen.getByRole('button', { name: /Ekspor CSV/i });
    const xlsxBtn = screen.getByRole('button', { name: /Ekspor XLSX/i });
    expect(csvBtn).toBeEnabled();
    expect(xlsxBtn).toBeEnabled();

    fireEvent.click(csvBtn);
    expect(mockTriggerCsvDownload).toHaveBeenCalledTimes(1);
    expect(mockTriggerCsvDownload.mock.calls[0][0]).toMatch(/monitoring-sla-persetujuan.*\.csv$/);

    fireEvent.click(xlsxBtn);
    expect(mockTriggerXlsxDownload).toHaveBeenCalledTimes(1);
    expect(mockTriggerXlsxDownload.mock.calls[0][0]).toMatch(/monitoring-sla-persetujuan.*\.xlsx$/);
  });

  it('3b. AdminApprovalMonitoringPage displays "—" for MTTA when no decided instances exist', async () => {
    mockGetApprovalMonitoring.mockResolvedValue([SAMPLE_APPROVAL_ROWS[2]]); // only pending

    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/admin/approval-monitoring']}>
          <AdminApprovalMonitoringPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Rata-rata Waktu Persetujuan (MTTA · Jam)')).toBeInTheDocument();
    });

    expect(screen.getByText('Belum ada pengajuan selesai')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('4. Pure BI helpers enforce <= 60d contract radar horizon, safe ratio guards, MTTA edge cases, and bottleneck grouping', () => {
    const radar = buildExpiringContractsRadar(
      [
        {
          id: 'c1',
          employee_id: 'e1',
          contract_number: 'CTR-01',
          contract_type: 'probation',
          status: 'active',
          valid_from: '2026-10-01',
          valid_to: '2027-01-15', // 19 days from 2026-12-27
        },
        {
          id: 'c2',
          employee_id: 'e2',
          contract_number: 'CTR-02',
          contract_type: 'contract',
          status: 'active',
          valid_from: '2026-01-01',
          valid_to: '2027-05-01', // > 60 days
        },
      ],
      [
        { id: 'e1', employee_code: 'PI-001', full_name: 'Andi', employment_type: 'contract', end_date: null, department: { name: 'ENG' } },
        { id: 'e2', employee_code: 'PI-002', full_name: 'Budi', employment_type: 'contract', end_date: null, department: { name: 'OPS' } },
        { id: 'e3', employee_code: 'PI-003', full_name: 'Citra', employment_type: 'intern', end_date: '2027-01-06', department: { name: 'HR' } },
      ],
      '2026-12-27',
      60,
    );

    expect(radar.map((r) => r.employee_code)).toEqual(['PI-003', 'PI-001']);
    expect(radar[0].days_remaining).toBe(10);
    expect(radar[1].contract_type).toBe('probation');

    expect(computeOvertimePayrollRatio(2500000, 100000000)).toEqual({ pct: 2.5, formatted: '2,5%' });
    expect(computeOvertimePayrollRatio(2500000, 0)).toEqual({ pct: null, formatted: '—' });

    expect(computeApprovalMttaHours(SAMPLE_APPROVAL_ROWS)).toEqual({
      hours: 4,
      decidedCount: 2,
      formatted: '4,0 jam',
    });
    const bottleneck = buildApprovalBottleneckByModule(SAMPLE_APPROVAL_ROWS);
    expect(bottleneck[0]).toMatchObject({
      moduleType: 'leave',
      menunggu: 1,
      melewatiSla: 1,
    });
  });
});
