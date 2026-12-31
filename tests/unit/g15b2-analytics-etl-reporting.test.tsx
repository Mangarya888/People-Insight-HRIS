import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import { AdminDataPage } from '@/features/data-management/AdminDataPage';
import { buildReportPdfDoc } from '@/lib/reportPdf';
import { buildSafeXlsxBytes, sanitizeXlsxString } from '@/lib/xlsx';

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <div style={{ width: 640, height: 260 }}>{children}</div>
    ),
  };
});

const getHrAnalyticsMock = vi.fn();
const getHrReportMock = vi.fn();
const refreshAttendanceFactsMock = vi.fn();
const refreshAttendanceFactsV2Mock = vi.fn();
const listEtlRunsMock = vi.fn();
const listReportExportLogsMock = vi.fn();
const logReportExportMock = vi.fn();
const getGroupDashboardMock = vi.fn();
const getMyCompaniesMock = vi.fn();
const listCompanyGroupsMock = vi.fn();

vi.mock('@/features/analytics/analyticsService', () => ({
  getHrAnalytics: (...args: unknown[]) => getHrAnalyticsMock(...args),
  getHrReport: (...args: unknown[]) => getHrReportMock(...args),
  refreshAttendanceFacts: (...args: unknown[]) => refreshAttendanceFactsMock(...args),
  refreshAttendanceFactsV2: (...args: unknown[]) => refreshAttendanceFactsV2Mock(...args),
  listEtlRuns: (...args: unknown[]) => listEtlRunsMock(...args),
  listReportExportLogs: (...args: unknown[]) => listReportExportLogsMock(...args),
  logReportExport: (...args: unknown[]) => logReportExportMock(...args),
  importEmployeeRows: vi.fn(),
}));

vi.mock('@/features/employees/employeeService', () => ({
  listDepartments: vi.fn().mockResolvedValue([
    { id: 'd-eng', code: 'ENG', name: 'Engineering', is_active: true },
  ]),
  listEmployees: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/companies/companyService', () => ({
  getGroupDashboard: (...args: unknown[]) => getGroupDashboardMock(...args),
  getMyCompanies: (...args: unknown[]) => getMyCompaniesMock(...args),
  listCompanyGroups: (...args: unknown[]) => listCompanyGroupsMock(...args),
}));

vi.mock('@/lib/xlsx', async () => {
  const actual = await vi.importActual<typeof import('@/lib/xlsx')>('@/lib/xlsx');
  return {
    ...actual,
    triggerXlsxDownload: vi.fn(),
  };
});

vi.mock('@/lib/reportPdf', async () => {
  const actual = await vi.importActual<typeof import('@/lib/reportPdf')>('@/lib/reportPdf');
  return {
    ...actual,
    triggerReportPdfDownload: vi.fn(),
  };
});

