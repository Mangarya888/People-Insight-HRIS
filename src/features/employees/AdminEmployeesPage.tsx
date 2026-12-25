import * as React from 'react';
import { CalendarRange, FileSignature, MailCheck, Pencil, Plus, Search, UsersRound, UserX, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { AdminPaginationFooter } from '@/components/common/AdminPaginationFooter';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import {
  departmentSchema,
  employeeSchema,
} from '@/features/employees/employeeSchemas';
import {
  deactivateEmployee,
  type EmployeeLifecycleDetail,
  getEmployeeLifecycle,
  listDepartments,
  listEmployees,
  listProvisionedProfiles,
  upsertDepartment,
  upsertEmployee,
} from '@/features/employees/employeeService';
import { usePermission } from '@/features/rbac/usePermission';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatDateID, getInitials, maskNikDemo } from '@/lib/format';
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  getPaginationMeta,
  mergeUniqueById,
  type PaginationMeta,
} from '@/lib/pagination';
import type {
  Department,
  Employee,
  EmploymentType,
  ProvisionedProfile,
} from '@/types/domain';

const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  permanent: 'Tetap',
  contract: 'Kontrak',
  intern: 'Magang',
};

const CONTRACT_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  active: { label: 'Aktif', tone: 'success' },
  scheduled: { label: 'Terjadwal', tone: 'info' },
  expired: { label: 'Berakhir', tone: 'neutral' },
  terminated: { label: 'Dihentikan', tone: 'danger' },
};

const INVITATION_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  created: { label: 'Dibuat', tone: 'neutral' },
  sent: { label: 'Terkirim', tone: 'info' },
  linked: { label: 'Tertaut', tone: 'success' },
  failed: { label: 'Gagal', tone: 'danger' },
  expired: { label: 'Kedaluwarsa', tone: 'warning' },
  superseded: { label: 'Digantikan', tone: 'neutral' },
};

