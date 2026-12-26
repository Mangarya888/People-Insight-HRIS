import { Network, UsersRound } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { MetricCard } from '@/components/common/MetricCard';
import { StatusChip } from '@/components/common/StatusChip';
import type {
  HierarchicalDepartment,
  OrganizationTreeResponse,
} from '@/types/domain';

interface OrganizationHierarchyPanelProps {
  tree: OrganizationTreeResponse;
}

function buildDepartmentChildrenMap(departments: HierarchicalDepartment[]) {
  const byParent = new Map<string, HierarchicalDepartment[]>();
  const validIds = new Set(departments.map((d) => d.id));

  for (const dept of departments) {
    const parentKey =
      dept.parent_department_id && validIds.has(dept.parent_department_id)
        ? dept.parent_department_id
        : 'ROOT';
    const existing = byParent.get(parentKey) ?? [];
    existing.push(dept);
    byParent.set(parentKey, existing);
  }
  return byParent;
}

function DepartmentTreeNodes({
  parentId,
  depth,
  byParent,
  visited,
}: {
  parentId: string;
  depth: number;
  byParent: Map<string, HierarchicalDepartment[]>;
  visited: Set<string>;
}) {
  const children = byParent.get(parentId) ?? [];
  if (children.length === 0) return null;

  return (
    <ul className={depth === 0 ? 'space-y-2' : 'mt-2 space-y-2 border-l border-border pl-4'}>
      {children.map((dept) => {
        if (visited.has(dept.id)) return null;
        const nextVisited = new Set(visited);
        nextVisited.add(dept.id);

        return (
          <li key={dept.id} className="rounded-[8px] border border-border bg-secondary/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-xs text-[var(--muted-foreground)]">
                  {dept.code}
                </span>{' '}
                <span className="text-sm font-medium text-foreground">{dept.name}</span>
                {dept.head_name && (
                  <span className="ml-2 text-xs text-[var(--muted-foreground)]">
                    · Kepala: {dept.head_name}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--muted-foreground)]">
                  {dept.active_assignment_count ?? 0} penugasan aktif
                </span>
                <StatusChip
                  label={dept.is_active ? 'Aktif' : 'Nonaktif'}
                  tone={dept.is_active ? 'success' : 'neutral'}
                />
              </div>
            </div>
            <DepartmentTreeNodes
              parentId={dept.id}
              depth={depth + 1}
              byParent={byParent}
              visited={nextVisited}
            />
          </li>
        );
      })}
    </ul>
  );
}

export function OrganizationHierarchyPanel({ tree }: OrganizationHierarchyPanelProps) {
  const byParent = buildDepartmentChildrenMap(tree.departments);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <MetricCard
          label="Unit bisnis aktif"
          value={String(tree.summary.total_business_units)}
        />
        <MetricCard
          label="Cabang aktif"
          value={String(tree.summary.total_branches)}
        />
        <MetricCard
          label="Departemen aktif"
          value={String(tree.summary.total_departments)}
        />
        <MetricCard
          label="Posisi jabatan"
          value={String(tree.summary.total_positions)}
        />
        <MetricCard
          label="Penugasan aktif"
          value={String(tree.summary.total_active_assignments)}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-[12px] border border-border bg-white p-4">
          <h3 className="text-sm font-semibold text-foreground">
            Struktur Hierarki Departemen
          </h3>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
            Susunan induk-anak departemen beserta kepala unit dan jumlah penugasan aktif.
          </p>
          <div className="mt-4">
            {tree.departments.length === 0 ? (
              <EmptyState
                compact
                icon={Network}
                title="Belum ada departemen terdaftar"
                description="Tambahkan departemen melalui tab Departemen untuk mulai membentuk hierarki organisasi."
              />
            ) : (
              <DepartmentTreeNodes
                parentId="ROOT"
                depth={0}
                byParent={byParent}
                visited={new Set()}
              />
            )}
          </div>
        </div>

        <div className="rounded-[12px] border border-border bg-white p-4">
          <h3 className="text-sm font-semibold text-foreground">
            Peta Garis Pelaporan Aktif
          </h3>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
            Hubungan pelaporan solid (struktural utama) dan dotted (proyek/matriks) tanpa menampilkan PII sensitif.
          </p>
          <div className="mt-4">
            {tree.reporting_lines.length === 0 ? (
              <EmptyState
                compact
                icon={UsersRound}
                title="Belum ada garis pelaporan aktif"
                description="Tetapkan hubungan atasan langsung atau matriks melalui tab Garis Pelaporan."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-1.5 pr-3">Karyawan</th>
                      <th className="py-1.5 pr-3">Atasan</th>
                      <th className="py-1.5 pr-3">Jenis</th>
                      <th className="py-1.5">Berlaku</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tree.reporting_lines.map((rl) => (
                      <tr key={rl.id} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-medium">
                          {rl.employee_code} · {rl.employee_name}
                        </td>
                        <td className="py-1.5 pr-3">
                          {rl.manager_code} · {rl.manager_name}
                        </td>
                        <td className="py-1.5 pr-3">
                          <StatusChip
                            label={rl.line_type === 'solid' ? 'Solid' : 'Dotted'}
                            tone={rl.line_type === 'solid' ? 'success' : 'info'}
                          />
                        </td>
                        <td className="py-1.5 font-mono">
                          {rl.effective_from}
                          {rl.effective_to ? ` s.d. ${rl.effective_to}` : ' —'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
