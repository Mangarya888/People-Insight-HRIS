import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Upload, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/useAuth';
import { AdminDocumentsPage } from '@/features/documents/AdminDocumentsPage';
import { DepartmentFormModal } from '@/features/employees/components/DepartmentFormModal';
import { DepartmentsDirectoryTab } from '@/features/employees/components/DepartmentsDirectoryTab';
import { EmployeeAccountModal } from '@/features/employees/components/EmployeeAccountModal';
import { EmployeeDeactivateContent } from '@/features/employees/components/EmployeeDeactivateModal';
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
import { buildQueryCacheKey, fetchWithSwrCache } from '@/lib/queryCache';
import {
  listEmployeeAccountStatuses,
  setEmployeeAccountStatus,
  type EmployeeAccountStatus,
} from '@/services/accountLifecycleService';
import type { Department, Employee, ProvisionedProfile } from '@/types/domain';

export function AdminEmployeesPage() {
  const { activeCompanyId, companies, context, permissions } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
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

  const urlTabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = React.useState<'employees' | 'documents' | 'departments'>(
    () => {
      if (urlTabParam === 'documents' && canManageEmployee) return 'documents';
      if (urlTabParam === 'departments') return 'departments';
      return 'employees';
    },
  );

  React.useEffect(() => {
    if (urlTabParam === 'documents' && canManageEmployee) {
      setActiveTab('documents');
    } else if (urlTabParam === 'departments') {
      setActiveTab('departments');
    } else if (urlTabParam === 'employees') {
      setActiveTab('employees');
    }
  }, [urlTabParam, canManageEmployee]);

  const handleTabChange = (next: 'employees' | 'documents' | 'departments') => {
    setActiveTab(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'employees') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', next);
    }
    setSearchParams(nextParams, { replace: true });
  };
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [profiles, setProfiles] = React.useState<ProvisionedProfile[]>([]);
  const [accountStatuses, setAccountStatuses] = React.useState<
    Record<string, EmployeeAccountStatus>
  >({});
  const [accountStatusesLoading, setAccountStatusesLoading] = React.useState(false);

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
      setAccountStatusesLoading(false);
      return;
    }
    setAccountStatusesLoading(true);
    try {
      const cacheKey = buildQueryCacheKey(activeCompanyId, 'account_statuses');
      const statuses = await fetchWithSwrCache(cacheKey, () =>
        listEmployeeAccountStatuses(activeCompanyId),
      );
      setAccountStatuses(statuses);
    } catch {
      // Non-blocking fail-silent so employee directory always remains usable
      setAccountStatuses({});
    } finally {
      setAccountStatusesLoading(false);
    }
  }, [activeCompanyId, canManageAccounts]);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setEmployees([]);
    setSelectedEmployee(null);
    void loadAccountStatuses();
    if (canManageEmployee) {
      void listProvisionedProfiles()
        .then((profData) => setProfiles(profData))
        .catch(() => setProfiles([]));
    } else {
      setProfiles([]);
    }
    try {
      const [empData, deptData] = await Promise.all([
        listEmployees(activeCompanyId),
        listDepartments(),
      ]);
      setEmployees(empData);
      setEmpPageMeta(getPaginationMeta(empData));
      setDepartments(deptData);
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

  const handleConfirmDeactivate = async (options: { suspendLogin: boolean }) => {
    if (!deactivatingEmployee) return;
    const target = deactivatingEmployee;
    setDeactivating(true);
    setDeactivateError(null);
    try {
      await deactivateEmployee(target.id);
      let suspendFailedMessage: string | null = null;
      if (options.suspendLogin && activeCompanyId && target.profile_id) {
        try {
          await setEmployeeAccountStatus({
            companyId: activeCompanyId,
            employeeId: target.id,
            suspended: true,
          });
        } catch (suspendErr) {
          suspendFailedMessage = mapFriendlyError(
            suspendErr,
            'penangguhan akses login gagal dijalankan',
          );
        }
      }
      setDeactivatingEmployee(null);
      setSelectedEmployee(null);
      if (suspendFailedMessage) {
        setToastMessage(
          `Karyawan ${target.full_name} dinonaktifkan, namun akses login belum ditangguhkan (${suspendFailedMessage}). Silakan ulangi dari Kelola Akun.`,
        );
      } else if (options.suspendLogin && target.profile_id) {
        setToastMessage(
          `Karyawan ${target.full_name} dinonaktifkan dan akses login portal berhasil ditangguhkan.`,
        );
      } else {
        setToastMessage(`Karyawan ${target.full_name} berhasil dinonaktifkan.`);
      }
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
          description="Kelola direktori karyawan, akun akses, verifikasi dokumen, dan departemen."
          action={
            activeTab === 'employees' ? (
              canCreateEmployee ? (
                <div className="flex flex-wrap items-center gap-2">
                  {canManageEmployee ? (
                    <Link to="/admin/data?tab=import">
                      <Button variant="outline" size="sm">
                        <Upload className="h-4 w-4" aria-hidden="true" />
                        Impor CSV
                      </Button>
                    </Link>
                  ) : null}
                  <Button onClick={openCreateEmployee}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Tambah karyawan
                  </Button>
                </div>
              ) : undefined
            ) : activeTab === 'departments' && canManageOrg ? (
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

        <div className="border-b border-border flex flex-wrap gap-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'employees'}
            onClick={() => handleTabChange('employees')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              activeTab === 'employees'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Karyawan ({loading && employees.length === 0 ? '…' : employees.length})
          </button>
          {canManageEmployee ? (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'documents'}
              onClick={() => handleTabChange('documents')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                activeTab === 'documents'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Verifikasi Dokumen
            </button>
          ) : null}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'departments'}
            onClick={() => handleTabChange('departments')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              activeTab === 'departments'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Departemen ({loading && departments.length === 0 ? '…' : departments.length})
          </button>
        </div>

        {activeTab === 'documents' && canManageEmployee ? (
          <AdminDocumentsPage embedded />
        ) : loading ? (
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
            activeCompanyId={activeCompanyId}
            searchParams={searchParams}
            onSearchParamsChange={(next) => setSearchParams(next, { replace: true })}
            canCreateEmployee={canCreateEmployee}
            canManageAccounts={canManageAccounts}
            accountStatuses={accountStatuses}
            accountStatusesLoading={accountStatusesLoading}
            pageMeta={empPageMeta}
            loadingMore={loadingMoreEmp}
            onLoadMore={() => void handleLoadMoreEmployees()}
            onOpenCreate={openCreateEmployee}
            onSelectDetail={setSelectedEmployee}
            onOpenEdit={openEditEmployee}
            onManageAccount={setManagingAccountEmployee}
          />
        ) : (
          <DepartmentsDirectoryTab departments={departments} onEditDepartment={openEditDepartment} />
        )}

        <EmployeeDetailDrawer
          selectedEmployee={selectedEmployee}
          employeeById={employeeById}
          departments={departments}
          activeCompanyId={activeCompanyId}
          activeCurrency={activeCompany?.currency ?? 'IDR'}
          canUpdateEmployee={canUpdateEmployee}
          canManageEmployee={canManageEmployee}
          onClose={() => setSelectedEmployee(null)}
          onEditEmployee={openEditEmployee}
          onRequestDeactivate={(emp) => { setDeactivateError(null); setDeactivatingEmployee(emp); }}
          onAssignmentRecorded={async (msg) => {
            setToastMessage(msg);
            const fresh = await listEmployees(activeCompanyId).catch(() => null);
            if (fresh) {
              setEmployees(fresh);
              setSelectedEmployee((curr) => (curr ? (fresh.find((e) => e.id === curr.id) ?? curr) : null));
            }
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
          employee={managingAccountEmployee ? (employeeById.get(managingAccountEmployee.id) ?? managingAccountEmployee) : null}
          accountStatus={(() => {
            const latest = managingAccountEmployee ? (employeeById.get(managingAccountEmployee.id) ?? managingAccountEmployee) : null;
            return latest?.profile_id ? (accountStatuses[latest.profile_id] ?? null) : null;
          })()}
          currentUserId={context?.user_id ?? null}
          onClose={() => setManagingAccountEmployee(null)}
          onChanged={async (msg) => { setToastMessage(msg); await loadData(); }}
        />

        <Modal
          open={Boolean(deactivatingEmployee)}
          onClose={() => { if (!deactivating) setDeactivatingEmployee(null); }}
          title={deactivatingEmployee ? `Nonaktifkan ${deactivatingEmployee.full_name}?` : 'Nonaktifkan karyawan'}
          size="md"
          closeButtonLabel="Tutup konfirmasi nonaktifkan karyawan"
          closeOnBackdrop={!deactivating}
          closeOnEscape={!deactivating}
          closeDisabled={deactivating}
        >
          <EmployeeDeactivateContent
            employee={deactivatingEmployee}
            accountStatus={deactivatingEmployee?.profile_id ? (accountStatuses[deactivatingEmployee.profile_id] ?? null) : null}
            currentUserId={context?.user_id ?? null}
            canManageAccounts={canManageAccounts}
            activeTimezone={activeTimezone}
            deactivating={deactivating}
            error={deactivateError}
            onClose={() => setDeactivatingEmployee(null)}
            onConfirm={handleConfirmDeactivate}
          />
        </Modal>

        <DepartmentFormModal
          open={deptModalOpen}
          editingDepartment={editingDepartment}
          onClose={() => setDeptModalOpen(false)}
          onSaved={async (msg) => { setToastMessage(msg); await loadData(); }}
        />
      </div>
    </AppShell>
  );
}