export function AdminEmployeesPage() {
  const { activeCompanyId, companies } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const canCreateEmployee = usePermission('employee.create', 'any').allowed;
  const canManageEmployee = usePermission('employee.manage', 'any').allowed;
  const canUpdateEmployee =
    usePermission('employee.update', 'any').allowed || canManageEmployee;
  const canManageOrg = usePermission('organization.manage', 'any').allowed;

  const [activeTab, setActiveTab] = React.useState<'employees' | 'departments'>('employees');
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [profiles, setProfiles] = React.useState<ProvisionedProfile[]>([]);

  const [search, setSearch] = React.useState('');
  const [departmentFilter, setDepartmentFilter] = React.useState('all');
  const [statusFilter, setStatusFilter] = React.useState('all');

  const [selectedEmployee, setSelectedEmployee] = React.useState<Employee | null>(null);
  const [lifecycleLoading, setLifecycleLoading] = React.useState(false);
  const [lifecycleDetail, setLifecycleDetail] = React.useState<EmployeeLifecycleDetail | null>(null);
  const [editingEmployee, setEditingEmployee] = React.useState<Employee | null>(null);
  const [employeeModalOpen, setEmployeeModalOpen] = React.useState(false);

  const [deactivatingEmployee, setDeactivatingEmployee] = React.useState<Employee | null>(null);
  const [editingDepartment, setEditingDepartment] = React.useState<Department | null>(null);
  const [deptModalOpen, setDeptModalOpen] = React.useState(false);

  const [toastMessage, setToastMessage] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Employee form state
  const [empCode, setEmpCode] = React.useState('');
  const [empName, setEmpName] = React.useState('');
  const [empDeptId, setEmpDeptId] = React.useState('');
  const [empPos, setEmpPos] = React.useState('');
  const [empHireDate, setEmpHireDate] = React.useState('');
  const [empEndDate, setEmpEndDate] = React.useState('');
  const [empType, setEmpType] = React.useState<EmploymentType>('permanent');
  const [empProfileId, setEmpProfileId] = React.useState('');
  const [empManagerId, setEmpManagerId] = React.useState('');

  // Department form state
  const [deptCode, setDeptCode] = React.useState('');
  const [deptName, setDeptName] = React.useState('');
  const [deptActive, setDeptActive] = React.useState(true);
  const [empPageMeta, setEmpPageMeta] = React.useState<PaginationMeta>({
    totalCount: 0,
    page: 1,
    pageSize: DEFAULT_ADMIN_PAGE_SIZE,
    hasMore: false,
  });
  const [loadingMoreEmp, setLoadingMoreEmp] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setEmployees([]);
    setSelectedEmployee(null);
    try {
      const [empData, deptData, profData] = await Promise.all([
        listEmployees(activeCompanyId),
        listDepartments(),
        listProvisionedProfiles(),
      ]);
      setEmployees(empData);
      setEmpPageMeta(getPaginationMeta(empData));
      setDepartments(deptData);
      setProfiles(profData);
    } catch (err) {
      setLoadError(mapFriendlyError(err, 'Gagal memuat data karyawan.'));
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId]);

  const handleLoadMoreEmployees = React.useCallback(async () => {
    if (loadingMoreEmp || !empPageMeta.hasMore) return;
    setLoadingMoreEmp(true);
    try {
      const nextPage = empPageMeta.page + 1;
      const nextRows = await listEmployees(activeCompanyId, {
        page: nextPage,
        pageSize: empPageMeta.pageSize,
      });
      setEmployees((prev) => mergeUniqueById(prev, nextRows));
      setEmpPageMeta(getPaginationMeta(nextRows));
    } catch (err) {
      setLoadError(mapFriendlyError(err, 'Gagal memuat halaman karyawan berikutnya.'));
    } finally {
      setLoadingMoreEmp(false);
    }
  }, [activeCompanyId, empPageMeta, loadingMoreEmp]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  React.useEffect(() => {
    if (!selectedEmployee) {
      setLifecycleDetail(null);
      setLifecycleLoading(false);
      return;
    }
    let cancelled = false;
    setLifecycleLoading(true);
    setLifecycleDetail(null);
    void getEmployeeLifecycle(selectedEmployee.id)
      .then((detail) => {
        if (!cancelled) setLifecycleDetail(detail);
      })
      .catch(() => {
        if (!cancelled) {
          setLifecycleDetail({ contracts: [], assignments: [], invitations: [] });
        }
      })
      .finally(() => {
        if (!cancelled) setLifecycleLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedEmployee]);

  const filteredEmployees = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      const matchesQuery =
        !q ||
        emp.full_name.toLowerCase().includes(q) ||
        emp.employee_code.toLowerCase().includes(q);
      const matchesDept =
        departmentFilter === 'all' || emp.department_id === departmentFilter;
      const matchesStatus = statusFilter === 'all' || emp.status === statusFilter;
      return matchesQuery && matchesDept && matchesStatus;
    });
  }, [employees, search, departmentFilter, statusFilter]);

  const availableProfiles = React.useMemo(() => {
    return profiles.filter(
      (p) =>
        p.role === 'employee' &&
        (!p.linked_employee_id || p.linked_employee_id === editingEmployee?.id),
    );
  }, [profiles, editingEmployee]);

  const availableManagers = React.useMemo(() => {
    return employees.filter(
      (emp) =>
        emp.status === 'active' &&
        Boolean(emp.profile_id) &&
        emp.id !== editingEmployee?.id,
    );
  }, [employees, editingEmployee]);

  const employeeById = React.useMemo(() => {
    return new Map(employees.map((e) => [e.id, e]));
  }, [employees]);

  const openCreateEmployee = () => {
    setEditingEmployee(null);
    setFormError(null);
    setEmpCode('');
    setEmpName('');
    setEmpDeptId(departments.find((d) => d.is_active)?.id ?? '');
    setEmpPos('');
    setEmpHireDate('');
    setEmpEndDate('');
    setEmpType('permanent');
    setEmpProfileId('');
    setEmpManagerId('');
    setEmployeeModalOpen(true);
  };

  const openEditEmployee = (emp: Employee) => {
    setEditingEmployee(emp);
    setFormError(null);
    setEmpCode(emp.employee_code);
    setEmpName(emp.full_name);
    setEmpDeptId(emp.department_id);
    setEmpPos(emp.position);
    setEmpHireDate(emp.hire_date);
    setEmpEndDate(emp.end_date ?? '');
    setEmpType(emp.employment_type);
    setEmpProfileId(emp.profile_id ?? '');
    setEmpManagerId(emp.manager_id ?? '');
    setEmployeeModalOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsed = employeeSchema.safeParse({
      employee_code: empCode,
      full_name: empName,
      department_id: empDeptId,
      position: empPos,
      hire_date: empHireDate,
      end_date: empEndDate,
      employment_type: empType,
      profile_id: empProfileId,
      manager_id: empManagerId,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali input karyawan.');
      return;
    }

    setSubmitting(true);
    try {
      await upsertEmployee({
        id: editingEmployee?.id ?? null,
        employee_code: parsed.data.employee_code,
        full_name: parsed.data.full_name,
        department_id: parsed.data.department_id,
        position: parsed.data.position,
        hire_date: parsed.data.hire_date,
        end_date: parsed.data.end_date || null,
        employment_type: parsed.data.employment_type,
        profile_id: parsed.data.profile_id || null,
        manager_id: parsed.data.manager_id || null,
      });
      setEmployeeModalOpen(false);
      setToastMessage(
        editingEmployee ? 'Data karyawan berhasil diperbarui.' : 'Karyawan baru berhasil disimpan.',
      );
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan karyawan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivatingEmployee) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await deactivateEmployee(deactivatingEmployee.id);
      setDeactivatingEmployee(null);
      setSelectedEmployee(null);
      setToastMessage(`Karyawan ${deactivatingEmployee.full_name} berhasil dinonaktifkan.`);
      await loadData();
    } catch (err) {
      setFormError(mapFriendlyError(err, 'Gagal menonaktifkan karyawan.'));
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateDepartment = () => {
    setEditingDepartment(null);
    setFormError(null);
    setDeptCode('');
    setDeptName('');
    setDeptActive(true);
    setDeptModalOpen(true);
  };

  const openEditDepartment = (dept: Department) => {
    setEditingDepartment(dept);
    setFormError(null);
    setDeptCode(dept.code);
    setDeptName(dept.name);
    setDeptActive(dept.is_active);
    setDeptModalOpen(true);
  };

  const handleSaveDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = departmentSchema.safeParse({
      code: deptCode,
      name: deptName,
      is_active: deptActive,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali data departemen.');
      return;
    }

    setSubmitting(true);
    try {
      await upsertDepartment({
        id: editingDepartment?.id ?? null,
        ...parsed.data,
      });
      setDeptModalOpen(false);
      setToastMessage(
        editingDepartment ? 'Departemen berhasil diperbarui.' : 'Departemen baru berhasil ditambahkan.',
      );
      await loadData();
    } catch (err) {
      setFormError(mapFriendlyError(err, 'Gagal menyimpan departemen.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Karyawan & Departemen">
      <div className="space-y-5">
        <PageHeader
          title="Karyawan"
          description="Kelola data master karyawan, penautan akun terprovision, dan departemen."
          action={
            activeTab === 'employees' ? (
              canCreateEmployee ? (
                <Button onClick={openCreateEmployee}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Tambah karyawan
                </Button>
              ) : undefined
            ) : canManageOrg ? (
              <Button onClick={openCreateDepartment}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tambah departemen
              </Button>
            ) : undefined
          }
        />

        {toastMessage ? (
          <div
            role="status"
            className="flex items-center justify-between rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
          >
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="rounded p-1 hover:bg-black/5"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {loadError ? (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            <span>{loadError}</span>
            <Button variant="outline" size="sm" onClick={() => void loadData()}>
              Muat ulang
            </Button>
          </div>
        ) : null}

        {/* Tabs */}
        <div className="border-b border-border flex gap-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'employees'}
            onClick={() => setActiveTab('employees')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              activeTab === 'employees'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Karyawan ({employees.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'departments'}
            onClick={() => setActiveTab('departments')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              activeTab === 'departments'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Departemen ({departments.length})
          </button>
        </div>

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat data master…
          </div>
        ) : activeTab === 'employees' ? (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <div className="relative flex-1 max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama atau kode karyawan..."
                  aria-label="Cari nama atau kode karyawan"
                  className="pl-9"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter departemen"
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="all">Semua departemen</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="all">Semua status</option>
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                </select>

                {(search || departmentFilter !== 'all' || statusFilter !== 'all') ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setDepartmentFilter('all');
                      setStatusFilter('all');
                    }}
                  >
                    Reset
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                      <th className="h-11 px-4">Kode</th>
                      <th className="h-11 px-4">Karyawan</th>
                      <th className="h-11 px-4">Departemen</th>
                      <th className="h-11 px-4">Jabatan</th>
                      <th className="h-11 px-4">Bergabung</th>
                      <th className="h-11 px-4">Jenis</th>
                      <th className="h-11 px-4">Status</th>
                      <th className="h-11 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredEmployees.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-10 text-center">
                          <div className="mx-auto max-w-md space-y-2.5">
                            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary">
                              <UsersRound className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <p className="text-sm font-medium text-foreground">
                              Belum ada data karyawan yang sesuai filter.
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {employees.length === 0
                                ? 'Mulai dengan menambahkan data karyawan pertama dan menautkannya ke akun pengguna.'
                                : 'Coba sesuaikan kata kunci pencarian atau reset filter departemen & status.'}
                            </p>
                            <div className="flex justify-center gap-2 pt-1">
                              {employees.length === 0 && canCreateEmployee ? (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    setEditingEmployee(null);
                                    setEmployeeModalOpen(true);
                                  }}
                                >
                                  <Plus className="h-4 w-4" aria-hidden="true" />
                                  Tambah karyawan
                                </Button>
                              ) : search || departmentFilter !== 'all' || statusFilter !== 'all' ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setSearch('');
                                    setDepartmentFilter('all');
                                    setStatusFilter('all');
                                  }}
                                >
                                  Reset filter
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredEmployees.map((emp) => (
                        <tr key={emp.id} className="hover:bg-secondary/40">
                          <td className="px-4 py-3 font-medium tabular-nums">{emp.employee_code}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-foreground">
                                {getInitials(emp.full_name)}
                              </span>
                              <span className="font-medium text-foreground">{emp.full_name}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {emp.department?.name ?? '—'}
                          </td>
                          <td className="px-4 py-3">{emp.position}</td>
                          <td className="px-4 py-3 tabular-nums text-muted-foreground">
                            {formatDateID(emp.hire_date)}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {EMPLOYMENT_LABEL[emp.employment_type]}
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip
                              label={emp.status === 'active' ? 'Aktif' : 'Nonaktif'}
                              tone={emp.status === 'active' ? 'success' : 'neutral'}
                            />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setSelectedEmployee(emp)}
                              >
                                Detail
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Edit ${emp.full_name}`}
                                onClick={() => openEditEmployee(emp)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            <AdminPaginationFooter
              loadedCount={employees.length}
              totalCount={empPageMeta.totalCount}
              hasMore={empPageMeta.hasMore}
              loadingMore={loadingMoreEmp}
              onLoadMore={() => void handleLoadMoreEmployees()}
              itemLabel="karyawan"
              pageSize={empPageMeta.pageSize}
            />
          </div>
        ) : (
          <div className="rounded-[10px] border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                    <th className="h-11 px-4">Kode</th>
                    <th className="h-11 px-4">Nama departemen</th>
                    <th className="h-11 px-4">Status</th>
                    <th className="h-11 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {departments.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-sm text-muted-foreground">
                        Belum ada departemen terdaftar.
                      </td>
                    </tr>
                  ) : (
                    departments.map((dept) => (
                      <tr key={dept.id} className="hover:bg-secondary/40">
                        <td className="px-4 py-3 font-medium tabular-nums">{dept.code}</td>
                        <td className="px-4 py-3">{dept.name}</td>
                        <td className="px-4 py-3">
                          <StatusChip
                            label={dept.is_active ? 'Aktif' : 'Nonaktif'}
                            tone={dept.is_active ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEditDepartment(dept)}
                          >
                            Edit
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Detail Drawer */}
        {selectedEmployee ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Detail ${selectedEmployee.full_name}`}
            className="fixed inset-0 z-50 flex justify-end bg-black/40"
          >
            <div className="h-full w-full max-w-md overflow-y-auto bg-card p-6 shadow-lg">
              <div className="flex items-start justify-between border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">
                    {selectedEmployee.full_name}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {selectedEmployee.employee_code} · {selectedEmployee.position}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEmployee(null)}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup detail karyawan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <dl className="mt-5 space-y-3 text-sm">
                <div className="flex justify-between gap-4 border-b border-border pb-2">
                  <dt className="text-muted-foreground">Departemen</dt>
                  <dd className="font-medium text-right">{selectedEmployee.department?.name ?? '—'}</dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-border pb-2">
                  <dt className="text-muted-foreground">Atasan langsung</dt>
                  <dd className="font-medium text-right">
                    {selectedEmployee.manager_id && employeeById.get(selectedEmployee.manager_id)
                      ? `${employeeById.get(selectedEmployee.manager_id)!.employee_code} · ${employeeById.get(selectedEmployee.manager_id)!.full_name}`
                      : 'Tidak ada'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-border pb-2">
                  <dt className="text-muted-foreground">Tanggal bergabung</dt>
                  <dd className="font-medium text-right tabular-nums">{formatDateID(selectedEmployee.hire_date)}</dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-border pb-2">
                  <dt className="text-muted-foreground">Tanggal selesai</dt>
                  <dd className="font-medium text-right tabular-nums">{formatDateID(selectedEmployee.end_date)}</dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-border pb-2">
                  <dt className="text-muted-foreground">Jenis kerja</dt>
                  <dd className="font-medium text-right">
                    {EMPLOYMENT_LABEL[selectedEmployee.employment_type]}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-border pb-2">
                  <dt className="text-muted-foreground">NIK demo (masked)</dt>
                  <dd className="font-medium text-right tabular-nums">
                    {maskNikDemo(selectedEmployee.nik_demo)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-border pb-2">
                  <dt className="text-muted-foreground">Akun Auth tertaut</dt>
                  <dd className="font-medium text-right">
                    {selectedEmployee.profile_id ? 'Tertaut' : 'Belum tertaut'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Status akun</dt>
                  <dd>
                    <StatusChip
                      label={selectedEmployee.status === 'active' ? 'Aktif' : 'Nonaktif'}
                      tone={selectedEmployee.status === 'active' ? 'success' : 'neutral'}
                    />
                  </dd>
                </div>
              </dl>

              {/* EXP-1: Timeline Kontrak & Penempatan Efektif */}
              <section className="mt-6 border-t border-border pt-4 space-y-3" aria-label="Timeline kontrak dan penempatan">
                <div className="flex items-center gap-2">
                  <FileSignature className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-foreground">
                    Timeline Kontrak Efektif
                  </h3>
                </div>
                {lifecycleLoading ? (
                  <div className="space-y-2" aria-busy="true">
                    <div className="skeleton-shimmer h-12 w-full rounded-lg" />
                    <div className="skeleton-shimmer h-12 w-full rounded-lg" />
                  </div>
                ) : (lifecycleDetail?.contracts.length ?? 0) === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                    Belum ada kontrak bertanggal efektif yang tercatat.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {lifecycleDetail?.contracts.map((ctr) => {
                      const meta = CONTRACT_STATUS_META[ctr.status] ?? {
                        label: ctr.status,
                        tone: 'neutral' as StatusTone,
                      };
                      return (
                        <li
                          key={ctr.id}
                          className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground tabular-nums">
                              {ctr.contract_number}
                            </span>
                            <StatusChip label={meta.label} tone={meta.tone} />
                          </div>
                          <p className="text-muted-foreground tabular-nums">
                            {formatDateID(ctr.valid_from)} –{' '}
                            {ctr.valid_to ? formatDateID(ctr.valid_to) : 'Berlaku'}
                            {ctr.is_rehire ? ' · Rehire' : ''}
                          </p>
                          <p className="text-muted-foreground capitalize">
                            Jenis: {ctr.contract_type}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="mt-5 border-t border-border pt-4 space-y-3" aria-label="Riwayat penempatan efektif">
                <div className="flex items-center gap-2">
                  <CalendarRange className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-foreground">
                    Riwayat Penempatan
                  </h3>
                </div>
                {lifecycleLoading ? (
                  <div className="skeleton-shimmer h-12 w-full rounded-lg" aria-busy="true" />
                ) : (lifecycleDetail?.assignments.length ?? 0) === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                    Belum ada riwayat penugasan tambahan.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {lifecycleDetail?.assignments.map((asg) => (
                      <li
                        key={asg.id}
                        className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground">
                            {asg.position_title_snapshot}
                          </span>
                          <StatusChip
                            label={asg.is_active ? 'Aktif' : 'Selesai'}
                            tone={asg.is_active ? 'success' : 'neutral'}
                          />
                        </div>
                        <p className="text-muted-foreground tabular-nums">
                          {formatDateID(asg.effective_from)} –{' '}
                          {asg.effective_to ? formatDateID(asg.effective_to) : 'Sekarang'} ·{' '}
                          {asg.allocation_pct}% ({asg.assignment_type})
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* EXP-3: Status Lifecycle & Undangan */}
              <section className="mt-5 border-t border-border pt-4 space-y-3" aria-label="Status lifecycle dan undangan">
                <div className="flex items-center gap-2">
                  <MailCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-foreground">
                    Status Lifecycle &amp; Undangan
                  </h3>
                </div>
                {lifecycleLoading ? (
                  <div className="skeleton-shimmer h-10 w-full rounded-lg" aria-busy="true" />
                ) : (lifecycleDetail?.invitations.length ?? 0) === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                    {selectedEmployee.profile_id
                      ? 'Akun sudah tertaut secara langsung (tanpa riwayat undangan).'
                      : 'Belum ada undangan akun yang dikirim.'}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {lifecycleDetail?.invitations.map((inv) => {
                      const meta = INVITATION_STATUS_META[inv.status] ?? {
                        label: inv.status,
                        tone: 'neutral' as StatusTone,
                      };
                      return (
                        <li
                          key={inv.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/30 p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{inv.email}</p>
                            <p className="text-muted-foreground tabular-nums">
                              Versi v{inv.version} · Exp {formatDateID(inv.expires_at)}
                            </p>
                          </div>
                          <StatusChip label={meta.label} tone={meta.tone} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {selectedEmployee.status === 'active' && (canUpdateEmployee || canManageEmployee) ? (
                <div className="mt-6 border-t border-border pt-4 flex gap-2">
                  {canUpdateEmployee ? (
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        openEditEmployee(selectedEmployee);
                        setSelectedEmployee(null);
                      }}
                    >
                      Edit master
                    </Button>
                  ) : null}
                  {canManageEmployee ? (
                    <Button
                      variant="destructive"
                      className="flex-1"
                      onClick={() => setDeactivatingEmployee(selectedEmployee)}
                    >
                      <UserX className="h-4 w-4" aria-hidden="true" />
                      Nonaktifkan
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Create/Edit Employee Modal */}
        {employeeModalOpen ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingEmployee ? 'Edit karyawan' : 'Tambah karyawan'}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h2 className="text-lg font-semibold text-foreground">
                  {editingEmployee ? 'Edit karyawan' : 'Tambah karyawan'}
                </h2>
                <button
                  type="button"
                  onClick={() => setEmployeeModalOpen(false)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup form karyawan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEmployee} className="mt-4 space-y-4">
                {formError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                  >
                    {formError}
                  </div>
                ) : null}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="emp-code" className="text-xs font-medium text-foreground">
                      Kode karyawan *
                    </label>
                    <Input
                      id="emp-code"
                      value={empCode}
                      onChange={(e) => setEmpCode(e.target.value)}
                      placeholder="PI-001"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="emp-type" className="text-xs font-medium text-foreground">
                      Jenis kepegawaian *
                    </label>
                    <select
                      id="emp-type"
                      value={empType}
                      onChange={(e) => setEmpType(e.target.value as EmploymentType)}
                      className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                    >
                      <option value="permanent">Tetap</option>
                      <option value="contract">Kontrak</option>
                      <option value="intern">Magang</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="emp-name" className="text-xs font-medium text-foreground">
                    Nama lengkap *
                  </label>
                  <Input
                    id="emp-name"
                    value={empName}
                    onChange={(e) => setEmpName(e.target.value)}
                    placeholder="Nama sintetis karyawan"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="emp-dept" className="text-xs font-medium text-foreground">
                      Departemen *
                    </label>
                    <select
                      id="emp-dept"
                      value={empDeptId}
                      onChange={(e) => setEmpDeptId(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                    >
                      <option value="">Pilih departemen</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id} disabled={!d.is_active && d.id !== empDeptId}>
                          {d.name} {!d.is_active ? '(Nonaktif)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="emp-pos" className="text-xs font-medium text-foreground">
                      Jabatan *
                    </label>
                    <Input
                      id="emp-pos"
                      value={empPos}
                      onChange={(e) => setEmpPos(e.target.value)}
                      placeholder="Software Engineer"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="emp-hire" className="text-xs font-medium text-foreground">
                      Tanggal bergabung *
                    </label>
                    <Input
                      id="emp-hire"
                      type="date"
                      value={empHireDate}
                      onChange={(e) => setEmpHireDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="emp-end" className="text-xs font-medium text-foreground">
                      Tanggal selesai (opsional)
                    </label>
                    <Input
                      id="emp-end"
                      type="date"
                      value={empEndDate}
                      onChange={(e) => setEmpEndDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="emp-profile" className="text-xs font-medium text-foreground">
                    Tautkan akun Auth terprovision (opsional)
                  </label>
                  <select
                    id="emp-profile"
                    value={empProfileId}
                    onChange={(e) => setEmpProfileId(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="">Belum ditautkan</option>
                    {availableProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        Profile {p.id.slice(0, 8)}… ({p.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="emp-manager" className="text-xs font-medium text-foreground">
                    Atasan langsung (opsional)
                  </label>
                  <select
                    id="emp-manager"
                    value={empManagerId}
                    onChange={(e) => setEmpManagerId(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="">Tanpa atasan langsung (langsung ke HR)</option>
                    {availableManagers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.employee_code} · {m.full_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-end gap-2 border-t border-border pt-4">
                  <Button
                    variant="outline"
                    onClick={() => setEmployeeModalOpen(false)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Menyimpan…' : 'Simpan'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {/* Deactivate Employee Confirm Dialog */}
        {deactivatingEmployee ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi nonaktifkan karyawan"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg">
              <h2 className="text-lg font-semibold text-foreground">
                Nonaktifkan {deactivatingEmployee.full_name}?
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Akses bisnis karyawan akan langsung dihentikan dan tanggal selesai diisi tanggal hari
                ini ({activeTimezone}). Catatan absensi, izin, dokumen, dan payroll historis tetap
                dipertahankan.
              </p>
              {formError ? (
                <p className="mt-2 text-xs text-[var(--danger-text)]">{formError}</p>
              ) : null}
              <div className="mt-5 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDeactivatingEmployee(null)}
                  disabled={submitting}
                >
                  Batal
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => void handleConfirmDeactivate()}
                  disabled={submitting}
                >
                  {submitting ? 'Memproses…' : 'Ya, nonaktifkan'}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Create/Edit Department Modal */}
        {deptModalOpen ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingDepartment ? 'Edit departemen' : 'Tambah departemen'}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h2 className="text-lg font-semibold text-foreground">
                  {editingDepartment ? 'Edit departemen' : 'Tambah departemen'}
                </h2>
                <button
                  type="button"
                  onClick={() => setDeptModalOpen(false)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup form departemen"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveDepartment} className="mt-4 space-y-4">
                {formError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
                  >
                    {formError}
                  </div>
                ) : null}

                <div className="space-y-1">
                  <label htmlFor="dept-code" className="text-xs font-medium text-foreground">
                    Kode departemen *
                  </label>
                  <Input
                    id="dept-code"
                    value={deptCode}
                    onChange={(e) => setDeptCode(e.target.value)}
                    placeholder="ENG"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="dept-name" className="text-xs font-medium text-foreground">
                    Nama departemen *
                  </label>
                  <Input
                    id="dept-name"
                    value={deptName}
                    onChange={(e) => setDeptName(e.target.value)}
                    placeholder="Teknologi Informasi"
                  />
                </div>

                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={deptActive}
                    onChange={(e) => setDeptActive(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <span>Departemen aktif</span>
                </label>

                <div className="flex justify-end gap-2 border-t border-border pt-4">
                  <Button
                    variant="outline"
                    onClick={() => setDeptModalOpen(false)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Menyimpan…' : 'Simpan'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
