import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { AdminEmployeesPage } from '@/features/employees/AdminEmployeesPage';
import { listEmployees } from '@/features/employees/employeeService';
import { DEFAULT_COMPANY_ID } from '@/features/rbac/usePermission';
import type {
  CompanySummary,
  Employee,
  MyPermissionsResponse,
  SessionContext,
} from '@/types/domain';

const PI_HQ_ID = DEFAULT_COMPANY_ID;
const PI_SG_ID = '00000000-0000-4000-8000-000000000099';
const DUAL_PROFILE_ID = '11111111-1111-4111-8111-111111111119';
const EMP1_PROFILE_ID = '11111111-1111-4111-8111-111111111115';

function makeEmployee(overrides: Partial<Employee>): Employee {
  return {
    id: overrides.id ?? 'emp-1',
    company_id: overrides.company_id ?? PI_HQ_ID,
    profile_id: overrides.profile_id ?? null,
    employee_code: overrides.employee_code ?? 'PI-001',
    full_name: overrides.full_name ?? 'Budi Santoso',
    department_id: overrides.department_id ?? 'dept-hq-eng',
    manager_id: overrides.manager_id ?? null,
    department: overrides.department ?? { id: 'dept-hq-eng', code: 'ENG', name: 'Engineering' },
    position: overrides.position ?? 'Software Engineer',
    hire_date: overrides.hire_date ?? '2026-01-01',
    end_date: overrides.end_date ?? null,
    employment_type: overrides.employment_type ?? 'permanent',
    status: overrides.status ?? 'active',
    phone: null,
    address: null,
    birth_date: null,
    emergency_contact: null,
    nik_demo: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

const ALL_DB_EMPLOYEES: Employee[] = [
  makeEmployee({
    id: 'emp-hq-1',
    company_id: PI_HQ_ID,
    profile_id: EMP1_PROFILE_ID,
    employee_code: 'PI-001',
    full_name: 'Karyawan HQ Satu',
  }),
  makeEmployee({
    id: 'emp-hq-dual',
    company_id: PI_HQ_ID,
    profile_id: DUAL_PROFILE_ID,
    employee_code: 'PI-DUAL',
    full_name: 'Dual Admin Self Row',
  }),
  makeEmployee({
    id: 'emp-sg-1',
    company_id: PI_SG_ID,
    profile_id: '22222222-2222-4222-8222-222222222227',
    employee_code: 'SG-ADM',
    full_name: 'Admin Singapura',
    department_id: 'dept-sg-eng',
    department: { id: 'dept-sg-eng', code: 'ENG-SG', name: 'Engineering SG' },
  }),
  makeEmployee({
    id: 'emp-sg-2',
    company_id: PI_SG_ID,
    profile_id: '22222222-2222-4222-8222-222222222228',
    employee_code: 'SG-001',
    full_name: 'Karyawan Singapura Satu',
    department_id: 'dept-sg-eng',
    department: { id: 'dept-sg-eng', code: 'ENG-SG', name: 'Engineering SG' },
  }),
];

/**
 * Simulates real PostgreSQL RLS behavior:
 * - For dual-company admin switched to PI-SG, backend RLS returns PI-SG employees PLUS
 *   the actor's own PI-DUAL row via self-access (`profile_id = auth.uid()`).
 * - Adding `.eq('company_id', activeCompanyId)` in listEmployees() isolates strictly to activeCompanyId.
 */
const rlsState = {
  visibleRows: [] as Employee[],
  eqCalls: [] as Array<{ column: string; value: string }>,
  lastSelect: '',
};

const { mockFrom, mockRpc } = vi.hoisted(() => {
  const fromFn = vi.fn();
  const rpcFn = vi.fn();
  return { mockFrom: fromFn, mockRpc: rpcFn };
});

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    from: (...args: unknown[]) => mockFrom(...args),
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}; return { ...mocked, requireSupabaseClient: () => mocked.supabase }; });

