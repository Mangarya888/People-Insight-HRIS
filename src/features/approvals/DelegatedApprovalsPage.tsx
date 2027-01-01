import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { PageTabs } from '@/components/common/PageTabs';
import { Button } from '@/components/ui/button';
import {
  getApprovalInstanceHistory,
  getMyApprovalInbox,
  processApprovalAction,
} from '@/features/approvals/approvalEngineService';
import { getMyApprovalHistory } from '@/features/approvals/approvalHistoryService';
import { ActiveDelegationContextCard } from '@/features/approvals/components/ActiveDelegationContextCard';
import { ApprovalDecisionHistoryTab } from '@/features/approvals/components/ApprovalDecisionHistoryTab';
import { DelegatedApprovalModals } from '@/features/approvals/components/DelegatedApprovalModals';
import type {
  QueueDomain,
  ReviewModalState,
} from '@/features/approvals/components/delegatedApprovalsTypes';
import { EnterpriseApprovalInboxTab } from '@/features/approvals/components/EnterpriseApprovalInboxTab';
import { TeamDomainApprovalQueues } from '@/features/approvals/components/TeamDomainApprovalQueues';
import {
  getAttendanceCorrectionLogs,
  getManagerAttendanceCorrections,
  managerReviewAttendanceCorrection,
} from '@/features/attendance/attendanceCorrectionService';
import { useAuth } from '@/features/auth/useAuth';
import {
  getLeaveApprovalLogs,
  getManagerLeaveRequests,
  managerReviewLeaveRequest,
} from '@/features/leaves/leaveService';
import {
  getManagerOvertimeRequests,
  getOvertimeApprovalLogs,
  managerReviewOvertimeRequest,
} from '@/features/overtime/overtimeService';
import { getActiveDelegatedGrants } from '@/features/rbac/usePermission';
import {
  type BulkApprovalProgress,
  formatBulkApprovalSummary,
  makeBulkApprovalIdempotencyKey,
  runBulkApprovalByEmployee,
} from '@/lib/bulkApproval';
import { isOptimisticLockConflictError } from '@/lib/friendlyErrors';
import { getTimezoneShortLabel } from '@/lib/geo';
import { supabase } from '@/lib/supabase';
import type {
  ApprovalInboxItem,
  ApprovalStepDecisionRow,
  AttendanceCorrectionLog,
  LeaveApprovalLog,
  ManagerAttendanceCorrection,
  ManagerLeaveRequest,
  ManagerOvertimeRequest,
  MyApprovalHistoryRow,
  OvertimeApprovalLog,
  PermissionDelegationRow,
} from '@/types/domain';

const VALID_QUEUE_DOMAINS: ReadonlySet<QueueDomain> = new Set([
  'engine',
  'leave',
  'overtime',
  'correction',
  'history',
]);

function parseQueueDomainParam(raw: string | null): QueueDomain | null {
  if (!raw) return null;
  return VALID_QUEUE_DOMAINS.has(raw as QueueDomain) ? (raw as QueueDomain) : null;
}

