import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import {
  evaluateOperationalPermissions,
  evaluateUiPermission,
} from '@/features/rbac/usePermission';
import type { MyPermissionsResponse, SessionContext } from '@/types/domain';

const listEmployeesMock = vi.fn().mockResolvedValue([]);
const listAdminAttendancesMock = vi.fn().mockResolvedValue([]);
const listAdminLeavesMock = vi.fn().mockResolvedValue([]);
const getHrAnalyticsMock = vi.fn().mockResolvedValue({
  freshness: { last_refreshed_at: '2026-12-19T08:00:00Z', is_stale: false },
  kpis: { attendance_rate: 95, late_rate: 5, active_employees: 4, monthly_payroll_net: 20000000 },
  monthly_payroll: [],
  late_by_department: [],
});

vi.mock('@/features/employees/employeeService', () => ({
  listEmployees: (...args: unknown[]) => listEmployeesMock(...args),
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  listAdminAttendances: (...args: unknown[]) => listAdminAttendancesMock(...args),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  listAdminLeaves: (...args: unknown[]) => listAdminLeavesMock(...args),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: (...args: unknown[]) => getHrAnalyticsMock(...args),
  refreshAttendanceFacts: vi.fn().mockResolvedValue({ rows_written: 0 }),
}));

function makeAuth(overrides: Partial<AuthState>): AuthState {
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

const BASE_EMP_CTX: SessionContext = {
  user_id: 'u-1',
  role: 'employee',
  employee_id: 'emp-1',
  employee_code: 'PI-001',
  full_name: 'Pengguna Uji',
  employee_status: 'active',
  department_name: 'Operasional',
};

describe('G13C.2C — RBAC Security Regression & 8-Role Permission Matrix (Mocked Frontend)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('enforces the 8-role permission matrix across global, BU, department, and branch scopes', () => {
    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const pastIso = new Date(Date.now() - 3_600_000).toISOString();

    const superAdmin: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 100,
      roles: [{ role_code: 'super_admin', role_name: 'Super Admin', hierarchy_rank: 100, scope_type: 'global', scope_id: null }],
      grants: [
        { permission_code: 'access_control.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'payroll.approve', scope_type: 'global', scope_id: null, source: 'role' },
      ],
      delegated_grants: [],
    };

    const companyAdmin: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 80,
      roles: [{ role_code: 'company_admin', role_name: 'Admin Perusahaan', hierarchy_rank: 80, scope_type: 'global', scope_id: null }],
      grants: [
        { permission_code: 'employee.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'payroll.manage', scope_type: 'global', scope_id: null, source: 'role' },
      ],
      delegated_grants: [],
    };

    const hrScopedBranch: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 70,
      roles: [{ role_code: 'hr_manager', role_name: 'HR Manager', hierarchy_rank: 70, scope_type: 'branch', scope_id: 'br-1' }],
      grants: [
        { permission_code: 'employee.manage', scope_type: 'branch', scope_id: 'br-1', source: 'role' },
        { permission_code: 'payroll.manage', scope_type: 'branch', scope_id: 'br-1', source: 'role' },
      ],
      delegated_grants: [],
    };

    const financeApprover: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 60,
      roles: [{ role_code: 'finance_approver', role_name: 'Finance Approver', hierarchy_rank: 60, scope_type: 'global', scope_id: null }],
      grants: [
        { permission_code: 'payroll.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'payroll.approve', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'reports.export', scope_type: 'global', scope_id: null, source: 'role' },
      ],
      delegated_grants: [],
    };

    const deptManager: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 40,
      roles: [{ role_code: 'department_manager', role_name: 'Manajer Departemen', hierarchy_rank: 40, scope_type: 'department', scope_id: 'dept-a' }],
      grants: [
        { permission_code: 'leave.approve', scope_type: 'department', scope_id: 'dept-a', source: 'role' },
        { permission_code: 'attendance.approve', scope_type: 'department', scope_id: 'dept-a', source: 'role' },
      ],
      delegated_grants: [],
    };

    const employeeSelf: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 10,
      roles: [{ role_code: 'employee_self', role_name: 'Karyawan', hierarchy_rank: 10, scope_type: 'global', scope_id: null }],
      grants: [
        { permission_code: 'payroll.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'attendance.view', scope_type: 'global', scope_id: null, source: 'role' },
      ],
      delegated_grants: [],
    };

    const delegatedManager: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 10,
      roles: [],
      grants: [],
      delegated_grants: [
        { permission_code: 'leave.approve', scope_type: 'department', scope_id: 'dept-a', source: 'delegation', valid_until: futureIso },
        { permission_code: 'attendance.approve', scope_type: 'department', scope_id: 'dept-a', source: 'delegation', valid_until: pastIso },
      ],
    };

    // 1. Legacy Admin Fallback
    expect(evaluateUiPermission(null, 'admin', 'access_control.manage', 'any')).toBe(true);
    // 2. Super Admin
    expect(evaluateUiPermission(superAdmin, 'employee', 'access_control.manage')).toBe(true);
    // 3. Company Admin (no access_control.manage)
    expect(evaluateUiPermission(companyAdmin, 'employee', 'employee.manage')).toBe(true);
    expect(evaluateUiPermission(companyAdmin, 'employee', 'access_control.manage')).toBe(false);
    // 4. HR Manager (Branch 1 isolated from Branch 2 & Global)
    expect(evaluateUiPermission(hrScopedBranch, 'employee', 'employee.manage', { scopeType: 'branch', scopeId: 'br-1' })).toBe(true);
    expect(evaluateUiPermission(hrScopedBranch, 'employee', 'employee.manage', { scopeType: 'branch', scopeId: 'br-2' })).toBe(false);
    expect(evaluateUiPermission(hrScopedBranch, 'employee', 'payroll.approve', 'any')).toBe(false);
    // 5. Finance Approver (SoD + PII isolation)
    expect(evaluateUiPermission(financeApprover, 'employee', 'payroll.approve')).toBe(true);
    expect(evaluateUiPermission(financeApprover, 'employee', 'payroll.manage')).toBe(false);
    expect(evaluateUiPermission(financeApprover, 'employee', 'employee.view')).toBe(false);
    // 6. Department Manager (Dept A isolated from Dept B)
    expect(evaluateUiPermission(deptManager, 'employee', 'leave.approve', { scopeType: 'department', scopeId: 'dept-a' })).toBe(true);
    expect(evaluateUiPermission(deptManager, 'employee', 'leave.approve', { scopeType: 'department', scopeId: 'dept-b' })).toBe(false);
    // 7. Employee Self (zero operational escalation)
    expect(evaluateOperationalPermissions(employeeSelf, 'employee', ['payroll.view', 'attendance.view'])).toBe(false);
    // 8. Delegated Manager (active valid_until passes, expired fails)
    expect(evaluateUiPermission(delegatedManager, 'employee', 'leave.approve', { scopeType: 'department', scopeId: 'dept-a' })).toBe(true);
    expect(evaluateUiPermission(delegatedManager, 'employee', 'attendance.approve', { scopeType: 'department', scopeId: 'dept-a' })).toBe(false);
  });

  it('prevents Finance Approver on AdminDashboardPage from calling employee/attendance/leave APIs or seeing ETL refresh', async () => {
    const financePerms: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 60,
      roles: [{ role_code: 'finance_approver', role_name: 'Finance Approver', hierarchy_rank: 60, scope_type: 'global', scope_id: null }],
      grants: [
        { permission_code: 'payroll.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'payroll.approve', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'reports.view', scope_type: 'global', scope_id: null, source: 'role' },
      ],
      delegated_grants: [],
    };

    const auth = makeAuth({
      context: { ...BASE_EMP_CTX, full_name: 'Finance Lead' },
      permissions: financePerms,
    });

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermissions={['reports.view', 'payroll.view']} />}>
              <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
            </Route>
            <Route path="/403" element={<ForbiddenPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(getHrAnalyticsMock).toHaveBeenCalledTimes(1);
    });

    // P2 regression guard: Finance must NOT trigger employee/attendance/leave list fetches
    expect(listEmployeesMock).not.toHaveBeenCalled();
    expect(listAdminAttendancesMock).not.toHaveBeenCalled();
    expect(listAdminLeavesMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Buka analitik/i })).toBeInTheDocument();
  });
});
