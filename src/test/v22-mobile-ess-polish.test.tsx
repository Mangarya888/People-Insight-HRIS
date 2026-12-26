import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { PageTabs } from '@/components/common/PageTabs';
import { DelegatedApprovalsPage } from '@/features/approvals/DelegatedApprovalsPage';
import { EmployeeAttendanceCorrectionsPage } from '@/features/attendance/EmployeeAttendanceCorrectionsPage';
import { EmployeeAttendancePage } from '@/features/attendance/EmployeeAttendancePage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { EmployeeProfilePage } from '@/features/ess/EmployeeProfilePage';
import { EmployeeBalanceDashboard } from '@/features/leaves/components/EmployeeBalanceDashboard';
import { EmployeeOvertimePage } from '@/features/overtime/EmployeeOvertimePage';
import { EmployeePayrollPage } from '@/features/payroll/EmployeePayrollPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import type { CompanySummary, SessionContext } from '@/types/domain';

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: vi.fn(() => 'idle'),
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/features/notifications/notificationService', () => ({
  getMyNotifications: vi.fn().mockResolvedValue({ unread_count: 1, items: [] }),
  markNotificationRead: vi.fn().mockResolvedValue(undefined),
  markAllNotificationsRead: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/attendance/attendanceService', () => ({
  getActiveOffice: vi.fn().mockResolvedValue({
    id: 'off-1',
    name: 'Kantor Pusat HQ',
    latitude: -5.147665,
    longitude: 119.432731,
    radius_m: 150,
    work_start: '08:00:00',
    work_end: '17:00:00',
    late_grace_minutes: 10,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }),
  getMyTodayAttendance: vi.fn().mockResolvedValue(null),
  getMyTodayApprovedLeave: vi.fn().mockResolvedValue(null),
  listMyAttendances: vi.fn().mockResolvedValue([
    {
      id: 'att-late-1',
      employee_id: 'emp-1',
      work_date: '2026-11-12',
      office_id: 'off-1',
      department_id: 'dept-1',
      check_in_at: '2026-11-12T00:35:00Z',
      check_out_at: '2026-11-12T09:05:00Z',
      in_photo_path: 'p1',
      out_photo_path: 'p2',
      in_accuracy_m: 10,
      in_distance_m: 20,
      out_accuracy_m: 10,
      out_distance_m: 20,
      scheduled_start: '08:00:00',
      scheduled_end: '17:00:00',
      grace_minutes: 10,
      late_minutes: 25,
    },
    {
      id: 'att-ok-1',
      employee_id: 'emp-1',
      work_date: '2026-11-11',
      office_id: 'off-1',
      department_id: 'dept-1',
      check_in_at: '2026-11-11T00:00:00Z',
      check_out_at: '2026-11-11T09:00:00Z',
      in_photo_path: 'p3',
      out_photo_path: 'p4',
      in_accuracy_m: 10,
      in_distance_m: 15,
      out_accuracy_m: 10,
      out_distance_m: 15,
      scheduled_start: '08:00:00',
      scheduled_end: '17:00:00',
      grace_minutes: 10,
      late_minutes: 0,
    },
  ]),
  submitAttendance: vi.fn(),
  adminSetOffice: vi.fn(),
}));

vi.mock('@/features/workforce/workforceService', () => ({
  listEmployeeSchedules: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/attendance/attendanceCorrectionService', () => ({
  listMyAttendanceCorrections: vi.fn().mockResolvedValue([]),
  getManagerAttendanceCorrections: vi.fn().mockResolvedValue([]),
  createAttendanceCorrectionRequest: vi.fn(),
  resubmitAttendanceCorrectionRequest: vi.fn(),
  cancelAttendanceCorrectionRequest: vi.fn(),
  getAttendanceCorrectionLogs: vi.fn().mockResolvedValue([]),
  createCorrectionEvidenceSignedUrl: vi.fn(),
  managerReviewAttendanceCorrection: vi.fn(),
}));

vi.mock('@/features/overtime/overtimeService', () => ({
  listMyOvertimeRequests: vi.fn().mockResolvedValue([]),
  getManagerOvertimeRequests: vi.fn().mockResolvedValue([]),
  createOvertimeRequest: vi.fn(),
  resubmitOvertimeRequest: vi.fn(),
  cancelOvertimeRequest: vi.fn(),
  getOvertimeApprovalLogs: vi.fn().mockResolvedValue([]),
  managerReviewOvertimeRequest: vi.fn(),
}));

