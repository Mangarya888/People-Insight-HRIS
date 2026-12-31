import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApprovalMonitoringPage } from '@/features/approvals/AdminApprovalMonitoringPage';
import { AdminApprovalWorkflowsPage } from '@/features/approvals/AdminApprovalWorkflowsPage';
import { DelegatedApprovalsPage } from '@/features/approvals/DelegatedApprovalsPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { RbacAssignmentDelegationPanels } from '@/features/rbac/RbacAssignmentDelegationPanels';
import type { RbacOverviewResponse } from '@/types/domain';

const getMyNotificationsMock = vi.fn();
const markNotificationReadMock = vi.fn();
const markAllNotificationsReadMock = vi.fn();
const updateDelegationMock = vi.fn();
const listWorkflowsMock = vi.fn();
const upsertWorkflowMock = vi.fn();
const getMonitoringMock = vi.fn();
const getHistoryMock = vi.fn();
const getInboxMock = vi.fn();
const getMyApprovalHistoryMock = vi.fn();
const listDepartmentsMock = vi.fn();
const listEmployeesMock = vi.fn();
const getOrgTreeMock = vi.fn();

vi.mock('@/features/notifications/notificationService', () => ({
  getMyNotifications: (...args: unknown[]) => getMyNotificationsMock(...args),
  markNotificationRead: (...args: unknown[]) => markNotificationReadMock(...args),
  markAllNotificationsRead: (...args: unknown[]) => markAllNotificationsReadMock(...args),
}));

vi.mock('@/features/rbac/rbacService', () => ({
  adminAssignUserRole: vi.fn().mockResolvedValue({}),
  managePermissionDelegation: vi.fn().mockResolvedValue({}),
  updatePermissionDelegation: (...args: unknown[]) => updateDelegationMock(...args),
  adminRevokePermissionDelegation: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/features/approvals/approvalEngineService', () => ({
  APPROVAL_MODULE_LABELS: {
    leave: 'Izin & Cuti',
    overtime: 'Lembur',
    attendance_correction: 'Koreksi Absensi',
    payroll: 'Payroll',
  },
  APPROVER_TYPE_LABELS: {
    solid_manager: 'Atasan Langsung (Solid Manager)',
    department_head: 'Kepala Departemen',
    hr: 'HR Manager / Admin',
    finance: 'Finance Approver',
    specific_role: 'Role Spesifik',
    specific_employee: 'Karyawan Spesifik',
  },
  listApprovalWorkflows: (...args: unknown[]) => listWorkflowsMock(...args),
  upsertApprovalWorkflow: (...args: unknown[]) => upsertWorkflowMock(...args),
  getApprovalMonitoring: (...args: unknown[]) => getMonitoringMock(...args),
  escalateOverdueApprovals: vi.fn().mockResolvedValue({ escalated_count: 1 }),
  getApprovalInstanceHistory: (...args: unknown[]) => getHistoryMock(...args),
  getMyApprovalInbox: (...args: unknown[]) => getInboxMock(...args),
  processApprovalAction: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/features/approvals/approvalHistoryService', () => ({
  getMyApprovalHistory: (...args: unknown[]) => getMyApprovalHistoryMock(...args),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: (...args: unknown[]) => listDepartmentsMock(...args),
  listEmployees: (...args: unknown[]) => listEmployeesMock(...args),
}));

