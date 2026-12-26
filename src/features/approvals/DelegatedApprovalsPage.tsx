import * as React from 'react';
import { RefreshCw, ShieldCheck, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import {
  APPROVAL_MODULE_LABELS,
  getApprovalInstanceHistory,
  getMyApprovalInbox,
  processApprovalAction,
} from '@/features/approvals/approvalEngineService';
import { getMyApprovalHistory } from '@/features/approvals/approvalHistoryService';
import { AttendanceCorrectionTimeline } from '@/features/attendance/AttendanceCorrectionTimeline';
import {
  getAttendanceCorrectionLogs,
  getManagerAttendanceCorrections,
  managerReviewAttendanceCorrection,
} from '@/features/attendance/attendanceCorrectionService';
import { useAuth } from '@/features/auth/useAuth';
import { ApprovalTimeline } from '@/features/leaves/ApprovalTimeline';
import {
  getLeaveApprovalLogs,
  getLeaveDisplayStatus,
  getManagerLeaveRequests,
  managerReviewLeaveRequest,
} from '@/features/leaves/leaveService';
import {
  getManagerOvertimeRequests,
  getOvertimeApprovalLogs,
  managerReviewOvertimeRequest,
} from '@/features/overtime/overtimeService';
import { getActiveDelegatedGrants } from '@/features/rbac/usePermission';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone, getTimezoneShortLabel } from '@/lib/geo';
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

type QueueDomain = 'engine' | 'leave' | 'overtime' | 'correction' | 'history';

interface ReviewModalState {
  domain: QueueDomain;
  id: string;
  stepId?: string;
  employeeName: string;
  decision: 'approved' | 'returned' | 'rejected';
}

