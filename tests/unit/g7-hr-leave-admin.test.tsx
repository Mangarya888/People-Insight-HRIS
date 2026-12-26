import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { assignEmployeeLeavePolicy } from '@/features/leaves/employeeLeavePolicyService';
import {
  adjustLeaveBalance,
  attachLeavePolicySnapshot,
  expireLeaveBalances,
  reverseLeaveDeduction,
  runLeaveAccrual,
  runLeaveCarryForward,
} from '@/features/leaves/leaveOperationsService';
import {
  balanceAdjustmentSchema,
  employeePolicyAssignmentSchema,
  leavePolicySchema,
  leaveTypeSchema,
  reverseDeductionSchema,
} from '@/features/leaves/leavePolicySchemas';
import { upsertLeavePolicy } from '@/features/leaves/leavePolicyService';
import { upsertLeaveType } from '@/features/leaves/leaveTypeService';
import { EmployeeAssignmentsPanel } from '@/features/leaves/components/EmployeeAssignmentsPanel';
import { LeaveOperationsPanel } from '@/features/leaves/components/LeaveOperationsPanel';
import { LeaveTypesPanel } from '@/features/leaves/components/LeaveTypesPanel';
import { LegacyResolutionPanel } from '@/features/leaves/components/LegacyResolutionPanel';
import type {
  Employee,
  EmployeeLeavePolicyAssignment,
  LeavePolicy,
  LeaveRequest,
  LeaveTypeConfig,
} from '@/types/domain';

const mockRpc = vi.fn();
let mockRole: 'admin' | 'employee' = 'admin';

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => ({
      select: () => ({
        order: () => Promise.resolve({ data: [], error: null }),
      }),
    }),
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}; return { ...mocked, requireSupabaseClient: () => mocked.supabase }; });

vi.mock('@/features/auth/useAuth', () => ({
  useAuth: () => ({
    loading: false,
    context: {
      user_id: 'user-1',
      role: mockRole,
      employee_id: 'emp-1',
      employee_code: 'PI-001',
      full_name: 'HR Admin',
      employee_status: 'active',
      department_name: 'SDM',
    },
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    clearNotice: vi.fn(),
  }),
}));

