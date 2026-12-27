import * as React from 'react';
import { Plus, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/useAuth';
import { DepartmentFormModal } from '@/features/employees/components/DepartmentFormModal';
import { DepartmentsDirectoryTab } from '@/features/employees/components/DepartmentsDirectoryTab';
import { EmployeeAccountModal } from '@/features/employees/components/EmployeeAccountModal';
import { EmployeeDetailDrawer } from '@/features/employees/components/EmployeeDetailDrawer';
import { EmployeeFormModal } from '@/features/employees/components/EmployeeFormModal';
import { EmployeesDirectoryTab } from '@/features/employees/components/EmployeesDirectoryTab';
import {
  deactivateEmployee,
  listDepartments,
  listEmployees,
  listProvisionedProfiles,
} from '@/features/employees/employeeService';
import { canManageCompanyAccounts, usePermission } from '@/features/rbac/usePermission';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  getPaginationMeta,
  mergeUniqueById,
  type PaginationMeta,
} from '@/lib/pagination';
import {
  listEmployeeAccountStatuses,
  type EmployeeAccountStatus,
} from '@/services/accountLifecycleService';
import type { Department, Employee, ProvisionedProfile } from '@/types/domain';

export function AdminEmployeesPage() {
  const { activeCompanyId, companies, context, permissions } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const canCreateEmployee = usePermission('employee.create', 'any').allowed;
  const canManageEmployee = usePermission('employee.manage', 'any').allowed;
  const canUpdateEmployee =
    usePermission('employee.update', 'any').allowed || canManageEmployee;
  const canManageAccounts = canManageCompanyAccounts(
    permissions,
    context?.role,
    activeCompanyId,
    activeCompany?.membership_role,
  );
  const canManageOrg = usePermission('organization.manage', 'any').allowed;

  const [activeTab, setActiveTab] = React.useState<'employees' | 'departments'>('employees');
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [profiles, setProfiles] = React.useState<ProvisionedProfile[]>([]);
  const [accountStatuses, setAccountStatuses] = React.useState<
    Record<string, EmployeeAccountStatus>
  >({});

  const [selectedEmployee, setSelectedEmployee] = React.useState<Employee | null>(null);
  const [editingEmployee, setEditingEmployee] = React.useState<Employee | null>(null);
  const [employeeModalOpen, setEmployeeModalOpen] = React.useState(false);
  const [managingAccountEmployee, setManagingAccountEmployee] = React.useState<Employee | null>(
    null,
  );

  const [deactivatingEmployee, setDeactivatingEmployee] = React.useState<Employee | null>(null);
  const [deactivateError, setDeactivateError] = React.useState<string | null>(null);
  const [deactivating, setDeactivating] = React.useState(false);

  const [editingDepartment, setEditingDepartment] = React.useState<Department | null>(null);
  const [deptModalOpen, setDeptModalOpen] = React.useState(false);

  const [toastMessage, setToastMessage] = React.useState<string | null>(null);
  const [empPageMeta, setEmpPageMeta] = React.useState<PaginationMeta>({
    totalCount: 0,
    page: 1,
    pageSize: DEFAULT_ADMIN_PAGE_SIZE,
    hasMore: false,
  });
  const [loadingMoreEmp, setLoadingMoreEmp] = React.useState(false);

  const loadAccountStatuses = React.useCallback(async () => {
    if (!activeCompanyId || !canManageAccounts) {
      setAccountStatuses({});
      return;
    }
    try {
      const statuses = await listEmployeeAccountStatuses(activeCompanyId);
      setAccountStatuses(statuses);
    } catch {
      // Non-blocking fail-silent so employee directory always remains usable
      setAccountStatuses({});
    }
  }, [activeCompanyId, canManageAccounts]);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setEmployees([]);
    setSelectedEmployee(null);
    void loadAccountStatuses();
    try {
      const [empData, deptData, profData] = await Promise.all([
        listEmployees(activeCompanyId),
        listDepartments(),
        canManageEmployee ? listProvisionedProfiles() : Promise.resolve([]),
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
  }, [activeCompanyId, canManageEmployee, loadAccountStatuses]);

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

  const employeeById = React.useMemo(() => {
    return new Map(employees.map((e) => [e.id, e]));
  }, [employees]);

  const openCreateEmployee = () => {
    setEditingEmployee(null);
    setEmployeeModalOpen(true);
  };

  const openEditEmployee = (emp: Employee) => {
    setEditingEmployee(emp);
    setEmployeeModalOpen(true);
  };

  const openCreateDepartment = () => {
    setEditingDepartment(null);
    setDeptModalOpen(true);
  };

  const openEditDepartment = (dept: Department) => {
    setEditingDepartment(dept);
    setDeptModalOpen(true);
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivatingEmployee) return;
    setDeactivating(true);
    setDeactivateError(null);
    try {
      await deactivateEmployee(deactivatingEmployee.id);
      const name = deactivatingEmployee.full_name;
      setDeactivatingEmployee(null);
      setSelectedEmployee(null);
      setToastMessage(`Karyawan ${name} berhasil dinonaktifkan.`);
      await loadData();
    } catch (err) {
      setDeactivateError(mapFriendlyError(err, 'Gagal menonaktifkan karyawan.'));
    } finally {
      setDeactivating(false);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Karyawan">
      <div className="space-y-5">
        <PageHeader
          title="Karyawan"
          description="Kelola data master karyawan, penautan akun terdaftar, dan departemen."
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
          <div
            className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground"
            aria-busy="true"
          >
            Memuat data master…
          </div>
        ) : activeTab === 'employees' ? (
          <EmployeesDirectoryTab
            employees={employees}
            departments={departments}
            canCreateEmployee={canCreateEmployee}
            canManageAccounts={canManageAccounts}
            accountStatuses={accountStatuses}
            pageMeta={empPageMeta}
            loadingMore={loadingMoreEmp}
            onLoadMore={() => void handleLoadMoreEmployees()}
            onOpenCreate={openCreateEmployee}
            onSelectDetail={setSelectedEmployee}
            onOpenEdit={openEditEmployee}
            onManageAccount={setManagingAccountEmployee}
          />
        ) : (
          <DepartmentsDirectoryTab
            departments={departments}
            onEditDepartment={openEditDepartment}
          />
        )}

        <EmployeeDetailDrawer
          selectedEmployee={selectedEmployee}
          employeeById={employeeById}
          canUpdateEmployee={canUpdateEmployee}
          canManageEmployee={canManageEmployee}
          onClose={() => setSelectedEmployee(null)}
          onEditEmployee={openEditEmployee}
          onRequestDeactivate={(emp) => {
            setDeactivateError(null);
            setDeactivatingEmployee(emp);
          }}
        />

        <EmployeeFormModal
          open={employeeModalOpen}
          companyId={activeCompanyId}
          editingEmployee={editingEmployee}
          employees={employees}
          departments={departments}
          profiles={profiles}
          onClose={() => setEmployeeModalOpen(false)}
          onSaved={async (msg) => {
            setToastMessage(msg);
            await loadData();
          }}
        />

        <EmployeeAccountModal
          open={Boolean(managingAccountEmployee)}
          companyId={activeCompanyId}
          employee={
            managingAccountEmployee
              ? (employeeById.get(managingAccountEmployee.id) ?? managingAccountEmployee)
              : null
          }
          accountStatus={
            managingAccountEmployee
              ? (() => {
                  const latest =
                    employeeById.get(managingAccountEmployee.id) ?? managingAccountEmployee;
                  return latest.profile_id ? (accountStatuses[latest.profile_id] ?? null) : null;
                })()
              : null
          }
          currentUserId={context?.user_id ?? null}
          onClose={() => setManagingAccountEmployee(null)}
          onChanged={async (msg) => {
            setToastMessage(msg);
            await loadData();
          }}
        />

        <Modal
          open={Boolean(deactivatingEmployee)}
          onClose={() => setDeactivatingEmployee(null)}
          title={
            deactivatingEmployee
              ? `Nonaktifkan ${deactivatingEmployee.full_name}?`
              : 'Nonaktifkan karyawan'
          }
          size="md"
          closeButtonLabel="Tutup konfirmasi nonaktifkan karyawan"
        >
          <p className="text-sm text-muted-foreground">
            Akses bisnis karyawan akan langsung dihentikan dan tanggal selesai diisi tanggal hari
            ini ({activeTimezone}). Catatan absensi, izin, dokumen, dan payroll historis tetap
            dipertahankan.
          </p>
          {deactivateError ? (
            <p className="mt-2 text-xs text-[var(--danger-text)]">{deactivateError}</p>
          ) : null}
          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeactivatingEmployee(null)}
              disabled={deactivating}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDeactivate()}
              disabled={deactivating}
            >
              {deactivating ? 'Memproses…' : 'Ya, nonaktifkan'}
            </Button>
          </div>
        </Modal>

        <DepartmentFormModal
          open={deptModalOpen}
          editingDepartment={editingDepartment}
          onClose={() => setDeptModalOpen(false)}
          onSaved={async (msg) => {
            setToastMessage(msg);
            await loadData();
          }}
        />
      </div>
    </AppShell>
  );
}
