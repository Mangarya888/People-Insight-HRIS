import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/authContextObject';
import type { CompanySummary, Department, Employee, Shift } from '@/types/domain';

const { mockRpc, mockFrom } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
  },
  requireSupabaseClient: () => ({
    rpc: mockRpc,
    from: mockFrom,
  }),
}));

import { AdminShiftsPage } from '@/features/workforce/AdminShiftsPage';
import { BulkShiftAssignModal } from '@/features/workforce/components/BulkShiftAssignModal';
import { CopyScheduleModal } from '@/features/workforce/components/CopyScheduleModal';
import {
  bulkAssignEmployeeSchedules,
  copyEmployeeSchedules,
} from '@/features/workforce/workforceService';

const SAMPLE_DEPARTMENTS: Department[] = [
  {
    id: 'dept-eng',
    code: 'ENG',
    name: 'Engineering',
    is_active: true,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
  {
    id: 'dept-ops',
    code: 'OPS',
    name: 'Operations',
    is_active: true,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
];

const SAMPLE_EMPLOYEES: Employee[] = [
  {
    id: 'emp-1',
    profile_id: 'u-1',
    employee_code: 'PI-001',
    full_name: 'Andi Pratama',
    department_id: 'dept-eng',
    manager_id: null,
    position: 'Engineer',
    hire_date: '2025-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
  {
    id: 'emp-2',
    profile_id: 'u-2',
    employee_code: 'PI-002',
    full_name: 'Siti Rahmawati',
    department_id: 'dept-eng',
    manager_id: null,
    position: 'QA Engineer',
    hire_date: '2025-01-01',
    end_date: null,
    employment_type: 'permanent',
    status: 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  },
];

const SAMPLE_SHIFTS: Shift[] = [
  {
    id: 'shift-pagi',
    code: 'PAGI',
    name: 'Shift Pagi',
    start_time: '08:00:00',
    end_time: '17:00:00',
    is_overnight: false,
    is_flexible: false,
    flex_window_minutes: 0,
    break_minutes: 60,
    break_is_paid: false,
    grace_minutes: 10,
    expected_work_minutes: 480,
    is_active: true,
  },
];

function makeJakartaAuth(): AuthState {
  const jktCompany = {
    id: 'co-jkt',
    code: 'PI-JKT',
    display_name: 'PeopleInsight Jakarta Branch',
    legal_name: 'PT PeopleInsight Jakarta',
    currency: 'IDR',
    timezone: 'Asia/Jakarta',
    is_default: false,
    is_active: true,
    membership_role: 'group_admin',
  } as unknown as CompanySummary;

  return {
    loading: false,
    context: {
      user_id: 'admin-1',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Admin Demo',
      employee_status: null,
      department_name: null,
    },
    activeCompanyId: 'co-jkt',
    companySwitchNonce: 0,
    companies: [jktCompany],
    permissions: {
      is_legacy_admin_fallback: true,
      max_rank: 100,
      roles: [],
      grants: [],
      delegated_grants: [],
    },
    permissionsError: null,
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    refreshPermissions: vi.fn(),
    switchCompany: vi.fn(),
    clearNotice: vi.fn(),
  };
}

function mockLeaveConflictRows(rows: unknown[]) {
  mockFrom.mockImplementation(() => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      lte: () => chain,
      gte: () => chain,
      order: () => chain,
      then: (
        onFulfilled?: (v: { data: unknown[]; error: null }) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) => Promise.resolve({ data: rows, error: null }).then(onFulfilled, onRejected),
    };
    return chain;
  });
}

describe('v2.3 Sprint 3 — Bulk Shift Assign, Copy Schedule & Dynamic Timezone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLeaveConflictRows([]);
  });

  it('calls admin_bulk_assign_schedules and admin_copy_schedules with exact 0037 RPC parameters', async () => {
    mockRpc.mockResolvedValueOnce({
      data: { inserted: 10, updated: 0, skipped: 0, leave_conflicts: 0, conflicts: [] },
      error: null,
    });

    const bulkRes = await bulkAssignEmployeeSchedules({
      employee_ids: ['emp-1', 'emp-2'],
      department_id: null,
      start_date: '2027-02-01',
      end_date: '2027-02-05',
      shift_id: 'shift-pagi',
      is_day_off: false,
      weekdays: [1, 2, 3, 4, 5],
      allow_overwrite: false,
      skip_leave_conflicts: true,
      note: 'Jadwal Februari',
    });

    expect(mockRpc).toHaveBeenCalledWith('admin_bulk_assign_schedules', {
      p_employee_ids: ['emp-1', 'emp-2'],
      p_department_id: null,
      p_start_date: '2027-02-01',
      p_end_date: '2027-02-05',
      p_shift_id: 'shift-pagi',
      p_is_day_off: false,
      p_weekdays: [1, 2, 3, 4, 5],
      p_allow_overwrite: false,
      p_skip_leave_conflicts: true,
      p_note: 'Jadwal Februari',
    });
    expect(bulkRes.inserted).toBe(10);

    mockRpc.mockResolvedValueOnce({
      data: { inserted: 9, updated: 0, skipped: 1, leave_conflicts: 1, conflicts: [] },
      error: null,
    });

    const copyRes = await copyEmployeeSchedules({
      source_start: '2027-02-01',
      source_end: '2027-02-05',
      target_start: '2027-02-08',
      employee_ids: null,
      department_id: 'dept-eng',
      allow_overwrite: false,
      skip_leave_conflicts: true,
      note: 'Salin minggu lalu',
    });

    expect(mockRpc).toHaveBeenCalledWith('admin_copy_schedules', {
      p_source_start: '2027-02-01',
      p_source_end: '2027-02-05',
      p_target_start: '2027-02-08',
      p_employee_ids: null,
      p_department_id: 'dept-eng',
      p_allow_overwrite: false,
      p_skip_leave_conflicts: true,
      p_note: 'Salin minggu lalu',
    });
    expect(copyRes.leave_conflicts).toBe(1);
  });

  it('BulkShiftAssignModal rejects > 93 days, shows leave conflict warning, and renders inserted/updated/skipped summary', async () => {
    mockLeaveConflictRows([
      {
        id: 'lv-c1',
        employee_id: 'emp-1',
        leave_type: 'annual_leave',
        start_date: '2027-02-03',
        end_date: '2027-02-04',
        status: 'approved',
        employee: { id: 'emp-1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
      },
    ]);
    mockRpc.mockResolvedValue({
      data: {
        inserted: 8,
        updated: 0,
        skipped: 2,
        leave_conflicts: 2,
        conflicts: [
          {
            employee_id: 'emp-1',
            employee_code: 'PI-001',
            work_date: '2027-02-03',
            reason: 'LEAVE_CONFLICT',
            leave_status: 'approved',
          },
        ],
      },
      error: null,
    });

    const onApplied = vi.fn(async () => {});

    render(
      <BulkShiftAssignModal
        open
        onClose={vi.fn()}
        companyId="co-hq"
        defaultStartDate="2027-02-01"
        employees={SAMPLE_EMPLOYEES}
        departments={SAMPLE_DEPARTMENTS}
        shifts={SAMPLE_SHIFTS}
        onApplied={onApplied}
      />,
    );

    // Default department mode selects Engineering (2 employees) and detects 2 overlapping leave days
    await waitFor(() => {
      expect(screen.getByText(/Terdeteksi 2 hari cuti pada rentang ini/i)).toBeInTheDocument();
    });

    // Reject > 93 days client-side
    fireEvent.change(screen.getByLabelText(/Tanggal Mulai/i), { target: { value: '2027-01-01' } });
    fireEvent.change(screen.getByLabelText(/Tanggal Selesai/i), { target: { value: '2027-05-15' } });
    fireEvent.click(screen.getByRole('button', { name: /Terapkan Shift Massal/i }));
    expect(screen.getByRole('alert').textContent).toContain('93 hari');
    expect(mockRpc).not.toHaveBeenCalled();

    // Valid range -> submits 1 RPC and renders summary
    fireEvent.change(screen.getByLabelText(/Tanggal Mulai/i), { target: { value: '2027-02-01' } });
    fireEvent.change(screen.getByLabelText(/Tanggal Selesai/i), { target: { value: '2027-02-05' } });
    fireEvent.click(screen.getByRole('button', { name: /Terapkan Shift Massal/i }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'admin_bulk_assign_schedules',
        expect.objectContaining({
          p_department_id: 'dept-eng',
          p_start_date: '2027-02-01',
          p_end_date: '2027-02-05',
          p_shift_id: 'shift-pagi',
          p_weekdays: [1, 2, 3, 4, 5],
        }),
      );
      expect(screen.getByText(/Ringkasan Penjadwalan Massal/i)).toBeInTheDocument();
      expect(screen.getByText(/Ditambahkan/i)).toBeInTheDocument();
      expect(screen.getByText('8')).toBeInTheDocument();
      expect(screen.getByText(/PI-001/i)).toBeInTheDocument();
      expect(onApplied).toHaveBeenCalledTimes(1);
    });
  });

  it('CopyScheduleModal computes 1-click preset "Minggu Ini → Minggu Depan" accurately and displays copy summary', async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        inserted: 14,
        updated: 0,
        skipped: 0,
        leave_conflicts: 0,
        conflicts: [],
      },
      error: null,
    });

    const onApplied = vi.fn(async () => {});

    // 2026-12-23 is Wednesday -> ISO week is Mon 2026-12-21..Sun 2026-12-27; next week starts Mon 2026-12-28
    render(
      <CopyScheduleModal
        open
        onClose={vi.fn()}
        companyId="co-hq"
        todayIso="2026-12-23"
        employees={SAMPLE_EMPLOYEES}
        departments={SAMPLE_DEPARTMENTS}
        onApplied={onApplied}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Minggu Ini → Minggu Depan/i }));

    expect((screen.getByLabelText(/Sumber Mulai/i) as HTMLInputElement).value).toBe('2026-12-21');
    expect((screen.getByLabelText(/Sumber Selesai/i) as HTMLInputElement).value).toBe('2026-12-27');
    expect((screen.getByLabelText(/Target Mulai/i) as HTMLInputElement).value).toBe('2026-12-28');

    fireEvent.click(screen.getByRole('button', { name: /Salin Jadwal Sekarang/i }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'admin_copy_schedules',
        expect.objectContaining({
          p_source_start: '2026-12-21',
          p_source_end: '2026-12-27',
          p_target_start: '2026-12-28',
        }),
      );
      expect(screen.getByText(/Ringkasan Salin Jadwal/i)).toBeInTheDocument();
      expect(screen.getByText('14')).toBeInTheDocument();
      expect(onApplied).toHaveBeenCalledTimes(1);
    });
  });

  it('AdminShiftsPage displays dynamic timezone label (WIB for Asia/Jakarta, not hardcoded WITA)', () => {
    render(
      <AuthContext.Provider value={makeJakartaAuth()}>
        <AdminShiftsPage
          shifts={SAMPLE_SHIFTS}
          policies={[]}
          loading={false}
          onRefresh={vi.fn(async () => {})}
        />
      </AuthContext.Provider>,
    );

    expect(screen.getByText('Jam (WIB)')).toBeInTheDocument();
    expect(screen.queryByText('Jam (WITA)')).toBeNull();
  });
});
