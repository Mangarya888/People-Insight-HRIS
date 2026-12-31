import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { PageTabs } from '@/components/common/PageTabs';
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

type OrgTab = 'overview' | 'units_branches' | 'depts_positions' | 'assignments_reporting';
type UnitSubTab = 'business-units' | 'branches';
type DeptSubTab = 'departments' | 'grades' | 'positions';
type AssignSubTab = 'assignments' | 'reporting';

const ORG_TABS: { id: OrgTab; label: string }[] = [
  { id: 'overview', label: 'Pohon Organisasi' },
  { id: 'units_branches', label: 'Unit & Cabang' },
  { id: 'depts_positions', label: 'Departemen & Jabatan' },
  { id: 'assignments_reporting', label: 'Penugasan & Atasan' },
];

function resolveInitialOrgState(rawTab: string | null): {
  tab: OrgTab;
  unitSub: UnitSubTab;
  deptSub: DeptSubTab;
  assignSub: AssignSubTab;
} {
  if (rawTab === 'business-units' || rawTab === 'branches') {
    return { tab: 'units_branches', unitSub: rawTab, deptSub: 'departments', assignSub: 'assignments' };
  }
  if (rawTab === 'departments' || rawTab === 'grades' || rawTab === 'positions') {
    return { tab: 'depts_positions', unitSub: 'business-units', deptSub: rawTab, assignSub: 'assignments' };
  }
  if (rawTab === 'assignments' || rawTab === 'reporting') {
    return { tab: 'assignments_reporting', unitSub: 'business-units', deptSub: 'departments', assignSub: rawTab };
  }
  return { tab: 'overview', unitSub: 'business-units', deptSub: 'departments', assignSub: 'assignments' };
}

export function AdminOrganizationPage() {
  const { activeCompanyId } = useAuth();
  const [searchParams] = useSearchParams();
  const canManageOrg = usePermission('organization.manage', 'any').allowed;
  const initial = resolveInitialOrgState(searchParams.get('tab'));

  const [activeTab, setActiveTab] = React.useState<OrgTab>(initial.tab);
  const [unitSubTab, setUnitSubTab] = React.useState<UnitSubTab>(initial.unitSub);
  const [deptSubTab, setDeptSubTab] = React.useState<DeptSubTab>(initial.deptSub);
  const [assignSubTab, setAssignSubTab] = React.useState<AssignSubTab>(initial.assignSub);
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
    <AppShell role="admin" pageTitle="Struktur Organisasi">
      <div className="space-y-6">
        <PageHeader
          title="Struktur Organisasi"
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
            Mode hanya-baca: Anda dapat meninjau struktur organisasi. Perubahan data memerlukan izin pengelolaan organisasi.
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

        <PageTabs<OrgTab>
          items={ORG_TABS}
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="Tab struktur organisasi"
        />

        {loading && !tree ? (
          <div className="rounded-[12px] border border-border bg-card p-8 text-center text-sm text-[var(--muted-foreground)]">
            Memuat struktur organisasi...
          </div>
        ) : tree ? (
          activeTab === 'overview' ? (
            <OrganizationHierarchyPanel tree={tree} />
          ) : activeTab === 'units_branches' ? (
            <div className="space-y-4">
              <div
                role="group"
                aria-label="Sub-bagian unit bisnis dan cabang"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
              >
                <button
                  type="button"
                  aria-pressed={unitSubTab === 'business-units'}
                  onClick={() => setUnitSubTab('business-units')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    unitSubTab === 'business-units'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Unit Bisnis ({tree.business_units.length})
                </button>
                <button
                  type="button"
                  aria-pressed={unitSubTab === 'branches'}
                  onClick={() => setUnitSubTab('branches')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    unitSubTab === 'branches'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Cabang ({tree.branches.length})
                </button>
              </div>
              <OrganizationMasterPanels
                section={unitSubTab}
                tree={tree}
                employees={employees}
                officeLocations={offices}
                onChanged={handleChanged}
                onError={handleError}
              />
            </div>
          ) : activeTab === 'depts_positions' ? (
            <div className="space-y-4">
              <div
                role="group"
                aria-label="Sub-bagian departemen, job grade, dan posisi"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
              >
                {(
                  [
                    { id: 'departments', label: `Departemen (${tree.departments.length})` },
                    { id: 'grades', label: `Job Grade (${tree.job_grades.length})` },
                    { id: 'positions', label: `Posisi Jabatan (${tree.job_positions.length})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={deptSubTab === item.id}
                    onClick={() => setDeptSubTab(item.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      deptSubTab === item.id
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <OrganizationMasterPanels
                section={deptSubTab}
                tree={tree}
                employees={employees}
                officeLocations={offices}
                onChanged={handleChanged}
                onError={handleError}
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div
                role="group"
                aria-label="Sub-bagian penugasan karyawan dan garis pelaporan"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
              >
                <button
                  type="button"
                  aria-pressed={assignSubTab === 'assignments'}
                  onClick={() => setAssignSubTab('assignments')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    assignSubTab === 'assignments'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Penugasan Karyawan
                </button>
                <button
                  type="button"
                  aria-pressed={assignSubTab === 'reporting'}
                  onClick={() => setAssignSubTab('reporting')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    assignSubTab === 'reporting'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Garis Pelaporan
                </button>
              </div>
              <EmployeeAssignmentsPanel
                mode={assignSubTab}
                tree={tree}
                employees={employees}
                onChanged={handleChanged}
                onError={handleError}
              />
            </div>
          )
        ) : null}
      </div>
    </AppShell>
  );
}
