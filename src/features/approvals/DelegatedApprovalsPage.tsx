import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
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

export function DelegatedApprovalsPage() {
  const {
    context,
    permissions,
    refreshPermissions,
    companies,
    activeCompanyId,
    companySwitchNonce,
  } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(activeTimezone);

  const [tab, setTab] = React.useState<QueueDomain>('leave');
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat antrean persetujuan tim.');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, context?.user_id]);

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
      if (reviewModal.domain === 'engine') {
        await processApprovalAction({
          instanceId: reviewModal.id,
          action: reviewModal.decision,
          note: reviewNote,
          stepId: reviewModal.stepId ?? null,
        });
      } else if (reviewModal.domain === 'leave') {
        await managerReviewLeaveRequest({
          leaveId: reviewModal.id,
          decision: reviewModal.decision,
          note: reviewNote,
        });
      } else if (reviewModal.domain === 'overtime') {
        await managerReviewOvertimeRequest({
          overtimeId: reviewModal.id,
          decision: reviewModal.decision,
          note: reviewNote,
        });
      } else {
        await managerReviewAttendanceCorrection({
          correctionId: reviewModal.id,
          decision: reviewModal.decision,
          note: reviewNote,
        });
      }
      setReviewModal(null);
      setReviewNote('');
      setSuccessMsg('Keputusan persetujuan tahap atasan berhasil dicatat.');
      await loadAll();
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Gagal memproses keputusan persetujuan.',
      );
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
    <AppShell role="employee" pageTitle="Persetujuan Tim & Delegasi">
      <div className="space-y-5">
        <PageHeader
          title="Persetujuan Tim & Delegasi"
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

        <div className="flex flex-wrap gap-6 border-b border-border" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'engine'}
            onClick={() => setTab('engine')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'engine'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Enterprise Inbox ({engineInbox.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'leave'}
            onClick={() => setTab('leave')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'leave'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Izin &amp; Cuti ({pendingLeaveCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'overtime'}
            onClick={() => setTab('overtime')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'overtime'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Lembur ({pendingOvertimeCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'correction'}
            onClick={() => setTab('correction')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'correction'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Koreksi Absensi ({pendingCorrectionCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            onClick={() => setTab('history')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'history'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Riwayat Keputusan ({approvalHistory.length})
          </button>
        </div>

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