export function DelegatedApprovalsPage() {
  const { context, permissions, refreshPermissions, companies, activeCompanyId, companySwitchNonce } =
    useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(activeTimezone);
  const [tab, setTab] = React.useState<QueueDomain>('leave');
  const [inboxFilter, setInboxFilter] = React.useState<'all' | 'delegated' | 'overdue'>('all');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const [engineInbox, setEngineInbox] = React.useState<ApprovalInboxItem[]>([]);
  const [approvalHistory, setApprovalHistory] = React.useState<MyApprovalHistoryRow[]>([]);
  const [leaveQueue, setLeaveQueue] = React.useState<ManagerLeaveRequest[]>([]);
  const [overtimeQueue, setOvertimeQueue] = React.useState<ManagerOvertimeRequest[]>([]);
  const [correctionQueue, setCorrectionQueue] = React.useState<ManagerAttendanceCorrection[]>([]);
  const [incomingDelegations, setIncomingDelegations] = React.useState<PermissionDelegationRow[]>([]);

  // Review modal
  const [reviewModal, setReviewModal] = React.useState<ReviewModalState | null>(null);
  const [reviewNote, setReviewNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Timeline modal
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
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat antrean persetujuan tim.',
      );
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

        {activeDelegations.length > 0 || activeDelegatedGrants.length > 0 ? (
          <section
            aria-label="Konteks delegasi aktif"
            className="rounded-[10px] border border-border bg-secondary/50 p-4 space-y-2"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>Delegasi Persetujuan Aktif</span>
            </div>
            {activeDelegations.length > 0 ? (
              <ul className="space-y-1.5 text-xs text-muted-foreground">
                {activeDelegations.map((del) => (
                  <li key={del.id} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">
                      Atasan asal: {del.delegator_name ?? del.delegator_profile_id.slice(0, 8)}
                    </span>
                    <span>· Izin: {del.delegated_permissions.join(', ')}</span>
                    <span>· Scope: {del.scope_type}</span>
                    <span>
                      · Berlaku s.d. {formatDateID(del.valid_until)}{' '}
                      {formatTimeInTimezone(del.valid_until, activeTimezone)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                Anda bertindak sebagai penerima delegasi aktif untuk:{' '}
                <strong className="text-foreground">
                  {Array.from(new Set(activeDelegatedGrants.map((g) => g.permission_code))).join(', ')}
                </strong>
                . Delegasi kedaluwarsa atau dicabut otomatis disembunyikan dan ditolak oleh server.
              </p>
            )}
          </section>
        ) : null}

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
          approvalHistory.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Belum ada riwayat keputusan persetujuan yang Anda proses pada perusahaan aktif.
            </div>
          ) : (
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
                            onClick={() => void openTimeline('engine', h.instance_id)}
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
          )
        ) : tab === 'engine' ? (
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
            {engineInbox.filter((item) =>
              inboxFilter === 'delegated'
                ? Boolean(item.via_delegation_id)
                : inboxFilter === 'overdue'
                  ? item.is_overdue
                  : true,
            ).length === 0 ? (
              <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                Tidak ada tugas persetujuan Enterprise Engine yang menunggu Anda.
              </div>
            ) : (
              <div className="space-y-3">
                {engineInbox
                  .filter((item) =>
                    inboxFilter === 'delegated'
                      ? Boolean(item.via_delegation_id)
                      : inboxFilter === 'overdue'
                        ? item.is_overdue
                        : true,
                  )
                  .map((item) => (
                    <div
                      key={`${item.instance_id}-${item.step_id}`}
                      className="rounded-[10px] border border-border bg-card p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-foreground">
                              {APPROVAL_MODULE_LABELS[item.module_type]} · {item.requester_name} ({item.requester_code})
                            </p>
                            {item.department_name ? (
                              <span className="text-xs text-muted-foreground">· {item.department_name}</span>
                            ) : null}
                            {item.via_delegation_id ? (
                              <span className="rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                                Via Delegasi
                              </span>
                            ) : null}
                            {item.is_overdue ? (
                              <StatusChip label="Melewati SLA" tone="danger" />
                            ) : null}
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
                          onClick={() => void openTimeline('engine', item.instance_id)}
                        >
                          Lihat linimasa
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setReviewModal({
                              domain: 'engine',
                              id: item.instance_id,
                              stepId: item.step_id,
                              employeeName: item.requester_name,
                              decision: 'approved',
                            });
                            setReviewNote('');
                            setReviewError(null);
                          }}
                        >
                          Setujui
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setReviewModal({
                              domain: 'engine',
                              id: item.instance_id,
                              stepId: item.step_id,
                              employeeName: item.requester_name,
                              decision: 'returned',
                            });
                            setReviewNote('');
                            setReviewError(null);
                          }}
                        >
                          Kembalikan
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            setReviewModal({
                              domain: 'engine',
                              id: item.instance_id,
                              stepId: item.step_id,
                              employeeName: item.requester_name,
                              decision: 'rejected',
                            });
                            setReviewNote('');
                            setReviewError(null);
                          }}
                        >
                          Tolak
                        </Button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        ) : tab === 'leave' ? (
          leaveQueue.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Tidak ada pengajuan izin/cuti tim atau delegasi untuk ditinjau.
            </div>
          ) : (
            <div className="space-y-3">
              {leaveQueue.map((item) => {
                const st = getLeaveDisplayStatus(item.status, item.approval_stage);
                const isSelf = context?.employee_id === item.employee_id;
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
                          {isDelegatedDomain('leave.approve') ? (
                            <span className="rounded border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                              Delegasi / Atasan
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-foreground">
                          {item.leave_type} · {formatDateID(item.start_date)} – {formatDateID(item.end_date)}
                        </p>
                        <p className="text-xs text-muted-foreground">{item.reason}</p>
                      </div>
                      <StatusChip label={st.label} tone={st.tone} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void openTimeline('leave', item.id)}
                      >
                        Lihat linimasa
                      </Button>
                      {actionable ? (
                        <>
                          <Button
                            size="sm"
                            onClick={() => {
                              setReviewModal({
                                domain: 'leave',
                                id: item.id,
                                employeeName: item.full_name,
                                decision: 'approved',
                              });
                              setReviewNote('');
                              setReviewError(null);
                            }}
                          >
                            Setujui
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setReviewModal({
                                domain: 'leave',
                                id: item.id,
                                employeeName: item.full_name,
                                decision: 'returned',
                              });
                              setReviewNote('');
                              setReviewError(null);
                            }}
                          >
                            Kembalikan
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                              setReviewModal({
                                domain: 'leave',
                                id: item.id,
                                employeeName: item.full_name,
                                decision: 'rejected',
                              });
                              setReviewNote('');
                              setReviewError(null);
                            }}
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
          )
        ) : tab === 'overtime' ? (
          overtimeQueue.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Tidak ada pengajuan lembur tim atau delegasi untuk ditinjau.
            </div>
          ) : (
            <div className="space-y-3">
              {overtimeQueue.map((item) => {
                const st = getLeaveDisplayStatus(item.status, item.approval_stage);
                const isSelf = context?.employee_id === item.employee_id;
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
                          {formatTimeInTimezone(item.requested_end_at, activeTimezone)} ({item.estimated_minutes} mnt)
                        </p>
                        <p className="text-xs text-muted-foreground">{item.reason}</p>
                      </div>
                      <StatusChip label={st.label} tone={st.tone} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void openTimeline('overtime', item.id)}
                      >
                        Lihat linimasa
                      </Button>
                      {actionable ? (
                        <>
                          <Button
                            size="sm"
                            onClick={() => {
                              setReviewModal({
                                domain: 'overtime',
                                id: item.id,
                                employeeName: item.full_name,
                                decision: 'approved',
                              });
                              setReviewNote('');
                              setReviewError(null);
                            }}
                          >
                            Setujui
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setReviewModal({
                                domain: 'overtime',
                                id: item.id,
                                employeeName: item.full_name,
                                decision: 'returned',
                              });
                              setReviewNote('');
                              setReviewError(null);
                            }}
                          >
                            Kembalikan
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                              setReviewModal({
                                domain: 'overtime',
                                id: item.id,
                                employeeName: item.full_name,
                                decision: 'rejected',
                              });
                              setReviewNote('');
                              setReviewError(null);
                            }}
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
          )
        ) : correctionQueue.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Tidak ada pengajuan koreksi absensi tim atau delegasi untuk ditinjau.
          </div>
        ) : (
          <div className="space-y-3">
            {correctionQueue.map((item) => {
              const st = getLeaveDisplayStatus(item.status, item.approval_stage);
              const isSelf = context?.employee_id === item.employee_id;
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
                        {formatDateID(item.work_date)} · {item.correction_type}
                      </p>
                      <p className="text-xs text-muted-foreground">{item.reason}</p>
                    </div>
                    <StatusChip label={st.label} tone={st.tone} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void openTimeline('correction', item.id)}
                    >
                      Lihat linimasa
                    </Button>
                    {actionable ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() => {
                            setReviewModal({
                              domain: 'correction',
                              id: item.id,
                              employeeName: item.full_name,
                              decision: 'approved',
                            });
                            setReviewNote('');
                            setReviewError(null);
                          }}
                        >
                          Setujui
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setReviewModal({
                              domain: 'correction',
                              id: item.id,
                              employeeName: item.full_name,
                              decision: 'returned',
                            });
                            setReviewNote('');
                            setReviewError(null);
                          }}
                        >
                          Kembalikan
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            setReviewModal({
                              domain: 'correction',
                              id: item.id,
                              employeeName: item.full_name,
                              decision: 'rejected',
                            });
                            setReviewNote('');
                            setReviewError(null);
                          }}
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
        )}

        {reviewModal ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi keputusan atasan"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h2 className="text-base font-semibold text-foreground">
                  Konfirmasi ({reviewModal.decision}) — {reviewModal.employeeName}
                </h2>
                <button
                  type="button"
                  onClick={() => setReviewModal(null)}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup dialog"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {reviewError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2 text-xs text-[var(--danger-text)]"
                >
                  {reviewError}
                </div>
              ) : null}
              <form onSubmit={handleConfirmReview} className="space-y-3">
                <textarea
                  rows={3}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Catatan persetujuan / alasan pengembalian atau penolakan…"
                  className="w-full rounded-lg border border-input bg-card p-2 text-sm text-foreground"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setReviewModal(null)}>
                    Batal
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Memproses…' : 'Konfirmasi'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {timelineDomain ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Linimasa persetujuan"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h2 className="text-base font-semibold text-foreground">Linimasa Persetujuan</h2>
                <button
                  type="button"
                  onClick={() => setTimelineDomain(null)}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup linimasa"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {timelineDomain === 'engine' ? (
                timelineLoading ? (
                  <p className="text-xs text-muted-foreground">Memuat linimasa…</p>
                ) : engineLogs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Belum ada catatan riwayat.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {engineLogs.map((l) => (
                      <li key={l.id} className="rounded border border-border p-2 space-y-0.5">
                        <span className="font-semibold">
                          Tahap {l.step_order} · {l.step_name} ({l.action})
                        </span>
                        <p className="text-[11px] text-muted-foreground">
                          Aktor: {l.actor_name ?? l.actor_profile_id.slice(0, 8)}
                          {l.previous_status || l.new_status
                            ? ` · ${l.previous_status ?? '—'} → ${l.new_status ?? '—'}`
                            : ''}
                        </p>
                        {l.note ? <p className="text-muted-foreground">{l.note}</p> : null}
                      </li>
                    ))}
                  </ul>
                )
              ) : timelineDomain === 'leave' ? (
                <ApprovalTimeline logs={leaveLogs} loading={timelineLoading} />
              ) : timelineDomain === 'correction' ? (
                <AttendanceCorrectionTimeline logs={correctionLogs} loading={timelineLoading} />
              ) : timelineLoading ? (
                <p className="text-xs text-muted-foreground">Memuat linimasa…</p>
              ) : overtimeLogs.length === 0 ? (
                <p className="text-xs text-muted-foreground">Belum ada catatan riwayat.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {overtimeLogs.map((l) => (
                    <li key={l.id} className="rounded border border-border p-2">
                      <span className="font-semibold uppercase">{l.actor_role_label}</span> ·{' '}
                      {l.action}
                      {l.note ? <p className="text-muted-foreground">{l.note}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
