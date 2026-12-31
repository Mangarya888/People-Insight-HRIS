import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AdminOrganizationPage } from '@/features/organization/AdminOrganizationPage';
import {
  departmentHierarchySchema,
  employeeAssignmentSchema,
  reportingLineSchema,
} from '@/features/organization/organizationSchemas';
import {
  adminAssignEmployee,
  adminEndEmployeeAssignment,
  adminUpsertBranch,
  adminUpsertBusinessUnit,
  adminUpsertDepartmentHierarchy,
  adminUpsertJobGrade,
  adminUpsertJobPosition,
  adminUpsertReportingLine,
} from '@/features/organization/organizationService';
import type { OrganizationTreeResponse } from '@/types/domain';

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
      full_name: mockRole === 'admin' ? 'HR Admin' : 'Andi Pratama',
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

const EMP1_ID = '11111111-1111-4111-8111-111111111111';
const EMP2_ID = '22222222-2222-4222-8222-222222222222';
const DEPT_ROOT_ID = '33333333-3333-4333-8333-333333333333';
const DEPT_CHILD_ID = '44444444-4444-4444-8444-444444444444';

const SAMPLE_TREE: OrganizationTreeResponse = {
  summary: {
    total_business_units: 1,
    total_branches: 1,
    total_departments: 2,
    total_positions: 1,
    total_active_assignments: 2,
  },
  business_units: [
    {
      id: 'bu-1',
      code: 'BU-OPS',
      name: 'Operasional Regional',
      description: 'Unit utama',
      head_employee_id: 'emp-2',
      head_name: 'Budi Santoso',
      is_active: true,
    },
  ],
  branches: [
    {
      id: 'br-1',
      office_location_id: 'off-1',
      office_location_name: 'Kantor Denpasar',
      code: 'BR-DPS',
      name: 'Cabang Denpasar',
      city: 'Denpasar',
      address: 'Jl. Sudirman',
      timezone: 'Asia/Makassar',
      is_headquarters: true,
      is_active: true,
    },
  ],
  departments: [
    {
      id: 'dept-root',
      code: 'CORP',
      name: 'Korporat',
      parent_department_id: null,
      business_unit_id: 'bu-1',
      branch_id: 'br-1',
      head_employee_id: 'emp-2',
      head_name: 'Budi Santoso',
      is_active: true,
      active_assignment_count: 1,
    },
    {
      id: 'dept-child',
      code: 'IT-DEV',
      name: 'Pengembangan Sistem',
      parent_department_id: 'dept-root',
      business_unit_id: 'bu-1',
      branch_id: 'br-1',
      head_employee_id: null,
      head_name: null,
      is_active: true,
      active_assignment_count: 1,
    },
  ],
  job_grades: [
    {
      id: 'grade-1',
      code: 'G-05',
      name: 'Senior Specialist',
      grade_level: 5,
      description: 'Senior',
      is_active: true,
    },
  ],
  job_positions: [
    {
      id: 'pos-1',
      code: 'POS-SE',
      title: 'Senior Software Engineer',
      department_id: 'dept-child',
      department_name: 'Pengembangan Sistem',
      business_unit_id: 'bu-1',
      job_grade_id: 'grade-1',
      job_grade_code: 'G-05',
      employment_classification: 'specialist',
      description: 'Engineer',
      is_active: true,
    },
  ],
  active_assignments: [],
  reporting_lines: [
    {
      id: 'rl-1',
      employee_id: 'emp-1',
      employee_code: 'PI-001',
      employee_name: 'Andi Pratama',
      manager_employee_id: 'emp-2',
      manager_code: 'PI-002',
      manager_name: 'Budi Santoso',
      line_type: 'solid',
      department_id: 'dept-child',
      effective_from: '2026-12-01',
      effective_to: null,
      note: null,
      is_active: true,
    },
  ],
};