vi.mock('@/features/organization/organizationService', () => ({
  adminGetOrganizationTree: (...args: unknown[]) => getOrgTreeMock(...args),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  getManagerLeaveRequests: vi.fn().mockResolvedValue([]),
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

const CO_ID = '00000000-0000-4000-8000-000000000010';
const DEPT_ID = '11111111-1111-4111-8111-111111111111';
const EMP_ID = '22222222-2222-4222-8222-222222222222';
const PROF1_ID = '33333333-3333-4333-8333-333333333333';
const PROF2_ID = '44444444-4444-4444-8444-444444444444';

function makeAuth(): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: {
      user_id: PROF1_ID,
      role: 'admin',
      employee_id: EMP_ID,
      employee_code: 'PI-001',
      full_name: 'Admin B3',
      employee_status: 'active',
      department_name: 'Teknologi Informasi',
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
      grants: [
        { permission_code: 'access_control.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'access_control.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'organization.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'leave.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'reports.view', scope_type: 'global', scope_id: null, source: 'role' },
      ],
      delegated_grants: [],
    },
    permissionsError: null,
    companies: [
      {
        id: CO_ID,
        group_id: 'g-1',
        group_name: 'Grup PI',
        code: 'PI-HQ',
        legal_name: 'PT PeopleInsight',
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
        membership_role: 'company_admin',
        employee_code_prefix: 'PI-',
        default_work_start: '08:00',
        default_work_end: '17:00',
        default_late_grace_minutes: 10,
        allow_cross_dept_assignments: true,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    activeCompanyId: CO_ID,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

describe('G15-B.3 — RBAC, Delegation Edit, Workflow Scope, Monitoring Dept Filter, Inbox History & Notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMyNotificationsMock.mockResolvedValue({ unread_count: 0, items: [] });
    markNotificationReadMock.mockResolvedValue(undefined);
    markAllNotificationsReadMock.mockResolvedValue(undefined);
    listDepartmentsMock.mockResolvedValue([{ id: DEPT_ID, code: 'ENG', name: 'Teknologi Informasi', is_active: true }]);
    listEmployeesMock.mockResolvedValue([
      { id: EMP_ID, employee_code: 'PI-001', full_name: 'Andi Pratama', status: 'active' },
    ]);
    getOrgTreeMock.mockResolvedValue({
      summary: { total_business_units: 0, total_branches: 0, total_departments: 1, total_positions: 0, total_active_assignments: 0 },
      business_units: [],
      branches: [],
      departments: [{ id: DEPT_ID, code: 'ENG', name: 'Teknologi Informasi', is_active: true }],
      job_grades: [],
      job_positions: [],
      active_assignments: [],
      reporting_lines: [],
    });
  });

  it('renders NotificationBell unread count, opens notification list, and marks all read', async () => {
    getMyNotificationsMock.mockResolvedValue({
      unread_count: 2,
      items: [
        {
          id: 'n-1',
          company_id: CO_ID,
          event_type: 'delegation_created',
          module_type: 'delegation',
          entity_id: null,
          approval_instance_id: null,
          title: 'Delegasi Persetujuan Diterima',
          body: 'Anda menerima delegasi sementara.',
          metadata: {},
          is_read: false,
          read_at: null,
          created_at: '2026-12-20T08:00:00Z',
        },
      ],
    });

    render(
      <AuthContext.Provider value={makeAuth()}>
        <NotificationBell />
      </AuthContext.Provider>,
    );

    const btn = await screen.findByRole('button', { name: /Notifikasi \(2 belum dibaca\)/i });
    fireEvent.click(btn);
    expect(await screen.findByText('Delegasi Persetujuan Diterima')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tandai semua dibaca/i }));
    await waitFor(() => {
      expect(markAllNotificationsReadMock).toHaveBeenCalledTimes(1);
    });
  });

  it('supports editing an existing delegation and company scope in RbacAssignmentDelegationPanels', async () => {
    updateDelegationMock.mockResolvedValue({});
    const onChanged = vi.fn().mockResolvedValue(undefined);
    const overview: RbacOverviewResponse = {
      summary: { total_roles: 1, total_permissions: 1, active_assignments: 0, active_delegations: 1 },
      roles: [],
      permissions: [
        { id: 'p1', code: 'leave.approve', category: 'Cuti', name: 'Setujui Cuti', description: '', is_sensitive_delegation: false },
      ],
      users: [
        { profile_id: PROF1_ID, base_role: 'admin', employee_code: null, display_name: 'Admin B3', employee_status: null },
        { profile_id: PROF2_ID, base_role: 'employee', employee_code: 'PI-002', display_name: 'Siti', employee_status: 'active' },
      ],
      assignments: [],
      delegations: [
        {
          id: 'del-99',
          delegator_profile_id: PROF1_ID,
          delegator_name: 'Admin B3',
          delegate_profile_id: PROF2_ID,
          delegate_name: 'Siti',
          delegated_permissions: ['leave.approve'],
          scope_type: 'company',
          scope_id: CO_ID,
          valid_from: '2026-12-20T08:00:00Z',
          valid_until: '2099-12-25T17:00:00Z',
          revoked_at: null,
          revoke_reason: null,
          reason: 'Cuti tahunan',
          created_at: '2026-12-20T07:00:00Z',
        },
      ],
      audit_logs: [],
    };

    render(
      <AuthContext.Provider value={makeAuth()}>
        <RbacAssignmentDelegationPanels
          mode="delegations"
          overview={overview}
          orgTree={null}
          onChanged={onChanged}
          onError={vi.fn()}
        />
      </AuthContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    expect(screen.getByText('Ubah Delegasi Sementara')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Alasan Delegasi/i), { target: { value: 'Diperpanjang 3 hari' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan Delegasi/i }));

    await waitFor(() => {
      expect(updateDelegationMock).toHaveBeenCalledWith(
        expect.objectContaining({
          delegation_id: 'del-99',
          scope_type: 'company',
          scope_id: CO_ID,
          reason: 'Diperpanjang 3 hari',
        }),
      );
    });
  });

  it('supports department filtering and status-transition audit trail in AdminApprovalMonitoringPage', async () => {
    getMonitoringMock.mockResolvedValue([
      {
        instance_id: 'inst-1',
        module_type: 'leave',
        entity_id: 'ent-1',
        department_id: DEPT_ID,
        department_name: 'Teknologi Informasi',
        workflow_code: 'leave_default',
        workflow_name: 'Cuti Standar',
        workflow_version: 1,
        overall_status: 'pending',
        current_step_order: 1,
        current_step_started_at: '2026-12-20T01:00:00Z',
        current_step_due_at: '2026-12-20T02:00:00Z',
        is_overdue: true,
        escalated_count: 0,
        last_escalated_at: null,
        completed_at: null,
        created_at: '2026-12-20T01:00:00Z',
        requester_name: 'Andi Pratama',
        requester_code: 'PI-001',
      },
    ]);
    getHistoryMock.mockResolvedValue([
      {
        id: 'dec-1',
        step_order: 1,
        step_name: 'Pengajuan Awal',
        approver_type: 'requester',
        actor_profile_id: PROF1_ID,
        actor_name: 'Andi Pratama',
        acted_via_delegation_id: null,
        action: 'submitted',
        previous_status: 'draft',
        new_status: 'pending',
        note: 'Workflow leave_default v1',
        created_at: '2026-12-20T01:00:00Z',
      },
    ]);

    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter>
          <AdminApprovalMonitoringPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Andi Pratama/)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Filter departemen monitoring'), {
      target: { value: DEPT_ID },
    });
    await waitFor(() => {
      expect(getMonitoringMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ departmentId: DEPT_ID }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Linimasa' }));
    expect(await screen.findByText(/draft → pending/)).toBeInTheDocument();
  });

  it('renders DelegatedApprovalsPage Inbox quick filters and Approval History tab', async () => {
    getInboxMock.mockResolvedValue([]);
    getMyApprovalHistoryMock.mockResolvedValue([
      {
        decision_id: 'd-1',
        instance_id: 'inst-9',
        company_id: CO_ID,
        module_type: 'leave',
        entity_id: 'lv-9',
        workflow_name: 'Cuti Standar',
        workflow_version: 1,
        step_order: 1,
        step_name: 'Atasan Langsung',
        approver_type: 'solid_manager',
        action: 'approved',
        previous_status: 'pending',
        new_status: 'pending',
        acted_via_delegation_id: 'del-1',
        on_behalf_of_profile_id: PROF2_ID,
        note: '[Delegasi] Setuju',
        created_at: '2026-12-20T08:00:00Z',
        current_overall_status: 'approved',
        requester_name: 'Andi Pratama',
        requester_code: 'PI-001',
      },
    ]);

    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter>
          <DelegatedApprovalsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const histTab = await screen.findByRole('tab', { name: /Riwayat Keputusan\s*1/i });
    fireEvent.click(histTab);
    expect(await screen.findByText(/\[Delegasi\] Setuju/)).toBeInTheDocument();
  });

  it('renders scope and escalation target selectors in AdminApprovalWorkflowsPage builder', async () => {
    listWorkflowsMock.mockResolvedValue([]);
    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter>
          <AdminApprovalWorkflowsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Buat Alur Baru/i }));
    expect(await screen.findByLabelText(/Cakupan Alur/i)).toBeInTheDocument();
    expect(screen.getByText(/Target Eskalasi SLA/i)).toBeInTheDocument();
  });
});
