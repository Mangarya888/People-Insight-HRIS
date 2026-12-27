import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AttendanceCorrectionRequest,
  LeaveRequest,
  OvertimeRequest,
} from '@/types/domain';

const {
  mockListAdminLeaves,
  mockReviewLeaveRequest,
  mockCreateLeaveEvidenceSignedUrl,
  mockListAdminAttendanceCorrections,
  mockReviewAttendanceCorrection,
  mockListAdminOvertimeRequests,
  mockListOvertimePolicies,
  mockReviewOvertimeRequest,
  mockProcessApprovalAction,
  mockRealtimeSpy,
} = vi.hoisted(() => ({
  mockListAdminLeaves: vi.fn(),
  mockReviewLeaveRequest: vi.fn(),
  mockCreateLeaveEvidenceSignedUrl: vi.fn(),
  mockListAdminAttendanceCorrections: vi.fn(),
  mockReviewAttendanceCorrection: vi.fn(),
  mockListAdminOvertimeRequests: vi.fn(),
  mockListOvertimePolicies: vi.fn(),
  mockReviewOvertimeRequest: vi.fn(),
  mockProcessApprovalAction: vi.fn(),
  mockRealtimeSpy: vi.fn(),
}));

const MOCK_ADMIN_AUTH = {
  loading: false,
  user: { id: 'admin-1', email: 'admin@peopleinsight.demo' },
  context: {
    user_id: 'admin-1',
    role: 'admin' as const,
    employee_id: null,
    employee_code: null,
    full_name: 'Admin Demo',
    employee_status: null,
    department_name: null,
  },
  activeCompanyId: 'co-hq',
  companySwitchNonce: 0,
  companies: [
    {
      id: 'co-hq',
      code: 'PI-HQ',
      display_name: 'PeopleInsight HQ',
      legal_name: 'PT PeopleInsight Nusantara',
      currency: 'IDR',
      timezone: 'Asia/Makassar',
      is_default: true,
      is_active: true,
      membership_role: 'group_admin',
    },
  ],
  permissions: {
    is_legacy_admin_fallback: true,
    max_rank: 100,
    roles: [],
    grants: [],
    delegated_grants: [],
  },
  permissionsLoading: false,
  permissionsError: null,
  authNotice: null,
  signIn: vi.fn(),
  signOut: vi.fn(),
  refreshContext: vi.fn(),
  refreshPermissions: vi.fn(),
  switchCompany: vi.fn(),
  clearNotice: vi.fn(),
};

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(),
  },
  requireSupabaseClient: () => ({
    from: vi.fn(),
    rpc: vi.fn(),
  }),
}));

vi.mock('@/features/auth/useAuth', () => ({
  useAuth: () => MOCK_ADMIN_AUTH,
}));

vi.mock('@/features/rbac/usePermission', () => ({
  usePermission: () => ({ allowed: true, loading: false, isLegacyFallback: false }),
  evaluateOperationalPermissions: () => true,
  hasOperationalConsoleAccess: () => true,
}));

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: (opts: unknown) => {
    mockRealtimeSpy(opts);
    return 'live' as const;
  },
}));

vi.mock('@/features/approvals/approvalEngineService', () => ({
  processApprovalAction: mockProcessApprovalAction,
  getApprovalMonitoring: vi.fn(async () => []),
  getMyApprovalInbox: vi.fn(async () => []),
}));

vi.mock('@/features/leaves/leaveService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/leaves/leaveService')>();
  return {
    ...actual,
    listAdminLeaves: mockListAdminLeaves,
    reviewLeaveRequest: mockReviewLeaveRequest,
    getLeaveApprovalLogs: vi.fn(async () => []),
    createLeaveEvidenceSignedUrl: mockCreateLeaveEvidenceSignedUrl,
  };
});

vi.mock('@/features/attendance/attendanceCorrectionService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/attendance/attendanceCorrectionService')>();
  return {
    ...actual,
    listAdminAttendanceCorrections: mockListAdminAttendanceCorrections,
    reviewAttendanceCorrection: mockReviewAttendanceCorrection,
    getAttendanceCorrectionLogs: vi.fn(async () => []),
    createCorrectionEvidenceSignedUrl: vi.fn(async () => 'https://example.test/signed'),
  };
});

vi.mock('@/features/overtime/overtimeService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/overtime/overtimeService')>();
  return {
    ...actual,
    listAdminOvertimeRequests: mockListAdminOvertimeRequests,
    listOvertimePolicies: mockListOvertimePolicies,
    reviewOvertimeRequest: mockReviewOvertimeRequest,
    getOvertimeApprovalLogs: vi.fn(async () => []),
  };
});