const SAMPLE_TYPES: LeaveTypeConfig[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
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

const SAMPLE_EMPLOYEES: Employee[] = [
  {
    id: '22222222-2222-4222-8222-222222222222',
    profile_id: '33333333-3333-4333-8333-333333333333',
    employee_code: 'PI-002',
    full_name: 'Budi Santoso',
    department_id: '44444444-4444-4444-8444-444444444444',
    position: 'Analyst',
    hire_date: '2025-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    manager_id: null,
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
];

const SAMPLE_POLICIES: LeavePolicy[] = [
  {
    id: '55555555-5555-4555-8555-555555555555',
    policy_code: 'annual_std',
    version: 1,
    leave_type_id: SAMPLE_TYPES[0].id,
    name: 'Kebijakan Tahunan Standar',
    effective_from: '2026-01-01',
    effective_to: '2026-12-31',
    annual_entitlement_days: 10,
    accrual_method: 'monthly_pro_rata',
    proration_cutoff_day: 15,
    require_full_month_end: true,
    rounding_mode: 'half_up_2dp',
    allow_carry_forward: true,
    max_carry_forward_days: 5,
    carry_forward_expiry_months: 3,
    allow_negative_balance: false,
    is_active: true,
  },
];

describe('HRIS 2.0 Task 04C — HR Leave Administration Frontend', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockRole = 'admin';
  });

  it('validates leaveTypeSchema, leavePolicySchema eligibility, assignment, adjustment & reversal schemas', () => {
    expect(
      leaveTypeSchema.safeParse({
        code: 'study_leave',
        name: 'Cuti Belajar',
        description: '',
        is_paid: true,
        deducts_balance: false,
        requires_evidence: false,
        evidence_required_after_days: null,
        max_days_per_request: 10,
        is_active: true,
      }).success,
    ).toBe(true);

    expect(
      leavePolicySchema.safeParse({
        policy_code: 'annual_std',
        leave_type_id: SAMPLE_TYPES[0].id,
        name: 'Tahunan',
        effective_from: '2026-01-01',
        effective_to: '2026-12-31',
        annual_entitlement_days: 14,
        accrual_method: 'monthly_pro_rata',
        proration_cutoff_day: 15,
        require_full_month_end: true,
        rounding_mode: 'half_up_2dp',
        allow_carry_forward: false,
        max_carry_forward_days: 0,
        carry_forward_expiry_months: null,
        is_active: true,
        eligibilities: [],
      }).success,
    ).toBe(false);

    expect(
      employeePolicyAssignmentSchema.safeParse({
        employee_id: SAMPLE_EMPLOYEES[0].id,
        policy_id: SAMPLE_POLICIES[0].id,
        effective_from: '2026-06-01',
        effective_to: '2026-05-01',
      }).success,
    ).toBe(false);

    expect(
      balanceAdjustmentSchema.safeParse({
        employee_id: SAMPLE_EMPLOYEES[0].id,
        leave_type_id: SAMPLE_TYPES[0].id,
        entry_type: 'hr_adjustment',
        delta_days: 2,
        effective_date: '2026-06-01',
        expires_at: '',
        note: 'abc',
      }).success,
    ).toBe(false);

    expect(
      reverseDeductionSchema.safeParse({
        original_debit_ledger_id: SAMPLE_TYPES[0].id,
        reverse_days: 1,
        note: 'Koreksi salah tanggal',
      }).success,
    ).toBe(true);
  });

  it('maps exact RPC arguments for leave type, policy, assignment, accrual, CF, expiry, adjustment, reversal & snapshot', async () => {
    mockRpc.mockResolvedValue({ data: { id: 'ok' }, error: null });

    await upsertLeaveType({
      id: null,
      code: 'study_leave',
      name: 'Cuti Belajar',
      description: 'Ujian',
      is_paid: true,
      deducts_balance: false,
      requires_evidence: false,
      evidence_required_after_days: null,
      max_days_per_request: 10,
      is_active: true,
    });
    expect(mockRpc).toHaveBeenCalledWith('admin_upsert_leave_type', expect.objectContaining({ p_code: 'study_leave' }));

    await upsertLeavePolicy({
      id: SAMPLE_POLICIES[0].id,
      policy_code: 'annual_std',
      leave_type_id: SAMPLE_TYPES[0].id,
      name: 'Kebijakan Tahunan v2',
      effective_from: '2026-07-01',
      effective_to: '2026-12-31',
      annual_entitlement_days: 15,
      accrual_method: 'monthly_pro_rata',
      proration_cutoff_day: 15,
      require_full_month_end: true,
      rounding_mode: 'half_up_2dp',
      allow_carry_forward: true,
      max_carry_forward_days: 5,
      carry_forward_expiry_months: 3,
      is_active: true,
      eligibilities: [{ employment_types: ['permanent'], min_tenure_months: 0, department_id: null }],
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_upsert_leave_policy',
      expect.objectContaining({ p_allow_negative_balance: false, p_annual_entitlement_days: 15 }),
    );

    await assignEmployeeLeavePolicy({
      employee_id: SAMPLE_EMPLOYEES[0].id,
      policy_id: SAMPLE_POLICIES[0].id,
      effective_from: '2026-01-01',
      effective_to: '2026-12-31',
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_assign_employee_leave_policy',
      expect.objectContaining({ p_employee_id: SAMPLE_EMPLOYEES[0].id, p_policy_id: SAMPLE_POLICIES[0].id }),
    );

    await runLeaveAccrual({ periodMonth: '2026-06-01', policyId: null });
    expect(mockRpc).toHaveBeenCalledWith('admin_run_leave_accrual', {
      p_period_month: '2026-06-01',
      p_policy_id: null,
    });

    await runLeaveCarryForward({ fromYear: 2026, toYear: 2027, leaveTypeId: null });
    expect(mockRpc).toHaveBeenCalledWith('admin_run_leave_carry_forward', {
      p_from_year: 2026,
      p_to_year: 2027,
      p_leave_type_id: null,
    });

    await expireLeaveBalances('2027-04-01');
    expect(mockRpc).toHaveBeenCalledWith('admin_expire_leave_balances', {
      p_as_of_date: '2027-04-01',
    });

    await adjustLeaveBalance({
      employee_id: SAMPLE_EMPLOYEES[0].id,
      leave_type_id: SAMPLE_TYPES[0].id,
      entry_type: 'opening_balance',
      delta_days: 6,
      effective_date: '2026-01-01',
      note: 'Saldo awal migrasi',
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_adjust_leave_balance',
      expect.objectContaining({ p_entry_type: 'opening_balance', p_delta_days: 6 }),
    );

    await reverseLeaveDeduction({
      original_debit_ledger_id: '66666666-6666-4666-8666-666666666666',
      reverse_days: 1,
      note: 'Koreksi 1 hari',
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_reverse_leave_deduction',
      expect.objectContaining({ p_reverse_days: 1 }),
    );

    await attachLeavePolicySnapshot({
      leave_id: '77777777-7777-4777-8777-777777777777',
      employee_leave_policy_id: '88888888-8888-4888-8888-888888888888',
    });
    expect(mockRpc).toHaveBeenCalledWith('admin_attach_leave_policy_snapshot', {
      p_leave_id: '77777777-7777-4777-8777-777777777777',
      p_employee_leave_policy_id: '88888888-8888-4888-8888-888888888888',
    });
  });

  it('locks system leave type code field in edit modal', () => {
    render(<LeaveTypesPanel leaveTypes={SAMPLE_TYPES} loading={false} onRefresh={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Ubah/i }));
    const codeInput = screen.getByLabelText(/Kode \(snake_case\)/i) as HTMLInputElement;
    expect(codeInput.disabled).toBe(true);
  });

  it('shows overlap error clearly and prevents duplicate submission on assignment modal', async () => {
    let resolveRpc: ((v: unknown) => void) | undefined;
    mockRpc.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRpc = resolve;
        }),
    );

    render(
      <EmployeeAssignmentsPanel
        assignments={[]}
        employees={SAMPLE_EMPLOYEES}
        policies={SAMPLE_POLICIES}
        departments={[]}
        loading={false}
        onRefresh={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Tugaskan Kebijakan/i }));
    const submitBtn = screen.getByRole('button', { name: /Simpan Penugasan/i }) as HTMLButtonElement;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(submitBtn.disabled).toBe(true);
    });

    resolveRpc?.({ data: null, error: { message: 'conflicting key value violates exclusion constraint overlap' } });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy();
    });
  });

  it('requires confirmation before carry-forward & expiry and excludes expiry from reversal options', async () => {
    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === 'get_employee_leave_ledger') {
        return Promise.resolve({
          data: [
            {
              id: 'deb-1',
              employee_id: SAMPLE_EMPLOYEES[0].id,
              leave_type_id: SAMPLE_TYPES[0].id,
              policy_id: null,
              leave_request_id: null,
              source_ledger_id: null,
              entry_type: 'approved_deduction',
              delta_days: -2,
              effective_date: '2026-06-10',
              expires_at: null,
              period_key: null,
              note: 'Potongan cuti',
              created_at: '2026-06-10T00:00:00Z',
            },
            {
              id: 'exp-1',
              employee_id: SAMPLE_EMPLOYEES[0].id,
              leave_type_id: SAMPLE_TYPES[0].id,
              policy_id: null,
              leave_request_id: null,
              source_ledger_id: null,
              entry_type: 'expiry',
              delta_days: -3,
              effective_date: '2026-12-31',
              expires_at: null,
              period_key: null,
              note: 'Hangus',
              created_at: '2026-12-31T00:00:00Z',
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: { transferred: 1, expired: 0, skipped: 0, expired_lots: 1 }, error: null });
    });

    const { rerender } = render(
      <LeaveOperationsPanel
        section="carry_forward"
        employees={SAMPLE_EMPLOYEES}
        leaveTypes={SAMPLE_TYPES}
        policies={SAMPLE_POLICIES}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Proses Carry-Forward/i }));
    expect(screen.getByText(/Konfirmasi carry-forward/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Jalankan Kedaluwarsa Saldo/i }));
    expect(screen.getByText(/Konfirmasi proses kedaluwarsa saldo/i)).toBeTruthy();

    rerender(
      <LeaveOperationsPanel
        section="adjustments"
        employees={SAMPLE_EMPLOYEES}
        leaveTypes={SAMPLE_TYPES}
        policies={SAMPLE_POLICIES}
      />,
    );

    await waitFor(() => {
      const select = screen.getByLabelText(/Pilih Transaksi Debit Asal/i);
      expect(select.textContent).toContain('approved_deduction');
      expect(select.textContent).not.toContain('expiry');
    });
  });

  it('attaches legacy policy snapshot explicitly without auto-selecting latest policy', async () => {
    mockRpc.mockResolvedValue({ data: { id: 'lv-legacy' }, error: null });
    const onRefresh = vi.fn().mockResolvedValue(undefined);

    const legacyLeaves: LeaveRequest[] = [
      {
        id: 'lv-legacy',
        employee_id: SAMPLE_EMPLOYEES[0].id,
        leave_type: 'annual_leave',
        policy_id: null,
        start_date: '2026-08-03',
        end_date: '2026-08-04',
        reason: 'Cuti keluarga',
        evidence_path: null,
        status: 'pending',
        assigned_manager_id: null,
        approval_stage: 'hr',
        manager_reviewed_by: null,
        manager_reviewed_at: null,
        manager_note: null,
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
        created_at: '2026-08-01T00:00:00Z',
        employee: { id: SAMPLE_EMPLOYEES[0].id, employee_code: 'PI-002', full_name: 'Budi Santoso' },
      },
    ];

    const assignments: EmployeeLeavePolicyAssignment[] = [
      {
        id: 'assign-hist-1',
        employee_id: SAMPLE_EMPLOYEES[0].id,
        leave_type_id: SAMPLE_TYPES[0].id,
        policy_id: SAMPLE_POLICIES[0].id,
        effective_from: '2026-01-01',
        effective_to: '2026-12-31',
        created_at: '2026-01-01T00:00:00Z',
        leave_type: { id: SAMPLE_TYPES[0].id, code: 'annual_leave', name: 'Cuti Tahunan' },
        policy: {
          id: SAMPLE_POLICIES[0].id,
          policy_code: 'annual_std',
          version: 1,
          name: 'Kebijakan Tahunan Standar',
          effective_from: '2026-01-01',
          effective_to: '2026-12-31',
        },
      },
    ];

    render(
      <LegacyResolutionPanel
        leaves={legacyLeaves}
        leaveTypes={SAMPLE_TYPES}
        assignments={assignments}
        loading={false}
        onRefresh={onRefresh}
      />,
    );

    const select = screen.getByLabelText(/Pilih kebijakan untuk Budi Santoso/i) as HTMLSelectElement;
    expect(select.value).toBe('');
    fireEvent.change(select, { target: { value: 'assign-hist-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Kaitkan Snapshot/i }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('admin_attach_leave_policy_snapshot', {
        p_leave_id: 'lv-legacy',
        p_employee_leave_policy_id: 'assign-hist-1',
      });
    });
  });

  it('blocks non-admin access to /admin/leave-management route', () => {
    mockRole = 'employee';
    render(
      <MemoryRouter initialEntries={['/admin/leave-management']}>
        <Routes>
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route path="/admin/leave-management" element={<div>Admin Leave Management</div>} />
          </Route>
          <Route path="/403" element={<div>Forbidden 403</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Forbidden 403')).toBeTruthy();
  });
});
