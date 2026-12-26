import * as React from 'react';
import { Plus, Search, X } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { assignEmployeeLeavePolicy } from '@/features/leaves/employeeLeavePolicyService';
import { employeePolicyAssignmentSchema } from '@/features/leaves/leavePolicySchemas';
import { formatDateID } from '@/lib/format';
import type {
  Department,
  Employee,
  EmployeeLeavePolicyAssignment,
  LeavePolicy,
} from '@/types/domain';

interface EmployeeAssignmentsPanelProps {
  assignments: EmployeeLeavePolicyAssignment[];
  employees: Employee[];
  policies: LeavePolicy[];
  departments: Department[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function EmployeeAssignmentsPanel({
  assignments,
  employees,
  policies,
  departments,
  loading,
  onRefresh,
}: EmployeeAssignmentsPanelProps) {
  const [search, setSearch] = React.useState('');
  const [deptFilter, setDeptFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'active' | 'inactive'>('all');

  const [modalOpen, setModalOpen] = React.useState(false);
  const [employeeId, setEmployeeId] = React.useState('');
  const [policyId, setPolicyId] = React.useState('');
  const [effectiveFrom, setEffectiveFrom] = React.useState('2026-01-01');
  const [effectiveTo, setEffectiveTo] = React.useState('');

  const [formError, setFormError] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const activePolicies = React.useMemo(() => policies.filter((p) => p.is_active), [policies]);
  const activeEmployees = React.useMemo(() => employees.filter((e) => e.status === 'active'), [employees]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return assignments.filter((a) => {
      if (deptFilter && a.employee?.department_id !== deptFilter) return false;
      if (statusFilter !== 'all' && a.employee?.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (a.employee?.employee_code ?? '').toLowerCase().includes(q) ||
        (a.employee?.full_name ?? '').toLowerCase().includes(q) ||
        (a.policy?.policy_code ?? '').toLowerCase().includes(q)
      );
    });
  }, [assignments, search, deptFilter, statusFilter]);

  const openModal = () => {
    setEmployeeId(activeEmployees[0]?.id ?? '');
    setPolicyId(activePolicies[0]?.id ?? '');
    setEffectiveFrom(activePolicies[0]?.effective_from ?? '2026-01-01');
    setEffectiveTo(activePolicies[0]?.effective_to ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setToastMsg(null);

    const parsed = employeePolicyAssignmentSchema.safeParse({
      employee_id: employeeId,
      policy_id: policyId,
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Data penugasan tidak valid.');
      return;
    }

    setSubmitting(true);
    try {
      await assignEmployeeLeavePolicy(parsed.data);
      setToastMsg('Kebijakan cuti berhasil ditugaskan ke karyawan.');
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menugaskan kebijakan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari NIK atau nama karyawan…"
              className="pl-9"
              aria-label="Cari penugasan karyawan"
            />
          </div>
          <select
            id="leave-assign-dept-filter"
            name="leave_assignment_department_filter"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter departemen"
            className="h-9 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="">Semua Departemen</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            id="leave-assign-status-filter"
            name="leave_assignment_status_filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            aria-label="Filter status karyawan"
            className="h-9 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        </div>

        <Button onClick={openModal}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Tugaskan Kebijakan
        </Button>
      </div>

      {toastMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
        >
          {toastMsg}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Karyawan</th>
              <th className="px-4 py-3">Jenis Cuti</th>
              <th className="px-4 py-3">Kebijakan & Versi</th>
              <th className="px-4 py-3">Masa Berlaku</th>
              <th className="px-4 py-3">Status Karyawan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  Memuat penugasan kebijakan karyawan…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  Belum ada penugasan kebijakan yang sesuai.
                </td>
              </tr>
            ) : (
              filtered.map((a) => (
                <tr key={a.id} className="hover:bg-secondary/20">
                  <td className="px-4 py-3">
                    <div className="font-medium text-foreground">
                      {a.employee?.full_name ?? a.employee_id}
                    </div>
                    <div className="text-xs text-muted-foreground">{a.employee?.employee_code}</div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {a.leave_type?.name ?? a.leave_type_id}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">
                    {a.policy?.policy_code} v{a.policy?.version}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {formatDateID(a.effective_from)} –{' '}
                    {a.effective_to ? formatDateID(a.effective_to) : 'Seterusnya'}
                  </td>
                  <td className="px-4 py-3">
                    <StatusChip
                      label={a.employee?.status === 'active' ? 'Aktif' : 'Nonaktif'}
                      tone={a.employee?.status === 'active' ? 'success' : 'neutral'}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tugaskan kebijakan cuti karyawan"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">
                Tugaskan Kebijakan Cuti Karyawan
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                aria-label="Tutup modal penugasan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {formError}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="assign-emp" className="text-xs font-medium text-foreground">
                  Karyawan
                </label>
                <select
                  id="assign-emp"
                  name="assign_emp"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employee_code} · {emp.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="assign-pol" className="text-xs font-medium text-foreground">
                  Versi Kebijakan
                </label>
                <select
                  id="assign-pol"
                  name="assign_pol"
                  value={policyId}
                  onChange={(e) => setPolicyId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  {activePolicies.map((pol) => (
                    <option key={pol.id} value={pol.id}>
                      {pol.policy_code} v{pol.version} — {pol.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="assign-from" className="text-xs font-medium text-foreground">
                    Efektif Dari
                  </label>
                  <Input
                    id="assign-from"
                    type="date"
                    value={effectiveFrom}
                    onChange={(e) => setEffectiveFrom(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="assign-to" className="text-xs font-medium text-foreground">
                    Efektif Sampai (opsional)
                  </label>
                  <Input
                    id="assign-to"
                    type="date"
                    value={effectiveTo}
                    onChange={(e) => setEffectiveTo(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                  disabled={submitting}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Menyimpan…' : 'Simpan Penugasan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
