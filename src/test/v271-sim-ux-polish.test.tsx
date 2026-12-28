import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DelegatedApprovalsPage } from '@/features/approvals/DelegatedApprovalsPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { LeavePoliciesPanel } from '@/features/leaves/components/LeavePoliciesPanel';
import { listEmployeeAccountStatuses } from '@/services/accountLifecycleService';
import type {
  ApprovalInboxItem,
  Department,
  LeavePolicy,
  LeaveTypeConfig,
  ManagerLeaveRequest,
  SessionContext,
} from '@/types/domain';

const invokeMock = vi.fn();
const getSessionMock = vi.fn();
const refreshSessionMock = vi.fn();
const onAuthStateChangeMock = vi.fn();

vi.mock('@/lib/supabase', () => {
  const client = {
    functions: {
      invoke: (...args: unknown[]) => invokeMock(...args),
    },
    auth: {
      getSession: (...args: unknown[]) => getSessionMock(...args),
      refreshSession: (...args: unknown[]) => refreshSessionMock(...args),
      onAuthStateChange: (...args: unknown[]) => onAuthStateChangeMock(...args),
    },
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockResolvedValue({ data: [], error: null }),
    })),
  };
  return {
    isSupabaseConfigured: true,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

const getMyApprovalInboxMock = vi.fn<() => Promise<ApprovalInboxItem[]>>();
const getManagerLeaveRequestsMock = vi.fn<() => Promise<ManagerLeaveRequest[]>>();

vi.mock('@/features/approvals/approvalEngineService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/approvals/approvalEngineService')>();
  return {
    ...actual,
    getMyApprovalInbox: () => getMyApprovalInboxMock(),
    getApprovalInstanceHistory: vi.fn().mockResolvedValue([]),
    processApprovalAction: vi.fn().mockResolvedValue({}),
  };
});

