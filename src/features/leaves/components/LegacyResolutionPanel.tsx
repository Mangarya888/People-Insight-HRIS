import * as React from 'react';
import { Button } from '@/components/ui/button';
import { attachLeavePolicySnapshot } from '@/features/leaves/leaveOperationsService';
import { formatDateID } from '@/lib/format';
import type {
  EmployeeLeavePolicyAssignment,
  LeaveRequest,
  LeaveTypeConfig,
} from '@/types/domain';

interface LegacyResolutionPanelProps {
  leaves: LeaveRequest[];
  leaveTypes: LeaveTypeConfig[];
  assignments: EmployeeLeavePolicyAssignment[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function LegacyResolutionPanel({
  leaves,
  leaveTypes,
  assignments,
  loading,
  onRefresh,
}: LegacyResolutionPanelProps) {
  const [selectedAssignmentByLeave, setSelectedAssignmentByLeave] = React.useState<
    Record<string, string>
  >({});
  const [submittingId, setSubmittingId] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const deductsCodeSet = React.useMemo(
    () => new Set(leaveTypes.filter((lt) => lt.deducts_balance).map((lt) => lt.code)),
    [leaveTypes],
  );

  const legacyPending = React.useMemo(
    () =>
      leaves.filter(
        (lv) =>
          lv.status === 'pending' &&
          !lv.policy_id &&
          deductsCodeSet.has(lv.leave_type),
      ),
    [leaves, deductsCodeSet],
  );

  const handleAttach = async (leaveId: string) => {
    const assignId = selectedAssignmentByLeave[leaveId];
    if (!assignId) {
      setErrorMsg('Pilih penugasan kebijakan historis terlebih dahulu.');
      return;
    }

    setErrorMsg(null);
    setToastMsg(null);
    setSubmittingId(leaveId);
    try {
      await attachLeavePolicySnapshot({
        leave_id: leaveId,
        employee_leave_policy_id: assignId,
      });
      setToastMsg('Snapshot kebijakan berhasil dikaitkan ke pengajuan legacy.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengaitkan snapshot kebijakan.');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Pengajuan izin berstatus `pending` dari periode sebelum migrasi 0007 yang belum memiliki
        snapshot kebijakan (`policy_id`). HR wajib memilih penugasan kebijakan historis yang sesuai
        secara eksplisit sebelum menyetujui final.
      </p>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2.5 text-sm text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : null}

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
              <th className="px-4 py-3">Jenis & Tanggal</th>
              <th className="px-4 py-3">Pilih Penugasan Kebijakan Historis</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                  Memuat daftar pengajuan legacy…
                </td>
              </tr>
            ) : legacyPending.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                  Tidak ada pengajuan pending yang membutuhkan resolusi snapshot kebijakan.
                </td>
              </tr>
            ) : (
              legacyPending.map((lv) => {
                const candidateAssignments = assignments.filter(
                  (a) =>
                    a.employee_id === lv.employee_id &&
                    a.leave_type?.code === lv.leave_type,
                );
                return (
                  <tr key={lv.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">
                        {lv.employee?.full_name ?? lv.employee_id}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {lv.employee?.employee_code}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      <div>{lv.leave_type}</div>
                      <div className="text-xs">
                        {formatDateID(lv.start_date)} – {formatDateID(lv.end_date)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        id={`legacy-assign-${lv.id}`}
                        name={`legacy_assignment_${lv.id}`}
                        aria-label={`Pilih kebijakan untuk ${lv.employee?.full_name ?? lv.id}`}
                        value={selectedAssignmentByLeave[lv.id] ?? ''}
                        onChange={(e) =>
                          setSelectedAssignmentByLeave((prev) => ({
                            ...prev,
                            [lv.id]: e.target.value,
                          }))
                        }
                        className="h-9 w-full max-w-xs rounded-lg border border-input bg-card px-3 text-xs text-foreground"
                      >
                        <option value="">-- Pilih penugasan historis --</option>
                        {candidateAssignments.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.policy?.policy_code} v{a.policy?.version} (
                            {formatDateID(a.effective_from)}–
                            {a.effective_to ? formatDateID(a.effective_to) : '∞'})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        onClick={() => void handleAttach(lv.id)}
                        disabled={submittingId === lv.id}
                      >
                        {submittingId === lv.id ? 'Mengaitkan…' : 'Kaitkan Snapshot'}
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