export function DelegatedApprovalsPage() {
  const {
    context,
    permissions,
    refreshPermissions,
    companies,
    activeCompanyId,
    companySwitchNonce,
  } = useAuth();
  const [searchParams] = useSearchParams();
  const explicitTab = parseQueueDomainParam(searchParams.get('tab'));
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(activeTimezone);

  const [tab, setTab] = React.useState<QueueDomain>(explicitTab ?? 'engine');
  const userSelectedTabRef = React.useRef(false);
  const handleSelectTab = React.useCallback((next: QueueDomain) => {
    userSelectedTabRef.current = true;
    setTab(next);
  }, []);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const [engineInbox, setEngineInbox] = React.useState<ApprovalInboxItem[]>([]);
  const [approvalHistory, setApprovalHistory] = React.useState<MyApprovalHistoryRow[]>([]);
  const [leaveQueue, setLeaveQueue] = React.useState<ManagerLeaveRequest[]>([]);
  const [overtimeQueue, setOvertimeQueue] = React.useState<ManagerOvertimeRequest[]>([]);
  const [correctionQueue, setCorrectionQueue] = React.useState<ManagerAttendanceCorrection[]>([]);
  const [incomingDelegations, setIncomingDelegations] = React.useState<PermissionDelegationRow[]>(
    [],
  );

  const [reviewModal, setReviewModal] = React.useState<ReviewModalState | null>(null);
  const [reviewNote, setReviewNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [quickApprovingKey, setQuickApprovingKey] = React.useState<string | null>(null);

  const [timelineDomain, setTimelineDomain] = React.useState<QueueDomain | null>(null);
  const [timelineLoading, setTimelineLoading] = React.useState(false);
  const [engineLogs, setEngineLogs] = React.useState<ApprovalStepDecisionRow[]>([]);
  const [leaveLogs, setLeaveLogs] = React.useState<LeaveApprovalLog[]>([]);
  const [overtimeLogs, setOvertimeLogs] = React.useState<OvertimeApprovalLog[]>([]);
  const [correctionLogs, setCorrectionLogs] = React.useState<AttendanceCorrectionLog[]>([]);

  const activeDelegatedGrants = React.useMemo(
    () => getActiveDelegatedGrants(permissions),
    [permissions],
  );

  const activeDelegations = React.useMemo(() => {
    const nowIso = new Date().toISOString();
    return incomingDelegations.filter(
      (d) => !d.revoked_at && d.valid_until > nowIso && d.valid_from <= nowIso,
    );
  }, [incomingDelegations]);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const fetchIncomingDelegations = async (): Promise<PermissionDelegationRow[]> => {
        if (!supabase || !context?.user_id) return [];
        let query = supabase
          .from('permission_delegations')
          .select('*')
          .eq('delegate_profile_id', context.user_id)
          .is('revoked_at', null);
        if (activeCompanyId) {
          query = query.eq('company_id', activeCompanyId);
        }
        const { data, error } = await query;
        if (error || !data) return [];
        return data as PermissionDelegationRow[];
      };

      const [inbox, history, leaves, overtimes, corrections, dels] = await Promise.all([
        getMyApprovalInbox().catch(() => [] as ApprovalInboxItem[]),
        getMyApprovalHistory(50).catch(() => [] as MyApprovalHistoryRow[]),
        getManagerLeaveRequests().catch(() => [] as ManagerLeaveRequest[]),
        getManagerOvertimeRequests().catch(() => [] as ManagerOvertimeRequest[]),
        getManagerAttendanceCorrections().catch(() => [] as ManagerAttendanceCorrection[]),
        fetchIncomingDelegations().catch(() => [] as PermissionDelegationRow[]),
      ]);

      setEngineInbox(inbox);
      setApprovalHistory(history);
      setLeaveQueue(leaves);
      setOvertimeQueue(overtimes);
      setCorrectionQueue(corrections);
      setIncomingDelegations(dels);

      if (
        !explicitTab &&
        !userSelectedTabRef.current &&
        inbox.length === 0 &&
        leaves.some((x) => x.status === 'pending' && x.approval_stage === 'manager')
      ) {
        setTab('leave');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat antrean persetujuan tim.');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, context?.user_id, explicitTab]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll, activeCompanyId, companySwitchNonce]);

  const handleRefresh = async () => {
    if (refreshPermissions) {
      await refreshPermissions();
    }
    await loadAll();
  };

  const openTimeline = async (domain: QueueDomain, id: string) => {
    setTimelineDomain(domain);
    setTimelineLoading(true);
    setEngineLogs([]);
    setLeaveLogs([]);
    setOvertimeLogs([]);
    setCorrectionLogs([]);
    try {
      if (domain === 'engine') {
        setEngineLogs(await getApprovalInstanceHistory(id));
      } else if (domain === 'leave') {
        setLeaveLogs(await getLeaveApprovalLogs(id));
      } else if (domain === 'overtime') {
        setOvertimeLogs(await getOvertimeApprovalLogs(id));
      } else {
        setCorrectionLogs(await getAttendanceCorrectionLogs(id));
      }
    } catch {
      // Keep empty timeline on error
    } finally {
      setTimelineLoading(false);
    }
  };

  const handleOpenReview = (modal: ReviewModalState) => {
    setReviewModal(modal);
    setReviewNote('');
    setReviewError(null);
  };

  const handleQuickApprove = async (item: ApprovalInboxItem) => {
    const key = `${item.instance_id}:${item.step_id}`;
    setQuickApprovingKey(key);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await processApprovalAction({
        instanceId: item.instance_id,
        action: 'approved',
        stepId: item.step_id ?? null,
        ...(item.updated_at ? { expectedUpdatedAt: item.updated_at } : {}),
      });
      setSuccessMsg(`Pengajuan ${item.requester_name} berhasil disetujui.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyetujui pengajuan.');
      if (isOptimisticLockConflictError(err)) await loadAll();
    } finally {
      setQuickApprovingKey(null);
    }
  };

  const handleBulkInboxReview = async ({
    items,
    decision,
    note,
    onProgress,
  }: {
    items: ApprovalInboxItem[];
    decision: 'approved' | 'rejected';
    note?: string;
    onProgress: (progress: BulkApprovalProgress) => void;
  }) => {
    const batchNonce = String(Date.now());
    return runBulkApprovalByEmployee<ApprovalInboxItem>(
      items,
      (it) => it.requester_code || it.instance_id,
      (it) => `${it.requester_name} (${it.requester_code})`,
      async (it) => {
        const prefix =
          it.module_type === 'overtime'
            ? 'overtime'
            : it.module_type === 'attendance_correction'
              ? 'correction'
              : 'leave';
        await processApprovalAction({
          instanceId: it.instance_id,
          action: decision,
          note,
          stepId: it.step_id ?? null,
          idempotencyKey: makeBulkApprovalIdempotencyKey(prefix, decision, it.instance_id, batchNonce),
          ...(it.updated_at ? { expectedUpdatedAt: it.updated_at } : {}),
        });
      },
      onProgress,
    );
  };

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewModal) return;
    setReviewError(null);

    if (
      (reviewModal.decision === 'returned' || reviewModal.decision === 'rejected') &&
      reviewNote.trim().length < 3
    ) {
      setReviewError('Catatan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      const opt = reviewModal.expectedUpdatedAt
        ? { expectedUpdatedAt: reviewModal.expectedUpdatedAt }
        : {};
      if (reviewModal.domain === 'engine') {
        await processApprovalAction({
          instanceId: reviewModal.id, action: reviewModal.decision, note: reviewNote, stepId: reviewModal.stepId ?? null, ...opt,
        });
      } else if (reviewModal.domain === 'leave') {
        await managerReviewLeaveRequest({ leaveId: reviewModal.id, decision: reviewModal.decision, note: reviewNote, ...opt });
      } else if (reviewModal.domain === 'overtime') {
        await managerReviewOvertimeRequest({ overtimeId: reviewModal.id, decision: reviewModal.decision, note: reviewNote, ...opt });
      } else {
        await managerReviewAttendanceCorrection({ correctionId: reviewModal.id, decision: reviewModal.decision, note: reviewNote, ...opt });
      }
      setReviewModal(null);
      setReviewNote('');
      setSuccessMsg('Keputusan persetujuan tahap atasan berhasil dicatat.');
      await loadAll();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Gagal memproses keputusan persetujuan.');
      if (isOptimisticLockConflictError(err)) await loadAll();
    } finally {
      setSubmitting(false);
    }
  };

  const pendingLeaveCount = leaveQueue.filter(
    (x) => x.status === 'pending' && x.approval_stage === 'manager',
  ).length;
  const pendingOvertimeCount = overtimeQueue.filter(
    (x) => x.status === 'pending' && x.approval_stage === 'manager',
  ).length;
  const pendingCorrectionCount = correctionQueue.filter(
    (x) => x.status === 'pending' && x.approval_stage === 'manager',
  ).length;

  const isDelegatedDomain = (permCode: string) =>
    activeDelegatedGrants.some((g) => g.permission_code === permCode) ||
    activeDelegations.some((d) => d.delegated_permissions.includes(permCode));

  return (
    <AppShell role="employee" pageTitle="Persetujuan Tim">
      <div className="space-y-5">
        <PageHeader
          title="Persetujuan Tim"
          description="Antrean terpadu persetujuan tahap atasan untuk izin/cuti, lembur, dan koreksi absensi (termasuk delegasi aktif)."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={loading}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Muat ulang
            </Button>
          }
        />

        <ActiveDelegationContextCard
          activeDelegations={activeDelegations}
          activeDelegatedGrants={activeDelegatedGrants}
          activeTimezone={activeTimezone}
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {successMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {successMsg}
          </div>
        ) : null}

        <PageTabs<QueueDomain>
          items={[
            { id: 'engine', label: 'Kotak Masuk Persetujuan', count: engineInbox.length },
            { id: 'leave', label: 'Izin & Cuti', count: pendingLeaveCount },
            { id: 'overtime', label: 'Lembur', count: pendingOvertimeCount },
            { id: 'correction', label: 'Koreksi Absensi', count: pendingCorrectionCount },
            { id: 'history', label: 'Riwayat Keputusan', count: approvalHistory.length },
          ]}
          value={tab}
          onChange={handleSelectTab}
          ariaLabel="Tab persetujuan tim"
        />

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Memuat antrean persetujuan…
          </div>
        ) : tab === 'history' ? (
          <ApprovalDecisionHistoryTab
            approvalHistory={approvalHistory}
            activeTimezone={activeTimezone}
            tzLabel={tzLabel}
            onOpenTimeline={(domain, id) => void openTimeline(domain, id)}
          />
        ) : tab === 'engine' ? (
          <EnterpriseApprovalInboxTab
            engineInbox={engineInbox}
            activeTimezone={activeTimezone}
            leaveQueue={leaveQueue}
            overtimeQueue={overtimeQueue}
            correctionQueue={correctionQueue}
            quickApprovingKey={quickApprovingKey}
            onQuickApprove={handleQuickApprove}
            onBulkReview={handleBulkInboxReview}
            onBulkDone={async (res, decision) => {
              setSuccessMsg(formatBulkApprovalSummary(res, decision, 'pengajuan'));
              await loadAll();
            }}
            onOpenTimeline={(domain, id) => void openTimeline(domain, id)}
            onOpenReview={handleOpenReview}
          />
        ) : (
          <TeamDomainApprovalQueues
            domain={tab}
            currentEmployeeId={context?.employee_id ?? null}
            activeTimezone={activeTimezone}
            leaveQueue={leaveQueue}
            overtimeQueue={overtimeQueue}
            correctionQueue={correctionQueue}
            isDelegatedDomain={isDelegatedDomain}
            onOpenTimeline={(domain, id) => void openTimeline(domain, id)}
            onOpenReview={handleOpenReview}
          />
        )}

        <DelegatedApprovalModals
          reviewModal={reviewModal}
          reviewNote={reviewNote}
          reviewError={reviewError}
          submitting={submitting}
          onChangeReviewNote={setReviewNote}
          onCloseReview={() => setReviewModal(null)}
          onSubmitReview={handleConfirmReview}
          timelineDomain={timelineDomain}
          timelineLoading={timelineLoading}
          engineLogs={engineLogs}
          leaveLogs={leaveLogs}
          overtimeLogs={overtimeLogs}
          correctionLogs={correctionLogs}
          onCloseTimeline={() => setTimelineDomain(null)}
        />
      </div>
    </AppShell>
  );
}
