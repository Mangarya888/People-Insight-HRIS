import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApprovalMonitoringPage } from '@/features/approvals/AdminApprovalMonitoringPage';
import { AdminApprovalWorkflowsPage } from '@/features/approvals/AdminApprovalWorkflowsPage';
import { approvalWorkflowFormSchema } from '@/features/approvals/approvalEngineSchemas';
import { DelegatedApprovalsPage } from '@/features/approvals/DelegatedApprovalsPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import type { MyPermissionsResponse, SessionContext } from '@/types/domain';

const listWorkflowsMock = vi.fn();
const upsertWorkflowMock = vi.fn();
const getMonitoringMock = vi.fn();
const escalateMock = vi.fn();
const getHistoryMock = vi.fn();
const getInboxMock = vi.fn();
const processActionMock = vi.fn();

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
  escalateOverdueApprovals: (...args: unknown[]) => escalateMock(...args),
  getApprovalInstanceHistory: (...args: unknown[]) => getHistoryMock(...args),
  getMyApprovalInbox: (...args: unknown[]) => getInboxMock(...args),
  processApprovalAction: (...args: unknown[]) => processActionMock(...args),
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

function buildAuth(overrides: Partial<AuthState>): AuthState {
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
  full_name: 'Admin Enterprise',
  employee_status: null,
  department_name: null,
};

const ADMIN_PERMS: MyPermissionsResponse = {
  is_legacy_admin_fallback: true,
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
  grants: [],
  delegated_grants: [],
};

