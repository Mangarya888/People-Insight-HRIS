import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import { AdminDataPage } from '@/features/data-management/AdminDataPage';
import { AdminDocumentsPage } from '@/features/documents/AdminDocumentsPage';
import { AdminLeaveManagementPage } from '@/features/leaves/AdminLeaveManagementPage';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import { OvertimeApprovalPanel } from '@/features/overtime/OvertimeApprovalPanel';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { PayrollWorkflowStepper } from '@/features/payroll/components/PayrollWorkflowStepper';
import { AdminRbacPage } from '@/features/rbac/AdminRbacPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import type {
  CompanySummary,
  EmployeeDocument,
  LeaveRequest,
  LeaveTypeConfig,
  OvertimeRequest,
  PayrollPeriod,
  PayrollRecord,
  RbacOverviewResponse,
} from '@/types/domain';

const {
  mockListLeaveTypes,
  mockListAdminLeaves,
  mockListAllDocuments,
  mockGetActiveOffice,
  mockAdminListRbacOverview,
  mockGetGroupDashboard,
  mockGetHrAnalytics,
  mockListPayrollPeriods,
  mockListPayrollRecordsByPeriod,
} = vi.hoisted(() => ({
  mockListLeaveTypes: vi.fn(),
  mockListAdminLeaves: vi.fn(),
  mockListAllDocuments: vi.fn(),
  mockGetActiveOffice: vi.fn(),
  mockAdminListRbacOverview: vi.fn(),
  mockGetGroupDashboard: vi.fn(),
  mockGetHrAnalytics: vi.fn(),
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
    auth: {
      updateUser: vi.fn().mockResolvedValue({ error: null }),
    },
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

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: vi.fn().mockResolvedValue([]),
  listDepartments: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/leaveTypeService', () => ({
  listLeaveTypes: (...args: unknown[]) => mockListLeaveTypes(...args),
}));

