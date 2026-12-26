import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AdminAttendanceCorrectionsPage } from '@/features/attendance/AdminAttendanceCorrectionsPage';
import { AttendanceCorrectionTimeline } from '@/features/attendance/AttendanceCorrectionTimeline';
import { EmployeeAttendanceCorrectionsPage } from '@/features/attendance/EmployeeAttendanceCorrectionsPage';
import {
  attendanceCorrectionSchema,
  buildCorrectionTimestampsWita,
} from '@/features/attendance/attendanceCorrectionSchemas';
import {
  cancelAttendanceCorrectionRequest,
  createAttendanceCorrectionRequest,
  managerReviewAttendanceCorrection,
  resubmitAttendanceCorrectionRequest,
  reviewAttendanceCorrection,
} from '@/features/attendance/attendanceCorrectionService';
import type { AttendanceCorrectionLog, AttendanceCorrectionRequest } from '@/types/domain';

const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockUpload = vi.fn();
let mockRole: 'admin' | 'employee' = 'employee';

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
    storage: {
      from: () => ({
        upload: (...args: unknown[]) => mockUpload(...args),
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

const SAMPLE_CORRECTION: AttendanceCorrectionRequest = {
  id: 'corr-1',
  employee_id: 'emp-1',
  attendance_id: 'att-1',
  work_date: '2026-12-17',
  correction_type: 'missing_checkout',
  proposed_check_in_at: null,
  proposed_check_out_at: '2026-12-17T09:15:00Z',
  original_check_in_at: '2026-12-17T00:00:00Z',
  original_check_out_at: null,
  reason: 'Lupa klik absen pulang sebelum keluar kantor',
  evidence_path: null,
  status: 'pending',
  assigned_manager_id: 'mgr-1',
  approval_stage: 'hr',
  manager_reviewed_by: null,
  manager_reviewed_at: null,
  manager_note: 'Terlihat lembur sampai sore',
  reviewed_by: null,
  reviewed_at: null,
  review_note: null,
  applied_at: null,
  created_at: '2026-12-18T01:00:00Z',
  employee: { id: 'emp-1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
};

describe('HRIS 2.0 G8 Task 08D — Attendance Correction Workflow', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockUpload.mockReset();
    mockUpload.mockResolvedValue({ error: null });
    mockRole = 'employee';
  });

  it('validates correction types, evidence file rules, and overnight check-out WITA timestamps', () => {
    expect(
      attendanceCorrectionSchema.safeParse({
        work_date: '2026-12-17',
        correction_type: 'missing_checkin',
        check_in_time: '08:05',
        check_out_time: '',
        is_overnight_checkout: false,
        reason: 'Kendala GPS saat tiba',
      }).success,
    ).toBe(true);

    expect(
      attendanceCorrectionSchema.safeParse({
        work_date: '2026-12-17',
        correction_type: 'incorrect_checkout',
        check_in_time: '',
        check_out_time: '',
        is_overnight_checkout: false,
        reason: 'Salah klik jam pulang',
      }).success,
    ).toBe(false);

    // Overnight shift check-in 22:00, missing/incorrect checkout 06:10 -> shifts to next day
    const ts = buildCorrectionTimestampsWita({
      workDate: '2026-12-17',
      checkInTime: '22:00',
      checkOutTime: '06:10',
      isOvernightCheckout: true,
    });
    expect(ts.proposedCheckInAt).toBe('2026-12-17T22:00:00+08:00');
    expect(ts.proposedCheckOutAt).toBe('2026-12-18T06:10:00+08:00');
  });

  it('maps exact RPC arguments for create, resubmit, cancel, manager review, and HR review', async () => {
    mockRpc.mockResolvedValue({ data: SAMPLE_CORRECTION, error: null });

    await createAttendanceCorrectionRequest({
      workDate: '2026-12-17',
      correctionType: 'missing_checkout',
      proposedCheckInAt: null,
      proposedCheckOutAt: '2026-12-17T17:15:00+08:00',
      reason: 'Lupa absen pulang',
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'create_attendance_correction_request',
      expect.objectContaining({ p_correction_type: 'missing_checkout', p_work_date: '2026-12-17' }),
    );

    await managerReviewAttendanceCorrection({
      correctionId: 'corr-1',
      decision: 'returned',
      note: 'Tambahkan bukti foto',
    });
    expect(mockRpc).toHaveBeenCalledWith('manager_review_attendance_correction', {
      p_correction_id: 'corr-1',
      p_decision: 'returned',
      p_note: 'Tambahkan bukti foto',
    });

    await resubmitAttendanceCorrectionRequest({
      correctionId: 'corr-1',
      correctionType: 'missing_checkout',
      proposedCheckInAt: null,
      proposedCheckOutAt: '2026-12-17T17:15:00+08:00',
      reason: 'Lupa absen pulang (bukti terlampir)',
      existingEvidencePath: null,
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'resubmit_attendance_correction_request',
      expect.objectContaining({ p_correction_id: 'corr-1' }),
    );

    await cancelAttendanceCorrectionRequest('corr-1');
    expect(mockRpc).toHaveBeenCalledWith('cancel_attendance_correction_request', {
      p_correction_id: 'corr-1',
    });

    await reviewAttendanceCorrection({
      correctionId: 'corr-1',
      decision: 'approved',
      note: 'Disetujui',
    });
    expect(mockRpc).toHaveBeenCalledWith('review_attendance_correction', {
      p_correction_id: 'corr-1',
      p_decision: 'approved',
      p_note: 'Disetujui',
    });
  });

  it('rejects oversized/invalid evidence files and renders immutable correction timeline', async () => {
    const badFile = new File(['abc'], 'script.exe', { type: 'application/x-msdownload' });
    await expect(
      createAttendanceCorrectionRequest({
        workDate: '2026-12-17',
        correctionType: 'missing_checkin',
        proposedCheckInAt: '2026-12-17T08:00:00+08:00',
        proposedCheckOutAt: null,
        reason: 'Lupa absen masuk',
        evidenceFile: badFile,
      }),
    ).rejects.toThrow(/JPG, PNG, atau PDF/i);

    const logs: AttendanceCorrectionLog[] = [
      {
        id: 'log-1',
        correction_request_id: 'corr-1',
        actor_role_label: 'hr',
        action: 'applied',
        before_check_in_at: '2026-12-17T00:00:00Z',
        before_check_out_at: null,
        after_check_in_at: '2026-12-17T00:00:00Z',
        after_check_out_at: '2026-12-17T09:15:00Z',
        note: 'Diterapkan HR',
        created_at: '2026-12-18T02:00:00Z',
      },
    ];

    render(<AttendanceCorrectionTimeline logs={logs} loading={false} />);
    expect(screen.getByText('Diterapkan ke Absensi')).toBeTruthy();
    expect(screen.getByText('Diterapkan HR')).toBeTruthy();
  });

  it('surfaces duplicate error on EmployeeAttendanceCorrectionsPage and enforces HR review rules on AdminAttendanceCorrectionsPage', async () => {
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
      if (fnName === 'get_manager_attendance_corrections') return Promise.resolve({ data: [], error: null });
      if (fnName === 'create_attendance_correction_request') {
        return Promise.resolve({ data: null, error: { message: 'CORRECTION_DUPLICATE' } });
      }
      if (fnName === 'get_attendance_correction_logs') return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ data: null, error: { message: 'PERIOD_FINALIZED' } });
    });

    const { unmount } = render(
      <MemoryRouter>
        <EmployeeAttendanceCorrectionsPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/Alasan Koreksi/i), {
      target: { value: 'Kendala jaringan saat pulang' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Ajukan Koreksi Absensi/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('koreksi absensi aktif');
    });

    unmount();

    // HR page: reject requires reason & PERIOD_FINALIZED error displayed clearly
    mockRole = 'admin';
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
        ) => Promise.resolve({ data: [SAMPLE_CORRECTION], error: null, count: 1 }).then(onFulfilled, onRejected),
      };
      return chain;
    });

    render(
      <MemoryRouter>
        <AdminAttendanceCorrectionsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Tinjau/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Tinjau/i }));

    fireEvent.click(screen.getByRole('button', { name: 'Tolak' }));
    expect(screen.getByRole('alert').textContent).toContain('minimal 3 karakter');

    fireEvent.click(screen.getByRole('button', { name: /Setujui & Terapkan/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Periode payroll telah final');
    });
  });

  it('blocks non-admin access to /admin/attendance-corrections', () => {
    mockRole = 'employee';
    render(
      <MemoryRouter initialEntries={['/admin/attendance-corrections']}>
        <Routes>
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route path="/admin/attendance-corrections" element={<div>Admin Corrections</div>} />
          </Route>
          <Route path="/403" element={<div>Forbidden 403</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Forbidden 403')).toBeTruthy();
  });
});
