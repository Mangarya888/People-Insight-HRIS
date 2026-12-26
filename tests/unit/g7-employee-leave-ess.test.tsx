import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmployeeLeavesPage } from '@/features/leaves/EmployeeLeavesPage';
import { EmployeeBalanceDashboard } from '@/features/leaves/components/EmployeeBalanceDashboard';
import { EmployeeLedgerHistory } from '@/features/leaves/components/EmployeeLedgerHistory';
import type {
  EmployeeLeavePolicyAssignment,
  LeaveBalanceLedgerEntry,
  LeaveBalanceSummary,
  LeaveRequest,
  LeaveTypeConfig,
} from '@/types/domain';

const mockRpc = vi.fn();
const mockFrom = vi.fn();

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        remove: vi.fn().mockResolvedValue({ error: null }),
        createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: 'https://example.test/signed' }, error: null }),
      }),
    },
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

const TYPES: LeaveTypeConfig[] = [
  {
    id: 'lt-annual',
    code: 'annual_leave',
    name: 'Cuti Tahunan',
    description: 'Cuti tahunan berkuota.',
    is_paid: true,
    deducts_balance: true,
    requires_evidence: false,
    evidence_required_after_days: null,
    max_days_per_request: 10,
    is_system: true,
    is_active: true,
  },
  {
    id: 'lt-sick',
    code: 'sick',
    name: 'Sakit',
    description: 'Izin sakit wajib surat keterangan.',
    is_paid: true,
    deducts_balance: false,
    requires_evidence: true,
    evidence_required_after_days: null,
    max_days_per_request: 30,
    is_system: true,
    is_active: true,
  },
  {
    id: 'lt-study',
    code: 'study_leave',
    name: 'Cuti Belajar',
    description: 'Izin studi.',
    is_paid: true,
    deducts_balance: false,
    requires_evidence: false,
    evidence_required_after_days: null,
    max_days_per_request: 5,
    is_system: false,
    is_active: true,
  },
];

const BALANCES: LeaveBalanceSummary[] = [
  {
    leave_type_id: 'lt-annual',
    leave_type_code: 'annual_leave',
    leave_type_name: 'Cuti Tahunan',
    deducts_balance: true,
    gross_credited: 10,
    carry_forward_credited: 2,
    total_credited: 12,
    total_deducted: 3,
    total_expired: 1,
    available_balance: 8,
    next_expiry_date: '2027-03-31',
  },
  {
    leave_type_id: 'lt-sick',
    leave_type_code: 'sick',
    leave_type_name: 'Sakit',
    deducts_balance: false,
    gross_credited: 0,
    carry_forward_credited: 0,
    total_credited: 0,
    total_deducted: 0,
    total_expired: 0,
    available_balance: 0,
    next_expiry_date: null,
  },
];

const ASSIGNMENTS: EmployeeLeavePolicyAssignment[] = [
  {
    id: 'assign-1',
    employee_id: 'emp-1',
    leave_type_id: 'lt-annual',
    policy_id: 'pol-1',
    effective_from: '2026-01-01',
    effective_to: '2026-12-31',
    created_at: '2026-01-01T00:00:00Z',
    policy: {
      id: 'pol-1',
      policy_code: 'annual_std',
      version: 2,
      name: 'Kebijakan Tahunan Standar',
      effective_from: '2026-01-01',
      effective_to: '2026-12-31',
      annual_entitlement_days: 12,
      accrual_method: 'monthly_pro_rata',
    },
  },
];

const LEDGER: LeaveBalanceLedgerEntry[] = [
  {
    id: 'led-1',
    employee_id: 'emp-1',
    leave_type_id: 'lt-annual',
    policy_id: 'pol-1',
    leave_request_id: null,
    source_ledger_id: null,
    entry_type: 'periodic_accrual',
    delta_days: 1,
    effective_date: '2026-06-01',
    expires_at: '2026-12-31',
    period_key: '2026-06',
    note: 'Accrual bulanan 2026-06',
    created_at: '2026-06-01T00:00:00Z',
  },
  {
    id: 'led-2',
    employee_id: 'emp-1',
    leave_type_id: 'lt-annual',
    policy_id: 'pol-1',
    leave_request_id: 'lr-1',
    source_ledger_id: null,
    entry_type: 'approved_deduction',
    delta_days: -2,
    effective_date: '2026-07-10',
    expires_at: null,
    period_key: null,
    note: 'Potongan cuti disetujui HR',
    created_at: '2026-07-10T00:00:00Z',
  },
];