vi.mock('@/features/leaves/leavePolicyService', () => ({
  listLeavePolicies: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/employeeLeavePolicyService', () => ({
  listEmployeeLeavePolicies: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/leaveService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/leaves/leaveService')>();
  return {
    ...actual,
    listAdminLeaves: (...args: unknown[]) => mockListAdminLeaves(...args),
    getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('@/features/documents/documentService', () => ({
  listAllDocuments: (...args: unknown[]) => mockListAllDocuments(...args),
  createDocumentSignedUrl: vi.fn().mockResolvedValue('https://example.invalid/doc'),
  reviewDocument: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  getActiveOffice: (...args: unknown[]) => mockGetActiveOffice(...args),
  adminSetOffice: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/rbac/rbacService', () => ({
  adminListRbacOverview: (...args: unknown[]) => mockAdminListRbacOverview(...args),
}));

vi.mock('@/features/organization/organizationService', () => ({
  adminGetOrganizationTree: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/features/companies/companyService', () => ({
  listCompanyGroups: vi.fn().mockResolvedValue([
    { id: 'grp-1', code: 'PI-GRP', name: 'PeopleInsight Holding', description: null, is_active: true, created_at: '2026-01-01T00:00:00Z' },
  ]),
  listAuthorizedCompanies: vi.fn().mockResolvedValue([
    {
      id: 'co-hq',
      code: 'PI-HQ',
      name: 'PeopleInsight HQ',
      display_name: 'PeopleInsight HQ',
      currency: 'IDR',
      timezone: 'Asia/Makassar',
      country_code: 'ID',
      is_active: true,
      group_id: 'grp-1',
    },
  ]),
  listGroupFilterOptions: vi.fn().mockResolvedValue({
    departments: [],
    branches: [],
    business_units: [],
  }),
  getGroupDashboard: (...args: unknown[]) => mockGetGroupDashboard(...args),
  listGroupExpiringContractsRadar: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/analytics/analyticsService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/analytics/analyticsService')>();
  return {
    ...actual,
    getHrAnalytics: (...args: unknown[]) => mockGetHrAnalytics(...args),
    getHrReport: vi.fn().mockResolvedValue([]),
    listEtlRuns: vi.fn().mockResolvedValue([]),
    listReportExportLogs: vi.fn().mockResolvedValue([]),
    logReportExport: vi.fn().mockResolvedValue(undefined),
    refreshAttendanceFacts: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/features/analytics/contractRadarService', () => ({
  listExpiringContractsRadar: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  listSalaryComponents: vi.fn().mockResolvedValue([]),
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
  listPayrollRecordLineItems: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/payroll/components/payrollReadinessHelpers', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/payroll/components/payrollReadinessHelpers')>();
  return {
    ...actual,
    loadPayrollReadinessSignals: vi.fn().mockResolvedValue({
      pendingLeaves: [],
      pendingOvertimes: [],
      pendingCorrections: [],
      incompleteAttendances: [],
    }),
  };
});

const CO_HQ: CompanySummary = {
  id: 'co-hq',
  group_id: 'grp-1',
  group_name: 'PeopleInsight Holding',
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

function makeAdminAuth(): AuthState {
  const permCodes = [
    'analytics.view',
    'reports.view',
    'reports.export',
    'employee.view',
    'employee.create',
    'employee.update',
    'employee.manage',
    'organization.view',
    'organization.manage',
    'attendance.view',
    'attendance.manage',
    'attendance.approve',
    'leave.view',
    'leave.approve',
    'leave.manage',
    'overtime.view',
    'overtime.approve',
    'payroll.view',
    'payroll.manage',
    'payroll.approve',
    'access_control.view',
    'access_control.manage',
    'company.group.view',
  ];
  return {
    loading: false,
    permissionsLoading: false,
    context: {
      user_id: 'u-admin',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Admin Utama',
      employee_status: null,
      department_name: null,
    },
    permissions: {
      is_legacy_admin_fallback: false,
      max_rank: 100,
      roles: [
        {
          role_code: 'super_admin',
          role_name: 'Super Admin',
          hierarchy_rank: 100,
          scope_type: 'global',
          scope_id: null,
        },
      ],
      grants: permCodes.map((permission_code) => ({
        permission_code,
        scope_type: 'global' as const,
        scope_id: null,
        source: 'role' as const,
      })),
      delegated_grants: [],
    },
    permissionsError: null,
    companies: [CO_HQ],
    activeCompanyId: 'co-hq',
    switchingCompany: false,
    companySwitchNonce: 0,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true, role: 'admin' }),
    signOut: vi.fn().mockResolvedValue(undefined),
    clearNotice: vi.fn(),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
  };
}

describe('v3.1.0 Wave 1 UX Simplification (SIMP-01 to SIMP-05)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListLeaveTypes.mockResolvedValue([]);
    mockListAdminLeaves.mockResolvedValue([]);
    mockListAllDocuments.mockResolvedValue([]);
    mockGetActiveOffice.mockResolvedValue({
      id: 'off-1',
      name: 'Kantor Pusat',
      latitude: -5.147665,
      longitude: 119.432731,
      radius_m: 100,
      work_start: '08:00:00',
      work_end: '17:00:00',
      late_grace_minutes: 5,
    });
    mockAdminListRbacOverview.mockResolvedValue({
      summary: { total_roles: 3, total_permissions: 20, active_assignments: 2, active_delegations: 0 },
      roles: [],
      permissions: [],
      users: [],
      assignments: [],
      delegations: [],
      audit_logs: [],
    } satisfies RbacOverviewResponse);
    mockGetGroupDashboard.mockResolvedValue({
      total_companies: 1,
      total_active_employees: 10,
      total_employees: 12,
      pending_approvals: 2,
      attendance_summary: { presence_rate_pct: 95.5, present_days: 191, expected_days: 200 },
      leave_summary: { approved_working_days: 4, approved_requests: 2 },
      payroll_by_currency: [],
      companies: [
        {
          company_id: 'co-hq',
          company_code: 'PI-HQ',
          display_name: 'PeopleInsight HQ',
          currency: 'IDR',
          active_employees: 10,
          present_days_30d: 191,
          late_days_30d: 3,
          approved_leave_days_30d: 4,
          approved_overtime_hours_30d: 12,
          pending_approvals: 2,
          finalized_payroll_net: 120000000,
        },
      ],
      department_benchmarks: [],
      monthly_trends: [],
    });
    mockGetHrAnalytics.mockResolvedValue({
      kpis: {
        active_headcount: 10,
        present_days: 180,
        expected_workdays: 200,
        late_days: 4,
        approved_leave_days: 2,
      },
      freshness: { last_refreshed_at: '2026-12-30T01:00:00Z', is_stale: false },
      status_distribution: [],
      weekly_trend: [],
      headcount_by_department: [],
      late_by_department: [],
      monthly_payroll: [],
    });
    mockListPayrollPeriods.mockResolvedValue([]);
    mockListPayrollRecordsByPeriod.mockResolvedValue([]);
  });

  it('[SIMP-01] PayrollWorkflowStepper collapses cleanly when finalized with Panduan toggle, and AdminPayrollPage merges Komponen & Pajak (5 tabs) with collapsible dept summary', async () => {
    const { unmount: unmountStepper } = render(
      <PayrollWorkflowStepper
        hasComponents
        hasSelectedPeriod
        hasBreakdowns
        isFinalized
        currency="IDR"
      />,
    );
    expect(screen.getByText(/Periode Final · 4\/4 langkah selesai/i)).toBeInTheDocument();
    expect(screen.queryByText(/Setelah draft dibuat/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Panduan/i }));
    expect(screen.getByText(/Setelah draft dibuat/i)).toBeInTheDocument();
    unmountStepper();

    const finalizedPeriod: PayrollPeriod = {
      id: 'pp-1',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      status: 'finalized',
      finalized_by: 'u-admin',
      finalized_at: '2026-12-01T00:00:00Z',
      created_at: '2026-11-30T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      approval_instance_id: null,
    };
    const sampleRec = {
      id: 'pr-1',
      period_id: 'pp-1',
      employee_id: 'emp-1',
      employee_code_snapshot: 'PI-001',
      name_snapshot: 'Andi Pratama',
      department_id: 'dept-ops',
      department_name_snapshot: 'Operations',
      base_salary: 8000000,
      fixed_allowance: 1000000,
      meal_rate: 25000,
      meal_total: 500000,
      overtime: 0,
      bonus: 0,
      deduction: 300000,
      gross: 9500000,
      net: 9200000,
      present_days: 22,
      payment_status: 'paid',
      paid_at: '2026-12-02T00:00:00Z',
      notes: null,
      created_at: '2026-11-30T00:00:00Z',
      updated_at: '2026-12-02T00:00:00Z',
    } as unknown as PayrollRecord;
    mockListPayrollPeriods.mockResolvedValue([finalizedPeriod]);
    mockListPayrollRecordsByPeriod.mockResolvedValue([sampleRec]);

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <AdminPayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Komponen & Pajak/i })).toBeInTheDocument();
    });
    // Merged: no standalone "Komponen Kustom" top-level tab (6 -> 5 tabs)
    expect(screen.queryByRole('tab', { name: /Komponen Kustom/i })).not.toBeInTheDocument();

    // Dept summary collapsed by default, expandable on click
    const deptToggle = screen.getByRole('button', { name: /Ringkasan per Departemen/i });
    expect(deptToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(deptToggle);
    expect(deptToggle).toHaveAttribute('aria-expanded', 'true');

    // Switch to merged Komponen & Pajak tab and see sub-toggle
    fireEvent.click(screen.getByRole('tab', { name: /Komponen & Pajak/i }));
    expect(screen.getByRole('button', { name: /Gaji Pokok & Pajak/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Tunjangan & Potongan Kustom/i }),
    ).toBeInTheDocument();
  });

  it('[SIMP-02] AdminLeaveManagementPage slims 8 tabs to 3 core tabs and shows Resolusi Data Lama ONLY when legacyPendingCount > 0', async () => {
    const leaveTypes: LeaveTypeConfig[] = [
      {
        id: 'lt-1',
        code: 'annual_leave',
        name: 'Cuti Tahunan',
        description: null,
        is_paid: true,
        deducts_balance: true,
        requires_evidence: false,
        evidence_required_after_days: null,
        max_days_per_request: 12,
        is_system: true,
        is_active: true,
      },
    ];
    mockListLeaveTypes.mockResolvedValue(leaveTypes);
    mockListAdminLeaves.mockResolvedValue([]);

    const { unmount } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/leave-management']}>
          <AdminLeaveManagementPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Jenis & Kebijakan/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: /Penugasan Karyawan/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Operasi & Saldo/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Resolusi Data Lama/i })).not.toBeInTheDocument();
    unmount();

    // When a legacy pending leave (policy_id === null) exists, Resolusi Data Lama tab appears
    const legacyLeave: LeaveRequest = {
      id: 'lv-legacy-1',
      employee_id: 'emp-1',
      leave_type: 'annual_leave',
      start_date: '2026-12-28',
      end_date: '2026-12-29',
      reason: 'Cuti keluarga',
      status: 'pending',
      approval_stage: 'hr',
      policy_id: null,
      created_at: '2026-12-20T00:00:00Z',
    } as LeaveRequest;
    mockListAdminLeaves.mockResolvedValue([legacyLeave]);

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/leave-management']}>
          <AdminLeaveManagementPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Resolusi Data Lama/i })).toBeInTheDocument();
    });
  });

  it('[SIMP-03] AdminLeavesPage hides redundant statusFilter on pending tabs and shows it on Riwayat; OvertimeApprovalPanel uses segmented pill tabs', async () => {
    const { unmount } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/leaves']}>
          <AdminLeavesPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Menunggu HR/i })).toBeInTheDocument();
    });
    // Hidden on Menunggu HR
    expect(screen.queryByLabelText('Filter status izin')).not.toBeInTheDocument();

    // Hidden on Menunggu Atasan / Revisi
    fireEvent.click(screen.getByRole('tab', { name: /Menunggu Atasan/i }));
    expect(screen.queryByLabelText('Filter status izin')).not.toBeInTheDocument();

    // Shown on Riwayat
    fireEvent.click(screen.getByRole('tab', { name: /^Riwayat \(/i }));
    expect(screen.getByLabelText('Filter status izin')).toBeInTheDocument();
    unmount();

    // Overtime segmented pill tablist + search
    const otReq = {
      id: 'ot-1',
      employee_id: 'emp-1',
      work_date: '2026-12-28',
      planned_minutes: 120,
      approved_minutes: null,
      calculated_amount: 0,
      reason: 'Deploy rilis akhir tahun',
      status: 'pending',
      approval_stage: 'hr',
      employee: { full_name: 'Budi Santoso', employee_code: 'PI-002' },
    } as unknown as OvertimeRequest;

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter>
          <OvertimeApprovalPanel
            requests={[otReq]}
            loading={false}
            onRefresh={vi.fn().mockResolvedValue(undefined)}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const tablist = screen.getByRole('tablist', { name: /Filter tahap persetujuan lembur/i });
    expect(tablist.className).toContain('rounded-lg');
    expect(screen.getByLabelText('Cari karyawan lembur')).toBeInTheDocument();
  });

  it('[SIMP-04] cleans outdated jargon across SettingsPage, AdminDataPage, AdminDocumentsPage, AdminRbacPage, and source guards', async () => {
    // 1. SettingsPage admin 2-tab split + no outdated MVP/demo copy
    const { unmount: unmountSettings } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/settings']}>
          <SettingsPage role="admin" />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Lokasi & Geofence Kantor' })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: 'Keamanan Akun Saya' })).toBeInTheDocument();
    expect(screen.queryByText(/lokasi pengujian/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/aturan MVP/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Keamanan Akun Saya' }));
    expect(screen.getByRole('button', { name: /Simpan kata sandi/i })).toBeInTheDocument();
    unmountSettings();

    // 2. AdminDataPage plain Indonesian labels
    const { unmount: unmountData } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/data']}>
          <Routes>
            <Route path="/admin/data" element={<AdminDataPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Impor Karyawan' })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: 'Impor Absensi' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Pusat Ekspor Laporan' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Sinkronisasi Analitik/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Pipeline ETL/i })).not.toBeInTheDocument();
    unmountData();

    // 3. AdminDocumentsPage clean labels + employee search
    const sampleDoc: EmployeeDocument = {
      id: 'doc-1',
      employee_id: 'emp-1',
      document_type: 'ktp_sample',
      storage_path: 'co-hq/emp-1/ktp.pdf',
      mime_type: 'application/pdf',
      size_bytes: 20480,
      version: 1,
      status: 'pending',
      review_note: null,
      created_at: '2026-12-28T00:00:00Z',
      employee: { full_name: 'Siti Rahma', employee_code: 'PI-003' },
    } as unknown as EmployeeDocument;
    mockListAllDocuments.mockResolvedValue([sampleDoc]);

    const { unmount: unmountDocs } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/documents']}>
          <AdminDocumentsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByText('Siti Rahma')).toBeInTheDocument();
    });
    expect(screen.queryByText(/KTP SAMPLE/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Cari karyawan dokumen'), {
      target: { value: 'ZZZ-NONE' },
    });
    expect(screen.queryByText('Siti Rahma')).not.toBeInTheDocument();
    unmountDocs();

    // 4. AdminRbacPage readable Indonesian audit log labels + structured detail pills (no JSON dump)
    mockAdminListRbacOverview.mockResolvedValue({
      summary: { total_roles: 3, total_permissions: 20, active_assignments: 2, active_delegations: 1 },
      roles: [],
      permissions: [],
      users: [],
      assignments: [],
      delegations: [],
      audit_logs: [
        {
          id: 'log-1',
          actor_profile_id: 'u-admin',
          actor_name: 'Admin Utama',
          action: 'delegation_created',
          target_type: 'delegation',
          target_id: 'del-12345678',
          scope_type: 'company',
          scope_id: 'co-hq',
          details: { role_code: 'hr_admin', reason: 'Cuti tahunan' },
          created_at: '2026-12-30T08:00:00Z',
        },
      ],
    } satisfies RbacOverviewResponse);

    const { unmount: unmountRbac } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/access-control']}>
          <AdminRbacPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Audit Log RBAC' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Audit Log RBAC' }));
    expect(screen.getAllByText('Delegasi Dibuat').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('cell', { name: 'Perusahaan' })).toBeInTheDocument();
    expect(screen.getByText('Cuti tahunan')).toBeInTheDocument();
    expect(screen.queryByText(/\{"role_code"/)).not.toBeInTheDocument();
    unmountRbac();

    // 5. Static source hygiene guards for removed jargon
    const companiesSrc = readFileSync(
      resolve(process.cwd(), 'src/features/companies/AdminCompaniesPage.tsx'),
      'utf8',
    );
    expect(companiesSrc).not.toContain('(G13D)');

    const orgSrc = readFileSync(
      resolve(process.cwd(), 'src/features/organization/AdminOrganizationPage.tsx'),
      'utf8',
    );
    expect(orgSrc).not.toContain('<code>organization.view</code>');
  });

  it('[SIMP-05] AdminGroupDashboardPage collapses secondary filters behind Filter Lanjutan; AdminAnalyticsPage exposes 1-click period presets & explicit export label', async () => {
    const { unmount: unmountGroup } = render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/group-dashboard']}>
          <AdminGroupDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Filter Lanjutan/i })).toBeInTheDocument();
    });
    // Secondary group filter hidden by default
    expect(screen.queryByLabelText('Filter grup perusahaan')).not.toBeInTheDocument();

    // Reveal advanced filters on click
    fireEvent.click(screen.getByRole('button', { name: /Filter Lanjutan/i }));
    expect(screen.getByLabelText('Filter grup perusahaan')).toBeInTheDocument();
    expect(screen.getByLabelText(/Dari tanggal/i)).toBeInTheDocument();
    unmountGroup();

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/analytics']}>
          <AdminAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Bulan Lalu' })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Bulan Ini' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '90 Hari' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ekspor Rekap Absensi/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Semua Laporan/i })).toHaveAttribute(
      'href',
      '/admin/data?tab=reports',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Bulan Lalu' }));
    expect(screen.getByRole('button', { name: 'Bulan Lalu' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
