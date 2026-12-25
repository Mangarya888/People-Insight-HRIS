import * as React from 'react';
import { ExternalLink, History, RotateCcw, X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { submitApprovalInstance } from '@/features/approvals/approvalEngineService';
import { useAuth } from '@/features/auth/useAuth';
import { validateDocumentFile } from '@/features/ess/essSchemas';
import { ApprovalTimeline } from '@/features/leaves/ApprovalTimeline';
import { EmployeeBalanceDashboard } from '@/features/leaves/components/EmployeeBalanceDashboard';
import { EmployeeLedgerHistory } from '@/features/leaves/components/EmployeeLedgerHistory';
import { listMyLeavePolicyAssignments } from '@/features/leaves/employeeLeavePolicyService';
import { listEmployeeLeaveLedger } from '@/features/leaves/leaveOperationsService';
import {
  cancelLeaveRequest,
  createLeaveEvidenceSignedUrl,
  createLeaveRequest,
  getLeaveApprovalLogs,
  getLeaveDisplayStatus,
  getLeaveDurationDays,
  getLeaveWorkingDays,
  getManagerLeaveRequests,
  getMyLeaveBalances,
  listMyLeaves,
  managerReviewLeaveRequest,
  resubmitLeaveRequest,
} from '@/features/leaves/leaveService';
import { listLeaveTypes } from '@/features/leaves/leaveTypeService';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatDateID } from '@/lib/format';
import { getTodayWitaISO } from '@/lib/geo';
import type {
  EmployeeLeavePolicyAssignment,
  LeaveApprovalLog,
  LeaveBalanceLedgerEntry,
  LeaveBalanceSummary,
  LeaveRequest,
  LeaveType,
  LeaveTypeConfig,
  ManagerLeaveRequest,
} from '@/types/domain';

const FALLBACK_LEAVE_TYPE_LABEL: Record<string, string> = {
  permission: 'Izin pribadi',
  sick: 'Sakit',
  annual_leave: 'Cuti tahunan',
};

const FALLBACK_LEAVE_TYPES: LeaveTypeConfig[] = [
  {
    id: 'fallback-permission',
    code: 'permission',
    name: 'Izin pribadi',
    description: 'Izin keperluan pribadi atau mendesak.',
    is_paid: true,
    deducts_balance: false,
    requires_evidence: false,
    evidence_required_after_days: null,
    max_days_per_request: 30,
    is_system: true,
    is_active: true,
  },
  {
    id: 'fallback-sick',
    code: 'sick',
    name: 'Sakit',
    description: 'Izin tidak masuk karena sakit.',
    is_paid: true,
    deducts_balance: false,
    requires_evidence: true,
    evidence_required_after_days: null,
    max_days_per_request: 30,
    is_system: true,
    is_active: true,
  },
  {
    id: 'fallback-annual',
    code: 'annual_leave',
    name: 'Cuti tahunan',
    description: 'Cuti tahunan berkuota sesuai kebijakan perusahaan.',
    is_paid: true,
    deducts_balance: true,
    requires_evidence: false,
    evidence_required_after_days: null,
    max_days_per_request: 30,
    is_system: true,
    is_active: true,
  },
];

