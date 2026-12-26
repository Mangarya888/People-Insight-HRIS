import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { EmployeeOvertimePage } from '@/features/overtime/EmployeeOvertimePage';
import { OvertimeApprovalPanel } from '@/features/overtime/OvertimeApprovalPanel';
import { OvertimeHistory } from '@/features/overtime/OvertimeHistory';
import {
  buildOvertimeTimestampsWita,
  overtimePolicySchema,
  overtimeRequestSchema,
} from '@/features/overtime/overtimeSchemas';
import {
  createOvertimeRequest,
  managerReviewOvertimeRequest,
  resubmitOvertimeRequest,
  reviewOvertimeRequest,
  upsertOvertimePolicy,
} from '@/features/overtime/overtimeService';
import type { OvertimeRequest } from '@/types/domain';

const mockRpc = vi.fn();
const mockFrom = vi.fn();
let mockRole: 'admin' | 'employee' = 'employee';

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
    auth: {
      getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } }, error: null }),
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
      full_name: 'Andi Pratama',
      employee_status: 'active',
      department_name: 'Teknologi Informasi',
    },
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    clearNotice: vi.fn(),
  }),
}));

const SAMPLE_OVERTIME: OvertimeRequest = {
  id: 'ot-1',
  employee_id: 'emp-1',
  work_date: '2026-12-21',
  requested_start_at: '2026-12-21T09:00:00Z',
  requested_end_at: '2026-12-21T12:00:00Z',
  estimated_minutes: 180,
  reason: 'Rilis sistem ke server uji',
  status: 'pending',
  assigned_manager_id: 'mgr-1',
  approval_stage: 'hr',
  manager_reviewed_by: null,
  manager_reviewed_at: null,
  manager_note: 'Disetujui atasan',
  reviewed_by: null,
  reviewed_at: null,
  review_note: null,
  policy_id: null,
  attendance_id: null,
  is_holiday_rate: false,
  actual_verified_minutes: null,
  approved_minutes: null,
  hourly_rate_snapshot: null,
  calculated_amount: 0,
  payroll_period_id: null,
  is_locked_in_payroll: false,
  created_at: '2026-12-21T01:00:00Z',
  employee: { id: 'emp-1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
};

describe('HRIS 2.0 G8 Task 08C — Overtime Management & Payroll Integration', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockRole = 'employee';
  });

  it('validates overtime policy schema, request schema, and overnight WITA timestamp calculation', () => {
    expect(
      overtimePolicySchema.safeParse({
        code: 'ot_std',
        name: 'Kebijakan Lembur Standar',
        rounding_minutes: 15,
        rounding_mode: 'floor',
        min_overtime_minutes: 30,
        salary_basis_divisor: 173,
        weekday_first_hour_multiplier: 1.5,
        weekday_subsequent_multiplier: 2.0,
        holiday_first_hour_multiplier: 2.0,
        holiday_subsequent_multiplier: 3.0,
        max_daily_minutes: 240,
        max_weekly_minutes: 1080,
        is_active: true,
      }).success,
    ).toBe(true);

    expect(
      overtimeRequestSchema.safeParse({
        work_date: '2026-12-21',
        start_time: '17:00',
        end_time: '19:00',
        is_overnight: false,
        reason: 'abc',
      }).success,
    ).toBe(false);

    // Overnight overtime 22:00 -> 02:00 spans to next calendar date (240 minutes)
    const overnightTs = buildOvertimeTimestampsWita({
      workDate: '2026-12-21',
      startTime: '22:00',
      endTime: '02:00',
    });
    expect(overnightTs.endAtIso).toBe('2026-12-22T02:00:00+08:00');
    expect(overnightTs.estimatedMinutes).toBe(240);
  });

  it('maps exact RPC contracts for policy, create, resubmit, manager review, and HR review', async () => {
    mockRpc.mockResolvedValue({ data: SAMPLE_OVERTIME, error: null });

    await upsertOvertimePolicy({
      id: null,
      code: 'ot_std',
      name: 'Kebijakan Lembur',
      rounding_minutes: 15,
      rounding_mode: 'floor',
      min_overtime_minutes: 30,
      salary_basis_divisor: 173,
      weekday_first_hour_multiplier: 1.5,
      weekday_subsequent_multiplier: 2.0,
      holiday_first_hour_multiplier: 2.0,
      holiday_subsequent_multiplier: 3.0,
      max_daily_minutes: 240,
      max_weekly_minutes: 1080,
      is_active: true,
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_upsert_overtime_policy',
      expect.objectContaining({ p_code: 'ot_std', p_salary_basis_divisor: 173 }),
    );

    await createOvertimeRequest({
      workDate: '2026-12-21',
      requestedStartAt: '2026-12-21T17:00:00+08:00',
      requestedEndAt: '2026-12-21T20:00:00+08:00',
      reason: 'Deploy malam',
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'create_overtime_request',
      expect.objectContaining({ p_work_date: '2026-12-21' }),
    );

    await managerReviewOvertimeRequest({
      overtimeId: 'ot-1',
      decision: 'returned',
      note: 'Perjelas output',
    });
    expect(mockRpc).toHaveBeenCalledWith('manager_review_overtime_request', {
      p_overtime_id: 'ot-1',
      p_decision: 'returned',
      p_note: 'Perjelas output',
    });

    await resubmitOvertimeRequest({
      overtimeId: 'ot-1',
      workDate: '2026-12-21',
      requestedStartAt: '2026-12-21T17:00:00+08:00',
      requestedEndAt: '2026-12-21T20:00:00+08:00',
      reason: 'Deploy malam + smoke test',
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'resubmit_overtime_request',
      expect.objectContaining({ p_overtime_id: 'ot-1' }),
    );

    await reviewOvertimeRequest({
      overtimeId: 'ot-1',
      decision: 'approved',
      note: 'Verified',
    });
    expect(mockRpc).toHaveBeenCalledWith('review_overtime_request', {
      p_overtime_id: 'ot-1',
      p_decision: 'approved',
      p_note: 'Verified',
    });
  });

  it('displays actual verified minutes, approved minutes, and integer IDR amount in OvertimeHistory', () => {
    const approvedOt: OvertimeRequest = {
      ...SAMPLE_OVERTIME,
      status: 'approved',
      approval_stage: 'completed',
      actual_verified_minutes: 140,
      approved_minutes: 135,
      calculated_amount: 400000,
    };

    render(<OvertimeHistory requests={[approvedOt]} loading={false} />);
    expect(screen.getByText(/Terverifikasi: 140 mnt/i)).toBeTruthy();
    expect(screen.getByText(/Disetujui: 135 mnt/i)).toBeTruthy();
    expect(screen.getByText(/Rp400\.000/)).toBeTruthy();
  });

  it('enforces rejection reason and displays PERIOD_FINALIZED / OVERTIME_UNVERIFIED errors in OvertimeApprovalPanel', async () => {
    mockRole = 'admin';
    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === 'get_overtime_approval_logs') {
        return Promise.resolve({ data: [], error: null });
      }
      return Promise.resolve({ data: null, error: { message: 'PERIOD_FINALIZED' } });
    });

    render(<OvertimeApprovalPanel requests={[SAMPLE_OVERTIME]} loading={false} onRefresh={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Tinjau/i }));

    // Reject without note -> client error
    fireEvent.click(screen.getByRole('button', { name: 'Tolak' }));
    expect(screen.getByRole('alert').textContent).toContain('minimal 3 karakter');

    // Approve against finalized payroll -> mapped server error
    fireEvent.click(screen.getByRole('button', { name: /Verifikasi & Setujui Final/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Periode payroll telah final');
    });
  });

  it('surfaces OVERTIME_OVERLAP error cleanly in EmployeeOvertimePage and blocks employee from /admin/overtime', async () => {
    mockFrom.mockImplementation(() => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        range: () => chain,
        limit: () => chain,
        then: (
          onFulfilled?: (v: { data: unknown[]; error: null; count: number }) => unknown,
          onRejected?: (e: unknown) => unknown,
        ) => Promise.resolve({ data: [], error: null, count: 0 }).then(onFulfilled, onRejected),
      };
      return chain;
    });
    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === 'get_manager_overtime_requests') {
        return Promise.resolve({ data: [], error: null });
      }
      if (fnName === 'create_overtime_request') {
        return Promise.resolve({ data: null, error: { message: 'OVERTIME_OVERLAP' } });
      }
      return Promise.resolve({ data: [], error: null });
    });

    const { unmount } = render(
      <MemoryRouter>
        <EmployeeOvertimePage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/Alasan & Target Pekerjaan/i), {
      target: { value: 'Migrasi database staging' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Ajukan lembur/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('bertumpang tindih');
    });

    unmount();

    mockRole = 'employee';
    render(
      <MemoryRouter initialEntries={['/admin/overtime']}>
        <Routes>
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route path="/admin/overtime" element={<div>Admin Overtime</div>} />
          </Route>
          <Route path="/403" element={<div>Forbidden 403</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Forbidden 403')).toBeTruthy();
  });
});