function setupDefaultFromMock() {
  mockFrom.mockImplementation((table: string) => {
    if (table === 'employees') {
      const empRows = [
        {
          id: EMP1_ID,
          profile_id: 'user-1',
          employee_code: 'PI-001',
          full_name: 'Andi Pratama',
          department_id: DEPT_CHILD_ID,
          manager_id: EMP2_ID,
          position: 'Senior Software Engineer',
          hire_date: '2026-01-01',
          end_date: null,
          employment_type: 'permanent',
          status: 'active',
          phone: null,
          address: null,
          birth_date: null,
          emergency_contact: null,
          nik_demo: null,
          created_at: '2026-01-01',
          updated_at: '2026-01-01',
        },
        {
          id: EMP2_ID,
          profile_id: 'user-2',
          employee_code: 'PI-002',
          full_name: 'Budi Santoso',
          department_id: DEPT_ROOT_ID,
          manager_id: null,
          position: 'Manager',
          hire_date: '2025-01-01',
          end_date: null,
          employment_type: 'permanent',
          status: 'active',
          phone: null,
          address: null,
          birth_date: null,
          emergency_contact: null,
          nik_demo: null,
          created_at: '2025-01-01',
          updated_at: '2025-01-01',
        },
      ];
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.order = () => chain;
      chain.range = () => chain;
      chain.limit = () => chain;
      chain.then = (
        resolve: (val: { data: unknown[]; count: number; error: null }) => unknown,
      ) =>
        Promise.resolve({ data: empRows, count: empRows.length, error: null }).then(resolve);
      return chain;
    }
    if (table === 'office_locations') {
      return {
        select: () => ({
          order: () =>
            Promise.resolve({
              data: [{ id: 'off-1', name: 'Kantor Denpasar', is_active: true }],
              error: null,
            }),
        }),
      };
    }
    return { select: () => Promise.resolve({ data: [], error: null }) };
  });
}

