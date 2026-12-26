import { History } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { APPROVAL_MODULE_LABELS } from '@/features/approvals/approvalEngineService';
import type { QueueDomain } from '@/features/approvals/components/delegatedApprovalsTypes';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { MyApprovalHistoryRow } from '@/types/domain';

interface ApprovalDecisionHistoryTabProps {
  approvalHistory: MyApprovalHistoryRow[];
  activeTimezone: string;
  tzLabel: string;
  onOpenTimeline: (domain: QueueDomain, id: string) => void;
}

export function ApprovalDecisionHistoryTab({
  approvalHistory,
  activeTimezone,
  tzLabel,
  onOpenTimeline,
}: ApprovalDecisionHistoryTabProps) {
  if (approvalHistory.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="Belum ada riwayat keputusan"
        description="Keputusan persetujuan yang Anda proses pada perusahaan aktif akan tercatat di sini."
      />
    );
  }

  return (
    <div className="rounded-[10px] border border-border bg-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead>
            <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
              <th className="p-3">Waktu ({tzLabel})</th>
              <th className="p-3">Modul &amp; Pemohon</th>
              <th className="p-3">Tahap</th>
              <th className="p-3">Aksi &amp; Transisi</th>
              <th className="p-3">Catatan</th>
              <th className="p-3 text-right">Linimasa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {approvalHistory.map((h) => (
              <tr key={h.decision_id}>
                <td className="p-3 text-muted-foreground tabular-nums">
                  {formatDateID(h.created_at)} ·{' '}
                  {formatTimeInTimezone(h.created_at, activeTimezone)}
                </td>
                <td className="p-3">
                  <p className="font-medium text-foreground">
                    {APPROVAL_MODULE_LABELS[h.module_type]} · {h.requester_name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {h.workflow_name} (v{h.workflow_version})
                  </p>
                </td>
                <td className="p-3">
                  Tahap {h.step_order}: {h.step_name}
                  {h.acted_via_delegation_id ? (
                    <span className="ml-1.5 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium">
                      Delegasi
                    </span>
                  ) : null}
                </td>
                <td className="p-3">
                  <StatusChip
                    label={h.action}
                    tone={
                      h.action === 'approved'
                        ? 'success'
                        : h.action === 'rejected'
                          ? 'danger'
                          : 'warning'
                    }
                  />
                  {h.previous_status || h.new_status ? (
                    <span className="block mt-0.5 text-[10px] text-muted-foreground">
                      {h.previous_status ?? '—'} → {h.new_status ?? '—'}
                    </span>
                  ) : null}
                </td>
                <td className="p-3 text-muted-foreground">{h.note ?? '—'}</td>
                <td className="p-3 text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onOpenTimeline('engine', h.instance_id)}
                  >
                    Linimasa
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