function setupMockSupabase() {
  rlsState.eqCalls = [];
  rlsState.lastSelect = '';

  mockFrom.mockImplementation((table: string) => {
    if (table === 'departments') {
      return {
        select: () => ({
          order: async () => ({
            data: [{ id: 'dept-hq-eng', code: 'ENG', name: 'Engineering', is_active: true }],
            error: null,
          }),
        }),
      };
    }

    if (table === 'employees') {
      let filtered = [...rlsState.visibleRows];
      const builder: Record<string, unknown> = {};
      builder.select = (cols: string) => {
        rlsState.lastSelect = cols;
        return builder;
      };
      builder.eq = (column: string, value: string) => {
        rlsState.eqCalls.push({ column, value });
        if (column === 'company_id') {
          filtered = filtered.filter((row) => row.company_id === value);
        }
        return builder;
      };
      builder.order = () => {
        filtered = [...filtered].sort((a, b) => a.employee_code.localeCompare(b.employee_code));
        return builder;
      };
      builder.range = (from: number, to: number) => {
        filtered = filtered.slice(from, to + 1);
        return builder;
      };
      builder.then = (
        resolve: (val: { data: unknown[]; count: number; error: null }) => unknown,
      ) =>
        Promise.resolve({ data: filtered, count: filtered.length, error: null }).then(resolve);
      return builder;
    }

    return {
      select: () => ({ order: async () => ({ data: [], error: null }) }),
    };
  });

  mockRpc.mockResolvedValue({ data: [], error: null });
}

