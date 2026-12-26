import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import type { Department } from '@/types/domain';

interface DepartmentsDirectoryTabProps {
  departments: Department[];
  onEditDepartment: (dept: Department) => void;
}

export function DepartmentsDirectoryTab({
  departments,
  onEditDepartment,
}: DepartmentsDirectoryTabProps) {
  return (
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
                      onClick={() => onEditDepartment(dept)}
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
  );
}
