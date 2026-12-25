import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/useAuth';
import { listEmployees } from '@/features/employees/employeeService';
import { EmployeeAssignmentsPanel } from '@/features/organization/EmployeeAssignmentsPanel';
import { OrganizationHierarchyPanel } from '@/features/organization/OrganizationHierarchyPanel';
import { OrganizationMasterPanels } from '@/features/organization/OrganizationMasterPanels';
import {
  adminGetOrganizationTree,
  listOfficeLocationsForBranches,
} from '@/features/organization/organizationService';
import { usePermission } from '@/features/rbac/usePermission';
import type { Employee, OfficeLocation, OrganizationTreeResponse } from '@/types/domain';

type OrgTab =
  | 'overview'
  | 'business-units'
  | 'branches'
  | 'departments'
  | 'grades'
  | 'positions'
  | 'assignments'
  | 'reporting';

const ORG_TABS: { id: OrgTab; label: string }[] = [
  { id: 'overview', label: 'Ringkasan & Pohon' },
  { id: 'business-units', label: 'Unit Bisnis' },
  { id: 'branches', label: 'Cabang' },
  { id: 'departments', label: 'Departemen' },
  { id: 'grades', label: 'Job Grade' },
  { id: 'positions', label: 'Posisi Jabatan' },
  { id: 'assignments', label: 'Penugasan Karyawan' },
  { id: 'reporting', label: 'Garis Pelaporan' },
];

export function AdminOrganizationPage() {
  const { activeCompanyId } = useAuth();
  const canManageOrg = usePermission('organization.manage', 'any').allowed;
  const [activeTab, setActiveTab] = React.useState<OrgTab>('overview');
  const [includeInactive, setIncludeInactive] = React.useState(false);

  const [tree, setTree] = React.useState<OrganizationTreeResponse | null>(null);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [offices, setOffices] = React.useState<OfficeLocation[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [treeRes, empRes, officeRes] = await Promise.all([
        adminGetOrganizationTree(includeInactive),
        listEmployees(activeCompanyId).catch(() => [] as Employee[]),
        listOfficeLocationsForBranches().catch(() => [] as OfficeLocation[]),
      ]);
      setTree(treeRes);
      setEmployees(empRes);
      setOffices(officeRes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat struktur organisasi.',
      );
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, includeInactive]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleChanged = async (message: string) => {
    setNotice(message);
    setError(null);
    await loadAll();
  };

  const handleError = (message: string) => {
    setNotice(null);
    setError(message);
  };

  return (
    <AppShell role="admin" pageTitle="Organization Structure">
      <div className="space-y-6">
        <PageHeader
          title="Struktur Organisasi & Penugasan"
          description="Kelola unit bisnis, cabang, hierarki departemen, grade, posisi jabatan, penugasan lintas departemen, serta garis pelaporan."
          action={
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(e) => setIncludeInactive(e.target.checked)}
                />
                Tampilkan nonaktif / historis
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAll()}
                disabled={loading}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Muat ulang
              </Button>
            </div>
          }
        />

        {!canManageOrg ? (
          <div className="rounded-[12px] border border-border bg-secondary/60 px-4 py-2.5 text-xs text-muted-foreground">
            Mode baca saja: Anda memiliki hak akses lihat struktur organisasi (<code>organization.view</code>). Perubahan master organisasi memerlukan <code>organization.manage</code>.
          </div>
        ) : null}

        {notice && (
          <div
            role="status"
            className="rounded-[12px] border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-sm text-[var(--success-text)]"
          >
            {notice}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-b border-border pb-3">
          {ORG_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={
                activeTab === tab.id
                  ? 'rounded-[8px] bg-primary px-3 py-1.5 text-xs font-medium text-white'
                  : 'rounded-[8px] border border-border bg-white px-3 py-1.5 text-xs font-medium text-[var(--muted-foreground)] hover:text-foreground'
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading && !tree ? (
          <div className="rounded-[12px] border border-border bg-white p-8 text-center text-sm text-[var(--muted-foreground)]">
            Memuat struktur organisasi...
          </div>
        ) : tree ? (
          activeTab === 'overview' ? (
            <OrganizationHierarchyPanel tree={tree} />
          ) : activeTab === 'assignments' || activeTab === 'reporting' ? (
            <EmployeeAssignmentsPanel
              mode={activeTab}
              tree={tree}
              employees={employees}
              onChanged={handleChanged}
              onError={handleError}
            />
          ) : (
            <OrganizationMasterPanels
              section={activeTab}
              tree={tree}
              employees={employees}
              officeLocations={offices}
              onChanged={handleChanged}
              onError={handleError}
            />
          )
        ) : null}
      </div>
    </AppShell>
  );
}
