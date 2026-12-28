import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAttendancePage } from '@/features/attendance/AdminAttendancePage';
import type { AttendanceImportResult } from '@/features/attendance/attendanceService';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminDataPage } from '@/features/data-management/AdminDataPage';
import {
  buildAttendanceTemplateCsv,
  buildAttendanceTemplateXlsx,
  parseAttendanceImportCsv,
  parseAttendanceImportXlsx,
} from '@/features/data-management/attendanceImportParser';
import { AttendanceImportTab } from '@/features/data-management/components/AttendanceImportTab';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import { formatExcelSerialDate, formatExcelSerialTime } from '@/lib/xlsx';
import type {
  CompanySummary,
  Employee,
  MyPermissionsResponse,
  SessionContext,
} from '@/types/domain';

const importAttendancesBulkMock = vi.fn();
const listAdminAttendancesMock = vi.fn();

vi.mock('@/features/attendance/attendanceService', () => ({
  importAttendancesBulk: (...args: unknown[]) => importAttendancesBulkMock(...args),
  listAdminAttendances: (...args: unknown[]) => listAdminAttendancesMock(...args),
  createAttendancePhotoSignedUrl: vi.fn().mockResolvedValue('https://example.invalid/signed.jpg'),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: vi.fn().mockResolvedValue([]),
  listEmployees: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/analytics/analyticsService', () => ({
  listEtlRuns: vi.fn().mockResolvedValue([]),
  listReportExportLogs: vi.fn().mockResolvedValue([]),
  importEmployeeRows: vi.fn(),
  refreshAttendanceFacts: vi.fn(),
  getHrReport: vi.fn().mockResolvedValue([]),
  logReportExport: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: () => 'standard' as const,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/lib/supabase', () => {
  const client = {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  };
  return {
    isSupabaseConfigured: false,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

const CO_HQ: CompanySummary = {
  id: DEFAULT_COMPANY_ID,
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
  membership_role: 'company_admin',
  employee_code_prefix: 'PI-',
  default_work_start: '08:00:00',
  default_work_end: '17:00:00',
  default_late_grace_minutes: 15,
  allow_cross_dept_assignments: true,
  require_finance_overtime_approval: false,
  enable_enterprise_approval_engine: true,
};

const BASE_CTX: SessionContext = {
  user_id: 'u-hr-1',
  role: 'employee',
  employee_id: 'emp-hr-1',
  employee_code: 'PI-000',
  full_name: 'HR Manager Demo',
  employee_status: 'active',
  department_name: 'SDM',
};

const SAMPLE_EMPLOYEES: Employee[] = [
  {
    id: 'emp-1',
    company_id: DEFAULT_COMPANY_ID,
    profile_id: null,
    employee_code: 'PI-001',
    full_name: 'Andi Pratama',
    department_id: 'dept-1',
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
    company_id: DEFAULT_COMPANY_ID,
    profile_id: null,
    employee_code: 'PI-002',
    full_name: 'Siti Rahma',
    department_id: 'dept-1',
    manager_id: null,
    position: 'Analyst',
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

function makePerms(codes: string[]): MyPermissionsResponse {
  return {
    is_legacy_admin_fallback: false,
    max_rank: 70,
    roles: [
      {
        role_code: 'hr_manager',
        role_name: 'Manajer SDM',
        hierarchy_rank: 70,
        scope_type: 'company',
        scope_id: DEFAULT_COMPANY_ID,
        company_id: DEFAULT_COMPANY_ID,
      },
    ],
    grants: codes.map((permission_code) => ({
      permission_code,
      scope_type: 'company',
      scope_id: DEFAULT_COMPANY_ID,
      company_id: DEFAULT_COMPANY_ID,
      source: 'role',
    })),
    delegated_grants: [],
  };
}

function makeAuth(perms: MyPermissionsResponse): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: BASE_CTX,
    permissions: perms,
    permissionsError: null,
    companies: [CO_HQ],
    activeCompanyId: DEFAULT_COMPANY_ID,
    companiesLoaded: true,
    membershipRevoked: false,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

function createMockCsvFile(content: string, name = 'absensi.csv'): File {
  const file = new File([content], name, { type: 'text/csv' });
  // Ensure `.text()` works cleanly across jsdom/Node environments
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', {
      value: () => Promise.resolve(content),
    });
  }
  return file;
}

describe('v2.6.1 — Bulk CSV/XLSX Attendance Import (Parser, Tab UI & AdminAttendancePage Shortcut)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listAdminAttendancesMock.mockResolvedValue([]);
  });

  it('1. Parser supports standard headers, Indonesian aliases, empty rows, date/time validation, and XLSX round-trip', async () => {
    // (a) Standard headers + empty rows + valid & invalid cases
    const csvStandard = [
      'employee_code,work_date,check_in,check_out,notes',
      'pi-001,2026-03-02,07:55,17:05,Tepat waktu',
      '',
      '   , , , ,',
      'PI-002,2026-02-30,08:00,17:00,Tanggal tidak ada di kalender',
      'PI-001,2026-03-03,25:99,17:00,Jam masuk salah',
      'PI-002,2026-03-04,08:10,,Belum pulang',
      ',2026-03-04,08:00,17:00,Kode kosong',
    ].join('\n');

    const resStd = parseAttendanceImportCsv(csvStandard);
    expect(resStd.headerError).toBeNull();
    expect(resStd.rows).toHaveLength(5); // Empty lines skipped cleanly

    expect(resStd.rows[0]).toMatchObject({
      employee_code: 'PI-001',
      work_date: '2026-03-02',
      check_in: '07:55',
      check_out: '17:05',
      notes: 'Tepat waktu',
      valid: true,
      reason: null,
    });
    expect(resStd.rows[1].valid).toBe(false);
    expect(resStd.rows[1].reason).toMatch(/Tanggal kerja tidak valid/i);
    expect(resStd.rows[2].valid).toBe(false);
    expect(resStd.rows[2].reason).toMatch(/Jam masuk tidak valid/i);
    expect(resStd.rows[3]).toMatchObject({
      employee_code: 'PI-002',
      work_date: '2026-03-04',
      check_in: '08:10',
      check_out: '',
      valid: true,
    });
    expect(resStd.rows[4].valid).toBe(false);
    expect(resStd.rows[4].reason).toMatch(/Kode karyawan wajib diisi/i);

    // (b) Indonesian alias headers + semicolon CSV + DD/MM/YYYY + dot time notation
    const csvAlias = [
      'Kode Karyawan;Tanggal;Jam Masuk;Jam Pulang;Catatan',
      'PI-001;02/03/2026;08.05;17.10;Alias Indonesia',
    ].join('\r\n');

    const resAlias = parseAttendanceImportCsv(csvAlias);
    expect(resAlias.headerError).toBeNull();
    expect(resAlias.rows).toHaveLength(1);
    expect(resAlias.rows[0]).toMatchObject({
      employee_code: 'PI-001',
      work_date: '2026-03-02',
      check_in: '08:05',
      check_out: '17:10',
      notes: 'Alias Indonesia',
      valid: true,
    });

    // (c) XLSX template round-trip + Excel serial helpers
    const xlsxBytes = buildAttendanceTemplateXlsx();
    const resXlsx = await parseAttendanceImportXlsx(xlsxBytes);
    expect(resXlsx.headerError).toBeNull();
    expect(resXlsx.rows).toHaveLength(3);
    expect(resXlsx.rows.every((r) => r.valid)).toBe(true);
    expect(resXlsx.rows[0].employee_code).toBe('PI-001');
    expect(resXlsx.rows[2].check_out).toBe('');

    expect(formatExcelSerialDate(46083)).toBe('2026-03-02');
    expect(formatExcelSerialTime(8 / 24)).toBe('08:00');
    expect(buildAttendanceTemplateCsv()).toContain('employee_code,work_date,check_in,check_out,notes');
  });

  it('2. AttendanceImportTab renders valid (subtle) vs invalid (badge) preview, switches skip/overwrite, guards double-submit, and displays RPC summary + server errors', async () => {
    let resolveRpc!: (val: AttendanceImportResult) => void;
    importAttendancesBulkMock.mockImplementation(
      () =>
        new Promise<AttendanceImportResult>((resolve) => {
          resolveRpc = resolve;
        }),
    );

    const onImported = vi.fn().mockResolvedValue(undefined);
    const onError = vi.fn();
    const onToast = vi.fn();

    render(
      <AttendanceImportTab
        activeCompanyId={DEFAULT_COMPANY_ID}
        activeTimezone="Asia/Makassar"
        employees={SAMPLE_EMPLOYEES}
        onImported={onImported}
        onError={onError}
        onToast={onToast}
      />,
    );

    expect(screen.getByRole('button', { name: /Unduh Template CSV/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Unduh Template Excel/i })).toBeInTheDocument();

    const csvContent = [
      'kode_karyawan,tanggal,jam_masuk,jam_pulang,catatan',
      'PI-001,2026-03-02,07:55,17:05,Tepat waktu',
      'PI-002,2026-03-02,08:30,17:00,Terlambat',
      'PI-999,2026-03-02,08:00,17:00,Kode tidak dikenal',
    ].join('\n');

    const fileInput = screen.getByLabelText(/Pilih file CSV atau Excel absensi/i);
    fireEvent.change(fileInput, { target: { files: [createMockCsvFile(csvContent)] } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Impor 2 Baris Valid/i })).toBeInTheDocument();
    });

    // Verify subtle variant for valid chips and badge variant for error chips
    const validChips = screen.getAllByText('Valid');
    expect(validChips[0].closest('[data-chip-variant]')).toHaveAttribute(
      'data-chip-variant',
      'subtle',
    );
    const errorChip = screen.getByText('Bermasalah');
    expect(errorChip.closest('[data-chip-variant]')).toHaveAttribute(
      'data-chip-variant',
      'badge',
    );
    expect(
      screen.getByText(/Kode karyawan PI-999 tidak ditemukan di perusahaan aktif/i),
    ).toBeInTheDocument();

    // Switch mode from default 'skip' to 'overwrite'
    const skipRadio = screen.getByRole('radio', { name: /Lewati jika tanggal sudah ada/i });
    const overwriteRadio = screen.getByRole('radio', { name: /Timpa data yang sudah ada/i });
    expect(skipRadio).toBeChecked();
    fireEvent.click(overwriteRadio);
    expect(overwriteRadio).toBeChecked();

    // Synchronous anti-double-click test: fire two clicks before React re-renders
    const submitBtn = screen.getByRole('button', { name: /Impor 2 Baris Valid/i });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    expect(importAttendancesBulkMock).toHaveBeenCalledTimes(1);
    expect(importAttendancesBulkMock).toHaveBeenCalledWith({
      rows: [
        {
          employee_code: 'PI-001',
          work_date: '2026-03-02',
          check_in: '07:55',
          check_out: '17:05',
          notes: 'Tepat waktu',
        },
        {
          employee_code: 'PI-002',
          work_date: '2026-03-02',
          check_in: '08:30',
          check_out: '17:00',
          notes: 'Terlambat',
        },
      ],
      mode: 'overwrite',
      companyId: DEFAULT_COMPANY_ID,
    });

    // Resolve RPC and verify result summary + server rejection table
    resolveRpc({
      inserted_count: 1,
      updated_count: 1,
      skipped_count: 0,
      failed_count: 1,
      facts_refreshed: true,
      errors: [
        {
          row_index: 2,
          employee_code: 'PI-002',
          work_date: '2026-03-02',
          reason: 'Periode absensi untuk tanggal 2026-03-02 sudah dikunci.',
        },
      ],
    });

    await waitFor(() => {
      expect(screen.getByText(/Ringkasan Hasil Impor Absensi/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Analitik & Payroll Tersinkronisasi/i)).toBeInTheDocument();
    expect(screen.getByText(/Baris ditolak oleh server \(1\)/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Periode absensi untuk tanggal 2026-03-02 sudah dikunci/i),
    ).toBeInTheDocument();
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenCalledWith(
      expect.stringContaining('1 ditambahkan, 1 diperbarui, 0 dilewati, 1 gagal'),
    );
  });

  it('3. AdminAttendancePage shows "Impor Absensi" shortcut only with attendance.manage, and /admin/data?tab=import-attendance activates the tab', async () => {
    // (a) User with attendance.manage sees shortcut linking to /admin/data?tab=import-attendance
    const { unmount } = render(
      <AuthContext.Provider value={makeAuth(makePerms(['attendance.view', 'attendance.manage']))}>
        <MemoryRouter initialEntries={['/admin/attendance']}>
          <Routes>
            <Route path="/admin/attendance" element={<AdminAttendancePage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const shortcutLink = await screen.findByRole('link', { name: /Impor Absensi/i });
    expect(shortcutLink).toHaveAttribute('href', '/admin/data?tab=import-attendance');
    unmount();

    // (b) User with only attendance.view does NOT see "Impor Absensi" shortcut
    const { unmount: unmountViewOnly } = render(
      <AuthContext.Provider value={makeAuth(makePerms(['attendance.view']))}>
        <MemoryRouter initialEntries={['/admin/attendance']}>
          <Routes>
            <Route path="/admin/attendance" element={<AdminAttendancePage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(listAdminAttendancesMock).toHaveBeenCalled();
    });
    expect(screen.queryByRole('link', { name: /Impor Absensi/i })).not.toBeInTheDocument();
    unmountViewOnly();

    // (c) Deep-linking /admin/data?tab=import-attendance opens Impor Absensi tab directly
    render(
      <AuthContext.Provider
        value={makeAuth(makePerms(['attendance.manage', 'employee.create', 'employee.manage']))}
      >
        <MemoryRouter initialEntries={['/admin/data?tab=import-attendance']}>
          <Routes>
            <Route path="/admin/data" element={<AdminDataPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const importTab = screen.getByRole('tab', { name: 'Impor Absensi' });
    expect(importTab).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      expect(
        screen.getByText(/Impor Absensi Massal \(CSV & Excel \.xlsx\)/i),
      ).toBeInTheDocument();
    });
  });
});
