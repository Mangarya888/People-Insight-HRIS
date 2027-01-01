import * as React from 'react';
import { AlertTriangle, Check, Inbox } from 'lucide-react';
import { BulkApprovalBar } from '@/components/common/BulkApprovalBar';
import { EmptyState } from '@/components/common/EmptyState';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { APPROVAL_MODULE_LABELS } from '@/features/approvals/approvalEngineService';
import {
  countLeaveWorkingDaysIso,
  countSameDepartmentLeaveOverlaps,
  INBOX_CORRECTION_TYPE_LABELS,
  INBOX_LEAVE_TYPE_LABELS,
  type LeaveWithOptionalMeta,
  type QueueDomain,
  type ReviewModalState,
} from '@/features/approvals/components/delegatedApprovalsTypes';
import type { BulkApprovalProgress, BulkApprovalResult } from '@/lib/bulkApproval';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type {
  ApprovalInboxItem,
  ManagerAttendanceCorrection,
  ManagerLeaveRequest,
  ManagerOvertimeRequest,
} from '@/types/domain';

interface EnterpriseApprovalInboxTabProps {
  engineInbox: ApprovalInboxItem[];
  activeTimezone: string;
  leaveQueue?: ManagerLeaveRequest[];
  overtimeQueue?: ManagerOvertimeRequest[];
  correctionQueue?: ManagerAttendanceCorrection[];
  quickApprovingKey?: string | null;
  onQuickApprove?: (item: ApprovalInboxItem) => Promise<void> | void;
  onBulkReview?: (input: {
    items: ApprovalInboxItem[];
    decision: 'approved' | 'rejected';
    note?: string;
    onProgress: (progress: BulkApprovalProgress) => void;
  }) => Promise<BulkApprovalResult<ApprovalInboxItem>>;
  onBulkDone?: (
    result: BulkApprovalResult<unknown>,
    decision: 'approved' | 'rejected',
  ) => Promise<void> | void;
  onOpenTimeline: (domain: QueueDomain, id: string) => void;
  onOpenReview: (modal: ReviewModalState) => void;
}

function makeItemKey(item: ApprovalInboxItem): string {
  return `${item.instance_id}:${item.step_id}`;
}

