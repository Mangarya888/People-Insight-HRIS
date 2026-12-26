import * as React from 'react';
import { Inbox } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { APPROVAL_MODULE_LABELS } from '@/features/approvals/approvalEngineService';
import type {
  QueueDomain,
  ReviewModalState,
} from '@/features/approvals/components/delegatedApprovalsTypes';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { ApprovalInboxItem } from '@/types/domain';

interface EnterpriseApprovalInboxTabProps {
  engineInbox: ApprovalInboxItem[];
  activeTimezone: string;
  onOpenTimeline: (domain: QueueDomain, id: string) => void;
  onOpenReview: (modal: ReviewModalState) => void;
}

export function EnterpriseApprovalInboxTab({
  engineInbox,
  activeTimezone,
  onOpenTimeline,
  onOpenReview,
}: EnterpriseApprovalInboxTabProps) {
  const [inboxFilter, setInboxFilter] = React.useState<'all' | 'delegated' | 'overdue'>('all');

  const filteredItems = engineInbox.filter((item) =>
    inboxFilter === 'delegated'
      ? Boolean(item.via_delegation_id)
      : inboxFilter === 'overdue'
        ? item.is_overdue
        : true,
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'all', label: `Semua (${engineInbox.length})` },
            {
              id: 'delegated',
              label: `Via Delegasi (${engineInbox.filter((i) => Boolean(i.via_delegation_id)).length})`,
            },
            {
              id: 'overdue',
              label: `Melewati SLA (${engineInbox.filter((i) => i.is_overdue).length})`,
            },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setInboxFilter(f.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              inboxFilter === f.id
                ? 'bg-primary text-white'
                : 'border border-border bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {filteredItems.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="Kotak masuk persetujuan kosong"
          description="Belum ada tugas persetujuan yang menunggu tindakan Anda saat ini."
        />
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => (
            <div
              key={`${item.instance_id}-${item.step_id}`}
              className="rounded-[10px] border border-border bg-card p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      {APPROVAL_MODULE_LABELS[item.module_type]} · {item.requester_name} (
                      {item.requester_code})
                    </p>
                    {item.department_name ? (
                      <span className="text-xs text-muted-foreground">
                        · {item.department_name}
                      </span>
                    ) : null}
                    {item.via_delegation_id ? (
                      <span className="rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                        Via Delegasi
                      </span>
                    ) : null}
                    {item.is_overdue ? <StatusChip label="Melewati SLA" tone="danger" /> : null}
                  </div>
                  <p className="text-xs text-foreground">
                    {item.workflow_name} (v{item.workflow_version}) · Tahap {item.step_order}:{' '}
                    {item.step_name} ({item.approval_mode.toUpperCase()})
                  </p>
                  {item.current_step_due_at ? (
                    <p className="text-xs text-muted-foreground">
                      Batas SLA: {formatDateID(item.current_step_due_at)}{' '}
                      {formatTimeInTimezone(item.current_step_due_at, activeTimezone)}
                    </p>
                  ) : null}
                </div>
                <StatusChip label={item.overall_status} tone="warning" />
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenTimeline('engine', item.instance_id)}
                >
                  Lihat linimasa
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    onOpenReview({
                      domain: 'engine',
                      id: item.instance_id,
                      stepId: item.step_id,
                      employeeName: item.requester_name,
                      decision: 'approved',
                    })
                  }
                >
                  Setujui
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onOpenReview({
                      domain: 'engine',
                      id: item.instance_id,
                      stepId: item.step_id,
                      employeeName: item.requester_name,
                      decision: 'returned',
                    })
                  }
                >
                  Kembalikan
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() =>
                    onOpenReview({
                      domain: 'engine',
                      id: item.instance_id,
                      stepId: item.step_id,
                      employeeName: item.requester_name,
                      decision: 'rejected',
                    })
                  }
                >
                  Tolak
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