const SAMPLE_LEAVES: LeaveRequest[] = [
  {
    id: 'lr-pending',
    employee_id: 'emp-1',
    leave_type: 'annual_leave',
    start_date: '2026-12-21',
    end_date: '2026-12-22',
    reason: 'Libur keluarga',
    evidence_path: null,
    status: 'pending',
    assigned_manager_id: 'mgr-1',
    approval_stage: 'returned',
    manager_reviewed_by: null,
    manager_reviewed_at: null,
    manager_note: 'Mohon sesuaikan tanggal',
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
    created_at: '2026-12-18T00:00:00Z',
  },
];

describe('HRIS 2.0 Task 04D — Employee Leave Self-Service Dashboard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T02:00:00Z'));
    mockRpc.mockReset();
    mockFrom.mockReset();

    mockFrom.mockImplementation((table: string) => {
      const makeChain = (rows: unknown[]) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          range: () => chain,
          limit: () => chain,
          then: (
            onFulfilled?: (v: { data: unknown[]; error: null; count: number }) => unknown,
            onRejected?: (e: unknown) => unknown,
          ) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(onFulfilled, onRejected),
        };
        return chain;
      };
      if (table === 'leave_types') return makeChain(TYPES);
      if (table === 'employee_leave_policies') return makeChain(ASSIGNMENTS);
      return makeChain(SAMPLE_LEAVES);
    });

    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === 'get_my_leave_balances') {
        return Promise.resolve({ data: BALANCES, error: null });
      }
      if (fnName === 'get_employee_leave_ledger') {
        return Promise.resolve({ data: LEDGER, error: null });
      }
      if (fnName === 'get_manager_leave_requests') {
        return Promise.resolve({ data: [], error: null });
      }
      return Promise.resolve({ data: SAMPLE_LEAVES[0], error: null });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders balance summary cards, entitlement breakdown, zero balance, and separates pending & non-deducting types', () => {
    render(
      <EmployeeBalanceDashboard
        balances={BALANCES}
        assignments={ASSIGNMENTS}
        leaves={SAMPLE_LEAVES}
        asOfDate="2026-12-18"
        onAsOfDateChange={vi.fn()}
        loading={false}
        errorMsg={null}
      />,
    );

    expect(screen.getAllByText('12 hari').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('8 hari')).toBeTruthy();
    expect(screen.getByText('3 hari')).toBeTruthy();
    expect(screen.getByText(/Kebijakan Tahunan Standar \(annual_std v2\)/i)).toBeTruthy();
    expect(screen.getByText(/Jenis izin tanpa kuota saldo:/i)).toBeTruthy();
    expect(screen.getByText(/Sakit/)).toBeTruthy();
  });

  it('renders zero balance, loading, empty, and error states distinctly', () => {
    const zeroBal: LeaveBalanceSummary[] = [
      { ...BALANCES[0], available_balance: 0, total_credited: 0, total_deducted: 0, total_expired: 0 },
    ];
    const { rerender } = render(
      <EmployeeBalanceDashboard
        balances={zeroBal}
        assignments={[]}
        leaves={[]}
        asOfDate="2026-12-18"
        onAsOfDateChange={vi.fn()}
        loading={false}
        errorMsg={null}
      />,
    );
    expect(screen.getByText(/Saldo saat ini 0 hari/i)).toBeTruthy();

    rerender(
      <EmployeeBalanceDashboard
        balances={[]}
        assignments={[]}
        leaves={[]}
        asOfDate="2026-12-18"
        onAsOfDateChange={vi.fn()}
        loading={true}
        errorMsg={null}
      />,
    );
    expect(screen.getByLabelText(/Memuat ringkasan saldo cuti/i)).toBeTruthy();

    rerender(
      <EmployeeBalanceDashboard
        balances={[]}
        assignments={[]}
        leaves={[]}
        asOfDate="2026-12-18"
        onAsOfDateChange={vi.fn()}
        loading={false}
        errorMsg="Gagal memuat saldo."
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('Gagal memuat saldo.');
  });

  it('filters transaction history by entry type and search query', () => {
    render(
      <EmployeeLedgerHistory
        entries={LEDGER}
        leaveTypes={TYPES}
        loading={false}
        errorMsg={null}
      />,
    );

    expect(screen.getByText('Accrual bulanan 2026-06')).toBeTruthy();
    expect(screen.getByText('Potongan cuti disetujui HR')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Filter tipe transaksi/i), {
      target: { value: 'approved_deduction' },
    });
    expect(screen.queryByText('Accrual bulanan 2026-06')).toBeNull();
    expect(screen.getByText('Potongan cuti disetujui HR')).toBeTruthy();
  });

  it('loads dynamic leave types, enforces evidence & max duration, and surfaces backend balance/boundary errors', async () => {
    render(
      <MemoryRouter>
        <EmployeeLeavesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Cuti Belajar' })).toBeTruthy();
    });

    // Ensure get_employee_leave_ledger is called with employeeId: null (own isolation)
    expect(mockRpc).toHaveBeenCalledWith('get_employee_leave_ledger', {
      p_employee_id: null,
      p_leave_type_id: null,
    });

    // Select 'sick' -> requires evidence
    fireEvent.change(screen.getByLabelText(/Jenis izin \*/i), { target: { value: 'sick' } });
    fireEvent.change(screen.getByLabelText(/Alasan/i), { target: { value: 'Demam tinggi hari ini' } });
    fireEvent.click(screen.getByRole('button', { name: /Ajukan izin/i }));
    expect(screen.getByRole('alert').textContent).toContain('mewajibkan lampiran bukti');

    // Select 'study_leave' (max 5 days) with 10 day range -> max duration validation
    fireEvent.change(screen.getByLabelText(/Jenis izin \*/i), { target: { value: 'study_leave' } });
    fireEvent.change(screen.getByLabelText(/Tanggal mulai/i), { target: { value: '2026-12-21' } });
    fireEvent.change(screen.getByLabelText(/Tanggal selesai/i), { target: { value: '2026-12-30' } });
    fireEvent.click(screen.getByRole('button', { name: /Ajukan izin/i }));
    expect(screen.getByRole('alert').textContent).toContain('melebihi batas maksimal 5 hari');

    // Select 'annual_leave' valid range, backend returns INSUFFICIENT_LEAVE_BALANCE / POLICY_BOUNDARY_CROSSED
    fireEvent.change(screen.getByLabelText(/Jenis izin \*/i), { target: { value: 'annual_leave' } });
    fireEvent.change(screen.getByLabelText(/Tanggal selesai/i), { target: { value: '2026-12-23' } });

    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === 'create_leave_request') {
        return Promise.resolve({ data: null, error: { message: 'INSUFFICIENT_LEAVE_BALANCE' } });
      }
      if (fnName === 'get_my_leave_balances') return Promise.resolve({ data: BALANCES, error: null });
      if (fnName === 'get_employee_leave_ledger') return Promise.resolve({ data: LEDGER, error: null });
      return Promise.resolve({ data: [], error: null });
    });

    fireEvent.click(screen.getByRole('button', { name: /Ajukan izin/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Saldo cuti tidak mencukupi');
    });

    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === 'create_leave_request') {
        return Promise.resolve({ data: null, error: { message: 'POLICY_BOUNDARY_CROSSED' } });
      }
      if (fnName === 'get_my_leave_balances') return Promise.resolve({ data: BALANCES, error: null });
      if (fnName === 'get_employee_leave_ledger') return Promise.resolve({ data: LEDGER, error: null });
      return Promise.resolve({ data: [], error: null });
    });

    fireEvent.click(screen.getByRole('button', { name: /Ajukan izin/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('melewati batas berlaku penugasan atau kebijakan');
    });
  });

  it('preserves resubmission compatibility and team approval tab in EmployeeLeavesPage', async () => {
    render(
      <MemoryRouter>
        <EmployeeLeavesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Riwayat\s*1/i })).toBeTruthy();
    });

    expect(screen.getByRole('tab', { name: /Persetujuan Tim/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Riwayat\s*1/i }));
    expect(screen.getByRole('button', { name: /Revisi & Kirim Ulang/i })).toBeTruthy();
  });
});
