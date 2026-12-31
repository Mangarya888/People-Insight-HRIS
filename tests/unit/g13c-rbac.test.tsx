import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AdminRbacPage } from '@/features/rbac/AdminRbacPage';
import {
  permissionDelegationSchema,
  userRoleAssignmentSchema,
} from '@/features/rbac/rbacSchemas';
import {
  adminAssignUserRole,
  adminRevokePermissionDelegation,
  adminUpsertRolePermissions,
  checkServerPermission,
  managePermissionDelegation,
} from '@/features/rbac/rbacService';
import { evaluateUiPermission } from '@/features/rbac/usePermission';
import type { MyPermissionsResponse, RbacOverviewResponse } from '@/types/domain';

const mockRpc = vi.fn();
const mockRefreshPermissions = vi.fn();
let mockRole: 'admin' | 'employee' = 'admin';
let mockPermissions: MyPermissionsResponse | null = {
  is_legacy_admin_fallback: true,
  max_rank: 100,
  roles: [],
  grants: [],
  delegated_grants: [],
};

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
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
    permissions: mockPermissions,
    permissionsError: null,
    authNotice: null,
    signIn: vi.fn(),
    signOut: vi.fn(),
    refreshContext: vi.fn(),
    refreshPermissions: mockRefreshPermissions,
    clearNotice: vi.fn(),
  }),
}));

const PROF1_ID = '11111111-1111-4111-8111-111111111111';
const PROF2_ID = '22222222-2222-4222-8222-222222222222';
const DEPT_ID = '33333333-3333-4333-8333-333333333333';

const SAMPLE_OVERVIEW: RbacOverviewResponse = {
  summary: {
    total_roles: 6,
    total_permissions: 24,
    active_assignments: 1,
    active_delegations: 1,
  },
  roles: [
    {
      id: 'r-sa',
      code: 'super_admin',
      name: 'Super Admin',
      hierarchy_rank: 100,
      is_system: true,
      description: 'Highest authority',
      is_active: true,
      permission_codes: ['access_control.view', 'access_control.manage', 'leave.approve'],
    },
    {
      id: 'r-dm',
      code: 'department_manager',
      name: 'Manajer Departemen',
      hierarchy_rank: 40,
      is_system: true,
      description: 'Team approver',
      is_active: true,
      permission_codes: ['leave.view', 'leave.approve'],
    },
  ],
  permissions: [
    {
      id: 'p-1',
      code: 'leave.view',
      category: 'Cuti & Izin',
      name: 'Lihat Pengajuan Cuti',
      description: 'Lihat izin dalam scope',
      is_sensitive_delegation: false,
    },
    {
      id: 'p-2',
      code: 'leave.approve',
      category: 'Cuti & Izin',
      name: 'Setujui Cuti',
      description: 'Menyetujui cuti',
      is_sensitive_delegation: false,
    },
    {
      id: 'p-3',
      code: 'access_control.manage',
      category: 'Kontrol Akses',
      name: 'Kelola Kontrol Akses',
      description: 'Ubah RBAC',
      is_sensitive_delegation: true,
    },
  ],
  users: [
    {
      profile_id: PROF1_ID,
      base_role: 'admin',
      employee_code: null,
      display_name: 'Admin Sistem',
      employee_status: null,
    },
    {
      profile_id: PROF2_ID,
      base_role: 'employee',
      employee_code: 'PI-002',
      display_name: 'Budi Santoso',
      employee_status: 'active',
    },
  ],
  assignments: [
    {
      id: 'ura-1',
      profile_id: PROF2_ID,
      base_role: 'employee',
      employee_code: 'PI-002',
      display_name: 'Budi Santoso',
      role_id: 'r-dm',
      role_code: 'department_manager',
      role_name: 'Manajer Departemen',
      hierarchy_rank: 40,
      scope_type: 'department',
      scope_id: DEPT_ID,
      scope_label: 'ENG — Teknologi Informasi',
      effective_from: '2026-12-01',
      effective_to: null,
      note: 'Kepala tim',
      is_active: true,
      created_at: '2026-12-01T00:00:00Z',
    },
  ],
  delegations: [
    {
      id: 'del-1',
      delegator_profile_id: PROF1_ID,
      delegator_name: 'Admin Sistem',
      delegate_profile_id: PROF2_ID,
      delegate_name: 'Budi Santoso',
      delegated_permissions: ['leave.approve'],
      scope_type: 'department',
      scope_id: DEPT_ID,
      valid_from: '2026-12-18T00:00:00Z',
      valid_until: '2099-12-19T23:59:00Z',
      revoked_at: null,
      revoke_reason: null,
      reason: 'Pelaksana harian',
      created_at: '2026-12-18T00:00:00Z',
    },
  ],
  audit_logs: [
    {
      id: 'log-1',
      actor_profile_id: PROF1_ID,
      actor_name: 'Admin Sistem',
      action: 'role_assigned',
      target_type: 'user_role_assignment',
      target_id: 'ura-1',
      scope_type: 'department',
      scope_id: DEPT_ID,
      details: { role_code: 'department_manager' },
      created_at: '2026-12-18T08:00:00Z',
    },
  ],
};

