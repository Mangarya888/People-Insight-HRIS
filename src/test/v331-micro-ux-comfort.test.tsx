import * as React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { BulkApprovalBar } from '@/components/common/BulkApprovalBar';
import { Modal } from '@/components/ui/modal';
import * as analyticsService from '@/features/analytics/analyticsService';
import { AdminApprovalMonitoringPage } from '@/features/approvals/AdminApprovalMonitoringPage';
import * as approvalEngineService from '@/features/approvals/approvalEngineService';
import * as approvalHistoryService from '@/features/approvals/approvalHistoryService';
import * as attendanceCorrectionService from '@/features/attendance/attendanceCorrectionService';
import * as attendanceService from '@/features/attendance/attendanceService';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import { AdminEmployeesPage } from '@/features/employees/AdminEmployeesPage';
import * as employeeService from '@/features/employees/employeeService';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import * as leaveService from '@/features/leaves/leaveService';
import * as overtimeService from '@/features/overtime/overtimeService';
import { PayrollPeriodsTab } from '@/features/payroll/components/PayrollPeriodsTab';
import { PayrollRecordInspector } from '@/features/payroll/components/PayrollRecordInspector';
import * as payrollService from '@/features/payroll/payrollService';
import * as companyHolidayService from '@/features/workforce/companyHolidayService';
import * as workforceService from '@/features/workforce/workforceService';
import * as accountLifecycleService from '@/services/accountLifecycleService';
import type {
  ApprovalMonitoringRow,
  Department,
  Employee,
  LeaveRequest,
  PayrollPeriod,
  PayrollRecord,
} from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
}));

vi.mock('@/hooks/useCompanyRealtimeSync', () => ({
  useCompanyRealtimeSync: vi.fn(() => 'connected'),
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: null,
  requireSupabaseClient: vi.fn(),
}));

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const ADMIN_UID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const DEPT_ENG: Department = {
  id: 'dept-eng',
  code: 'ENG',
  name: 'Engineering',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const DEPT_OPS: Department = {
  id: 'dept-ops',
  code: 'OPS',
  name: 'Operations',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

function makeEmp(
  id: string,
  code: string,
  name: string,
  dept: Department = DEPT_ENG,
  status: Employee['status'] = 'active',
): Employee {
  return {
    id,
    company_id: CO_HQ_ID,
    profile_id: null,
    employee_code: code,
    full_name: name,
    department_id: dept.id,
    manager_id: null,
    position: 'Staff',
    hire_date: '2025-01-10',
    end_date: null,
    employment_type: 'permanent',
    status,
    phone: '+6281234567890',
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2025-01-10T00:00:00Z',
    updated_at: '2025-01-10T00:00:00Z',
    department: { id: dept.id, code: dept.code, name: dept.name },
  };
}

function makeLeave(
  id: string,
  emp: Employee,
  overrides: Partial<LeaveRequest> = {},
): LeaveRequest {
  return {
    id,
    employee_id: emp.id,
    leave_type: 'annual_leave',
    start_date: '2027-01-03',
    end_date: '2027-01-04',
    reason: 'Keperluan keluarga penting',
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
    created_at: '2027-01-01T00:00:00Z',
    updated_at: '2027-01-01T01:00:00Z',
    employee: { id: emp.id, employee_code: emp.employee_code, full_name: emp.full_name },
    ...overrides,
  };
}

function makeAdminAuth(): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    switchingCompany: false,
    context: {
      user_id: ADMIN_UID,
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Admin Utama',
      employee_status: null,
      department_name: null,
    },
    permissions: null,
    permissionsError: null,
    companies: [
      {
        id: CO_HQ_ID,
        group_id: '00000000-0000-4000-8000-000000000001',
        group_name: 'PeopleInsight Group',
        code: 'PI-HQ',
        legal_name: 'PT PeopleInsight Nusantara',
        display_name: 'PeopleInsight HQ',
        registration_number_demo: null,
        tax_id_demo: null,
        address: null,
        city: 'Denpasar',
        logo_url: null,
        currency: 'IDR',
        timezone: 'Asia/Makassar',
        membership_role: 'owner',
        is_default: true,
        is_current: true,
        is_active: true,
        employee_code_prefix: 'PI',
        default_work_start: '08:00:00',
        default_work_end: '17:00:00',
        default_late_grace_minutes: 15,
        allow_cross_dept_assignments: false,
        require_finance_overtime_approval: false,
        enable_enterprise_approval_engine: true,
      },
    ],
    activeCompanyId: CO_HQ_ID,
    companySwitchNonce: 0,
    membershipRevoked: false,
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  } as unknown as AuthState;
}

