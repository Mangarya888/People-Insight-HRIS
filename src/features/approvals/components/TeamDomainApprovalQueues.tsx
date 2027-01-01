import { AlertTriangle, CalendarDays, FileCheck2, Hourglass } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import {
  countSameDepartmentLeaveOverlaps,
  INBOX_CORRECTION_TYPE_LABELS,
  INBOX_LEAVE_TYPE_LABELS,
  type QueueDomain,
  type ReviewModalState,
} from '@/features/approvals/components/delegatedApprovalsTypes';
import { getLeaveDisplayStatus } from '@/features/leaves/leaveService';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type {
  ManagerAttendanceCorrection,
  ManagerLeaveRequest,
  ManagerOvertimeRequest,
} from '@/types/domain';

interface TeamDomainApprovalQueuesProps {
  domain: 'leave' | 'overtime' | 'correction';
  currentEmployeeId: string | null;
  activeTimezone: string;
  leaveQueue: ManagerLeaveRequest[];
  overtimeQueue: ManagerOvertimeRequest[];
  correctionQueue: ManagerAttendanceCorrection[];
  isDelegatedDomain: (permCode: string) => boolean;
  onOpenTimeline: (domain: QueueDomain, id: string) => void;
  onOpenReview: (modal: ReviewModalState) => void;
}

export function TeamDomainApprovalQueues({
  domain,
  currentEmployeeId,
  activeTimezone,
  leaveQueue,
  overtimeQueue,
  correctionQueue,
  isDelegatedDomain,
  onOpenTimeline,
  onOpenReview,
}: TeamDomainApprovalQueuesProps) {
  if (domain === 'leave') {
    if (leaveQueue.length === 0) {
      return (
        <EmptyState
          icon={CalendarDays}
          title="Tidak ada antrean izin & cuti"
          description="Belum ada pengajuan izin atau cuti tim maupun delegasi untuk ditinjau."
        />
      );
    }
    return (
      <div className="space-y-3">
        {leaveQueue.map((item) => {
          const st = getLeaveDisplayStatus(item.status, item.approval_stage);
          const isSelf = currentEmployeeId === item.employee_id;
          const actionable =
            !isSelf && item.status === 'pending' && item.approval_stage === 'manager';
          const overlapCount = countSameDepartmentLeaveOverlaps(item, leaveQueue);
          return (
            <div
              key={item.id}
              className="rounded-[10px] border border-border bg-card p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      {item.full_name} ({item.employee_code})
                    </p>
                    {isDelegatedDomain('leave.approve') ? (
                      <span className="rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                        Delegasi / Atasan
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-foreground">
                    {INBOX_LEAVE_TYPE_LABELS[item.leave_type] ?? item.leave_type} ·{' '}
                    {formatDateID(item.start_date)} – {formatDateID(item.end_date)}
                  </p>
                  <p className="text-xs text-muted-foreground">{item.reason}</p>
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
                </div>
                <StatusChip label={st.label} tone={st.tone} />
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenTimeline('leave', item.id)}
                >
                  Lihat linimasa
                </Button>
                {actionable ? (
                  <>
                    <Button
                      size="sm"
                      onClick={() =>
                        onOpenReview({
                          domain: 'leave',
                          id: item.id,
                          employeeName: item.full_name,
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
                          domain: 'leave',
                          id: item.id,
                          employeeName: item.full_name,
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
                          domain: 'leave',
                          id: item.id,
                          employeeName: item.full_name,
                          decision: 'rejected',
                          ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
                        })
                      }
                    >
                      Tolak
                    </Button>
                  </>
                ) : isSelf ? (
                  <span className="text-xs text-muted-foreground">
                    Self-approval tidak diizinkan.
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (domain === 'overtime') {
    if (overtimeQueue.length === 0) {
      return (
        <EmptyState
          icon={Hourglass}
          title="Tidak ada antrean lembur"
          description="Belum ada pengajuan lembur tim maupun delegasi untuk ditinjau."
        />
      );
    }
    return (
      <div className="space-y-3">
        {overtimeQueue.map((item) => {
          const st = getLeaveDisplayStatus(item.status, item.approval_stage);
          const isSelf = currentEmployeeId === item.employee_id;
          const actionable =
            !isSelf && item.status === 'pending' && item.approval_stage === 'manager';
          return (
            <div
              key={item.id}
              className="rounded-[10px] border border-border bg-card p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      {item.full_name} ({item.employee_code})
                    </p>
                    {isDelegatedDomain('overtime.approve') ? (
                      <span className="rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                        Delegasi / Atasan
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-foreground">
                    {formatDateID(item.work_date)} ·{' '}
                    {formatTimeInTimezone(item.requested_start_at, activeTimezone)} –{' '}
                    {formatTimeInTimezone(item.requested_end_at, activeTimezone)} (
                    {item.estimated_minutes} mnt)
                  </p>
                  <p className="text-xs text-muted-foreground">{item.reason}</p>
                </div>
                <StatusChip label={st.label} tone={st.tone} />
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenTimeline('overtime', item.id)}
                >
                  Lihat linimasa
                </Button>
                {actionable ? (
                  <>
                    <Button
                      size="sm"
                      onClick={() =>
                        onOpenReview({
                          domain: 'overtime',
                          id: item.id,
                          employeeName: item.full_name,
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
                          domain: 'overtime',
                          id: item.id,
                          employeeName: item.full_name,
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
                          domain: 'overtime',
                          id: item.id,
                          employeeName: item.full_name,
                          decision: 'rejected',
                          ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
                        })
                      }
                    >
                      Tolak
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (correctionQueue.length === 0) {
    return (
      <EmptyState
        icon={FileCheck2}
        title="Tidak ada antrean koreksi absensi"
        description="Belum ada pengajuan koreksi absensi tim maupun delegasi untuk ditinjau."
      />
    );
  }

  return (
    <div className="space-y-3">
      {correctionQueue.map((item) => {
        const st = getLeaveDisplayStatus(item.status, item.approval_stage);
        const isSelf = currentEmployeeId === item.employee_id;
        const actionable =
          !isSelf && item.status === 'pending' && item.approval_stage === 'manager';
        return (
          <div
            key={item.id}
            className="rounded-[10px] border border-border bg-card p-4 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    {item.full_name} ({item.employee_code})
                  </p>
                  {isDelegatedDomain('attendance.approve') ? (
                    <span className="rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                      Delegasi / Atasan
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-foreground">
                  {formatDateID(item.work_date)} ·{' '}
                  {INBOX_CORRECTION_TYPE_LABELS[item.correction_type] ?? item.correction_type}
                </p>
                <p className="text-xs text-muted-foreground">{item.reason}</p>
              </div>
              <StatusChip label={st.label} tone={st.tone} />
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenTimeline('correction', item.id)}
              >
                Lihat linimasa
              </Button>
              {actionable ? (
                <>
                  <Button
                    size="sm"
                    onClick={() =>
                      onOpenReview({
                        domain: 'correction',
                        id: item.id,
                        employeeName: item.full_name,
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
                        domain: 'correction',
                        id: item.id,
                        employeeName: item.full_name,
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
                        domain: 'correction',
                        id: item.id,
                        employeeName: item.full_name,
                        decision: 'rejected',
                        ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
                      })
                    }
                  >
                    Tolak
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
