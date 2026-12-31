import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { EmployeeAttendancePage } from '@/features/attendance/EmployeeAttendancePage';
import { EmployeeScheduleView } from '@/features/workforce/EmployeeScheduleView';
import { ScheduleCalendar } from '@/features/workforce/ScheduleCalendar';
import { ShiftForm } from '@/features/workforce/ShiftForm';
import {
  assignScheduleSchema,
  generateScheduleSchema,
  shiftSchema,
  shiftTemplateSchema,
} from '@/features/workforce/workforceSchemas';
import {
  assignEmployeeSchedule,
  generateSchedulesFromTemplate,
  upsertShift,
  upsertShiftTemplate,
  upsertWorkforcePolicy,
} from '@/features/workforce/workforceService';
import type { Employee, EmployeeSchedule, Shift } from '@/types/domain';

const mockRpc = vi.fn();
const mockFrom = vi.fn();
let mockRole: 'admin' | 'employee' = 'admin';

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
      department_name: 'Operasional',
    },
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    clearNotice: vi.fn(),
  }),
}));

const SAMPLE_SHIFTS: Shift[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    code: 'SH_PAGI',
    name: 'Shift Pagi',
    start_time: '08:00:00',
    end_time: '17:00:00',
    is_overnight: false,
    is_flexible: false,
    flex_window_minutes: 0,
    break_minutes: 60,
    break_is_paid: false,
    grace_minutes: 15,
    expected_work_minutes: 480,
    is_active: true,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    code: 'SH_MALAM',
    name: 'Shift Malam',
    start_time: '22:00:00',
    end_time: '06:00:00',
    is_overnight: true,
    is_flexible: false,
    flex_window_minutes: 0,
    break_minutes: 60,
    break_is_paid: false,
    grace_minutes: 15,
    expected_work_minutes: 420,
    is_active: true,
  },
];