function makeEmployeeAuth(): AuthState {
  const base = makeAdminAuth();
  return {
    ...base,
    context: {
      user_id: 'emp-user-1',
      role: 'employee',
      employee_id: 'emp-1',
      employee_code: 'PI-001',
      full_name: 'Andi Karyawan',
      employee_status: 'active',
      department_name: 'Engineering',
    },
    permissions: null,
  } as unknown as AuthState;
}

function LocationSearchProbe() {
  const loc = useLocation();
  return <output data-testid="location-search">{loc.search}</output>;
}

describe('v3.3.1 Micro-UX Comfort Polish Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Persist Filter & Bulk Selection Saat Buka/Tutup Detail + URL Sync', () => {
    it('AdminEmployeesPage initializes from ?status=active, syncs filters to URL, and preserves filters after opening & closing detail drawer', async () => {
      const emp1 = makeEmp('e-1', 'PI-001', 'Andi Aktif', DEPT_ENG, 'active');
      const emp2 = makeEmp('e-2', 'PI-002', 'Budi Resign', DEPT_OPS, 'inactive');
      vi.spyOn(employeeService, 'listEmployees').mockResolvedValue([emp1, emp2]);
      vi.spyOn(employeeService, 'listDepartments').mockResolvedValue([DEPT_ENG, DEPT_OPS]);
      vi.spyOn(employeeService, 'listProvisionedProfiles').mockResolvedValue([]);
      vi.spyOn(employeeService, 'getEmployeeLifecycle').mockResolvedValue({
        contracts: [],
        assignments: [],
        invitations: [],
      });
      vi.spyOn(accountLifecycleService, 'listEmployeeAccountStatuses').mockResolvedValue({});

      render(
        <AuthContext.Provider value={makeAdminAuth()}>
          <MemoryRouter initialEntries={['/admin/employees?status=active']}>
            <Routes>
              <Route
                path="/admin/employees"
                element={
                  <>
                    <AdminEmployeesPage />
                    <LocationSearchProbe />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Andi Aktif')).toBeInTheDocument();
      });
      // Initial ?status=active filters out inactive employees
      expect(screen.queryByText('Budi Resign')).not.toBeInTheDocument();
      expect((screen.getByLabelText(/Filter status/i) as HTMLSelectElement).value).toBe('active');

      // Type search query & verify URL sync
      const searchInput = screen.getByLabelText(/Cari nama atau kode karyawan/i) as HTMLInputElement;
      fireEvent.change(searchInput, { target: { value: 'Andi' } });
      expect(screen.getByTestId('location-search').textContent).toContain('q=Andi');
      expect(screen.getByTestId('location-search').textContent).toContain('status=active');

      // Open Detail drawer and close with Escape -> filters remain intact
      const detailBtn = screen.getByRole('button', { name: /Detail/i });
      detailBtn.focus();
      fireEvent.click(detailBtn);
      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      });

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(searchInput.value).toBe('Andi');
      expect((screen.getByLabelText(/Filter status/i) as HTMLSelectElement).value).toBe('active');
      expect(document.activeElement).toBe(detailBtn);
    });

    it('AdminLeavesPage preserves search filter, type filter, and checked bulk selection when opening & closing review modal, and honors ?status=approved&active_on=', async () => {
      const emp1 = makeEmp('e-1', 'PI-001', 'Andi Pratama', DEPT_ENG);
      const emp2 = makeEmp('e-2', 'PI-002', 'Siti Rahma', DEPT_OPS);
      const lv1 = makeLeave('lv-1', emp1, { leave_type: 'sick', reason: 'Demam tinggi' });
      const lv2 = makeLeave('lv-2', emp2, { leave_type: 'annual_leave', reason: 'Liburan' });
      vi.spyOn(leaveService, 'listAdminLeaves').mockResolvedValue([lv1, lv2]);
      vi.spyOn(leaveService, 'getLeaveApprovalLogs').mockResolvedValue([]);

      const { unmount } = render(
        <AuthContext.Provider value={makeAdminAuth()}>
          <MemoryRouter initialEntries={['/admin/leaves']}>
            <Routes>
              <Route
                path="/admin/leaves"
                element={
                  <>
                    <AdminLeavesPage />
                    <LocationSearchProbe />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Andi Pratama')).toBeInTheDocument();
      });

      // Apply search + leave type filter + check item for bulk approval
      const searchInput = screen.getByLabelText(/Cari karyawan izin/i) as HTMLInputElement;
      fireEvent.change(searchInput, { target: { value: 'Andi' } });
      fireEvent.change(screen.getByLabelText(/Filter jenis izin/i), {
        target: { value: 'sick' },
      });

      const checkbox = screen.getByLabelText(/Pilih pengajuan Andi Pratama/i) as HTMLInputElement;
      fireEvent.click(checkbox);
      expect(checkbox.checked).toBe(true);
      expect(screen.getByTestId('location-search').textContent).toContain('q=Andi');
      expect(screen.getByTestId('location-search').textContent).toContain('type=sick');

      // Open detail modal and close with Escape -> filters & checked checkbox stay intact!
      const reviewBtn = screen.getByRole('button', { name: /^Detail$/i });
      reviewBtn.focus();
      fireEvent.click(reviewBtn);
      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      });

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });

      expect(searchInput.value).toBe('Andi');
      expect((screen.getByLabelText(/Filter jenis izin/i) as HTMLSelectElement).value).toBe('sick');
      expect(
        (screen.getByLabelText(/Pilih pengajuan Andi Pratama/i) as HTMLInputElement).checked,
      ).toBe(true);
      expect(document.activeElement).toBe(reviewBtn);
      unmount();

      // Verify ?status=approved&active_on=2027-01-03 filters exact active-today leaves
      const lvToday = makeLeave('lv-today', emp1, {
        status: 'approved',
        approval_stage: 'completed',
        start_date: '2027-01-02',
        end_date: '2027-01-05',
      });
      const lvPast = makeLeave('lv-past', emp2, {
        status: 'approved',
        approval_stage: 'completed',
        start_date: '2026-12-01',
        end_date: '2026-12-02',
      });
      vi.spyOn(leaveService, 'listAdminLeaves').mockResolvedValue([lvToday, lvPast]);

      render(
        <AuthContext.Provider value={makeAdminAuth()}>
          <MemoryRouter initialEntries={['/admin/leaves?status=approved&active_on=2027-01-03']}>
            <Routes>
              <Route path="/admin/leaves" element={<AdminLeavesPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(screen.getByText(/Aktif pada 3 Jan 2027/i)).toBeInTheDocument();
      });
      const table = screen.getByRole('table');
      expect(within(table).getByText(/Andi Pratama/)).toBeInTheDocument();
      expect(within(table).queryByText(/Siti Rahma/)).not.toBeInTheDocument();
    });

    it('AdminApprovalMonitoringPage honors ?tab=monitoring&overdue=1 and preserves queue filter & selection after closing modal', async () => {
      const emp1 = makeEmp('e-1', 'PI-001', 'Andi SLA', DEPT_ENG);
      const monitoringRow: ApprovalMonitoringRow = {
        instance_id: 'inst-1',
        module_type: 'leave',
        entity_id: 'lv-1',
        workflow_code: 'wf_leave',
        workflow_name: 'Alur Cuti',
        workflow_version: 1,
        requester_name: 'Andi SLA',
        requester_code: 'PI-001',
        department_name: 'Engineering',
        overall_status: 'pending',
        current_step_order: 1,
        current_step_started_at: '2026-12-30T00:00:00Z',
        current_step_due_at: '2027-01-01T00:00:00Z',
        is_overdue: true,
        escalated_count: 0,
        last_escalated_at: null,
        completed_at: null,
        created_at: '2026-12-30T00:00:00Z',
      };
      const getMonSpy = vi
        .spyOn(approvalEngineService, 'getApprovalMonitoring')
        .mockResolvedValue([monitoringRow]);
      vi.spyOn(approvalEngineService, 'getMyApprovalInbox').mockResolvedValue([]);
      vi.spyOn(approvalHistoryService, 'getMyApprovalHistory').mockResolvedValue([]);
      vi.spyOn(employeeService, 'listDepartments').mockResolvedValue([DEPT_ENG]);
      vi.spyOn(employeeService, 'listEmployees').mockResolvedValue([emp1]);
      vi.spyOn(leaveService, 'listAdminLeaves').mockResolvedValue([
        makeLeave('lv-q1', emp1, { status: 'pending', approval_stage: 'hr' }),
      ]);
      vi.spyOn(overtimeService, 'listAdminOvertimeRequests').mockResolvedValue([]);
      vi.spyOn(attendanceCorrectionService, 'listAdminAttendanceCorrections').mockResolvedValue([]);

      render(
        <AuthContext.Provider value={makeAdminAuth()}>
          <MemoryRouter initialEntries={['/admin/approval-monitoring?tab=monitoring&overdue=1']}>
            <Routes>
              <Route
                path="/admin/approval-monitoring"
                element={
                  <>
                    <AdminApprovalMonitoringPage />
                    <LocationSearchProbe />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(getMonSpy).toHaveBeenCalledWith(expect.objectContaining({ onlyOverdue: true }));
      });
      // Explicit ?tab=monitoring&overdue=1 must NOT be overridden by auto-switch to hr_queue
      expect(
        screen.getByRole('tab', { name: /Monitoring & SLA/i }),
      ).toHaveAttribute('aria-selected', 'true');

      // Switch to Antrean Tindakan HR, filter by leave, select row, open & close Reject modal
      fireEvent.click(screen.getByRole('tab', { name: /Antrean Tindakan HR/i }));
      await waitFor(() => {
        expect(screen.getByLabelText(/Pilih Izin & Cuti Andi SLA/i)).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /Izin & Cuti \(1\)/i }));
      const rowCb = screen.getByLabelText(/Pilih Izin & Cuti Andi SLA/i) as HTMLInputElement;
      fireEvent.click(rowCb);
      expect(rowCb.checked).toBe(true);
      expect(screen.getByTestId('location-search').textContent).toContain('queue_module=leave');

      // Open single Reject modal and close with Escape -> checkbox & module filter remain intact
      const rejectBtn = screen.getByRole('button', { name: /^Tolak$/i });
      rejectBtn.focus();
      fireEvent.click(rejectBtn);
      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      });
      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(rowCb.checked).toBe(true);
      expect(screen.getByRole('button', { name: /Izin & Cuti \(1\)/i })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(document.activeElement).toBe(rejectBtn);
    });
  });

  describe('2. Dashboard KPI Click-Through Identik + Freshness Timestamp', () => {
    it('renders Data per HH:MM WITA freshness indicator and filter-matched KPI links', async () => {
      const emp1 = makeEmp('e-1', 'PI-001', 'Andi Aktif', DEPT_ENG, 'active');
      vi.spyOn(employeeService, 'listEmployees').mockResolvedValue([emp1]);
      vi.spyOn(attendanceService, 'listAdminAttendances').mockResolvedValue([]);
      vi.spyOn(attendanceService, 'getActiveOffice').mockResolvedValue(null);
      vi.spyOn(leaveService, 'listAdminLeaves').mockResolvedValue([]);
      vi.spyOn(overtimeService, 'listAdminOvertimeRequests').mockResolvedValue([]);
      vi.spyOn(attendanceCorrectionService, 'listAdminAttendanceCorrections').mockResolvedValue([]);
      vi.spyOn(approvalEngineService, 'getApprovalMonitoring').mockResolvedValue([
        {
          instance_id: 'inst-ov',
          module_type: 'leave',
          entity_id: 'lv-ov',
          workflow_code: 'wf_leave',
          workflow_name: 'WF',
          workflow_version: 1,
          requester_name: 'Andi Aktif',
          requester_code: 'PI-001',
          department_name: 'Engineering',
          overall_status: 'pending',
          current_step_order: 1,
          current_step_started_at: '2026-12-01T00:00:00Z',
          current_step_due_at: '2026-12-02T00:00:00Z',
          is_overdue: true,
          escalated_count: 0,
          last_escalated_at: null,
          completed_at: null,
          created_at: '2026-12-01T00:00:00Z',
        },
      ]);
      vi.spyOn(analyticsService, 'getHrAnalytics').mockResolvedValue(null as never);
      vi.spyOn(analyticsService, 'getGroupWorkforceHeadcount').mockResolvedValue([]);
      vi.spyOn(workforceService, 'listEmployeeSchedules').mockResolvedValue([]);
      vi.spyOn(payrollService, 'listSalaryComponents').mockResolvedValue([]);
      vi.spyOn(payrollService, 'listPayrollPeriods').mockResolvedValue([]);
      vi.spyOn(companyHolidayService, 'listCompanyHolidays').mockResolvedValue([]);

      render(
        <AuthContext.Provider value={makeAdminAuth()}>
          <MemoryRouter initialEntries={['/admin/dashboard']}>
            <AdminDashboardPage />
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-freshness-timestamp')).toBeInTheDocument();
        expect(screen.getAllByRole('link', { name: /1 melewati SLA/i }).length).toBeGreaterThan(0);
      });

      const freshnessEl = screen.getByTestId('dashboard-freshness-timestamp');
      expect(freshnessEl.textContent).toMatch(/Data per \d{2}\.\d{2} WITA/i);

      // Exact filter-matched KPI links
      const activeEmpLink = screen.getByRole('link', { name: /Karyawan aktif/i });
      expect(activeEmpLink).toHaveAttribute('href', '/admin/employees?status=active');

      const approvedLeaveLink = screen.getByRole('link', { name: /Izin disetujui hari ini/i });
      expect(approvedLeaveLink.getAttribute('href')).toMatch(
        /^\/admin\/leaves\?status=approved&active_on=\d{4}-\d{2}-\d{2}$/,
      );

      const overdueBadge = screen.getAllByRole('link', { name: /1 melewati SLA/i })[0];
      expect(overdueBadge).toHaveAttribute(
        'href',
        '/admin/approval-monitoring?tab=monitoring&overdue=1',
      );
    });
  });

  describe('3. Self-Explaining Disabled Buttons', () => {
    it('explains disabled Finalisasi periode via title, aria-describedby, and inline hint when Auto-STALE', async () => {
      const stalePeriod: PayrollPeriod = {
        id: 'per-stale',
        company_id: CO_HQ_ID,
        period_start: '2026-08-01',
        period_end: '2026-08-31',
        status: 'draft',
        finalized_by: null,
        finalized_at: null,
        calculated_by: 'other-maker-uid',
        calculated_at: '2026-08-31T01:00:00Z',
        approved_by: null,
        approved_at: null,
        is_stale: true,
        stale_reason: 'Data absensi diperbarui',
        stale_at: '2026-08-31T02:00:00Z',
        created_at: '2026-08-31T01:00:00Z',
        updated_at: '2026-08-31T02:00:00Z',
      };
      const rec: PayrollRecord = {
        id: 'rec-1',
        period_id: stalePeriod.id,
        employee_id: 'e-1',
        department_id: DEPT_ENG.id,
        employee_code_snapshot: 'PI-001',
        name_snapshot: 'Andi Pratama',
        department_name_snapshot: 'Engineering',
        base_salary: 8_000_000,
        fixed_allowance: 500_000,
        meal_rate: 25_000,
        present_days: 20,
        meal_total: 500_000,
        overtime: 0,
        bonus: 0,
        deduction: 200_000,
        gross: 9_000_000,
        net: 8_800_000,
        payment_status: 'unpaid',
        paid_at: null,
      };
      vi.spyOn(payrollService, 'getPayrollPeriodGovernanceMeta').mockResolvedValue([]);
      vi.spyOn(payrollService, 'getPayrollRecordLineItems').mockResolvedValue([]);

      render(
        <MemoryRouter>
          <PayrollPeriodsTab
            activeCompanyId={CO_HQ_ID}
            currentUserId={ADMIN_UID}
            activeCurrency="IDR"
            activeTimezone="Asia/Makassar"
            activeCompanyName="PeopleInsight HQ"
            canManagePayroll={true}
            canApprovePayroll={true}
            hasComponents={true}
            periods={[stalePeriod]}
            selectedPeriod={stalePeriod}
            records={[rec]}
            breakdowns={[]}
            selectedRecord={rec}
            approvalHistory={[]}
            employees={[]}
            salaryComponents={[]}
            taxProfiles={[]}
            kpiStrip={<div />}
            totalNet={rec.net}
            onSelectPeriod={vi.fn().mockResolvedValue(undefined)}
            onSelectRecord={vi.fn()}
            onReloadAll={vi.fn().mockResolvedValue(undefined)}
            onReloadPeriodRecords={vi.fn().mockResolvedValue(undefined)}
            onSwitchToComponentsTab={vi.fn()}
            onError={vi.fn()}
            onToast={vi.fn()}
          />
        </MemoryRouter>,
      );

      const finalizeBtn = screen.getByRole('button', { name: /Finalisasi periode/i });
      expect(finalizeBtn).toBeDisabled();
      expect(finalizeBtn.getAttribute('title')).toMatch(/Wajib Hitung Ulang|Hitung Ulang/i);
      expect(finalizeBtn.getAttribute('aria-describedby')).toContain('payroll-finalize-disabled-hint');
      expect(finalizeBtn.getAttribute('aria-describedby')).toContain('payroll-stale-notice');
      expect(screen.getByTestId('payroll-finalize-disabled-hint')).toHaveTextContent(
        /Data sumber berubah/i,
      );
    });

    it('shows locked-period explanation & self-explaining disabled paid button in PayrollRecordInspector', () => {
      const finalizedPeriod: PayrollPeriod = {
        id: 'per-fin',
        company_id: CO_HQ_ID,
        period_start: '2026-07-01',
        period_end: '2026-07-31',
        status: 'finalized',
        finalized_by: ADMIN_UID,
        finalized_at: '2026-08-01T00:00:00Z',
        created_at: '2026-08-01T00:00:00Z',
        updated_at: '2026-08-01T00:00:00Z',
      };
      const paidRec: PayrollRecord = {
        id: 'rec-paid',
        period_id: finalizedPeriod.id,
        employee_id: 'e-1',
        department_id: DEPT_ENG.id,
        employee_code_snapshot: 'PI-001',
        name_snapshot: 'Andi Pratama',
        department_name_snapshot: 'Engineering',
        base_salary: 8_000_000,
        fixed_allowance: 500_000,
        meal_rate: 25_000,
        present_days: 20,
        meal_total: 500_000,
        overtime: 0,
        bonus: 0,
        deduction: 200_000,
        gross: 9_000_000,
        net: 8_800_000,
        payment_status: 'paid',
        paid_at: '2026-08-02T00:00:00Z',
      };
      vi.spyOn(payrollService, 'getPayrollRecordLineItems').mockResolvedValue([]);

      render(
        <PayrollRecordInspector
          activeCompanyId={CO_HQ_ID}
          selectedPeriod={finalizedPeriod}
          selectedRecord={paidRec}
          selectedBreakdown={null}
          activeCurrency="IDR"
          canManagePayroll={true}
          canApprovePayroll={true}
          onDraftUpdated={vi.fn().mockResolvedValue(undefined)}
          onMarkPaid={vi.fn().mockResolvedValue(undefined)}
          onOpenPreview={vi.fn()}
          onError={vi.fn()}
          onToast={vi.fn()}
        />,
      );

      expect(screen.getByTestId('payroll-finalized-lock-hint')).toHaveTextContent(/Terkunci \(Final\)/i);
      const lockedPaidBtn = screen.getByRole('button', { name: /Terkunci \(Sudah Dibayar\)/i });
      expect(lockedPaidBtn).toBeDisabled();
      expect(lockedPaidBtn.getAttribute('title')).toMatch(/Terkunci \(Final\)/i);
      expect(lockedPaidBtn.getAttribute('aria-describedby')).toBe('payroll-paid-locked-hint');
    });

    it('BulkApprovalBar explains why bulk actions are disabled when 0 items are selected', () => {
      render(
        <BulkApprovalBar
          selectedCount={0}
          showWhenEmpty
          itemLabel="pengajuan"
          onClearSelection={vi.fn()}
          onConfirmBulk={vi.fn()}
        />,
      );

      const approveBtn = screen.getByRole('button', { name: /Setujui Terpilih \(0\)/i });
      const rejectBtn = screen.getByRole('button', { name: /Tolak Terpilih \(0\)/i });
      const hint = screen.getByTestId('bulk-approval-disabled-hint');

      expect(approveBtn).toBeDisabled();
      expect(rejectBtn).toBeDisabled();
      expect(approveBtn.getAttribute('title')).toMatch(/Pilih minimal 1 pengajuan/i);
      expect(approveBtn.getAttribute('aria-describedby')).toBe(hint.id);
      expect(rejectBtn.getAttribute('aria-describedby')).toBe(hint.id);
      expect(hint).toHaveTextContent(/Pilih minimal 1 pengajuan/i);
    });
  });

  describe('4. 1-Thumb Mobile ESS Bottom Nav + Escape Focus Return', () => {
    it('renders Mobile ESS bottom nav with >=44px touch targets, safe-area padding, overflow guard, and active indicator', () => {
      render(
        <AuthContext.Provider value={makeEmployeeAuth()}>
          <MemoryRouter initialEntries={['/employee/attendance']}>
            <AppShell role="employee" pageTitle="Absensi">
              <div>Konten ESS</div>
            </AppShell>
          </MemoryRouter>
        </AuthContext.Provider>,
      );

      const bottomNav = screen.getByRole('navigation', { name: /Navigasi bawah karyawan/i });
      expect(bottomNav.className).toContain('pb-[env(safe-area-inset-bottom)]');
      expect(bottomNav.className).toContain('overflow-x-hidden');

      const links = within(bottomNav).getAllByRole('link');
      expect(links).toHaveLength(4);
      for (const link of links) {
        expect(link.className).toContain('min-h-[60px]');
        expect(link.className).toContain('min-w-[44px]');
        expect(link.className).toContain('touch-manipulation');
      }

      const activeLink = within(bottomNav).getByRole('link', { current: 'page' });
      expect(activeLink).toHaveAttribute('href', '/employee/attendance');
      expect(activeLink.querySelector('[data-bottom-nav-indicator="true"]')).toBeTruthy();
    });

    it('Escape closes only topmost nested Modal first and restores focus to triggering element', () => {
      function StackedModalHarness() {
        const [outerOpen, setOuterOpen] = React.useState(false);
        const [innerOpen, setInnerOpen] = React.useState(false);

        return (
          <div>
            <button type="button" onClick={() => setOuterOpen(true)}>
              Buka Drawer Detail
            </button>
            <Modal
              open={outerOpen}
              onClose={() => setOuterOpen(false)}
              variant="drawer"
              title="Drawer Detail"
            >
              <button type="button" onClick={() => setInnerOpen(true)}>
                Buka Konfirmasi
              </button>
            </Modal>
            <Modal open={innerOpen} onClose={() => setInnerOpen(false)} title="Dialog Konfirmasi">
              <p>Isi konfirmasi</p>
            </Modal>
          </div>
        );
      }

      render(<StackedModalHarness />);

      const outerTrigger = screen.getByRole('button', { name: 'Buka Drawer Detail' });
      outerTrigger.focus();
      fireEvent.click(outerTrigger);
      expect(screen.getByRole('heading', { name: 'Drawer Detail' })).toBeInTheDocument();

      const innerTrigger = screen.getByRole('button', { name: 'Buka Konfirmasi' });
      innerTrigger.focus();
      fireEvent.click(innerTrigger);
      expect(screen.getByRole('heading', { name: 'Dialog Konfirmasi' })).toBeInTheDocument();

      // First Escape closes ONLY the inner modal, keeping outer drawer open & restoring focus to innerTrigger
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('heading', { name: 'Dialog Konfirmasi' })).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Drawer Detail' })).toBeInTheDocument();
      expect(document.activeElement).toBe(innerTrigger);

      // Second Escape closes the outer drawer & restores focus to original outerTrigger
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('heading', { name: 'Drawer Detail' })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(outerTrigger);
    });
  });
});