export function EmployeeLeavesPage() {
  const { context, companies, activeCompanyId } = useAuth();
  const employeeId = context?.employee_id ?? null;
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const [tab, setTab] = React.useState<'apply' | 'balance' | 'ledger' | 'history' | 'team'>('apply');
  const [leaves, setLeaves] = React.useState<LeaveRequest[]>([]);
  const [teamLeaves, setTeamLeaves] = React.useState<ManagerLeaveRequest[]>([]);
  const [leaveTypes, setLeaveTypes] = React.useState<LeaveTypeConfig[]>(FALLBACK_LEAVE_TYPES);
  const [balances, setBalances] = React.useState<LeaveBalanceSummary[]>([]);
  const [assignments, setAssignments] = React.useState<EmployeeLeavePolicyAssignment[]>([]);
  const [ledgerEntries, setLedgerEntries] = React.useState<LeaveBalanceLedgerEntry[]>([]);
  const [balanceLoading, setBalanceLoading] = React.useState(true);
  const [balanceError, setBalanceError] = React.useState<string | null>(null);
  const [ledgerLoading, setLedgerLoading] = React.useState(true);
  const [ledgerError, setLedgerError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const todayWita = getTodayWitaISO();
  const [asOfDate, setAsOfDate] = React.useState(todayWita);
  const [leaveType, setLeaveType] = React.useState<LeaveType>('permission');
  const [startDate, setStartDate] = React.useState(todayWita);
  const [endDate, setEndDate] = React.useState(todayWita);
  const [reason, setReason] = React.useState('');
  const [evidenceFile, setEvidenceFile] = React.useState<File | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Timeline drawer state
  const [timelineLeaveId, setTimelineLeaveId] = React.useState<string | null>(null);
  const [timelineLogs, setTimelineLogs] = React.useState<LeaveApprovalLog[]>([]);
  const [timelineLoading, setTimelineLoading] = React.useState(false);

  // Resubmit modal state
  const [resubmittingLeave, setResubmittingLeave] = React.useState<LeaveRequest | null>(null);
  const [revType, setRevType] = React.useState<LeaveType>('permission');
  const [revStart, setRevStart] = React.useState(todayWita);
  const [revEnd, setRevEnd] = React.useState(todayWita);
  const [revReason, setRevReason] = React.useState('');
  const [revFile, setRevFile] = React.useState<File | null>(null);
  const [revError, setRevError] = React.useState<string | null>(null);

  // Cancel confirmation state
  const [cancellingId, setCancellingId] = React.useState<string | null>(null);

  // Manager review modal state
  const [reviewTarget, setReviewTarget] = React.useState<ManagerLeaveRequest | null>(null);
  const [reviewDecision, setReviewDecision] = React.useState<'approved' | 'returned' | 'rejected'>('approved');
  const [reviewNote, setReviewNote] = React.useState('');
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const [reviewEvidenceUrl, setReviewEvidenceUrl] = React.useState<string | null>(null);

  const loadLeaves = React.useCallback(async () => {
    setLoading(true);
    setBalanceLoading(true);
    setLedgerLoading(true);
    setBalanceError(null);
    setLedgerError(null);
    try {
      const [myData, teamData, ltData, balData, assignData, ledgerData] = await Promise.all([
        listMyLeaves(employeeId),
        getManagerLeaveRequests().catch(() => [] as ManagerLeaveRequest[]),
        listLeaveTypes().catch(() => FALLBACK_LEAVE_TYPES),
        getMyLeaveBalances(asOfDate).catch((err: unknown) => {
          setBalanceError(err instanceof Error ? err.message : 'Gagal memuat ringkasan saldo.');
          return [] as LeaveBalanceSummary[];
        }),
        listMyLeavePolicyAssignments(employeeId).catch(() => [] as EmployeeLeavePolicyAssignment[]),
        listEmployeeLeaveLedger({ employeeId: null }).catch((err: unknown) => {
          setLedgerError(err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi saldo.');
          return [] as LeaveBalanceLedgerEntry[];
        }),
      ]);
      setLeaves(myData);
      setTeamLeaves(teamData);
      if (ltData.length > 0) setLeaveTypes(ltData);
      setBalances(balData);
      setAssignments(assignData);
      setLedgerEntries(ledgerData);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat riwayat izin.');
    } finally {
      setLoading(false);
      setBalanceLoading(false);
      setLedgerLoading(false);
    }
  }, [asOfDate, employeeId]);

  React.useEffect(() => {
    void loadLeaves();
  }, [loadLeaves]);

  const activeLeaveTypes = React.useMemo(
    () => leaveTypes.filter((lt) => lt.is_active),
    [leaveTypes],
  );

  const leaveTypeLabel = React.useCallback(
    (code: string) =>
      leaveTypes.find((lt) => lt.code === code)?.name ?? FALLBACK_LEAVE_TYPE_LABEL[code] ?? code,
    [leaveTypes],
  );

  const selectedTypeConfig = React.useMemo(
    () => activeLeaveTypes.find((lt) => lt.code === leaveType) ?? activeLeaveTypes[0] ?? null,
    [activeLeaveTypes, leaveType],
  );

  const requestedCalendarDays = getLeaveDurationDays(startDate, endDate);
  const requestedWorkingDays = getLeaveWorkingDays(startDate, endDate);
  const selectedBalance = React.useMemo(
    () => balances.find((b) => b.leave_type_code === leaveType) ?? null,
    [balances, leaveType],
  );
  const applicableAssignment = React.useMemo(
    () =>
      selectedTypeConfig
        ? assignments.find(
            (a) =>
              a.leave_type_id === selectedTypeConfig.id &&
              a.effective_from <= startDate &&
              (!a.effective_to || a.effective_to >= endDate),
          ) ?? null
        : null,
    [assignments, selectedTypeConfig, startDate, endDate],
  );

  const isEvidenceRequired = Boolean(
    selectedTypeConfig &&
      (selectedTypeConfig.requires_evidence ||
        (selectedTypeConfig.evidence_required_after_days !== null &&
          requestedWorkingDays >= selectedTypeConfig.evidence_required_after_days)),
  );

  const openTimeline = async (leaveId: string) => {
    setTimelineLeaveId(leaveId);
    setTimelineLogs([]);
    setTimelineLoading(true);
    try {
      const logs = await getLeaveApprovalLogs(leaveId);
      setTimelineLogs(logs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat linimasa persetujuan.');
      setTimelineLeaveId(null);
    } finally {
      setTimelineLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!startDate || !endDate || startDate < todayWita || endDate < startDate) {
      setErrorMsg(`Rentang tanggal tidak valid (minimal hari ini · ${activeTimezone}).`);
      return;
    }
    if (selectedTypeConfig && requestedCalendarDays > selectedTypeConfig.max_days_per_request) {
      setErrorMsg(
        `Rentang izin melebihi batas maksimal ${selectedTypeConfig.max_days_per_request} hari kalender.`,
      );
      return;
    }
    if (isEvidenceRequired && !evidenceFile) {
      setErrorMsg('Jenis izin ini mewajibkan lampiran bukti pendukung.');
      return;
    }
    if (reason.trim().length < 5 || reason.trim().length > 500) {
      setErrorMsg('Alasan izin harus 5–500 karakter.');
      return;
    }
    if (evidenceFile) {
      const fileErr = validateDocumentFile(evidenceFile);
      if (fileErr) {
        setErrorMsg(fileErr);
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await createLeaveRequest({
        leaveType,
        startDate,
        endDate,
        reason: reason.trim(),
        evidenceFile,
      });
      const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId);
      if (activeCompany?.enable_enterprise_approval_engine) {
        await submitApprovalInstance({
          moduleType: 'leave',
          entityId: created.id,
          idempotencyKey: `leave-submit:${created.id}`,
        }).catch(() => {});
      }
      setReason('');
      setEvidenceFile(null);
      setSuccessMsg(
        created.approval_stage === 'manager'
          ? 'Pengajuan izin dikirim dan menunggu persetujuan atasan langsung.'
          : 'Pengajuan izin dikirim dan menunggu persetujuan HR.',
      );
      setTab('history');
      await loadLeaves();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal mengajukan izin.'));
    } finally {
      setSubmitting(false);
    }
  };

  const openResubmitModal = (lv: LeaveRequest) => {
    setResubmittingLeave(lv);
    setRevType(lv.leave_type);
    setRevStart(lv.start_date < todayWita ? todayWita : lv.start_date);
    setRevEnd(lv.end_date < todayWita ? todayWita : lv.end_date);
    setRevReason(lv.reason);
    setRevFile(null);
    setRevError(null);
  };

  const handleResubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmittingLeave) return;
    setRevError(null);

    if (!revStart || !revEnd || revStart < todayWita || revEnd < revStart) {
      setRevError(`Rentang tanggal tidak valid (minimal hari ini · ${activeTimezone}).`);
      return;
    }
    if (revReason.trim().length < 5 || revReason.trim().length > 500) {
      setRevError('Alasan izin harus 5–500 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await resubmitLeaveRequest({
        leaveId: resubmittingLeave.id,
        leaveType: revType,
        startDate: revStart,
        endDate: revEnd,
        reason: revReason.trim(),
        existingEvidencePath: resubmittingLeave.evidence_path,
        newEvidenceFile: revFile,
      });
      const updatedId = resubmittingLeave.id;
      setResubmittingLeave(null);
      setSuccessMsg('Revisi pengajuan izin berhasil dikirim ulang.');
      await loadLeaves();
      if (timelineLeaveId === updatedId) {
        void openTimeline(updatedId);
      }
    } catch (err) {
      setRevError(mapFriendlyError(err, 'Gagal mengirim ulang revisi.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancellingId) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await cancelLeaveRequest(cancellingId);
      setCancellingId(null);
      setSuccessMsg('Pengajuan izin dibatalkan.');
      await loadLeaves();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan izin.');
    } finally {
      setSubmitting(false);
    }
  };

  const openManagerDecision = async (
    item: ManagerLeaveRequest,
    decision: 'approved' | 'returned' | 'rejected',
  ) => {
    setReviewTarget(item);
    setReviewDecision(decision);
    setReviewNote('');
    setReviewError(null);
    setReviewEvidenceUrl(null);
    if (item.evidence_path) {
      try {
        const url = await createLeaveEvidenceSignedUrl(item.evidence_path);
        setReviewEvidenceUrl(url);
      } catch {
        // Ignore signed url error
      }
    }
  };

  const handleManagerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewError(null);

    if (
      (reviewDecision === 'returned' || reviewDecision === 'rejected') &&
      reviewNote.trim().length < 3
    ) {
      setReviewError('Catatan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await managerReviewLeaveRequest({
        leaveId: reviewTarget.id,
        decision: reviewDecision,
        note: reviewNote,
      });
      setReviewTarget(null);
      setSuccessMsg(
        reviewDecision === 'approved'
          ? 'Pengajuan disetujui dan diteruskan ke HR.'
          : reviewDecision === 'returned'
            ? 'Pengajuan dikembalikan ke karyawan untuk revisi.'
            : 'Pengajuan izin ditolak.',
      );
      await loadLeaves();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Gagal memproses keputusan atasan.');
    } finally {
      setSubmitting(false);
    }
  };

  const pendingTeamCount = teamLeaves.filter(
    (item) => item.status === 'pending' && item.approval_stage === 'manager',
  ).length;

  return (
    <AppShell role="employee" pageTitle="Pengajuan Izin">
      <div className="space-y-5">
        <PageHeader
          title="Pengajuan izin"
          description="Ajukan izin, pantau tahap persetujuan, dan tinjau pengajuan tim (untuk atasan)."
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}
        {successMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[#BBF7D0] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {successMsg}
          </div>
        ) : null}

        <div className="border-b border-border flex flex-wrap gap-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'apply'}
            onClick={() => setTab('apply')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'apply'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Ajukan izin
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'balance'}
            onClick={() => setTab('balance')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'balance'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Saldo &amp; Hak Cuti
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ledger'}
            onClick={() => setTab('ledger')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'ledger'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Transaksi Saldo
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
            Riwayat ({leaves.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'team'}
            onClick={() => setTab('team')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'team'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Persetujuan Tim ({pendingTeamCount})
          </button>
        </div>

        {tab === 'balance' ? (
          <EmployeeBalanceDashboard
            balances={balances}
            assignments={assignments}
            leaves={leaves}
            asOfDate={asOfDate}
            onAsOfDateChange={setAsOfDate}
            loading={balanceLoading}
            errorMsg={balanceError}
          />
        ) : tab === 'ledger' ? (
          <EmployeeLedgerHistory
            entries={ledgerEntries}
            leaveTypes={leaveTypes}
            loading={ledgerLoading}
            errorMsg={ledgerError}
          />
        ) : tab === 'apply' ? (
          <form
            onSubmit={handleSubmit}
            className="max-w-xl rounded-[10px] border border-border bg-card p-5 space-y-4"
          >
            <div className="space-y-1">
              <label htmlFor="lv-type" className="text-xs font-medium text-foreground">
                Jenis izin *
              </label>
              <select
                id="lv-type"
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                {activeLeaveTypes.map((lt) => (
                  <option key={lt.code} value={lt.code}>
                    {lt.name}
                  </option>
                ))}
              </select>
              {selectedTypeConfig ? (
                <div className="rounded-lg border border-border bg-secondary/20 p-3 text-xs text-muted-foreground space-y-1">
                  {selectedTypeConfig.description ? <p>{selectedTypeConfig.description}</p> : null}
                  <p>
                    Maksimal durasi: <strong className="text-foreground">{selectedTypeConfig.max_days_per_request} hari</strong> ·{' '}
                    Hari kerja diajukan: <strong className="text-foreground">{requestedWorkingDays} hari</strong> ·{' '}
                    Bukti: <strong className="text-foreground">{isEvidenceRequired ? 'Wajib' : 'Opsional'}</strong>
                  </p>
                  {selectedTypeConfig.deducts_balance ? (
                    <p>
                      Saldo tersedia:{' '}
                      <strong className="text-foreground">
                        {selectedBalance ? `${selectedBalance.available_balance} hari` : 'Memuat / belum tersedia'}
                      </strong>
                      {applicableAssignment?.policy
                        ? ` · Kebijakan: ${applicableAssignment.policy.name} (v${applicableAssignment.policy.version})`
                        : ''}
                    </p>
                  ) : (
                    <p>Jenis izin ini tidak memotong kuota saldo cuti.</p>
                  )}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="lv-start" className="text-xs font-medium text-foreground">
                  Tanggal mulai *
                </label>
                <Input
                  id="lv-start"
                  type="date"
                  min={todayWita}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lv-end" className="text-xs font-medium text-foreground">
                  Tanggal selesai *
                </label>
                <Input
                  id="lv-end"
                  type="date"
                  min={startDate || todayWita}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <label htmlFor="lv-reason" className="text-xs font-medium text-foreground">
                  Alasan (5–500 karakter) *
                </label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {reason.trim().length}/500
                </span>
              </div>
              <textarea
                id="lv-reason"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Jelaskan keperluan izin secara singkat."
                className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="lv-file" className="text-xs font-medium text-foreground">
                {isEvidenceRequired
                  ? 'Bukti pendukung wajib * (JPG, PNG, PDF · maks 1 MB)'
                  : 'Bukti pendukung opsional (JPG, PNG, PDF · maks 1 MB · data sintetis)'}
              </label>
              <input
                id="lv-file"
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
              />
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Mengirim…' : 'Ajukan izin'}
            </Button>
          </form>
        ) : loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat data izin…
          </div>
        ) : tab === 'history' ? (
          leaves.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Belum ada pengajuan izin.
            </div>
          ) : (
            <div className="space-y-3">
              {leaves.map((lv) => {
                const st = getLeaveDisplayStatus(lv.status, lv.approval_stage);
                const duration = getLeaveDurationDays(lv.start_date, lv.end_date);
                const workingDays = lv.deducted_working_days ?? getLeaveWorkingDays(lv.start_date, lv.end_date);
                return (
                  <div
                    key={lv.id}
                    className="rounded-[10px] border border-border bg-card p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          {leaveTypeLabel(lv.leave_type)} · {formatDateID(lv.start_date)} –{' '}
                          {formatDateID(lv.end_date)} ({duration} hari kalender · {workingDays} hari kerja)
                        </p>
                        <p className="text-xs text-muted-foreground">{lv.reason}</p>
                        {lv.manager_note ? (
                          <p className="text-xs text-muted-foreground">
                            Catatan atasan: <span className="text-foreground">{lv.manager_note}</span>
                          </p>
                        ) : null}
                        {lv.review_note ? (
                          <p className="text-xs text-[var(--danger-text)]">
                            Catatan HR: {lv.review_note}
                          </p>
                        ) : null}
                      </div>
                      <StatusChip label={st.label} tone={st.tone} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void openTimeline(lv.id)}
                      >
                        <History className="h-3.5 w-3.5" aria-hidden="true" />
                        Linimasa
                      </Button>

                      {lv.evidence_path ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            void createLeaveEvidenceSignedUrl(lv.evidence_path as string)
                              .then((url) => window.open(url, '_blank', 'noopener,noreferrer'))
                              .catch((err: unknown) =>
                                setErrorMsg(
                                  err instanceof Error ? err.message : 'Gagal membuka bukti izin.',
                                ),
                              );
                          }}
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Bukti
                        </Button>
                      ) : null}

                      {lv.status === 'pending' && lv.approval_stage === 'returned' ? (
                        <Button
                          size="sm"
                          onClick={() => openResubmitModal(lv)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Revisi &amp; Kirim Ulang
                        </Button>
                      ) : null}

                      {lv.status === 'pending' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCancellingId(lv.id)}
                        >
                          Batalkan
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : teamLeaves.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Tidak ada pengajuan izin yang perlu ditinjau dari tim Anda.
          </div>
        ) : (
          <div className="space-y-3">
            {teamLeaves.map((item) => {
              const st = getLeaveDisplayStatus(item.status, item.approval_stage);
              const duration = getLeaveDurationDays(item.start_date, item.end_date);
              const actionable = item.status === 'pending' && item.approval_stage === 'manager';
              return (
                <div
                  key={item.id}
                  className="rounded-[10px] border border-border bg-card p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {item.full_name}{' '}
                        <span className="text-xs font-normal text-muted-foreground">
                          ({item.employee_code})
                        </span>
                      </p>
                      <p className="text-xs text-foreground">
                        {leaveTypeLabel(item.leave_type)} · {formatDateID(item.start_date)} –{' '}
                        {formatDateID(item.end_date)} ({duration} hari)
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Diajukan: {formatDateID(item.created_at)} · Alasan: {item.reason}
                      </p>
                    </div>
                    <StatusChip label={st.label} tone={st.tone} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void openTimeline(item.id)}
                    >
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      Linimasa
                    </Button>

                    {actionable ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() => void openManagerDecision(item, 'approved')}
                        >
                          Setujui
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void openManagerDecision(item, 'returned')}
                        >
                          Kembalikan
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => void openManagerDecision(item, 'rejected')}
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

        {/* Timeline Modal */}
        {timelineLeaveId ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Linimasa persetujuan izin"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h2 className="text-base font-semibold text-foreground">
                  Linimasa Persetujuan
                </h2>
                <button
                  type="button"
                  onClick={() => setTimelineLeaveId(null)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup linimasa"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ApprovalTimeline logs={timelineLogs} loading={timelineLoading} />
            </div>
          </div>
        ) : null}

        {/* Resubmit Modal */}
        {resubmittingLeave ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Revisi dan kirim ulang izin"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h2 className="text-base font-semibold text-foreground">
                  Revisi &amp; Kirim Ulang Izin
                </h2>
                <button
                  type="button"
                  onClick={() => setResubmittingLeave(null)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup form revisi"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {resubmittingLeave.manager_note ? (
                <div className="rounded-lg border border-[#FDE68A] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
                  Catatan revisi atasan: <strong>{resubmittingLeave.manager_note}</strong>
                </div>
              ) : null}

              {revError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]"
                >
                  {revError}
                </div>
              ) : null}

              <form onSubmit={handleResubmit} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="rev-type" className="text-xs font-medium text-foreground">
                    Jenis izin
                  </label>
                  <select
                    id="rev-type"
                    value={revType}
                    onChange={(e) => setRevType(e.target.value as LeaveType)}
                    className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    {activeLeaveTypes.map((lt) => (
                      <option key={lt.code} value={lt.code}>
                        {lt.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="rev-start" className="text-xs font-medium text-foreground">
                      Tanggal mulai
                    </label>
                    <Input
                      id="rev-start"
                      type="date"
                      min={todayWita}
                      value={revStart}
                      onChange={(e) => setRevStart(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="rev-end" className="text-xs font-medium text-foreground">
                      Tanggal selesai
                    </label>
                    <Input
                      id="rev-end"
                      type="date"
                      min={revStart || todayWita}
                      value={revEnd}
                      onChange={(e) => setRevEnd(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="rev-reason" className="text-xs font-medium text-foreground">
                    Alasan (5–500 karakter)
                  </label>
                  <textarea
                    id="rev-reason"
                    rows={3}
                    maxLength={500}
                    value={revReason}
                    onChange={(e) => setRevReason(e.target.value)}
                    className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="rev-file" className="text-xs font-medium text-foreground">
                    Ganti bukti lampiran (opsional)
                  </label>
                  <input
                    id="rev-file"
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                    onChange={(e) => setRevFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-border pt-3">
                  <Button
                    variant="outline"
                    onClick={() => setResubmittingLeave(null)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Mengirim…' : 'Kirim Ulang'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {/* Cancel Confirmation Dialog */}
        {cancellingId ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi pembatalan izin"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <h2 className="text-base font-semibold text-foreground">
                Batalkan pengajuan izin?
              </h2>
              <p className="text-xs text-muted-foreground">
                Pengajuan yang dibatalkan tidak dapat diaktifkan kembali.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setCancellingId(null)}
                  disabled={submitting}
                >
                  Kembali
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => void handleConfirmCancel()}
                  disabled={submitting}
                >
                  {submitting ? 'Membatalkan…' : 'Ya, batalkan'}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Manager Decision Confirmation Modal */}
        {reviewTarget ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi keputusan atasan"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-start justify-between border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    {reviewDecision === 'approved'
                      ? 'Setujui & teruskan ke HR?'
                      : reviewDecision === 'returned'
                        ? 'Kembalikan untuk revisi?'
                        : 'Tolak pengajuan izin?'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {reviewTarget.full_name} ({reviewTarget.employee_code}) ·{' '}
                    {formatDateID(reviewTarget.start_date)} – {formatDateID(reviewTarget.end_date)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup dialog keputusan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {reviewEvidenceUrl ? (
                <a
                  href={reviewEvidenceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Lihat bukti lampiran (60 detik)
                </a>
              ) : null}

              <form onSubmit={handleManagerSubmit} className="space-y-3">
                {reviewError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] p-2.5 text-xs text-[var(--danger-text)]"
                  >
                    {reviewError}
                  </div>
                ) : null}

                <div className="space-y-1">
                  <label htmlFor="mgr-note" className="text-xs font-medium text-foreground">
                    {reviewDecision === 'approved'
                      ? 'Catatan atasan (opsional)'
                      : 'Catatan / alasan (wajib minimal 3 karakter) *'}
                  </label>
                  <textarea
                    id="mgr-note"
                    rows={3}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder={
                      reviewDecision === 'returned'
                        ? 'Contoh: Mohon lampirkan bukti atau perjelas alasan.'
                        : 'Tambahkan catatan keputusan…'
                    }
                    className="w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-border pt-3">
                  <Button
                    variant="outline"
                    onClick={() => setReviewTarget(null)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    variant={reviewDecision === 'rejected' ? 'destructive' : 'default'}
                    disabled={submitting}
                  >
                    {submitting ? 'Memproses…' : 'Konfirmasi'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