export function EnterpriseApprovalInboxTab({
  engineInbox,
  activeTimezone,
  leaveQueue = [],
  overtimeQueue = [],
  correctionQueue = [],
  quickApprovingKey = null,
  onQuickApprove,
  onBulkReview,
  onBulkDone,
  onOpenTimeline,
  onOpenReview,
}: EnterpriseApprovalInboxTabProps) {
  const [inboxFilter, setInboxFilter] = React.useState<'all' | 'delegated' | 'overdue'>('all');
  const [selectedKeys, setSelectedKeys] = React.useState<Set<string>>(() => new Set());

  const leaveById = React.useMemo(
    () => new Map(leaveQueue.map((lv) => [lv.id, lv as LeaveWithOptionalMeta])),
    [leaveQueue],
  );
  const overtimeById = React.useMemo(
    () => new Map(overtimeQueue.map((ot) => [ot.id, ot])),
    [overtimeQueue],
  );
  const correctionById = React.useMemo(
    () => new Map(correctionQueue.map((c) => [c.id, c])),
    [correctionQueue],
  );

  const { deptByLeaveId, deptByEmployeeCode } = React.useMemo(() => {
    const byLeave = new Map<string, string>();
    const byCode = new Map<string, string>();
    for (const item of engineInbox) {
      const dept = item.department_id ?? item.department_name ?? null;
      if (!dept) continue;
      if (item.module_type === 'leave') {
        byLeave.set(item.entity_id, dept);
      }
      if (item.requester_code) {
        byCode.set(item.requester_code, dept);
      }
    }
    return { deptByLeaveId: byLeave, deptByEmployeeCode: byCode };
  }, [engineInbox]);

  const filteredItems = React.useMemo(
    () =>
      engineInbox.filter((item) =>
        inboxFilter === 'delegated'
          ? Boolean(item.via_delegation_id)
          : inboxFilter === 'overdue'
            ? item.is_overdue
            : true,
      ),
    [engineInbox, inboxFilter],
  );

  React.useEffect(() => {
    const valid = new Set(engineInbox.map(makeItemKey));
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (valid.has(k)) {
          next.add(k);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [engineInbox]);

  const visibleKeys = React.useMemo(() => filteredItems.map(makeItemKey), [filteredItems]);
  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every((key) => selectedKeys.has(key));

  const toggleSelectAll = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const k of visibleKeys) next.delete(k);
      } else {
        for (const k of visibleKeys) next.add(k);
      }
      return next;
    });
  };

  const toggleOne = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const selectedItems = React.useMemo(
    () => engineInbox.filter((item) => selectedKeys.has(makeItemKey(item))),
    [engineInbox, selectedKeys],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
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

        {onBulkReview && filteredItems.length > 0 ? (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={toggleSelectAll}
              aria-label="Pilih semua pengajuan kotak masuk"
              className="h-4 w-4 rounded border-border accent-[var(--primary)]"
            />
            <span>Pilih semua ({filteredItems.length})</span>
          </label>
        ) : null}
      </div>

      {onBulkReview ? (
        <BulkApprovalBar
          selectedCount={selectedItems.length}
          itemLabel="pengajuan tim"
          onClearSelection={() => setSelectedKeys(new Set())}
          onConfirmBulk={({ decision, note, onProgress }) =>
            onBulkReview({ items: selectedItems, decision, note, onProgress })
          }
          onDone={async (res, decision) => {
            setSelectedKeys(new Set());
            await onBulkDone?.(res, decision);
          }}
        />
      ) : null}

      {filteredItems.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="Kotak masuk persetujuan kosong"
          description="Belum ada tugas persetujuan yang menunggu tindakan Anda saat ini."
        />
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const key = makeItemKey(item);
            const matchedLeave =
              item.module_type === 'leave' ? (leaveById.get(item.entity_id) ?? null) : null;
            const matchedOvertime =
              item.module_type === 'overtime' ? (overtimeById.get(item.entity_id) ?? null) : null;
            const matchedCorrection =
              item.module_type === 'attendance_correction'
                ? (correctionById.get(item.entity_id) ?? null)
                : null;

            const overlapCount = matchedLeave
              ? countSameDepartmentLeaveOverlaps(
                  matchedLeave,
                  leaveQueue as LeaveWithOptionalMeta[],
                  deptByLeaveId,
                  deptByEmployeeCode,
                )
              : 0;
            const isQuickApproving = quickApprovingKey === key;

            return (
              <div
                key={key}
                className="rounded-[10px] border border-border bg-card p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {onBulkReview ? (
                      <input
                        type="checkbox"
                        checked={selectedKeys.has(key)}
                        onChange={() => toggleOne(key)}
                        aria-label={`Pilih pengajuan ${item.requester_name}`}
                        className="mt-1 h-4 w-4 shrink-0 rounded border-border accent-[var(--primary)]"
                      />
                    ) : null}
                    <div className="space-y-1.5 min-w-0 flex-1">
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

                      {/* Hydrated domain payload details (dates, type/hours, reason, balance) */}
                      {matchedLeave ? (
                        <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs space-y-1">
                          <p className="font-medium text-foreground tabular-nums">
                            {INBOX_LEAVE_TYPE_LABELS[matchedLeave.leave_type] ??
                              matchedLeave.leave_type}{' '}
                            · {formatDateID(matchedLeave.start_date)} –{' '}
                            {formatDateID(matchedLeave.end_date)} (
                            {countLeaveWorkingDaysIso(
                              matchedLeave.start_date,
                              matchedLeave.end_date,
                            )}{' '}
                            hari kerja)
                            {typeof matchedLeave.remaining_balance === 'number'
                              ? ` · Sisa saldo: ${matchedLeave.remaining_balance} hari`
                              : ''}
                          </p>
                          <p className="text-muted-foreground">{matchedLeave.reason}</p>
                        </div>
                      ) : matchedOvertime ? (
                        <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs space-y-1">
                          <p className="font-medium text-foreground tabular-nums">
                            {formatDateID(matchedOvertime.work_date)} ·{' '}
                            {formatTimeInTimezone(
                              matchedOvertime.requested_start_at,
                              activeTimezone,
                            )}{' '}
                            –{' '}
                            {formatTimeInTimezone(
                              matchedOvertime.requested_end_at,
                              activeTimezone,
                            )}{' '}
                            ({matchedOvertime.estimated_minutes} mnt)
                          </p>
                          <p className="text-muted-foreground">{matchedOvertime.reason}</p>
                        </div>
                      ) : matchedCorrection ? (
                        <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs space-y-1">
                          <p className="font-medium text-foreground tabular-nums">
                            {formatDateID(matchedCorrection.work_date)} ·{' '}
                            {INBOX_CORRECTION_TYPE_LABELS[matchedCorrection.correction_type] ??
                              matchedCorrection.correction_type}
                          </p>
                          <p className="text-muted-foreground">{matchedCorrection.reason}</p>
                        </div>
                      ) : null}

                      {overlapCount > 0 ? (
                        <div
                          role="status"
                          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-2.5 py-1 text-xs font-medium text-[var(--warning-text)]"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            Bentrok Tim: {overlapCount} rekan se-departemen juga cuti/mengajukan di
                            tanggal ini
                          </span>
                        </div>
                      ) : null}

                      <p className="text-xs text-muted-foreground">
                        {item.workflow_name} (v{item.workflow_version}) · Tahap {item.step_order}:{' '}
                        {item.step_name} ({item.approval_mode.toUpperCase()})
                        {item.current_step_due_at
                          ? ` · Batas SLA: ${formatDateID(item.current_step_due_at)} ${formatTimeInTimezone(item.current_step_due_at, activeTimezone)}`
                          : ''}
                      </p>
                    </div>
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
                  {onQuickApprove ? (
                    <Button
                      size="sm"
                      disabled={isQuickApproving}
                      onClick={() => void onQuickApprove(item)}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      {isQuickApproving ? 'Menyetujui…' : 'Setujui Cepat'}
                    </Button>
                  ) : null}
                  <Button
                    variant={onQuickApprove ? 'outline' : 'default'}
                    size="sm"
                    onClick={() =>
                      onOpenReview({
                        domain: 'engine',
                        id: item.instance_id,
                        stepId: item.step_id,
                        employeeName: item.requester_name,
                        decision: 'approved',
                        ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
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
                        ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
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
                        ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
                      })
                    }
                  >
                    Tolak
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