vi.mock('@/features/approvals/approvalHistoryService', () => ({
  getMyApprovalHistory: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  getManagerLeaveRequests: () => getManagerLeaveRequestsMock(),
  getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  managerReviewLeaveRequest: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/features/overtime/overtimeService', () => ({
  getManagerOvertimeRequests: vi.fn().mockResolvedValue([]),
  getOvertimeApprovalLogs: vi.fn().mockResolvedValue([]),
  managerReviewOvertimeRequest: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  getManagerAttendanceCorrections: vi.fn().mockResolvedValue([]),
  getAttendanceCorrectionLogs: vi.fn().mockResolvedValue([]),
  managerReviewAttendanceCorrection: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';

function makeAuth(): AuthState {
  const context: SessionContext = {
    user_id: 'u-mgr-1',
    role: 'employee',
    employee_id: 'emp-mgr-1',
    employee_code: 'SIM-003',
    full_name: 'Dimas Saputra',
    employee_status: 'active',
    department_name: 'Operations',
  };
  return {
    context,
    permissions: null,
    permissionsLoading: false,
    permissionsError: null,
    companies: [
      {
        id: CO_HQ_ID,
        group_id: '00000000-0000-4000-8000-000000000001',
        group_name: 'PeopleInsight Enterprise Group',
        code: 'PI-HQ',
        legal_name: 'PT PeopleInsight Nusantara',
        display_name: 'PeopleInsight HQ',
        registration_number_demo: null,
        tax_id_demo: null,
        address: null,
        city: 'Makassar',
        logo_url: null,
        currency: 'IDR',
        timezone: 'Asia/Makassar',
        membership_role: 'member',
        is_default: true,
        is_current: true,
        is_active: true,
        employee_code_prefix: 'PI',
        default_work_start: '08:00:00',
        default_work_end: '17:00:00',
        default_late_grace_minutes: 15,
        allow_cross_dept_assignments: false,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    activeCompanyId: CO_HQ_ID,
    companySwitchNonce: 0,
    loading: false,
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

describe('v2.7.1 SIM-UX Polish (SIM-UX-01, SIM-UX-02, SIM-UX-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionMock.mockResolvedValue({
      data: { session: { expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });
    refreshSessionMock.mockResolvedValue({
      data: { session: { expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });
    onAuthStateChangeMock.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
  });

  it('[SIM-UX-01] defaults /employee/approvals to Kotak Masuk Persetujuan and honors explicit ?tab= query param', async () => {
    getMyApprovalInboxMock.mockResolvedValue([
      {
        instance_id: 'inst-101',
        company_id: CO_HQ_ID,
        module_type: 'leave',
        entity_id: 'lv-101',
        department_name: 'Operations',
        workflow_code: 'leave_std',
        workflow_name: 'Persetujuan Izin & Cuti Standar',
        workflow_version: 1,
        step_id: 'st-1',
        step_order: 1,
        step_name: 'Persetujuan Atasan Langsung',
        approver_type: 'solid_manager',
        approval_mode: 'all',
        requester_name: 'Ayu Lestari',
        requester_code: 'SIM-004',
        overall_status: 'pending',
        current_step_due_at: '2026-12-29T04:00:00Z',
        is_overdue: false,
        escalated_count: 0,
        via_delegation_id: null,
        created_at: '2026-12-28T04:00:00Z',
      },
    ]);
    getManagerLeaveRequestsMock.mockResolvedValue([
      {
        id: 'lv-101',
        employee_id: 'emp-4',
        employee_code: 'SIM-004',
        full_name: 'Ayu Lestari',
        leave_type: 'annual_leave',
        start_date: '2026-12-29',
        end_date: '2026-12-29',
        reason: 'Cuti tahunan',
        evidence_path: null,
        status: 'pending',
        approval_stage: 'manager',
        manager_note: null,
        created_at: '2026-12-28T04:00:00Z',
      },
    ]);

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/employee/approvals']}>
          <DelegatedApprovalsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const inboxTab = await screen.findByRole('tab', { name: /Kotak Masuk Persetujuan/i });
    expect(inboxTab).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      expect(screen.getByText(/Persetujuan Izin & Cuti Standar/i)).toBeInTheDocument();
    });
    unmount();

    // Explicit ?tab=overtime should select Lembur tab instead of engine
    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter initialEntries={['/employee/approvals?tab=overtime']}>
          <DelegatedApprovalsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const otTab = await screen.findByRole('tab', { name: /Lembur/i });
    expect(otTab).toHaveAttribute('aria-selected', 'true');
  });

  it('[SIM-UX-02] proactively refreshes expiring JWT (<= 60s) and retries once after HTTP 401 in accountLifecycleService', async () => {
    // Case A: Token expiring in 30s -> proactive refreshSession before invoke
    getSessionMock.mockResolvedValueOnce({
      data: { session: { expires_at: Math.floor(Date.now() / 1000) + 30 } },
      error: null,
    });
    invokeMock.mockResolvedValueOnce({ data: { 'u-1': { email: 'a@demo.test' } }, error: null });

    const resA = await listEmployeeAccountStatuses(CO_HQ_ID);
    expect(refreshSessionMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(resA['u-1']?.email).toBe('a@demo.test');

    vi.clearAllMocks();

    // Case B: Token looks fresh (> 60s), first invoke returns HTTP 401 -> refreshSession + single retry succeeds
    getSessionMock.mockResolvedValueOnce({
      data: { session: { expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });
    invokeMock
      .mockResolvedValueOnce({
        data: null,
        error: {
          message: 'Edge Function returned a non-2xx status code',
          context: new Response(JSON.stringify({ error: 'Sesi login tidak valid atau telah kedaluwarsa.' }), {
            status: 401,
          }),
        },
      })
      .mockResolvedValueOnce({
        data: { 'u-2': { email: 'b@demo.test' } },
        error: null,
      });

    const resB = await listEmployeeAccountStatuses(CO_HQ_ID);
    expect(refreshSessionMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(resB['u-2']?.email).toBe('b@demo.test');

    vi.clearAllMocks();

    // Case C: Both attempts return 401 -> retries at most once (total 2 invokes) then throws friendly error
    getSessionMock.mockResolvedValueOnce({
      data: { session: { expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });
    invokeMock
      .mockResolvedValueOnce({
        data: null,
        error: {
          context: new Response(JSON.stringify({ error: 'Sesi login tidak valid atau telah kedaluwarsa.' }), {
            status: 401,
          }),
        },
      })
      .mockResolvedValueOnce({
        data: null,
        error: {
          context: new Response(JSON.stringify({ error: 'Sesi login tidak valid atau telah kedaluwarsa.' }), {
            status: 401,
          }),
        },
      });

    await expect(listEmployeeAccountStatuses(CO_HQ_ID)).rejects.toThrow(/kedaluwarsa/i);
    expect(refreshSessionMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });

  it('[SIM-UX-03] checks both permanent and contract by default in Buat Kebijakan Baru modal without mutating Edit/Versi Baru mode', () => {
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
        max_days_per_request: 30,
        is_system: true,
        is_active: true,
      },
    ];
    const departments: Department[] = [];
    const existingPolicy: LeavePolicy = {
      id: 'pol-1',
      policy_code: 'annual_perm_only',
      version: 1,
      leave_type_id: 'lt-1',
      name: 'Cuti Khusus Tetap',
      effective_from: '2026-01-01',
      effective_to: null,
      annual_entitlement_days: 12,
      accrual_method: 'upfront_annual',
      proration_cutoff_day: 15,
      require_full_month_end: true,
      rounding_mode: 'half_up_2dp',
      allow_carry_forward: false,
      max_carry_forward_days: 0,
      carry_forward_expiry_months: null,
      allow_negative_balance: false,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      eligibilities: [
        {
          id: 'elig-1',
          policy_id: 'pol-1',
          employment_types: ['permanent'],
          min_tenure_months: 0,
          department_id: null,
        },
      ],
    };

    render(
      <AuthContext.Provider value={makeAuth()}>
        <LeavePoliciesPanel
          policies={[existingPolicy]}
          leaveTypes={leaveTypes}
          departments={departments}
          loading={false}
          onRefresh={vi.fn().mockResolvedValue(undefined)}
        />
      </AuthContext.Provider>,
    );

    // Mode 1: Buat Kebijakan Baru -> permanent & contract checked, intern unchecked
    fireEvent.click(screen.getByRole('button', { name: /Buat Kebijakan Baru/i }));
    const createDialog = screen.getByRole('dialog');
    expect(within(createDialog).getByLabelText('Tetap')).toBeChecked();
    expect(within(createDialog).getByLabelText('Kontrak')).toBeChecked();
    expect(within(createDialog).getByLabelText('Magang')).not.toBeChecked();

    fireEvent.click(within(createDialog).getByRole('button', { name: 'Batal' }));

    // Mode 2: Versi Baru (Edit) -> preserves existing ['permanent'] only!
    fireEvent.click(screen.getByRole('button', { name: /Versi Baru/i }));
    const editDialog = screen.getByRole('dialog');
    expect(within(editDialog).getByLabelText('Tetap')).toBeChecked();
    expect(within(editDialog).getByLabelText('Kontrak')).not.toBeChecked();
  });
});
