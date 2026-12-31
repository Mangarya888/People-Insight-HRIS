import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { DelegatedApprovalsPage } from '@/features/approvals/DelegatedApprovalsPage';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminDataPage } from '@/features/data-management/AdminDataPage';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { evaluateUiPermission } from '@/features/rbac/usePermission';
import type { MyPermissionsResponse, SessionContext } from '@/types/domain';

vi.mock('@/features/payroll/payrollService', () => ({
  listPayrollPeriods: vi.fn().mockResolvedValue([
    {
      id: 'per-1',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      status: 'draft',
      finalized_by: null,
      finalized_at: null,
      created_at: '2026-12-01T00:00:00Z',
    },
  ]),
  listPayrollRecordsByPeriod: vi.fn().mockResolvedValue([
    {
      id: 'rec-1',
      period_id: 'per-1',
      employee_id: 'emp-1',
      employee_code_snapshot: 'PI-001',
      name_snapshot: 'Karyawan Demo',
      department_id: 'dept-1',
      department_name_snapshot: 'Operasional',
      base_salary: 5000000,
      fixed_allowance: 500000,
      meal_rate: 25000,
      present_days: 20,
      meal_total: 500000,
      overtime: 0,
      overtime_auto: 0,
      bonus: 0,
      deduction: 0,
      gross: 6000000,
      net: 6000000,
      payment_status: 'unpaid',
      paid_at: null,
    },
  ]),
  listSalaryComponents: vi.fn().mockResolvedValue([]),
  generatePayroll: vi.fn(),
  finalizePayroll: vi.fn(),
  markPayrollPaid: vi.fn(),
  setSalaryComponent: vi.fn(),
  updatePayrollDraft: vi.fn(),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: vi.fn().mockResolvedValue([]),
  listDepartments: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  listEtlRuns: vi.fn().mockResolvedValue([]),
  getHrReport: vi.fn().mockResolvedValue([]),
  importEmployeeRows: vi.fn(),
  refreshAttendanceFacts: vi.fn(),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  getManagerLeaveRequests: vi.fn().mockResolvedValue([
    {
      id: 'lv-1',
      employee_id: 'emp-sub-1',
      employee_code: 'PI-002',
      full_name: 'Bawahan Demo',
      leave_type: 'permission',
      start_date: '2026-12-22',
      end_date: '2026-12-22',
      reason: 'Urusan keluarga sintetis',
      evidence_path: null,
      status: 'pending',
      approval_stage: 'manager',
      manager_note: null,
      created_at: '2026-12-19T01:00:00Z',
    },
    {
      id: 'lv-self',
      employee_id: 'emp-delegate-1',
      employee_code: 'PI-003',
      full_name: 'Penerima Delegasi',
      leave_type: 'permission',
      start_date: '2026-12-23',
      end_date: '2026-12-23',
      reason: 'Pengajuan pribadi',
      evidence_path: null,
      status: 'pending',
      approval_stage: 'manager',
      manager_note: null,
      created_at: '2026-12-19T01:00:00Z',
    },
  ]),
  managerReviewLeaveRequest: vi.fn().mockResolvedValue({}),
  getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  getLeaveDisplayStatus: () => ({ label: 'Menunggu Atasan', tone: 'warning' as const }),
}));

vi.mock('@/features/overtime/overtimeService', () => ({
  getManagerOvertimeRequests: vi.fn().mockResolvedValue([]),
  managerReviewOvertimeRequest: vi.fn().mockResolvedValue({}),
  getOvertimeApprovalLogs: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  getManagerAttendanceCorrections: vi.fn().mockResolvedValue([]),
  managerReviewAttendanceCorrection: vi.fn().mockResolvedValue({}),
  getAttendanceCorrectionLogs: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: false,
  supabase: null,
}; return { ...mocked, requireSupabaseClient: () => mocked.supabase }; });

function buildAuthState(overrides: Partial<AuthState>): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: null,
    permissions: null,
    permissionsError: null,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    clearNotice: vi.fn(),
    ...overrides,
  };
}

const ADMIN_CTX: SessionContext = {
  user_id: 'u-admin',
  role: 'admin',
  employee_id: null,
  employee_code: null,
  full_name: 'Legacy Admin',
  employee_status: null,
  department_name: null,
};

const FINANCE_CTX: SessionContext = {
  user_id: 'u-fin',
  role: 'employee',
  employee_id: 'emp-fin-1',
  employee_code: 'PI-FIN',
  full_name: 'Finance Approver Demo',
  employee_status: 'active',
  department_name: 'Keuangan',
};