describe('G13D — Configurable Enterprise Approval Engine (Mocked Frontend)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listWorkflowsMock.mockResolvedValue([
      {
        id: 'wf-1',
        workflow_code: 'leave_default',
        version: 1,
        module_type: 'leave',
        name: 'Persetujuan Izin & Cuti Standar',
        description: 'Alur 2 tahap',
        scope_type: 'global',
        scope_id: null,
        effective_from: '2026-12-01',
        effective_to: null,
        is_active: true,
        is_locked: true,
        created_at: '2026-12-01T00:00:00Z',
        steps: [
          {
            id: 'st-1',
            step_order: 1,
            parallel_group_key: 'seq_1',
            approval_mode: 'all',
            step_name: 'Persetujuan Atasan Langsung',
            approver_type: 'solid_manager',
            target_role_code: null,
            target_employee_id: null,
            allow_delegation: true,
            skip_if_unassigned: true,
            sla_hours: 24,
            escalation_target: 'hr',
          },
        ],
      },
    ]);
    upsertWorkflowMock.mockResolvedValue({
      workflow_id: 'wf-2',
      workflow_code: 'leave_default',
      version: 2,
      step_count: 2,
    });
    getMonitoringMock.mockResolvedValue([
      {
        instance_id: 'inst-1',
        module_type: 'leave',
        entity_id: 'lv-1',
        workflow_code: 'leave_default',
        workflow_name: 'Persetujuan Izin & Cuti Standar',
        workflow_version: 1,
        overall_status: 'pending',
        current_step_order: 1,
        current_step_started_at: '2026-12-18T00:00:00Z',
        current_step_due_at: '2026-12-19T00:00:00Z',
        is_overdue: true,
        escalated_count: 0,
        last_escalated_at: null,
        completed_at: null,
        created_at: '2026-12-18T00:00:00Z',
        requester_name: 'Karyawan Uji',
        requester_code: 'PI-001',
      },
    ]);
    escalateMock.mockResolvedValue({ escalated_count: 1 });
    getHistoryMock.mockResolvedValue([
      {
        id: 'dec-1',
        step_order: 1,
        step_name: 'Pengajuan Awal',
        approver_type: 'requester',
        actor_profile_id: 'u-emp',
        acted_via_delegation_id: null,
        action: 'submitted',
        note: 'Workflow leave_default v1',
        created_at: '2026-12-18T00:00:00Z',
      },
    ]);
    getInboxMock.mockResolvedValue([
      {
        instance_id: 'inst-1',
        module_type: 'payroll',
        entity_id: 'per-1',
        workflow_code: 'payroll_default',
        workflow_name: 'Persetujuan Finalisasi Payroll',
        workflow_version: 1,
        step_id: 'st-fin-1',
        step_order: 1,
        step_name: 'Persetujuan Finance Approver',
        approver_type: 'finance',
        approval_mode: 'all',
        requester_name: 'Periode Payroll',
        requester_code: 'PAYROLL',
        overall_status: 'pending',
        current_step_due_at: '2026-12-19T00:00:00Z',
        is_overdue: true,
        escalated_count: 0,
        via_delegation_id: 'del-1',
        created_at: '2026-12-18T00:00:00Z',
      },
    ]);
    processActionMock.mockResolvedValue({ overall_status: 'approved' });
  });

  it('validates sequential & parallel workflow builder schema rules (specific_role requires target_role_code)', () => {
    const bad = approvalWorkflowFormSchema.safeParse({
      workflow_code: 'leave_bad',
      module_type: 'leave',
      name: 'Invalid Role Step',
      scope_type: 'global',
      effective_from: '2026-12-20',
      is_active: true,
      steps: [
        {
          step_order: 1,
          parallel_group_key: 'p1',
          approval_mode: 'all',
          step_name: 'Role Step',
          approver_type: 'specific_role',
          target_role_code: null,
          allow_delegation: true,
          skip_if_unassigned: false,
          sla_hours: 24,
          escalation_target: 'hr',
        },
      ],
    });
    expect(bad.success).toBe(false);
  });

  it('renders /admin/approval-workflows, clones locked v1 to builder, and creates v2', async () => {
    const auth = buildAuth({ context: ADMIN_CTX, permissions: ADMIN_PERMS });

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/approval-workflows']}>
          <AdminApprovalWorkflowsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Persetujuan Izin & Cuti Standar/i)).toBeInTheDocument();
      expect(screen.getByText('Terkunci')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Buat Versi Baru dari Ini/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Versi Workflow/i }));

    await waitFor(() => {
      expect(upsertWorkflowMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/leave_default v2/i)).toBeInTheDocument();
    });
  });

  it('renders /admin/approval-monitoring with overdue SLA badge, escalation action, and timeline', async () => {
    const auth = buildAuth({ context: ADMIN_CTX, permissions: ADMIN_PERMS });

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/admin/approval-monitoring']}>
          <AdminApprovalMonitoringPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Karyawan Uji/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Eskalasi Melewati SLA \(1\)/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Linimasa/i }));
    await waitFor(() => {
      expect(screen.getByText(/Pengajuan Awal/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Tutup linimasa/i }));
    fireEvent.click(screen.getByRole('button', { name: /Eskalasi Melewati SLA \(1\)/i }));

    await waitFor(() => {
      expect(escalateMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/1 pengajuan berhasil dieskalasi/i)).toBeInTheDocument();
    });
  });

  it('displays Enterprise Inbox items with delegation badge and processes approval in DelegatedApprovalsPage', async () => {
    const empCtx: SessionContext = {
      user_id: 'u-fin',
      role: 'employee',
      employee_id: 'emp-fin',
      employee_code: 'PI-FIN',
      full_name: 'Finance Delegate',
      employee_status: 'active',
      department_name: 'Keuangan',
    };
    const auth = buildAuth({ context: empCtx, permissions: null });

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/employee/approvals']}>
          <DelegatedApprovalsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Kotak Masuk Persetujuan\s*1/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Kotak Masuk Persetujuan\s*1/i }));
    expect(screen.getByText(/Persetujuan Finalisasi Payroll/i)).toBeInTheDocument();
    expect(screen.getByText('Via Delegasi')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Setujui$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Konfirmasi$/i }));

    await waitFor(() => {
      expect(processActionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          instanceId: 'inst-1',
          action: 'approved',
          stepId: 'st-fin-1',
        }),
      );
    });
  });
});