describe('G13C Advanced RBAC & Scope-Based Delegation', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockRefreshPermissions.mockReset();
    mockRole = 'admin';
    mockPermissions = {
      is_legacy_admin_fallback: true,
      max_rank: 100,
      roles: [],
      grants: [],
      delegated_grants: [],
    };
  });

  it('validates Zod schemas for company scope, missing scope_id, and self-delegation', () => {
    const companyWithId = userRoleAssignmentSchema.safeParse({
      profile_id: PROF2_ID,
      role_code: 'company_admin',
      scope_type: 'company',
      scope_id: DEPT_ID,
      effective_from: '2026-12-19',
    });
    expect(companyWithId.success).toBe(true);

    const companyMissingId = userRoleAssignmentSchema.safeParse({
      profile_id: PROF2_ID,
      role_code: 'company_admin',
      scope_type: 'company',
      scope_id: null,
      effective_from: '2026-12-19',
    });
    expect(companyMissingId.success).toBe(false);

    const missingScopeId = userRoleAssignmentSchema.safeParse({
      profile_id: PROF2_ID,
      role_code: 'department_manager',
      scope_type: 'department',
      scope_id: null,
      effective_from: '2026-12-19',
    });
    expect(missingScopeId.success).toBe(false);

    const selfDelegation = permissionDelegationSchema.safeParse({
      delegator_profile_id: PROF2_ID,
      delegate_profile_id: PROF2_ID,
      delegated_permissions: ['leave.approve'],
      scope_type: 'department',
      scope_id: DEPT_ID,
      valid_from: '2026-12-19T08:00:00Z',
      valid_until: '2026-12-20T08:00:00Z',
      reason: 'Self test',
    });
    expect(selfDelegation.success).toBe(false);
  });

  it('evaluates UI permissions accurately for legacy admin fallback, scoped grants, and expired delegations', () => {
    expect(evaluateUiPermission(null, 'admin', 'access_control.manage')).toBe(true);
    expect(evaluateUiPermission(null, 'employee', 'access_control.manage')).toBe(false);

    const scopedPerms: MyPermissionsResponse = {
      is_legacy_admin_fallback: false,
      max_rank: 40,
      roles: [],
      grants: [
        {
          permission_code: 'leave.approve',
          scope_type: 'department',
          scope_id: DEPT_ID,
          source: 'role',
        },
      ],
      delegated_grants: [
        {
          permission_code: 'overtime.approve',
          scope_type: 'department',
          scope_id: DEPT_ID,
          source: 'delegation',
          valid_until: '2020-01-01T00:00:00Z',
        },
      ],
    };

    expect(
      evaluateUiPermission(scopedPerms, 'employee', 'leave.approve', {
        scopeType: 'department',
        scopeId: DEPT_ID,
      }),
    ).toBe(true);
    expect(
      evaluateUiPermission(scopedPerms, 'employee', 'leave.approve', {
        scopeType: 'branch',
        scopeId: DEPT_ID,
      }),
    ).toBe(false);
    expect(
      evaluateUiPermission(scopedPerms, 'employee', 'overtime.approve', {
        scopeType: 'department',
        scopeId: DEPT_ID,
      }),
    ).toBe(false);
  });

  it('calls G13C RBAC RPCs with exact parameter names', async () => {
    mockRpc.mockResolvedValue({ data: true, error: null });

    await checkServerPermission('leave.approve', 'department', DEPT_ID);
    expect(mockRpc).toHaveBeenLastCalledWith('has_permission', {
      p_permission_code: 'leave.approve',
      p_scope_type: 'department',
      p_scope_id: DEPT_ID,
    });

    await adminUpsertRolePermissions({
      role_code: 'department_manager',
      permission_codes: ['leave.view', 'leave.approve'],
    });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_upsert_role_permissions', expect.objectContaining({
      p_role_code: 'department_manager',
      p_permission_codes: ['leave.view', 'leave.approve'],
    }));

    await adminAssignUserRole({
      profile_id: PROF2_ID,
      role_code: 'department_manager',
      scope_type: 'department',
      scope_id: DEPT_ID,
      effective_from: '2026-12-19',
      is_active: true,
    });
    expect(mockRpc).toHaveBeenLastCalledWith('admin_assign_user_role', expect.objectContaining({
      p_profile_id: PROF2_ID,
      p_scope_type: 'department',
      p_scope_id: DEPT_ID,
    }));

    await managePermissionDelegation({
      delegator_profile_id: PROF1_ID,
      delegate_profile_id: PROF2_ID,
      delegated_permissions: ['leave.approve'],
      scope_type: 'department',
      scope_id: DEPT_ID,
      valid_from: '2026-12-19T08:00:00Z',
      valid_until: '2026-12-20T08:00:00Z',
      reason: 'Delegasi test',
    });
    expect(mockRpc).toHaveBeenLastCalledWith('manage_permission_delegation', expect.objectContaining({
      p_delegator_profile_id: PROF1_ID,
      p_delegate_profile_id: PROF2_ID,
      p_allow_sensitive_delegation: false,
    }));

    await adminRevokePermissionDelegation('del-1', 'Selesai');
    expect(mockRpc).toHaveBeenLastCalledWith('admin_revoke_permission_delegation', {
      p_delegation_id: 'del-1',
      p_reason: 'Selesai',
    });
  });

  it('renders /admin/access-control dashboard, roles, delegations, audit logs, and revokes delegation cleanly', async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'admin_list_rbac_overview') return Promise.resolve({ data: SAMPLE_OVERVIEW, error: null });
      if (fn === 'admin_get_organization_tree') return Promise.resolve({ data: { business_units: [], branches: [], departments: [] }, error: null });
      if (fn === 'admin_revoke_permission_delegation') return Promise.resolve({ data: { id: 'del-1' }, error: null });
      return Promise.resolve({ data: {}, error: null });
    });

    render(
      <MemoryRouter initialEntries={['/admin/access-control']}>
        <AdminRbacPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Hak Akses' })).toBeInTheDocument();
    });

    expect(screen.getByText('Mode Transisi: Admin Perusahaan')).toBeInTheDocument();
    expect(screen.getByText('24')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Role & Matriks' }));
    expect(screen.getByText('Super Admin')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Delegasi' }));
    expect(screen.getByText(/Pelaksana harian/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cabut' }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'admin_revoke_permission_delegation',
        expect.objectContaining({ p_delegation_id: 'del-1' }),
      );
      expect(mockRefreshPermissions).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Audit Log RBAC' }));
    expect(screen.getByText('Log Audit Hak Akses (Permanen)')).toBeInTheDocument();
    expect(screen.getAllByText('Peran Ditugaskan').length).toBeGreaterThanOrEqual(2);
  });

  it('blocks non-admin access to /admin/access-control via ProtectedRoute', () => {
    mockRole = 'employee';
    render(
      <MemoryRouter initialEntries={['/admin/access-control']}>
        <Routes>
          <Route path="/403" element={<div>Akses Ditolak 403</div>} />
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route path="/admin/access-control" element={<AdminRbacPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Akses Ditolak 403')).toBeInTheDocument();
  });
});