const FINANCE_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 60,
  roles: [
    {
      role_code: 'finance_approver',
      role_name: 'Finance Approver',
      hierarchy_rank: 60,
      scope_type: 'global',
      scope_id: null,
    },
  ],
  grants: [
    { permission_code: 'payroll.view', scope_type: 'global', scope_id: null, source: 'role' },
    { permission_code: 'payroll.approve', scope_type: 'global', scope_id: null, source: 'role' },
    { permission_code: 'overtime.view', scope_type: 'global', scope_id: null, source: 'role' },
    { permission_code: 'overtime.approve', scope_type: 'global', scope_id: null, source: 'role' },
    { permission_code: 'reports.view', scope_type: 'global', scope_id: null, source: 'role' },
    { permission_code: 'reports.export', scope_type: 'global', scope_id: null, source: 'role' },
  ],
  delegated_grants: [],
};

const DEPT_MANAGER_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 40,
  roles: [
    {
      role_code: 'department_manager',
      role_name: 'Manajer Departemen',
      hierarchy_rank: 40,
      scope_type: 'department',
      scope_id: 'dept-1',
    },
  ],
  grants: [
    { permission_code: 'leave.view', scope_type: 'department', scope_id: 'dept-1', source: 'role' },
    { permission_code: 'leave.approve', scope_type: 'department', scope_id: 'dept-1', source: 'role' },
    { permission_code: 'reports.view', scope_type: 'department', scope_id: 'dept-1', source: 'role' },
  ],
  delegated_grants: [],
};

const EMPLOYEE_SELF_ONLY_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: false,
  max_rank: 10,
  roles: [
    {
      role_code: 'employee_self',
      role_name: 'Karyawan (Self-Service)',
      hierarchy_rank: 10,
      scope_type: 'global',
      scope_id: null,
    },
  ],
  grants: [
    { permission_code: 'payroll.view', scope_type: 'global', scope_id: null, source: 'role' },
    { permission_code: 'leave.view', scope_type: 'global', scope_id: null, source: 'role' },
  ],
  delegated_grants: [],
};