const SAMPLE_EMPLOYEES: Employee[] = [
  {
    id: '33333333-3333-4333-8333-333333333333',
    profile_id: '44444444-4444-4444-8444-444444444444',
    employee_code: 'PI-002',
    full_name: 'Siti Aminah',
    department_id: '55555555-5555-4555-8555-555555555555',
    position: 'Operator',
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

describe('HRIS 2.0 G8 Task 08B — Shift Management & Workforce Scheduling', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockRole = 'admin';
  });

  it('validates normal, overnight, flexible shifts, rotating templates, and schedule schemas', () => {
    expect(
      shiftSchema.safeParse({
        code: 'SH_MALAM',
        name: 'Shift Malam',
        start_time: '22:00',
        end_time: '06:00',
        is_overnight: true,
        is_flexible: false,
        flex_window_minutes: 0,
        break_minutes: 60,
        break_is_paid: false,
        grace_minutes: 15,
        is_active: true,
      }).success,
    ).toBe(true);

    // Flexible shift requires flex_window_minutes > 0
    expect(
      shiftSchema.safeParse({
        code: 'SH_FLEX',
        name: 'Fleksibel',
        start_time: '07:00',
        end_time: '16:00',
        is_overnight: false,
        is_flexible: true,
        flex_window_minutes: 0,
        break_minutes: 60,
        break_is_paid: false,
        grace_minutes: 0,
        is_active: true,
      }).success,
    ).toBe(false);

    expect(
      shiftTemplateSchema.safeParse({
        code: 'ROT_14',
        name: 'Rotasi 14 Hari',
        cycle_days: 14,
        description: '',
        is_active: true,
        slots: [
          { day_offset: 0, shift_id: SAMPLE_SHIFTS[0].id, is_day_off: false },
          { day_offset: 1, shift_id: null, is_day_off: true },
        ],
      }).success,
    ).toBe(true);

    expect(
      assignScheduleSchema.safeParse({
        employee_id: SAMPLE_EMPLOYEES[0].id,
        work_date: '2026-12-21',
        shift_id: null,
        is_day_off: false,
        note: '',
        allow_overwrite: true,
      }).success,
    ).toBe(false);

    expect(
      generateScheduleSchema.safeParse({
        template_id: SAMPLE_SHIFTS[0].id,
        start_date: '2026-12-21',
        end_date: '2026-12-27',
        employee_id: '',
        department_id: SAMPLE_EMPLOYEES[0].department_id,
        overwrite: false,
        note: '',
      }).success,
    ).toBe(true);
  });

  it('maps exact RPC arguments for workforce policy, shift, template, assignment & generation', async () => {
    mockRpc.mockResolvedValue({ data: { id: 'ok', applied: 5, skipped: 0 }, error: null });

    await upsertWorkforcePolicy({
      id: null,
      code: 'std_policy',
      name: 'Kebijakan Standar',
      default_grace_minutes: 10,
      default_break_minutes: 60,
      default_break_is_paid: false,
      allow_flexible_shifts: true,
      default_flex_window_minutes: 60,
      max_daily_overtime_minutes: 180,
      max_weekly_overtime_minutes: 840,
      allow_self_correction: true,
      correction_window_days: 7,
      is_active: true,
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_upsert_workforce_policy',
      expect.objectContaining({ p_code: 'std_policy', p_default_grace_minutes: 10 }),
    );

    await upsertShift({
      id: null,
      code: 'SH_MALAM',
      name: 'Shift Malam',
      start_time: '22:00',
      end_time: '06:00',
      is_overnight: true,
      is_flexible: false,
      flex_window_minutes: 0,
      break_minutes: 60,
      break_is_paid: false,
      grace_minutes: 15,
      is_active: true,
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_upsert_shift',
      expect.objectContaining({ p_code: 'SH_MALAM', p_is_overnight: true }),
    );

    await upsertShiftTemplate({
      id: null,
      code: 'ROT_7D',
      name: 'Rotasi 7 Hari',
      cycle_days: 7,
      description: 'Uji',
      is_active: true,
      slots: [{ day_offset: 0, shift_id: SAMPLE_SHIFTS[0].id, is_day_off: false }],
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_upsert_shift_template',
      expect.objectContaining({ p_cycle_days: 7 }),
    );

    await assignEmployeeSchedule({
      employee_id: SAMPLE_EMPLOYEES[0].id,
      work_date: '2026-12-21',
      shift_id: SAMPLE_SHIFTS[1].id,
      is_day_off: false,
      note: 'Shift malam',
      allow_overwrite: true,
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_assign_employee_schedule',
      expect.objectContaining({ p_work_date: '2026-12-21', p_shift_id: SAMPLE_SHIFTS[1].id }),
    );

    await generateSchedulesFromTemplate({
      template_id: '66666666-6666-4666-8666-666666666666',
      start_date: '2026-12-21',
      end_date: '2026-12-27',
      employee_id: null,
      department_id: SAMPLE_EMPLOYEES[0].department_id,
      overwrite: false,
      note: 'Dept gen',
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_generate_schedules_from_template',
      expect.objectContaining({ p_department_id: SAMPLE_EMPLOYEES[0].department_id }),
    );
  });

  it('auto-flags overnight shift in ShiftForm when end time is earlier than start time', async () => {
    mockRpc.mockResolvedValue({ data: SAMPLE_SHIFTS[1], error: null });
    const onSaved = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(<ShiftForm initialShift={null} onClose={onClose} onSaved={onSaved} />);

    fireEvent.change(screen.getByLabelText(/Kode Shift/i), { target: { value: 'NIGHT_1' } });
    fireEvent.change(screen.getByLabelText(/Nama Shift/i), { target: { value: 'Malam 1' } });

    // Select 22:00 start via TimePicker24h
    fireEvent.click(screen.getByLabelText(/Jam Masuk/i));
    fireEvent.click(screen.getAllByRole('option', { name: '22' })[0]);
    fireEvent.click(screen.getAllByRole('option', { name: '00' })[1]);

    // Select 06:00 end via TimePicker24h
    fireEvent.click(screen.getByLabelText(/Jam Pulang/i));
    fireEvent.click(screen.getAllByRole('option', { name: '06' })[0]);
    fireEvent.click(screen.getAllByRole('option', { name: '00' })[1]);

    const overnightCheckbox = screen.getByLabelText(/Shift Malam \(Overnight\)/i) as HTMLInputElement;
    expect(overnightCheckbox.checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Simpan Shift/i }));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'admin_upsert_shift',
        expect.objectContaining({ p_code: 'NIGHT_1', p_is_overnight: true }),
      );
    });
  });

  it('surfaces conflict error clearly in ScheduleCalendar modal', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'SCHEDULE_CONFLICT' } });

    render(
      <ScheduleCalendar
        schedules={[]}
        employees={SAMPLE_EMPLOYEES}
        shifts={SAMPLE_SHIFTS}
        viewMode="week"
        anchorDate="2026-12-21"
        onViewModeChange={vi.fn()}
        onAnchorDateChange={vi.fn()}
        loading={false}
        onRefresh={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Tabel Daftar/i }));
    fireEvent.click(screen.getByRole('button', { name: /Atur Jadwal Karyawan/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Jadwal/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Jadwal bertentangan');
    });
  });

  it('renders EmployeeScheduleView and blocks regular check-in UI on scheduled day-off while keeping legacy attendance compatibility', async () => {
    const dayOffSchedule: EmployeeSchedule[] = [
      {
        id: 'sched-off',
        employee_id: 'emp-1',
        work_date: new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10),
        shift_id: null,
        template_id: null,
        scheduled_start_at: null,
        scheduled_end_at: null,
        is_day_off: true,
        source_type: 'manual',
        version: 1,
        note: 'Libur rotasi',
      },
    ];

    render(<EmployeeScheduleView schedules={dayOffSchedule} loading={false} />);
    expect(screen.getAllByText('Hari Libur (Off)').length).toBeGreaterThanOrEqual(1);

    mockRole = 'employee';
    mockFrom.mockImplementation((table: string) => {
      if (table === 'office_locations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: 'off-1',
                    name: 'Kantor Pusat',
                    latitude: -8.6,
                    longitude: 115.2,
                    radius_m: 100,
                    work_start: '08:00:00',
                    work_end: '17:00:00',
                    late_grace_minutes: 0,
                    is_active: true,
                    created_at: '2026-01-01',
                    updated_at: '2026-01-01',
                  },
                  error: null,
                }),
            }),
          }),
        };
      }
      if (table === 'attendances') {
        const makeAttChain = (rows: unknown[] = []) => {
          const chain: Record<string, unknown> = {};
          chain.select = () => chain;
          chain.eq = () => chain;
          chain.is = () => chain;
          chain.gte = () => chain;
          chain.lte = () => chain;
          chain.order = () => chain;
          chain.range = () => chain;
          chain.limit = () => chain;
          chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
          chain.then = (resolve: (val: { data: unknown[]; error: null }) => unknown) =>
            Promise.resolve({ data: rows, error: null }).then(resolve);
          return chain;
        };
        return makeAttChain([]);
      }
      if (table === 'leave_requests') {
        const makeLeaveChain = () => {
          const chain: Record<string, unknown> = {};
          chain.select = () => chain;
          chain.eq = () => chain;
          chain.lte = () => chain;
          chain.gte = () => chain;
          chain.order = () => chain;
          chain.range = () => chain;
          chain.limit = () => chain;
          chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
          chain.then = (resolve: (val: { data: unknown[]; error: null }) => unknown) =>
            Promise.resolve({ data: [], error: null }).then(resolve);
          return chain;
        };
        return makeLeaveChain();
      }
      if (table === 'employee_schedules') {
        return {
          select: () => ({
            gte: () => ({
              lte: () => ({
                order: () => Promise.resolve({ data: dayOffSchedule, error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }),
      };
    });

    render(
      <MemoryRouter>
        <EmployeeAttendancePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Hari ini merupakan jadwal libur/i)).toBeTruthy();
    });
  });

  it('blocks non-admin access to /admin/workforce-scheduling', () => {
    mockRole = 'employee';
    render(
      <MemoryRouter initialEntries={['/admin/workforce-scheduling']}>
        <Routes>
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route path="/admin/workforce-scheduling" element={<div>Admin Scheduling</div>} />
          </Route>
          <Route path="/403" element={<div>Forbidden 403</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Forbidden 403')).toBeTruthy();
  });
});