describe('G13B Organization Structure & Cross-Department Assignments', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockRole = 'admin';
    setupDefaultFromMock();
  });

  it('validates Zod schemas for acting dates, department self-parent, and self-reporting', () => {
    const actingMissingEnd = employeeAssignmentSchema.safeParse({
      employee_id: '11111111-1111-4111-8111-111111111111',
      assignment_type: 'acting',
      department_id: '22222222-2222-4222-8222-222222222222',
      effective_from: '2026-12-01',
      effective_to: '',
      allocation_pct: 50,
    });
    expect(actingMissingEnd.success).toBe(false);

    const selfReport = reportingLineSchema.safeParse({
      employee_id: '11111111-1111-4111-8111-111111111111',
      manager_employee_id: '11111111-1111-4111-8111-111111111111',
      line_type: 'solid',
      effective_from: '2026-12-01',
    });
    expect(selfReport.success).toBe(false);

    const selfParent = departmentHierarchySchema.safeParse({
      id: '11111111-1111-4111-8111-111111111111',
      code: 'IT',
      name: 'Teknologi',
      parent_department_id: '11111111-1111-4111-8111-111111111111',
    });
    expect(selfParent.success).toBe(false);
  });

  it('calls all G13B RPCs with exact parameter names', async () => {
    mockRpc.mockResolvedValue({ data: {}, error: null });

    await adminUpsertBusinessUnit({ code: 'BU-1', name: 'Unit 1', is_active: true });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_upsert_business_unit', expect.objectContaining({ p_code: 'BU-1', p_name: 'Unit 1' }));

    await adminUpsertBranch({ code: 'BR-1', name: 'Cabang 1', is_headquarters: true, is_active: true });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_upsert_branch', expect.objectContaining({ p_code: 'BR-1', p_is_headquarters: true }));

    await adminUpsertDepartmentHierarchy({ code: 'IT', name: 'IT', is_active: true });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_upsert_department_hierarchy', expect.objectContaining({ p_code: 'IT' }));

    await adminUpsertJobGrade({ code: 'G-1', name: 'Grade 1', grade_level: 1, is_active: true });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_upsert_job_grade', expect.objectContaining({ p_grade_level: 1 }));

    await adminUpsertJobPosition({
      code: 'POS-1',
      title: 'Staff',
      employment_classification: 'staff',
      is_active: true,
    });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_upsert_job_position', expect.objectContaining({ p_code: 'POS-1', p_employment_classification: 'staff' }));

    await adminAssignEmployee({
      employee_id: 'emp-1',
      assignment_type: 'secondary',
      department_id: 'dept-1',
      effective_from: '2026-12-01',
      allocation_pct: 25,
      auto_close_previous: false,
    });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_assign_employee', expect.objectContaining({ p_assignment_type: 'secondary', p_allocation_pct: 25 }));

    await adminEndEmployeeAssignment({ assignment_id: 'as-1', effective_to: '2026-12-20' });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_end_employee_assignment', expect.objectContaining({ p_assignment_id: 'as-1', p_effective_to: '2026-12-20' }));

    await adminUpsertReportingLine({
      employee_id: 'emp-1',
      manager_employee_id: 'emp-2',
      line_type: 'dotted',
      effective_from: '2026-12-01',
      is_active: true,
      auto_close_previous: false,
    });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_upsert_reporting_line', expect.objectContaining({ p_line_type: 'dotted' }));
  });

  it('renders Organization Overview tree and supports switching to Business Units & Job Grades', async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'admin_get_organization_tree') return Promise.resolve({ data: SAMPLE_TREE, error: null });
      return Promise.resolve({ data: {}, error: null });
    });

    render(
      <MemoryRouter initialEntries={['/admin/organization']}>
        <AdminOrganizationPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
      screen.getByRole('heading', { level: 1, name: 'Struktur Organisasi' }),
    ).toBeInTheDocument();
    });

    expect(screen.getByText('Korporat')).toBeInTheDocument();
    expect(screen.getByText('Pengembangan Sistem')).toBeInTheDocument();
    expect(screen.getByText('Solid')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Unit & Cabang' }));
    expect(screen.getByText('Operasional Regional')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Departemen & Jabatan' }));
    fireEvent.click(screen.getByRole('button', { name: /Job Grade/i }));
    expect(screen.getByText('Senior Specialist')).toBeInTheDocument();
  });

  it('loads employee assignment history, ends assignment, and displays reporting cycle errors', async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'admin_get_organization_tree') return Promise.resolve({ data: SAMPLE_TREE, error: null });
      if (fn === 'admin_get_employee_assignment_history') {
        return Promise.resolve({
          data: {
            assignments: [
              {
                id: 'as-sec-1',
                employee_id: 'emp-1',
                assignment_type: 'secondary',
                department_id: 'dept-root',
                department_name: 'Korporat',
                branch_id: null,
                business_unit_id: null,
                job_position_id: null,
                job_grade_id: null,
                position_title_snapshot: 'Project Lead',
                effective_from: '2026-12-01',
                effective_to: null,
                allocation_pct: 30,
                note: 'Lintas dept',
                is_active: true,
              },
            ],
            reporting_lines: SAMPLE_TREE.reporting_lines,
          },
          error: null,
        });
      }
      if (fn === 'admin_end_employee_assignment') {
        return Promise.resolve({ data: { id: 'as-sec-1', effective_to: '2026-12-19' }, error: null });
      }
      if (fn === 'admin_upsert_reporting_line') {
        return Promise.resolve({
          data: null,
          error: { message: 'VALIDATION_FAILED: Garis pelaporan menimbulkan siklus hierarki.' },
        });
      }
      return Promise.resolve({ data: {}, error: null });
    });

    render(
      <MemoryRouter initialEntries={['/admin/organization']}>
        <AdminOrganizationPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Penugasan & Atasan' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Penugasan & Atasan' }));
    const empSelect = screen.getByLabelText('Pilih karyawan untuk dikelola & lihat riwayat');
    fireEvent.change(empSelect, { target: { value: EMP1_ID } });

    await waitFor(() => {
      expect(screen.getByText('Project Lead')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Akhiri' }));
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi' }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'admin_end_employee_assignment',
        expect.objectContaining({ p_assignment_id: 'as-sec-1' }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Garis Pelaporan' }));
    fireEvent.change(screen.getByLabelText('Atasan Pelaporan *'), { target: { value: EMP2_ID } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Garis Pelaporan' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Garis pelaporan menimbulkan siklus hierarki.',
      );
    });
  });

  it('blocks non-admin employee from accessing /admin/organization via ProtectedRoute', () => {
    mockRole = 'employee';
    render(
      <MemoryRouter initialEntries={['/admin/organization']}>
        <Routes>
          <Route path="/403" element={<div>Akses Ditolak 403</div>} />
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route path="/admin/organization" element={<AdminOrganizationPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Akses Ditolak 403')).toBeInTheDocument();
  });
});