vi.mock('@/features/approvals/approvalEngineService', () => ({
  APPROVAL_MODULE_LABELS: {
    leave: 'Izin & Cuti',
    overtime: 'Lembur',
    attendance_correction: 'Koreksi Absensi',
    payroll: 'Payroll',
  },
  getMyApprovalInbox: vi.fn().mockResolvedValue([]),
  getApprovalInstanceHistory: vi.fn().mockResolvedValue([]),
  processApprovalAction: vi.fn(),
}));

vi.mock('@/features/approvals/approvalHistoryService', () => ({
  getMyApprovalHistory: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/leaves/leaveService', () => ({
  getManagerLeaveRequests: vi.fn().mockResolvedValue([]),
  getLeaveApprovalLogs: vi.fn().mockResolvedValue([]),
  managerReviewLeaveRequest: vi.fn(),
  getLeaveDisplayStatus: vi.fn(() => ({ label: 'Menunggu', tone: 'warning' })),
  getLeaveWorkingDays: vi.fn(() => 1),
  getLeaveDurationDays: vi.fn(() => 1),
}));

vi.mock('@/features/payroll/payrollService', () => ({
  getMyPayslips: vi.fn().mockResolvedValue([
    {
      id: 'slip-1',
      period_id: 'per-1',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      finalized_at: '2026-12-01T00:00:00Z',
      employee_code_snapshot: 'PI-001',
      name_snapshot: 'Andi Pratama',
      department_name_snapshot: 'Operasional',
      base_salary: 7500000,
      fixed_allowance: 750000,
      meal_rate: 35000,
      present_days: 20,
      meal_total: 700000,
      overtime: 0,
      bonus: 0,
      deduction: 350000,
      gross: 8950000,
      net: 8600000,
      payment_status: 'paid',
      paid_at: '2026-12-01T02:00:00Z',
    },
  ]),
  getMyStatutoryBreakdown: vi.fn().mockResolvedValue({
    id: 'sb-1',
    company_id: '00000000-0000-0000-0000-000000000001',
    payroll_record_id: 'slip-1',
    country_code: 'ID',
    ter_category: 'A',
    tax_rate_pct: 1.5,
    pph21_amount: 134250,
    bpjs_kes_employee: 89500,
    bpjs_tk_jht_employee: 100000,
    bpjs_tk_jp_employee: 26250,
    sg_cpf_employee: 0,
    sg_cpf_employer: 0,
    total_employer_statutory: 520000,
    active_contract_days: 30,
    total_period_days: 30,
    prorata_factor: 1,
  }),
}));

vi.mock('@/features/ess/essService', () => ({
  getMyProfile: vi.fn().mockResolvedValue({
    id: 'emp-1',
    employee_code: 'PI-001',
    full_name: 'Andi Pratama',
    email: 'andi@peopleinsight.demo',
    phone: '0812-0000-1001',
    address: 'Jl. Merdeka No. 10',
    birth_date: '1996-05-01',
    emergency_contact: 'Budi (0812-0000-9999)',
    nik_demo: '7371010101960001',
    position: 'Staff Operasional',
    hire_date: '2025-01-10',
    status: 'active',
    department: { id: 'dept-1', code: 'OPS', name: 'Operasional' },
  }),
  updateMyProfile: vi.fn(),
}));

vi.mock('@/features/documents/documentService', () => ({
  listMyDocuments: vi.fn().mockResolvedValue([]),
  uploadAndRegisterDocument: vi.fn(),
  createDocumentSignedUrl: vi.fn(),
}));

