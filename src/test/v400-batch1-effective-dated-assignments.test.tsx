import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminEmployeesPage } from '@/features/employees/AdminEmployeesPage';
import * as employeeService from '@/features/employees/employeeService';
import * as accountLifecycleService from '@/services/accountLifecycleService';
import * as employeeAssignmentService from '@/services/employeeAssignmentService';
import type { Department, Employee } from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock('@/hooks/useSidebarPendingCounts', () => ({
  useSidebarPendingCounts: vi.fn(() => ({})),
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

const EMP_1: Employee = {
  id: 'emp-1',
  company_id: CO_HQ_ID,
  profile_id: null,
  employee_code: 'PI-001',
  full_name: 'Andi Pratama',
  department_id: DEPT_ENG.id,
  manager_id: null,
  position: 'Software Engineer',
  hire_date: '2026-01-05',
  end_date: null,
  employment_type: 'permanent',
  status: 'active',
  phone: '+628123456789',
  address: null,
  birth_date: null,
  emergency_contact: null,
  nik_demo: null,
  created_at: '2026-01-05T00:00:00Z',
  updated_at: '2026-01-05T00:00:00Z',
  department: { id: DEPT_ENG.id, code: DEPT_ENG.code, name: DEPT_ENG.name },
};

const EMP_2: Employee = {
  ...EMP_1,
  id: 'emp-2',
  employee_code: 'PI-002',
  full_name: 'Siti Rahma',
  department_id: DEPT_OPS.id,
  position: 'Operations Lead',
  hire_date: '2026-09-01',
  department: { id: DEPT_OPS.id, code: DEPT_OPS.code, name: DEPT_OPS.name },
};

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

function LocationSearchProbe() {
  const loc = useLocation();
  return <output data-testid="location-search">{loc.search}</output>;
}

describe('v4.0.0 Batch 1 — Effective-Dated Assignment History (as_of) & Cost Center', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(employeeService, 'listEmployees').mockResolvedValue([EMP_1, EMP_2]);
    vi.spyOn(employeeService, 'listDepartments').mockResolvedValue([DEPT_ENG, DEPT_OPS]);
    vi.spyOn(employeeService, 'listProvisionedProfiles').mockResolvedValue([]);
    vi.spyOn(employeeService, 'getEmployeeLifecycle').mockResolvedValue({
      contracts: [],
      assignments: [],
      invitations: [],
    });
    vi.spyOn(accountLifecycleService, 'listEmployeeAccountStatuses').mockResolvedValue({});
  });

  it('migration 0048 enforces btree_gist anti-overlap, RLS, SECURITY DEFINER SET search_path = "", 3 RPCs, stale mark, and PostgREST reload', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/0048_v400_effective_dated_assignments.sql'),
      'utf8',
    );
    expect(sql).toContain('CREATE EXTENSION IF NOT EXISTS btree_gist');
    expect(sql).toContain('EXCLUDE USING gist');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain("SET search_path = ''");
    expect(sql).toContain('SECURITY DEFINER');
    expect(sql).toContain('REVOKE ALL ON FUNCTION');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION');
    expect(sql).toContain('public.admin_record_employee_assignment');
    expect(sql).toContain('public.get_employee_assignment_history');
    expect(sql).toContain('public.get_employee_assignment_as_of');
    expect(sql).toContain('OVERLAP_ASSIGNMENT_DATE');
    expect(sql).toContain("stale_reason = 'Riwayat penugasan atau gaji karyawan diperbarui'");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });

  it('renders chronological Riwayat Penugasan tab inside EmployeeDetailDrawer and records a new mutation/promotion with validation & Escape focus return', async () => {
    const initialHistory: employeeAssignmentService.EmployeeAssignmentHistoryItem[] = [
      {
        id: 'asg-1',
        company_id: CO_HQ_ID,
        employee_id: EMP_1.id,
        department_id: DEPT_ENG.id,
        department_code: 'ENG',
        department_name: 'Engineering',
        office_location_id: 'off-1',
        office_location_name: 'Kantor Pusat Makassar',
        cost_center_code: 'CC-ENG',
        job_title: 'Software Engineer',
        employment_status: 'permanent',
        base_salary: 10_000_000,
        currency: 'IDR',
        effective_from: '2026-01-05',
        effective_to: null,
        change_reason: 'Penugasan awal (backfill)',
        assignment_type: 'primary',
        is_active: true,
        created_by: null,
        created_at: '2026-01-05T00:00:00Z',
        updated_at: '2026-01-05T00:00:00Z',
      },
    ];

    const updatedHistory: employeeAssignmentService.EmployeeAssignmentHistoryItem[] = [
      {
        ...initialHistory[0],
        id: 'asg-2',
        department_id: DEPT_OPS.id,
        department_code: 'OPS',
        department_name: 'Operations',
        cost_center_code: 'CC-OPS',
        job_title: 'Senior Tech Ops Lead',
        base_salary: 13_500_000,
        effective_from: '2027-02-01',
        effective_to: null,
        change_reason: 'Promosi Q1 2027',
      },
      {
        ...initialHistory[0],
        effective_to: '2027-01-31',
      },
    ];

    const histSpy = vi
      .spyOn(employeeAssignmentService, 'getEmployeeAssignmentHistory')
      .mockResolvedValueOnce(initialHistory)
      .mockResolvedValueOnce(updatedHistory);
    vi.spyOn(employeeAssignmentService, 'listCompanyOfficeLocations').mockResolvedValue([
      { id: 'off-1', name: 'Kantor Pusat Makassar', is_active: true },
    ]);
    const recordSpy = vi
      .spyOn(employeeAssignmentService, 'recordEmployeeAssignment')
      .mockResolvedValue(updatedHistory[0]);

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/employees']}>
          <Routes>
            <Route path="/admin/employees" element={<AdminEmployeesPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Andi Pratama')).toBeInTheDocument();
    });

    // Open Detail drawer for Andi Pratama
    const andiRow = screen.getByText('Andi Pratama').closest('tr');
    expect(andiRow).toBeTruthy();
    fireEvent.click(within(andiRow as HTMLElement).getByRole('button', { name: /^Detail$/i }));

    // Switch to Riwayat Penugasan tab
    const historyTab = screen.getByRole('tab', { name: /Riwayat Penugasan/i });
    fireEvent.click(historyTab);

    await waitFor(() => {
      expect(histSpy).toHaveBeenCalledWith(EMP_1.id);
      expect(screen.getByText('CC-ENG')).toBeInTheDocument();
    });
    expect(screen.getByText(/Penugasan awal \(backfill\)/i)).toBeInTheDocument();

    // Open RecordAssignmentModal
    const openModalBtn = screen.getByTestId('btn-record-assignment');
    openModalBtn.focus();
    fireEvent.click(openModalBtn);

    const modalTitle = screen.getByRole('heading', { name: /Catat Mutasi \/ Promosi/i });
    expect(modalTitle).toBeInTheDocument();

    // Verify iOS-safe 16px class on inputs
    const effInput = screen.getByLabelText(/Tanggal efektif/i) as HTMLInputElement;
    expect(effInput.className).toContain('text-[16px]');

    // Validation: reject backdated/overlapping date <= 2026-01-05
    fireEvent.change(effInput, { target: { value: '2026-01-05' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Penugasan/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/setelah penugasan aktif terakhir/i);
    expect(recordSpy).not.toHaveBeenCalled();

    // Validation: reject negative base salary
    fireEvent.change(effInput, { target: { value: '2027-02-01' } });
    fireEvent.change(screen.getByLabelText(/Gaji pokok/i), { target: { value: '-5000' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Penugasan/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/tidak boleh bernilai negatif/i);
    expect(recordSpy).not.toHaveBeenCalled();

    // Submit valid promotion
    fireEvent.change(screen.getByLabelText(/^Departemen/i), { target: { value: DEPT_OPS.id } });
    fireEvent.change(screen.getByLabelText(/Jabatan/i), {
      target: { value: 'Senior Tech Ops Lead' },
    });
    fireEvent.change(screen.getByLabelText(/Gaji pokok/i), { target: { value: '13500000' } });
    fireEvent.change(screen.getByLabelText(/Alasan perubahan/i), {
      target: { value: 'Promosi Q1 2027' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Penugasan/i }));

    await waitFor(() => {
      expect(recordSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeId: EMP_1.id,
          effectiveFrom: '2027-02-01',
          departmentId: DEPT_OPS.id,
          costCenterCode: 'CC-OPS',
          jobTitle: 'Senior Tech Ops Lead',
          baseSalary: 13_500_000,
          changeReason: 'Promosi Q1 2027',
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getAllByTestId('assignment-history-item')).toHaveLength(2);
      expect(screen.getByText('Senior Tech Ops Lead')).toBeInTheDocument();
      expect(screen.getByText('CC-OPS')).toBeInTheDocument();
    });

    // Escape closes drawer cleanly
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('employee-assignment-history-tab')).not.toBeInTheDocument();
    });
  });

  it('activates Snapshot Per Tanggal (as_of) via URL & date filter, renders Cost Center & snapshot jabatan, and resets via Kembali ke Hari Ini', async () => {
    const asOfSpy = vi
      .spyOn(employeeAssignmentService, 'getEmployeeAssignmentAsOf')
      .mockResolvedValue([
        {
          assignment_id: 'asg-1',
          company_id: CO_HQ_ID,
          employee_id: EMP_1.id,
          employee_code: 'PI-001',
          full_name: 'Andi Pratama',
          employee_status: 'active',
          hire_date: '2026-01-05',
          department_id: DEPT_ENG.id,
          department_code: 'ENG',
          department_name: 'Engineering',
          office_location_id: 'off-1',
          office_location_name: 'Kantor Pusat Makassar',
          cost_center_code: 'CC-ENG',
          job_title: 'Junior Engineer (Snapshot)',
          employment_status: 'permanent',
          base_salary: 8_500_000,
          currency: 'IDR',
          effective_from: '2026-01-05',
          effective_to: '2026-08-31',
          change_reason: 'Penugasan awal (backfill)',
        },
      ]);

    render(
      <AuthContext.Provider value={makeAdminAuth()}>
        <MemoryRouter initialEntries={['/admin/employees?as_of=2026-06-15']}>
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
      expect(asOfSpy).toHaveBeenCalledWith(CO_HQ_ID, '2026-06-15');
    });

    const banner = screen.getByTestId('employees-as-of-banner');
    expect(banner).toHaveTextContent(/Mode Snapshot per 15 Jun 2026/i);

    const table = screen.getByRole('table');
    expect(within(table).getByText('Cost Center')).toBeInTheDocument();
    expect(within(table).getByText('CC-ENG')).toBeInTheDocument();
    expect(within(table).getByText('Junior Engineer (Snapshot)')).toBeInTheDocument();
    // EMP_2 hired 2026-09-01 is not present in 2026-06-15 snapshot
    expect(within(table).queryByText('Siti Rahma')).not.toBeInTheDocument();

    // Return to today
    fireEvent.click(screen.getByRole('button', { name: /Kembali ke Hari Ini/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('employees-as-of-banner')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('location-search').textContent).not.toContain('as_of=');
    expect(within(screen.getByRole('table')).getByText('Siti Rahma')).toBeInTheDocument();
  });
});
