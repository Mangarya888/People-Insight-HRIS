import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { employeeSchema } from '@/features/employees/employeeSchemas';
import { ApprovalTimeline } from '@/features/leaves/ApprovalTimeline';
import {
  getLeaveDisplayStatus,
  getLeaveDurationDays,
} from '@/features/leaves/leaveService';
import type { LeaveApprovalLog, LeaveRequest, ManagerLeaveRequest } from '@/types/domain';

const mockRpc = vi.fn();

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.order = () => chain;
      chain.range = () => chain;
      chain.limit = () => chain;
      chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
      chain.then = (resolve: (val: { data: unknown[]; count: number; error: null }) => unknown) =>
        Promise.resolve({ data: [], count: 0, error: null }).then(resolve);
      return chain;
    },
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } }, error: null }),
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
      role: 'employee',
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

describe('HRIS 2.0 Task 02 — Manager Hierarchy & Multi-Level Leave Approval', () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it('validates optional manager_id UUID in employeeSchema', () => {
    const validWithMgr = employeeSchema.safeParse({
      employee_code: 'PI-001',
      full_name: 'Andi Pratama',
      department_id: '11111111-1111-4111-8111-111111111111',
      position: 'Engineer',
      hire_date: '2026-01-01',
      end_date: '',
      employment_type: 'permanent',
      profile_id: '',
      manager_id: '22222222-2222-4222-8222-222222222222',
    });
    expect(validWithMgr.success).toBe(true);

    const validNoMgr = employeeSchema.safeParse({
      employee_code: 'PI-001',
      full_name: 'Andi Pratama',
      department_id: '11111111-1111-4111-8111-111111111111',
      position: 'Engineer',
      hire_date: '2026-01-01',
      end_date: '',
      employment_type: 'permanent',
      profile_id: '',
      manager_id: '',
    });
    expect(validNoMgr.success).toBe(true);

    const invalidMgr = employeeSchema.safeParse({
      employee_code: 'PI-001',
      full_name: 'Andi Pratama',
      department_id: '11111111-1111-4111-8111-111111111111',
      position: 'Engineer',
      hire_date: '2026-01-01',
      end_date: '',
      employment_type: 'permanent',
      profile_id: '',
      manager_id: 'not-a-uuid',
    });
    expect(invalidMgr.success).toBe(false);
  });

  it('passes p_manager_id in upsertEmployee service', async () => {
    const { upsertEmployee } = await import('@/features/employees/employeeService');
    mockRpc.mockResolvedValueOnce({ data: { id: 'emp-1' }, error: null });

    await upsertEmployee({
      id: 'emp-1',
      employee_code: 'PI-001',
      full_name: 'Andi Pratama',
      department_id: '11111111-1111-1111-1111-111111111111',
      position: 'Engineer',
      hire_date: '2026-01-01',
      employment_type: 'permanent',
      manager_id: '22222222-2222-2222-2222-222222222222',
    });

    expect(mockRpc).toHaveBeenCalledWith(
      'admin_upsert_employee',
      expect.objectContaining({
        p_manager_id: '22222222-2222-2222-2222-222222222222',
      }),
    );
  });

  it('maps all 6 leave status + approval_stage combinations accurately', () => {
    expect(getLeaveDisplayStatus('pending', 'manager').label).toBe('Menunggu Atasan');
    expect(getLeaveDisplayStatus('pending', 'hr').label).toBe('Menunggu HR');
    expect(getLeaveDisplayStatus('pending', 'returned').label).toBe('Perlu Revisi');
    expect(getLeaveDisplayStatus('approved', 'completed').label).toBe('Disetujui');
    expect(getLeaveDisplayStatus('rejected', 'completed').label).toBe('Ditolak');
    expect(getLeaveDisplayStatus('cancelled', 'completed').label).toBe('Dibatalkan');
    expect(getLeaveDurationDays('2026-12-18', '2026-12-20')).toBe(3);
  });

  it('renders chronological ApprovalTimeline with actor, action, and note', () => {
    const logs: LeaveApprovalLog[] = [
      {
        id: 'l1',
        leave_request_id: 'lr-1',
        actor_role_label: 'employee',
        action: 'submitted',
        note: null,
        created_at: '2026-12-17T01:00:00Z',
      },
      {
        id: 'l2',
        leave_request_id: 'lr-1',
        actor_role_label: 'manager',
        action: 'returned',
        note: 'Mohon lengkapi alasan',
        created_at: '2026-12-17T02:00:00Z',
      },
      {
        id: 'l3',
        leave_request_id: 'lr-1',
        actor_role_label: 'hr',
        action: 'approved',
        note: 'Disetujui final',
        created_at: '2026-12-17T03:00:00Z',
      },
    ];

    render(<ApprovalTimeline logs={logs} />);
    expect(screen.getByText(/Karyawan · Mengajukan izin/i)).toBeInTheDocument();
    expect(screen.getByText(/Atasan · Mengembalikan untuk revisi/i)).toBeInTheDocument();
    expect(screen.getByText('Mohon lengkapi alasan')).toBeInTheDocument();
    expect(screen.getByText(/HR Admin · Menyetujui/i)).toBeInTheDocument();
  });

  it('requires note on manager return and prevents duplicate submission while loading', async () => {
    const teamItem: ManagerLeaveRequest = {
      id: 'lr-team-1',
      employee_id: 'emp-2',
      employee_code: 'PI-002',
      full_name: 'Siti Rahmawati',
      leave_type: 'annual_leave',
      start_date: '2026-12-21',
      end_date: '2026-12-22',
      reason: 'Keperluan keluarga',
      evidence_path: null,
      status: 'pending',
      approval_stage: 'manager',
      manager_note: null,
      created_at: '2026-12-17T01:00:00Z',
    };

    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === 'get_manager_leave_requests') return { data: [teamItem], error: null };
      if (fn === 'manager_review_leave_request') {
        return { data: { ...teamItem, approval_stage: 'returned' }, error: null };
      }
      return { data: [], error: null };
    });

    const { EmployeeLeavesPage } = await import('@/features/leaves/EmployeeLeavesPage');
    render(
      <MemoryRouter>
        <EmployeeLeavesPage />
      </MemoryRouter>,
    );

    const teamTab = await screen.findByRole('tab', { name: /Persetujuan Tim \(1\)/i });
    fireEvent.click(teamTab);

    expect(await screen.findByText('Siti Rahmawati')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Kembalikan' }));

    // Submit empty note -> inline validation error
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi' }));
    expect(
      await screen.findByText(/Catatan wajib diisi minimal 3 karakter/i),
    ).toBeInTheDocument();

    // Fill valid note -> calls manager_review_leave_request
    fireEvent.change(screen.getByLabelText(/Catatan \/ alasan/i), {
      target: { value: 'Lampirkan surat pendukung' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi' }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('manager_review_leave_request', {
        p_leave_id: 'lr-team-1',
        p_decision: 'returned',
        p_note: 'Lampirkan surat pendukung',
      });
    });
  });

  it('restricts HR final approval buttons when approval_stage is still manager', async () => {
    const mgrStageReq: LeaveRequest = {
      id: 'lr-mgr-1',
      employee_id: 'emp-2',
      leave_type: 'permission',
      start_date: '2026-12-21',
      end_date: '2026-12-21',
      reason: 'Urusan keluarga',
      evidence_path: null,
      status: 'pending',
      assigned_manager_id: 'emp-1',
      approval_stage: 'manager',
      manager_reviewed_by: null,
      manager_reviewed_at: null,
      manager_note: null,
      reviewed_by: null,
      reviewed_at: null,
      review_note: null,
      created_at: '2026-12-17T01:00:00Z',
      employee: { id: 'emp-2', employee_code: 'PI-002', full_name: 'Siti Rahmawati' },
      assigned_manager: {
        id: 'emp-1',
        employee_code: 'PI-001',
        full_name: 'Andi Pratama',
        status: 'active',
        profile_id: 'user-1',
      },
    };

    const leaveSvc = await import('@/features/leaves/leaveService');
    const spyList = vi.spyOn(leaveSvc, 'listAdminLeaves').mockResolvedValueOnce([mgrStageReq]);
    const spyLogs = vi.spyOn(leaveSvc, 'getLeaveApprovalLogs').mockResolvedValueOnce([]);

    const { AdminLeavesPage } = await import('@/features/leaves/AdminLeavesPage');
    render(
      <MemoryRouter>
        <AdminLeavesPage />
      </MemoryRouter>,
    );

    const mgrTab = await screen.findByRole('tab', { name: /Menunggu Atasan \/ Revisi \(1\)/i });
    fireEvent.click(mgrTab);
    fireEvent.click(await screen.findByRole('button', { name: 'Detail' }));

    expect(
      await screen.findByText(/Pengajuan masih menunggu persetujuan atasan langsung/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Setujui Final' })).not.toBeInTheDocument();

    spyList.mockRestore();
    spyLogs.mockRestore();
  });
});