const CO_HQ: CompanySummary = {
  id: '00000000-0000-0000-0000-000000000001',
  group_id: 'grp-1',
  group_name: 'GRP-E2E',
  code: 'PI-HQ',
  legal_name: 'PeopleInsight HQ',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: null,
  tax_id_demo: null,
  address: null,
  city: 'Makassar',
  logo_url: null,
  timezone: 'Asia/Makassar',
  currency: 'IDR',
  is_active: true,
  is_default: true,
  is_current: true,
  membership_role: 'member',
  employee_code_prefix: 'PI-',
  default_work_start: '08:00:00',
  default_work_end: '17:00:00',
  default_late_grace_minutes: 10,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

function makeEmployeeAuth(signOut = vi.fn().mockResolvedValue(undefined)): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-emp-1',
    role: 'employee',
    employee_id: 'emp-1',
    employee_code: 'PI-001',
    full_name: 'Andi Pratama',
    employee_status: 'active',
    department_name: 'Operasional',
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies: [CO_HQ],
    activeCompanyId: CO_HQ.id,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut,
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

describe('v2.2.0 Mobile ESS Polish (ESS-P1-1..3 & ESS-P2-1..4)', () => {
  it('[ESS-P1-1] SettingsPage renders employee subtitle, isolates Sign Out in Zona Sesi card, and toggles show/hide password', () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    render(
      <AuthContext.Provider value={makeEmployeeAuth(signOut)}>
        <MemoryRouter initialEntries={['/employee/settings']}>
          <SettingsPage role="employee" />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByText('Kelola keamanan kata sandi dan sesi akun Anda'),
    ).toBeInTheDocument();

    // Sign out button is inside separate Zona Sesi card, NOT inside the password form
    const saveBtn = screen.getByRole('button', { name: /Simpan kata sandi/i });
    const passwordForm = saveBtn.closest('form');
    expect(passwordForm).toBeTruthy();
    expect(
      within(passwordForm as HTMLElement).queryByRole('button', { name: /Keluar dari sesi/i }),
    ).toBeNull();

    const sessionHeading = screen.getByRole('heading', { name: /Zona Sesi/i });
    const sessionSection = sessionHeading.closest('section');
    expect(sessionSection).toBeTruthy();
    const logoutBtn = within(sessionSection as HTMLElement).getByRole('button', {
      name: /Keluar dari sesi/i,
    });
    expect(logoutBtn).toBeInTheDocument();

    // Password show/hide toggles
    const newPwInput = screen.getByLabelText(/^Kata sandi baru/i) as HTMLInputElement;
    expect(newPwInput.type).toBe('password');
    const toggleNewPw = screen.getByRole('button', { name: /Tampilkan kata sandi baru/i });
    fireEvent.click(toggleNewPw);
    expect(newPwInput.type).toBe('text');
  });

  it('[ESS-P1-2 & ESS-P2-1] AppShell mobile header enforces 44x44 touch targets with no switcher/logout duplication, and bottom nav uses 60px top-accent indicator', () => {
    render(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter initialEntries={['/employee/dashboard']}>
          <AppShell role="employee" pageTitle="Beranda">
            <div>Konten Beranda</div>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const header = screen.getByRole('banner');
    const menuBtn = within(header).getByRole('button', { name: /Buka menu navigasi/i });
    expect(menuBtn.className).toContain('min-h-[44px]');
    expect(menuBtn.className).toContain('min-w-[44px]');

    const bellBtn = within(header).getByRole('button', { name: /Notifikasi/i });
    expect(bellBtn.className).toContain('min-h-[44px]');
    expect(bellBtn.className).toContain('min-w-[44px]');

    // Header has no company switcher select or sign-out button
    expect(within(header).queryByRole('combobox')).toBeNull();
    expect(within(header).queryByRole('button', { name: /Keluar/i })).toBeNull();

    // Bottom navigation uses min-h-[60px], text-[12px] leading-4, and top 2px accent indicator instead of bg-accent
    const bottomNav = screen.getByRole('navigation', { name: /Navigasi bawah karyawan/i });
    const activeLink = within(bottomNav).getByRole('link', { current: 'page' });
    expect(activeLink.className).toContain('min-h-[60px]');
    expect(activeLink.className).toContain('text-[12px]');
    expect(activeLink.className).toContain('leading-4');
    expect(activeLink.className).toContain('text-primary');
    expect(activeLink.className).not.toContain('bg-accent');
    expect(activeLink.querySelector('[data-bottom-nav-indicator="true"]')).toBeTruthy();
  });

  it('[ESS-P1-3] PageTabs uses single-row horizontal swipeable flex-nowrap overflow-x-auto whitespace-nowrap', () => {
    render(
      <PageTabs
        items={[
          { id: 'a', label: 'Tab Pertama' },
          { id: 'b', label: 'Tab Kedua' },
          { id: 'c', label: 'Tab Ketiga' },
        ]}
        value="a"
        onChange={vi.fn()}
        ariaLabel="Tab uji"
      />,
    );

    const tablist = screen.getByRole('tablist', { name: 'Tab uji' });
    expect(tablist.className).toContain('flex-nowrap');
    expect(tablist.className).toContain('overflow-x-auto');
    expect(tablist.className).toContain('whitespace-nowrap');
  });

  it('[ESS-P2-2 & ESS-P2-3] EmployeeBalanceDashboard uses 2-col mobile KPI grid with col-span-2 on 5th card and "hari" unit', () => {
    const { container } = render(
      <EmployeeBalanceDashboard
        balances={[
          {
            leave_type_id: 'lt-1',
            leave_type_code: 'annual_leave',
            leave_type_name: 'Cuti Tahunan',
            deducts_balance: true,
            total_credited: 12,
            gross_credited: 10,
            carry_forward_credited: 2,
            total_deducted: 3,
            total_expired: 0,
            available_balance: 9,
            next_expiry_date: '2026-12-31',
          },
        ]}
        assignments={[]}
        leaves={[]}
        asOfDate="2026-11-15"
        onAsOfDateChange={vi.fn()}
        loading={false}
        errorMsg={null}
      />,
    );

    const kpiGrid = container.querySelector('[data-testid="balance-kpi-grid"]');
    expect(kpiGrid).toBeTruthy();
    expect(kpiGrid?.className).toContain('grid-cols-2');
    expect(kpiGrid?.className).toContain('gap-3');

    const fifthCard = screen.getByText('Saldo Kedaluwarsa').closest('div.rounded-\\[10px\\]');
    expect(fifthCard?.className).toContain('col-span-2');
    expect(fifthCard?.className).toContain('sm:col-span-1');

    expect(screen.getByText('12 hari')).toBeInTheDocument();
    expect(screen.getByText('9 hari')).toBeInTheDocument();
    expect(screen.getAllByText('0 hari').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/\b\d+\s+hr\b/i)).toBeNull();
  });

  it('[ESS-P2-4] EmployeeAttendancePage adds "Ajukan koreksi" shortcut on Terlambat/Alpa history and pre-fills date in EmployeeAttendanceCorrectionsPage', async () => {
    render(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter initialEntries={['/employee/attendance']}>
          <Routes>
            <Route path="/employee/attendance" element={<EmployeeAttendancePage />} />
            <Route
              path="/employee/attendance-corrections"
              element={<EmployeeAttendanceCorrectionsPage />}
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Riwayat/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Riwayat/i }));

    const shortcutLinks = await screen.findAllByRole('link', { name: /Ajukan koreksi/i });
    expect(shortcutLinks.length).toBeGreaterThanOrEqual(1);
    expect(shortcutLinks[0].getAttribute('href')).toBe(
      '/employee/attendance-corrections?date=2026-11-12',
    );

    fireEvent.click(shortcutLinks[0]);

    await waitFor(() => {
      const dateInput = screen.getByLabelText(/Tanggal Absensi/i) as HTMLInputElement;
      expect(dateInput.value).toBe('2026-11-12');
    });
  });

  it('[ESS-P2-4] EmployeeOvertimePage displays 0/500 character counter and aligned "Lembur" heading', async () => {
    render(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter initialEntries={['/employee/overtime']}>
          <EmployeeOvertimePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Lembur' })).toBeInTheDocument();
    expect(screen.getByText('0/500')).toBeInTheDocument();

    const reasonField = screen.getByLabelText(/Alasan & Target Pekerjaan/i);
    fireEvent.change(reasonField, { target: { value: 'Deploy v2!' } });
    expect(screen.getByText('10/500')).toBeInTheDocument();
  });

  it('[ESS-P2-3 & ESS-P2-4] DelegatedApprovalsPage uses "Kotak Masuk Persetujuan", EmployeePayrollPage uses Indonesian labels & hari, and EmployeeProfilePage uses custom Indonesian file upload', async () => {
    const { unmount } = render(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter initialEntries={['/employee/approvals']}>
          <DelegatedApprovalsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Persetujuan Tim' })).toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: /Kotak Masuk Persetujuan/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Enterprise Inbox/i)).toBeNull();
    unmount();

    const payrollRender = render(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter initialEntries={['/employee/payroll']}>
          <EmployeePayrollPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Total Gaji Kotor')).toBeInTheDocument();
      expect(screen.getByText(/30\/30 hari/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Gaji Bersih Diterima/i)).toBeInTheDocument();
    expect(screen.queryByText(/Total gross/i)).toBeNull();
    expect(screen.queryByText(/Take-home pay/i)).toBeNull();
    expect(screen.queryByText(/non-filing/i)).toBeNull();
    payrollRender.unmount();

    render(
      <AuthContext.Provider value={makeEmployeeAuth()}>
        <MemoryRouter initialEntries={['/employee/profile']}>
          <EmployeeProfilePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Profil' })).toBeInTheDocument();
    });
    expect(screen.queryByText(/NIK demo/i)).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: /Dokumen/i }));
    expect(screen.getByText(/Pilih berkas \(JPG\/PNG\/PDF\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/KTP SAMPLE/i)).toBeNull();
  });
});