const CO_HQ: CompanySummary = {
  id: PI_HQ_ID,
  group_id: 'grp-1',
  group_name: 'PeopleInsight Group',
  code: 'PI-HQ',
  legal_name: 'PT PeopleInsight HQ',
  display_name: 'PeopleInsight HQ',
  registration_number_demo: 'NIB-HQ',
  tax_id_demo: null,
  address: 'Makassar',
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

const CO_SG: CompanySummary = {
  ...CO_HQ,
  id: PI_SG_ID,
  code: 'PI-SG',
  legal_name: 'PeopleInsight SG Pte Ltd',
  display_name: 'PeopleInsight SG',
  currency: 'SGD',
  timezone: 'Asia/Singapore',
  is_default: false,
  is_current: false,
};

function makeDualAdminAuth(activeCompanyId: string, nonce: number): AuthState {
  const ctx: SessionContext = {
    user_id: DUAL_PROFILE_ID,
    role: 'employee',
    employee_id: 'emp-hq-dual',
    employee_code: 'PI-DUAL',
    full_name: 'Dual Admin Self Row',
    employee_status: 'active',
    department_name: 'Engineering',
  };

  const perms: MyPermissionsResponse = {
    is_legacy_admin_fallback: false,
    max_rank: 80,
    roles: [
      {
        assignment_id: 'ra-hq',
        role_code: 'company_admin',
        role_name: 'Company Admin',
        hierarchy_rank: 80,
        scope_type: 'company',
        scope_id: PI_HQ_ID,
        effective_from: '2026-01-01',
        effective_to: null,
      },
      {
        assignment_id: 'ra-sg',
        role_code: 'company_admin',
        role_name: 'Company Admin',
        hierarchy_rank: 80,
        scope_type: 'company',
        scope_id: PI_SG_ID,
        effective_from: '2026-01-01',
        effective_to: null,
      },
    ],
    grants: [
      {
        permission_code: 'employee.view',
        scope_type: 'company',
        scope_id: PI_HQ_ID,
        source: 'role',
      },
      {
        permission_code: 'employee.view',
        scope_type: 'company',
        scope_id: PI_SG_ID,
        source: 'role',
      },
    ],
    delegated_grants: [],
  };

  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: perms,
    permissionsError: null,
    companies: [CO_HQ, CO_SG],
    activeCompanyId,
    companySwitchNonce: nonce,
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

describe('G15-A.2 DEF-G15A-05: listEmployees() multi-company activeCompanyId isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMockSupabase();
  });

  it('PI-HQ: applies .eq("company_id", PI_HQ_ID) and returns only PI-HQ employees', async () => {
    rlsState.visibleRows = ALL_DB_EMPLOYEES.filter((e) => e.company_id === PI_HQ_ID);

    const rows = await listEmployees(PI_HQ_ID);

    expect(rlsState.lastSelect).toContain('company_id');
    expect(rlsState.lastSelect).toContain('departments!employees_department_id_fkey');
    expect(rlsState.eqCalls).toEqual([{ column: 'company_id', value: PI_HQ_ID }]);
    expect(rows.map((r) => r.employee_code)).toEqual(['PI-001', 'PI-DUAL']);
  });

  it('PI-SG: applies .eq("company_id", PI_SG_ID) and returns only PI-SG employees', async () => {
    rlsState.visibleRows = ALL_DB_EMPLOYEES.filter((e) => e.company_id === PI_SG_ID);

    const rows = await listEmployees(PI_SG_ID);

    expect(rlsState.eqCalls).toEqual([{ column: 'company_id', value: PI_SG_ID }]);
    expect(rows.map((r) => r.employee_code)).toEqual(['SG-001', 'SG-ADM']);
  });

  it('Dual-company admin in PI-SG: filters out own PI-DUAL row leaked via self-RLS', async () => {
    // Backend self-RLS returns PI-SG rows + actor's own PI-HQ row (PI-DUAL)
    rlsState.visibleRows = [
      ...ALL_DB_EMPLOYEES.filter((e) => e.company_id === PI_SG_ID),
      ALL_DB_EMPLOYEES.find((e) => e.employee_code === 'PI-DUAL')!,
    ];

    const rows = await listEmployees(PI_SG_ID);

    expect(rlsState.eqCalls).toEqual([{ column: 'company_id', value: PI_SG_ID }]);
    expect(rows.map((r) => r.employee_code)).toEqual(['SG-001', 'SG-ADM']);
    expect(rows.some((r) => r.employee_code === 'PI-DUAL')).toBe(false);
  });

  it('Employee self-access: preserves self row with activeCompanyId and backward-compatible no-arg call', async () => {
    const selfRow = ALL_DB_EMPLOYEES.find((e) => e.profile_id === EMP1_PROFILE_ID)!;
    rlsState.visibleRows = [selfRow];

    const withCompany = await listEmployees(PI_HQ_ID);
    expect(withCompany).toHaveLength(1);
    expect(withCompany[0].employee_code).toBe('PI-001');

    rlsState.eqCalls = [];
    const withoutCompany = await listEmployees();
    expect(rlsState.eqCalls).toEqual([]);
    expect(withoutCompany).toHaveLength(1);
    expect(withoutCompany[0].employee_code).toBe('PI-001');
  });

  it('Empty result: returns [] cleanly when active company has zero employees', async () => {
    rlsState.visibleRows = [ALL_DB_EMPLOYEES.find((e) => e.employee_code === 'PI-DUAL')!];

    const rows = await listEmployees('00000000-0000-4000-8000-000000000777');

    expect(rows).toEqual([]);
  });

  it('Company switching UI: switching PI-HQ -> PI-SG clears stale cache and displays only PI-SG', async () => {
    // Initial render in PI-HQ
    rlsState.visibleRows = ALL_DB_EMPLOYEES.filter((e) => e.company_id === PI_HQ_ID);

    const { rerender } = render(
      <AuthContext.Provider value={makeDualAdminAuth(PI_HQ_ID, 0)}>
        <MemoryRouter initialEntries={['/admin/employees']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermissions={['employee.view']} />}>
              <Route path="/admin/employees" element={<AdminEmployeesPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      const main = screen.getByRole('main');
      expect(within(main).getByText('Karyawan HQ Satu')).toBeInTheDocument();
      expect(within(main).getByText('PI-DUAL')).toBeInTheDocument();
    });

    // Switch company to PI-SG (backend self-RLS still includes PI-DUAL alongside PI-SG)
    rlsState.eqCalls = [];
    rlsState.visibleRows = [
      ...ALL_DB_EMPLOYEES.filter((e) => e.company_id === PI_SG_ID),
      ALL_DB_EMPLOYEES.find((e) => e.employee_code === 'PI-DUAL')!,
    ];

    rerender(
      <AuthContext.Provider value={makeDualAdminAuth(PI_SG_ID, 1)}>
        <MemoryRouter initialEntries={['/admin/employees']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermissions={['employee.view']} />}>
              <Route path="/admin/employees" element={<AdminEmployeesPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      const main = screen.getByRole('main');
      expect(within(main).getByText('Admin Singapura')).toBeInTheDocument();
      expect(within(main).getByText('Karyawan Singapura Satu')).toBeInTheDocument();
    });

    // Stale PI-HQ data & own PI-DUAL row must NOT remain in employee table (<main>)
    const mainAfter = screen.getByRole('main');
    expect(within(mainAfter).queryByText('Karyawan HQ Satu')).not.toBeInTheDocument();
    expect(within(mainAfter).queryByText('PI-DUAL')).not.toBeInTheDocument();
    expect(within(mainAfter).queryByText('Dual Admin Self Row')).not.toBeInTheDocument();
    expect(rlsState.eqCalls).toContainEqual({ column: 'company_id', value: PI_SG_ID });
  });
});