import { BulkApprovalBar } from '@/components/common/BulkApprovalBar';
import { AdminAttendanceCorrectionsPage } from '@/features/attendance/AdminAttendanceCorrectionsPage';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import { AdminOvertimePage } from '@/features/overtime/AdminOvertimePage';
import { useSidebarPendingCounts } from '@/hooks/useSidebarPendingCounts';
import { runBulkApprovalByEmployee } from '@/lib/bulkApproval';

const SAMPLE_LEAVES: LeaveRequest[] = [
  {
    id: 'lv-1',
    employee_id: 'emp-1',
    leave_type: 'annual_leave',
    approval_instance_id: 'inst-lv-1',
    start_date: '2026-12-28',
    end_date: '2026-12-29',
    reason: 'Cuti akhir tahun keluarga',
    evidence_path: null,
    status: 'pending',
    approval_stage: 'hr',
    assigned_manager_id: null,
    manager_reviewed_by: null,
    manager_reviewed_at: null,
    manager_note: null,
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
    created_at: '2026-12-26T01:00:00Z',
    employee: { id: 'emp-1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
    assigned_manager: null,
  },
  {
    id: 'lv-2',
    employee_id: 'emp-2',
    leave_type: 'sick',
    approval_instance_id: null,
    start_date: '2026-12-28',
    end_date: '2026-12-28',
    reason: 'Demam tinggi',
    evidence_path: 'uid-2/surat-dokter.pdf',
    status: 'pending',
    approval_stage: 'hr',
    assigned_manager_id: null,
    manager_reviewed_by: null,
    manager_reviewed_at: null,
    manager_note: null,
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
    created_at: '2026-12-26T02:00:00Z',
    employee: { id: 'emp-2', employee_code: 'PI-002', full_name: 'Siti Rahmawati' },
    assigned_manager: null,
  },
];

const SAMPLE_CORRECTIONS: AttendanceCorrectionRequest[] = [
  {
    id: 'corr-1',
    employee_id: 'emp-1',
    attendance_id: null,
    approval_instance_id: 'inst-corr-1',
    work_date: '2026-12-24',
    correction_type: 'missing_checkout',
    proposed_check_in_at: '2026-12-24T00:00:00Z',
    proposed_check_out_at: '2026-12-24T09:00:00Z',
    original_check_in_at: '2026-12-24T00:00:00Z',
    original_check_out_at: null,
    reason: 'Lupa check-out karena jaringan kantor terputus',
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
    applied_at: null,
    created_at: '2026-12-25T01:00:00Z',
    employee: { id: 'emp-1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
  },
  {
    id: 'corr-2',
    employee_id: 'emp-2',
    attendance_id: null,
    approval_instance_id: null,
    work_date: '2026-12-24',
    correction_type: 'incorrect_checkin',
    proposed_check_in_at: '2026-12-24T00:05:00Z',
    proposed_check_out_at: null,
    original_check_in_at: '2026-12-24T00:25:00Z',
    original_check_out_at: null,
    reason: 'GPS kantor sempat meleset',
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
    applied_at: null,
    created_at: '2026-12-25T02:00:00Z',
    employee: { id: 'emp-2', employee_code: 'PI-002', full_name: 'Siti Rahmawati' },
  },
];

const SAMPLE_OVERTIMES: OvertimeRequest[] = [
  {
    id: 'ot-1',
    employee_id: 'emp-1',
    approval_instance_id: 'inst-ot-1',
    work_date: '2026-12-23',
    requested_start_at: '2026-12-23T09:00:00Z',
    requested_end_at: '2026-12-23T11:00:00Z',
    estimated_minutes: 120,
    reason: 'Deploy rilis akhir tahun',
    status: 'pending',
    assigned_manager_id: null,
    approval_stage: 'hr',
    manager_reviewed_by: null,
    manager_reviewed_at: null,
    manager_note: null,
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
    created_at: '2026-12-24T01:00:00Z',
    employee: { id: 'emp-1', employee_code: 'PI-001', full_name: 'Andi Pratama' },
  },
  {
    id: 'ot-2',
    employee_id: 'emp-2',
    approval_instance_id: null,
    work_date: '2026-12-23',
    requested_start_at: '2026-12-23T09:00:00Z',
    requested_end_at: '2026-12-23T10:30:00Z',
    estimated_minutes: 90,
    reason: 'Rekonsiliasi laporan kas',
    status: 'pending',
    assigned_manager_id: null,
    approval_stage: 'hr',
    manager_reviewed_by: null,
    manager_reviewed_at: null,
    manager_note: null,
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
    created_at: '2026-12-24T02:00:00Z',
    employee: { id: 'emp-2', employee_code: 'PI-002', full_name: 'Siti Rahmawati' },
  },
];

function SidebarHookHarness() {
  useSidebarPendingCounts({
    role: 'admin',
    userId: 'admin-1',
    companyId: 'co-hq',
    canQueryAdminPending: true,
    allowInTest: true,
  });
  return null;
}

describe('v2.3 Sprint 2 — Bulk Approvals, Server Pending Filter & Overtime Realtime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAdminLeaves.mockResolvedValue(SAMPLE_LEAVES);
    mockListAdminAttendanceCorrections.mockResolvedValue(SAMPLE_CORRECTIONS);
    mockListAdminOvertimeRequests.mockResolvedValue(SAMPLE_OVERTIMES);
    mockListOvertimePolicies.mockResolvedValue([]);
    mockReviewLeaveRequest.mockResolvedValue(SAMPLE_LEAVES[1]);
    mockReviewAttendanceCorrection.mockResolvedValue(SAMPLE_CORRECTIONS[1]);
    mockReviewOvertimeRequest.mockResolvedValue(SAMPLE_OVERTIMES[1]);
    mockProcessApprovalAction.mockResolvedValue({ overall_status: 'approved' });
  });

  it('runBulkApprovalByEmployee executes same-employee items strictly sequentially and captures partial failures without aborting batch', async () => {
    const timeline: string[] = [];
    let emp1Active = 0;
    let emp1MaxConcurrent = 0;

    const items = [
      { id: 'a1', employeeId: 'emp-1', label: 'PI-001 · Item 1' },
      { id: 'a2', employeeId: 'emp-1', label: 'PI-001 · Item 2' },
      { id: 'b1', employeeId: 'emp-2', label: 'PI-002 · Item 1 (fail)' },
      { id: 'c1', employeeId: 'emp-3', label: 'PI-003 · Item 1' },
    ];

    const progressUpdates: number[] = [];

    const result = await runBulkApprovalByEmployee(
      items,
      (item) => item.employeeId,
      (item) => item.label,
      async (item) => {
        timeline.push(`start:${item.id}`);
        if (item.employeeId === 'emp-1') {
          emp1Active += 1;
          emp1MaxConcurrent = Math.max(emp1MaxConcurrent, emp1Active);
        }
        await new Promise((resolve) => setTimeout(resolve, item.id === 'a1' ? 25 : 5));
        if (item.employeeId === 'emp-1') {
          emp1Active -= 1;
        }
        timeline.push(`end:${item.id}`);
        if (item.id === 'b1') {
          throw new Error('PERIOD_FINALIZED');
        }
      },
      (progress) => progressUpdates.push(progress.completed),
      4,
    );

    expect(emp1MaxConcurrent).toBe(1);
    expect(timeline.indexOf('end:a1')).toBeLessThan(timeline.indexOf('start:a2'));
    expect(result.total).toBe(4);
    expect(result.succeeded).toBe(3);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].label).toBe('PI-002 · Item 1 (fail)');
    expect(result.failed[0].reason).toContain('Periode payroll telah final');
    expect(progressUpdates[progressUpdates.length - 1]).toBe(4);
  });

  it('BulkApprovalBar enforces >= 3 chars reason on bulk reject and displays partial failure summary', async () => {
    const onConfirmBulk = vi.fn().mockResolvedValue({
      total: 2,
      succeeded: 1,
      failed: [
        {
          item: { id: 'ot-2' },
          label: 'PI-002 · Siti Rahmawati',
          reason: 'Durasi lembur terverifikasi 0 menit.',
        },
      ],
    });
    const onClearSelection = vi.fn();

    render(
      <BulkApprovalBar
        selectedCount={2}
        itemLabel="pengajuan lembur"
        onClearSelection={onClearSelection}
        onConfirmBulk={onConfirmBulk}
      />,
    );

    expect(screen.getByText(/2 pengajuan lembur dipilih/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tolak Terpilih \(2\)/i }));

    // Empty / < 3 chars reason must be blocked with inline alert
    fireEvent.change(screen.getByLabelText(/Alasan penolakan/i), { target: { value: 'no' } });
    fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Tolak/i }));
    expect(screen.getByRole('alert').textContent).toContain('minimal 3 karakter');
    expect(onConfirmBulk).not.toHaveBeenCalled();

    // Valid reason -> runs bulk and displays partial summary
    fireEvent.change(screen.getByLabelText(/Alasan penolakan/i), {
      target: { value: 'Tidak sesuai jadwal lembur' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Tolak/i }));

    await waitFor(() => {
      expect(onConfirmBulk).toHaveBeenCalledWith(
        expect.objectContaining({
          decision: 'rejected',
          note: 'Tidak sesuai jadwal lembur',
        }),
      );
      expect(screen.getByText(/1 dari 2 pengajuan lembur berhasil diproses/i)).toBeInTheDocument();
      expect(screen.getByText(/PI-002 · Siti Rahmawati/i)).toBeInTheDocument();
      expect(screen.getByText(/Durasi lembur terverifikasi 0 menit/i)).toBeInTheDocument();
    });
  });

  it('AdminLeavesPage sends status=pending to server, supports select-all bulk approve, and routes approval_instance_id to processApprovalAction', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/leaves']}>
        <AdminLeavesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockListAdminLeaves).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'pending' }),
      );
      expect(screen.getByText(/Andi Pratama/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText(/Pilih semua pengajuan/i));
    fireEvent.click(screen.getByRole('button', { name: /Setujui Terpilih \(2\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Setujui/i }));

    await waitFor(() => {
      expect(mockProcessApprovalAction).toHaveBeenCalledWith(
        expect.objectContaining({
          instanceId: 'inst-lv-1',
          action: 'approved',
          idempotencyKey: expect.stringContaining('lv-1'),
        }),
      );
      expect(mockReviewLeaveRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          leaveId: 'lv-2',
          decision: 'approved',
        }),
      );
    });
  });

  it('AdminAttendanceCorrectionsPage sends status=pending to server, supports select-all bulk reject, and routes approval_instance_id to processApprovalAction', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/attendance-corrections']}>
        <AdminAttendanceCorrectionsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockListAdminAttendanceCorrections).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'pending' }),
      );
      expect(screen.getByText(/Andi Pratama/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText(/Pilih semua pengajuan/i));
    fireEvent.click(screen.getByRole('button', { name: /Tolak Terpilih \(2\)/i }));
    fireEvent.change(screen.getByLabelText(/Alasan penolakan/i), {
      target: { value: 'Bukti jam masuk tidak valid' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Tolak/i }));

    await waitFor(() => {
      expect(mockProcessApprovalAction).toHaveBeenCalledWith(
        expect.objectContaining({
          instanceId: 'inst-corr-1',
          action: 'rejected',
          note: 'Bukti jam masuk tidak valid',
          idempotencyKey: expect.stringContaining('corr-1'),
        }),
      );
      expect(mockReviewAttendanceCorrection).toHaveBeenCalledWith(
        expect.objectContaining({
          correctionId: 'corr-2',
          decision: 'rejected',
          note: 'Bukti jam masuk tidak valid',
        }),
      );
    });
  });

  it('AdminOvertimePage sends status=pending to server, subscribes to overtime_requests realtime, filters by search, and routes bulk approve via processApprovalAction/reviewOvertimeRequest', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/overtime']}>
        <AdminOvertimePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockListAdminOvertimeRequests).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'pending' }),
      );
      expect(screen.getByText(/Andi Pratama/)).toBeInTheDocument();
      expect(screen.getByText(/Siti Rahmawati/)).toBeInTheDocument();
    });

    // Subscribes to overtime_requests realtime
    expect(mockRealtimeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'co-hq',
        tables: expect.arrayContaining(['overtime_requests']),
      }),
    );

    // Search filter narrows visible rows
    const searchInput = screen.getByLabelText(/Cari karyawan lembur/i);
    fireEvent.change(searchInput, { target: { value: 'Siti' } });
    expect(screen.queryByText(/Andi Pratama/)).toBeNull();
    expect(screen.getByText(/Siti Rahmawati/)).toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: '' } });

    // Select all & bulk approve
    fireEvent.click(screen.getByLabelText(/Pilih semua pengajuan/i));
    fireEvent.click(screen.getByRole('button', { name: /Setujui Terpilih \(2\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Setujui/i }));

    await waitFor(() => {
      expect(mockProcessApprovalAction).toHaveBeenCalledWith(
        expect.objectContaining({
          instanceId: 'inst-ot-1',
          action: 'approved',
          idempotencyKey: expect.stringContaining('ot-1'),
        }),
      );
      expect(mockReviewOvertimeRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          overtimeId: 'ot-2',
          decision: 'approved',
        }),
      );
    });
  });

  it('useSidebarPendingCounts subscribes to overtime_requests on realtime channel', () => {
    render(<SidebarHookHarness />);
    expect(mockRealtimeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'co-hq',
        tables: expect.arrayContaining([
          'leave_requests',
          'attendance_correction_requests',
          'overtime_requests',
        ]),
      }),
    );
  });
});