describe('G13C.2B — Frontend Operational Permission & Delegated Queue Alignment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('supports legacy admin fallback on permission-protected routes and sidebar', () => {
    const auth = buildAuthState({
      context: ADMIN_CTX,
      permissions: {
        is_legacy_admin_fallback: true,
        max_rank: 100,
        roles: [
          {
            role_code: 'super_admin',
            role_name: 'Super Admin (Legacy Fallback)',
            hierarchy_rank: 100,
            scope_type: 'global',
            scope_id: null,
          },
        ],
        grants: [],
        delegated_grants: [],
      },
    });

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermissions={['payroll.view']} />}>
              <Route
                path="/admin/payroll"
                element={
                  <AppShell role="admin" pageTitle="Payroll">
                    <div>Konten Payroll Legacy Admin</div>
                  </AppShell>
                }
              />
            </Route>
            <Route path="/403" element={<ForbiddenPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText('Konten Payroll Legacy Admin')).toBeInTheDocument();
    expect(screen.getByText('Karyawan')).toBeInTheDocument();
    expect(screen.getByText('Hak Akses')).toBeInTheDocument();
  });

  it('allows Finance Approver to access /admin/payroll, hides unauthorized menus & buttons, and blocks /admin/documents', async () => {
    const auth = buildAuthState({
      context: FINANCE_CTX,
      permissions: FINANCE_PERMS,
    });

    const { unmount } = render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <Routes>
            <Route
              element={
                <ProtectedRoute
                  requiredPermissions={['payroll.view', 'payroll.manage', 'payroll.approve']}
                />
              }
            >
              <Route path="/admin/payroll" element={<AdminPayrollPage />} />
            </Route>
            <Route path="/403" element={<ForbiddenPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Finalisasi periode/i })).toBeInTheDocument();
    });

    // Finance Approver MUST NOT see HR payroll.manage actions or inaccessible menus
    expect(screen.queryByRole('button', { name: /Generate draft payroll/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Komponen & Pajak/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Dokumen')).not.toBeInTheDocument();
    expect(screen.queryByText('Hak Akses')).not.toBeInTheDocument();

    unmount();

    // Finance Approver navigating to /admin/documents gets 403
    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/documents']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermissions={['employee.manage']} />}>
              <Route path="/admin/documents" element={<div>Rahasia Dokumen</div>} />
            </Route>
            <Route path="/403" element={<ForbiddenPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/403 · Akses ditolak/i)).toBeInTheDocument();
  });

  it('restricts AdminDataPage for Finance Approver to payroll_final CSV report only', async () => {
    const auth = buildAuthState({
      context: FINANCE_CTX,
      permissions: FINANCE_PERMS,
    });

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/data']}>
          <AdminDataPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.queryByRole('tab', { name: /Impor Karyawan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Sinkronisasi Analitik/i })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Pusat Ekspor Laporan/i })).toBeInTheDocument();
    expect(screen.getByText('Laporan Payroll Final (Simulasi)')).toBeInTheDocument();
    expect(screen.queryByText('Data Master Karyawan')).not.toBeInTheDocument();
    expect(screen.queryByText('Ringkasan Pengajuan Izin')).not.toBeInTheDocument();
  });

  it('supports Department Manager scoped route access and blocks payroll/access-control', () => {
    const auth = buildAuthState({
      context: { ...FINANCE_CTX, full_name: 'Manajer Operasional' },
      permissions: DEPT_MANAGER_PERMS,
    });

    const { unmount } = render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/leaves']}>
          <Routes>
            <Route
              element={<ProtectedRoute requiredPermissions={['leave.view', 'leave.approve', 'leave.manage']} />}
            >
              <Route path="/admin/leaves" element={<div>Halaman Izin Scope Dept</div>} />
            </Route>
            <Route path="/403" element={<ForbiddenPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByText('Halaman Izin Scope Dept')).toBeInTheDocument();
    unmount();

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/payroll']}>
          <Routes>
            <Route
              element={<ProtectedRoute requiredPermissions={['payroll.view', 'payroll.manage', 'payroll.approve']} />}
            >
              <Route path="/admin/payroll" element={<div>Payroll Terlarang</div>} />
            </Route>
            <Route path="/403" element={<ForbiddenPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByText(/403 · Akses ditolak/i)).toBeInTheDocument();
  });

  it('prevents employee_self-only role from unlocking operational routes while preserving ESS compatibility', () => {
    expect(
      evaluateUiPermission(EMPLOYEE_SELF_ONLY_PERMS, 'employee', 'payroll.view', 'any'),
    ).toBe(false);

    const auth = buildAuthState({
      context: { ...FINANCE_CTX, full_name: 'Staf Reguler' },
      permissions: EMPLOYEE_SELF_ONLY_PERMS,
    });

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/employee/dashboard']}>
          <Routes>
            <Route element={<ProtectedRoute allowedRole="employee" />}>
              <Route
                path="/employee/dashboard"
                element={
                  <AppShell role="employee" pageTitle="Beranda">
                    <div>Beranda ESS</div>
                  </AppShell>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText('Beranda ESS')).toBeInTheDocument();
    expect(screen.queryByText('Modul Operasional')).not.toBeInTheDocument();
  });

  it('handles delegation expiration, displays active delegation context, and blocks self-approval in DelegatedApprovalsPage', async () => {
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();
    const pastIso = new Date(Date.now() - 86_400_000).toISOString();

    const delegatePerms: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 10,
      roles: [],
      grants: [],
      delegated_grants: [
        {
          permission_code: 'leave.approve',
          scope_type: 'department',
          scope_id: 'dept-1',
          source: 'delegation',
          valid_until: futureIso,
        },
        {
          permission_code: 'overtime.approve',
          scope_type: 'department',
          scope_id: 'dept-1',
          source: 'delegation',
          valid_until: pastIso,
        },
      ],
    };

    expect(evaluateUiPermission(delegatePerms, 'employee', 'leave.approve', 'any')).toBe(true);
    expect(evaluateUiPermission(delegatePerms, 'employee', 'overtime.approve', 'any')).toBe(false);

    const auth = buildAuthState({
      context: { ...FINANCE_CTX, employee_id: 'emp-delegate-1', full_name: 'Penerima Delegasi' },
      permissions: delegatePerms,
    });

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/employee/approvals']}>
          <DelegatedApprovalsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Delegasi Persetujuan Aktif')).toBeInTheDocument();
      expect(screen.getByText(/Bawahan Demo/i)).toBeInTheDocument();
    });

    // Self-approval is blocked on own request
    expect(screen.getByText('Self-approval tidak diizinkan.')).toBeInTheDocument();
  });

  it('renders loading state on ProtectedRoute and permission error retry with refreshPermissions in AppShell', async () => {
    const refreshMock = vi.fn().mockResolvedValue(undefined);

    const loadingAuth = buildAuthState({
      loading: false,
      permissionsLoading: true,
      context: ADMIN_CTX,
    });

    const { unmount } = render(
      <AuthContext.Provider value={loadingAuth}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermissions={['reports.view']} />}>
              <Route path="/admin/dashboard" element={<div>Dashboard</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/Memeriksa sesi dan hak akses/i)).toBeInTheDocument();
    unmount();

    const errorAuth = buildAuthState({
      context: ADMIN_CTX,
      permissionsError: 'RPC_TIMEOUT',
      refreshPermissions: refreshMock,
    });

    render(
      <AuthContext.Provider value={errorAuth}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AppShell role="admin" pageTitle="Ringkasan">
            <div>Konten</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/Sinkronisasi hak akses RBAC tertunda/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Muat ulang hak akses/i }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });
});