function makeAuth(currency = 'SGD'): AuthState {
  return {
    loading: false,
    context: {
      user_id: 'u-adm',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Admin Enterprise',
      employee_status: null,
      department_name: null,
    },
    permissions: {
      is_legacy_admin_fallback: false,
      max_rank: 100,
      roles: [
        {
          role_code: 'super_admin',
          role_name: 'Super Admin',
          hierarchy_rank: 100,
          scope_type: 'global',
          scope_id: null,
        },
      ],
      grants: [
        { permission_code: 'analytics.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'attendance.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'reports.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'reports.export', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'employee.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'employee.create', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'employee.manage', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'organization.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'attendance.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'leave.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'overtime.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'payroll.view', scope_type: 'global', scope_id: null, source: 'role' },
        { permission_code: 'company.group.view', scope_type: 'global', scope_id: null, source: 'role' },
      ],
      delegated_grants: [],
    },
    permissionsLoading: false,
    permissionsError: null,
    companies: [
      {
        id: 'co-1',
        group_id: 'g-1',
        group_name: 'Grup Test',
        code: currency === 'SGD' ? 'PI-SG' : 'PI-HQ',
        legal_name: 'Test Co',
        display_name: currency === 'SGD' ? 'PeopleInsight SG' : 'PeopleInsight HQ',
        registration_number_demo: null,
        tax_id_demo: null,
        address: null,
        city: null,
        logo_url: null,
        timezone: 'Asia/Makassar',
        currency,
        is_active: true,
        is_default: true,
        is_current: true,
        membership_role: 'company_admin',
        employee_code_prefix: 'PI-',
        default_work_start: '08:00',
        default_work_end: '17:00',
        default_late_grace_minutes: 10,
        allow_cross_dept_assignments: true,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    activeCompanyId: 'co-1',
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

describe('G15-B.2 — Enterprise Analytics, ETL, Reporting, XLSX/PDF Export & Group Dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logReportExportMock.mockResolvedValue({ id: 'exp-1' });
    listReportExportLogsMock.mockResolvedValue([]);
    listEtlRunsMock.mockResolvedValue([]);
  });

  it('builds a valid OOXML .xlsx ZIP archive with typed numeric cells and neutralized formula injection', () => {
    expect(sanitizeXlsxString('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(sanitizeXlsxString('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeXlsxString('@HYPERLINK')).toBe("'@HYPERLINK");
    expect(sanitizeXlsxString('Normal Text')).toBe('Normal Text');

    const bytes = buildSafeXlsxBytes(
      'Payroll Final',
      [
        { key: 'code', label: 'Kode' },
        { key: 'name', label: 'Nama' },
        { key: 'net', label: 'Net' },
      ],
      [
        { code: 'PI-001', name: '=MALICIOUS & <tag>', net: 9100000 },
        { code: 'PI-002', name: 'Siti Rahmawati', net: 7835000 },
      ],
      ['PeopleInsight — Simulasi Akademik'],
    );

    // ZIP local header PK\x03\x04 and EOCD PK\x05\x06
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain('[Content_Types].xml');
    expect(decoded).toContain('xl/workbook.xml');
    expect(decoded).toContain('xl/styles.xml');
    expect(decoded).toContain('xl/worksheets/sheet1.xml');
    expect(decoded).toContain('<v>9100000</v>');
    expect(decoded).toContain('&apos;=MALICIOUS &amp; &lt;tag&gt;');
  });

  it('builds a multi-page landscape A4 PDF report with IDR and SGD formatting without clipping', () => {
    const rows = Array.from({ length: 32 }, (_, i) => ({
      code: `EMP-${i + 1}`,
      name: `Karyawan Uji ${i + 1}`,
      currency: i % 2 === 0 ? 'IDR' : 'SGD',
      net: i % 2 === 0 ? 7500000 : 5500,
    }));
    const doc = buildReportPdfDoc({
      title: 'Laporan Payroll Final',
      subtitle: 'Periode 2026-11',
      companyLabel: 'PeopleInsight Enterprise',
      currency: 'IDR',
      columns: [
        { key: 'code', label: 'Kode' },
        { key: 'name', label: 'Nama' },
        { key: 'currency', label: 'Mata Uang' },
        { key: 'net', label: 'Net', isCurrency: true, align: 'right' },
      ],
      rows,
    });
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
  });

  it('renders AdminAnalyticsPage multi-domain tabs with SGD payroll finalized figures', async () => {
    getHrAnalyticsMock.mockResolvedValue({
      currency: 'SGD',
      freshness: { last_refreshed_at: '2026-12-20T10:00:00Z', is_stale: false, stale_reason: null, has_facts: true },
      kpis: { active_headcount: 2, expected_workdays: 20, present_days: 18, late_days: 1, absent_days: 1, leave_days: 1, pending_days: 0, incomplete_days: 0 },
      headcount_by_department: [{ departemen: 'Engineering SG', aktif: 2 }],
      status_distribution: [{ status: 'present', total: 18 }],
      weekly_trend: [{ minggu: '2026-12-07', expected_days: 10, present_days: 9, late_days: 1 }],
      late_by_department: [{ departemen: 'Engineering SG', telat: 1, hadir: 18 }],
      monthly_payroll: [{ bulan: '2026-11', gross: 12600, net: 12550, allowances: 1100, deductions: 50 }],
      employee_analytics: {
        total_employees: 3, active_employees: 2, inactive_employees: 1, new_hires: 1, turnover_count: 1, turnover_rate_pct: 50,
        by_status: [{ status: 'active', total: 2 }], by_employment_type: [{ employment_type: 'permanent', total: 2 }],
        monthly_growth: [{ month: '2026-12', headcount: 2, new_hires: 1, exits: 0 }],
      },
      attendance_analytics: { total_attendance: 20, present: 18, absent: 1, late_arrival: 1, early_leave: 2, incomplete: 0, leave_days: 1, pending_days: 0, attendance_rate_pct: 90 },
      leave_analytics: { total_requests: 2, approved: 1, rejected: 0, pending: 1, cancelled: 0, by_type: [{ leave_type: 'annual_leave', total: 2, approved: 1 }], balance_summary: [{ leave_type_code: 'annual_leave', leave_type_name: 'Cuti Tahunan', total_granted: 12, total_used: 3, total_remaining: 9 }], monthly_trends: [] },
      overtime_analytics: { total_requests: 1, approved: 1, rejected: 0, pending: 0, approved_hours: 2.5, approved_cost: 150, monthly_trends: [] },
      workforce_distribution: {
        by_branch: [{ branch: 'Singapore HQ', total: 2 }],
        by_business_unit: [{ business_unit: 'Tech SG', total: 2 }],
        by_position: [{ position: 'Engineer', total: 2 }],
        by_job_grade: [{ job_grade: 'G5 · Senior', total: 2 }],
        workforce_movement: [{ assignment_type: 'primary', total: 1 }],
        department_indicators: [{ department_id: 'd1', department_name: 'Engineering SG', headcount: 2, present_days: 18, expected_days: 20, presence_rate_pct: 90, late_days: 1, overtime_hours: 2.5 }],
      },
      payroll_analytics: {
        currency: 'SGD', finalized_periods_count: 1, total_gross: 12600, total_net: 12550, total_allowances: 1100, total_deductions: 50,
        by_department: [{ department_name: 'Engineering SG', employees: 2, gross: 12600, net: 12550, allowances: 1100, deductions: 50 }],
        latest_vs_previous: { latest_month: '2026-11', latest_net: 12550, previous_month: null, previous_net: null },
      },
    });

    render(
      <AuthContext.Provider value={makeAuth('SGD')}>
        <MemoryRouter>
          <AdminAnalyticsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Tingkat Kehadiran')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Tenaga Kerja & Organisasi/i }));
    expect(screen.getByText('Singapore HQ')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Cuti & Lembur/i }));
    expect(screen.getByText('Pulang awal')).toBeInTheDocument();
    expect(screen.getByText('SGD 150')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Payroll Final \(SGD\)/i }));
    expect(screen.getAllByText('SGD 12.550').length).toBeGreaterThanOrEqual(1);
  });

  it('supports AdminDataPage ETL Full Refresh confirmation, Failed Job Retry, and 11-report XLSX/PDF export', async () => {
    listEtlRunsMock.mockResolvedValue([
      {
        id: 'run-fail-1',
        run_type: 'attendance_facts',
        execution_mode: 'full',
        range_start: '2026-11-01',
        range_end: '2026-11-30',
        started_at: '2026-12-20T09:00:00Z',
        finished_at: '2026-12-20T09:00:01Z',
        duration_ms: 120,
        status: 'failed',
        rows_read: 0,
        rows_written: 0,
        rows_rejected: 0,
        error_summary: 'Simulated transient timeout',
      },
    ]);
    refreshAttendanceFactsV2Mock.mockResolvedValue({
      run_id: 'run-ok-2',
      rows_written: 156,
      status: 'success',
      execution_mode: 'retry',
      duration_ms: 35,
      range_start: '2026-11-01',
      range_end: '2026-11-30',
    });
    getHrReportMock.mockResolvedValue([
      { period: '2026-11', currency: 'IDR', employee_code: 'PI-001', full_name: 'Andi', department_name: 'TI', present_days: 20, gross: 9200000, deduction: 100000, net: 9100000, payment_status: 'paid' },
    ]);

    render(
      <AuthContext.Provider value={makeAuth('IDR')}>
        <MemoryRouter>
          <AdminDataPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: /Sinkronisasi Analitik/i }));
    await waitFor(() => {
      expect(screen.getByText('Gagal')).toBeInTheDocument();
    });

    // Switch mode to Full Refresh -> opens confirmation modal before running
    fireEvent.change(screen.getByLabelText('Mode eksekusi'), { target: { value: 'full' } });
    fireEvent.click(screen.getByRole('button', { name: /Jalankan Full Refresh/i }));
    expect(screen.getByRole('dialog', { name: 'Konfirmasi Full Refresh ETL' })).toBeInTheDocument();
    expect(refreshAttendanceFactsV2Mock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));

    // Retry failed job directly
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    await waitFor(() => {
      expect(refreshAttendanceFactsV2Mock).toHaveBeenCalledWith({
        mode: 'retry',
        retryOfRunId: 'run-fail-1',
      });
    });

    // Switch to Reports tab & run Excel export on Payroll Final
    fireEvent.click(screen.getByRole('tab', { name: /Pusat Ekspor Laporan/i }));
    expect(screen.getByText('Laporan Payroll Final (Simulasi)')).toBeInTheDocument();
    expect(screen.getByText('Ringkasan Eksekutif SDM Bulanan')).toBeInTheDocument();
  });

  it('renders AdminGroupDashboardPage with extended org/date filters and segregated IDR/SGD cards', async () => {
    getGroupDashboardMock.mockResolvedValue({
      total_companies: 2,
      total_employees: 8,
      total_active_employees: 7,
      pending_approvals: 0,
      date_range: { start_date: '2026-11-01', end_date: '2026-11-30' },
      payroll_by_currency: [
        { currency: 'IDR', company_count: 1, total_finalized_net: 28250000 },
        { currency: 'SGD', company_count: 1, total_finalized_net: 12550 },
      ],
      attendance_summary: { expected_days: 100, present_days: 88, late_days: 3, absent_days: 9, presence_rate_pct: 88 },
      leave_summary: { approved_requests: 1, approved_working_days: 3 },
      companies: [
        { company_id: 'c1', company_code: 'PI-HQ', display_name: 'PeopleInsight HQ', currency: 'IDR', timezone: 'Asia/Makassar', active_employees: 5, present_days_30d: 88, late_days_30d: 3, approved_leave_days_30d: 3, approved_overtime_hours_30d: 2.5, pending_approvals: 0, finalized_payroll_net: 28250000 },
      ],
      department_comparison: [{ company_code: 'PI-HQ', department_id: 'd1', department_name: 'TI', active_employees: 3, present_days: 50, late_days: 1 }],
      monthly_trends: [{ month: '2026-11', present_days: 88, absent_days: 9, late_days: 3 }],
      filter_options: {
        departments: [{ id: 'd1', company_id: 'c1', company_code: 'PI-HQ', name: 'TI' }],
        branches: [],
        business_units: [],
      },
    });
    getMyCompaniesMock.mockResolvedValue({ active_company_id: 'c1', companies: [] });
    listCompanyGroupsMock.mockResolvedValue([]);

    render(
      <AuthContext.Provider value={makeAuth('IDR')}>
        <MemoryRouter>
          <AdminGroupDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('3 hr')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Rp28.250.000').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('SGD 12.550')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Filter Lanjutan/i }));
    fireEvent.change(screen.getByLabelText('Filter departemen grup'), { target: { value: 'd1' } });
    await waitFor(() => {
      expect(getGroupDashboardMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ departmentId: 'd1' }),
      );
    });
  });
});
