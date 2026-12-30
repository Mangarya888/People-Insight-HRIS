import * as React from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Gift,
  GitBranch,
  Info,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import * as payrollService from '@/features/payroll/payrollService';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatCurrency, formatDateID } from '@/lib/format';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  BankBatchSourceType,
  EmployeeOffboardingSummary,
  PayrollBankBatch,
  PayrollOffcycleItem,
  PayrollOffcycleRun,
  PayrollPeriod,
  PayrollRecord,
  PayrollRevisionItem,
  PayrollRevisionRun,
  RevisionType,
} from '@/types/domain';

interface OffcyclePanelProps {
  companyId: string | null;
  currency: string;
  canManage: boolean;
  canApprove: boolean;
  runs: PayrollOffcycleRun[];
  offboardings: EmployeeOffboardingSummary[];
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function PayrollOffcyclePanel({
  companyId,
  currency,
  canManage,
  canApprove,
  runs,
  offboardings,
  onRefresh,
  onError,
  onToast,
}: OffcyclePanelProps) {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const [selectedRun, setSelectedRun] = React.useState<PayrollOffcycleRun | null>(null);
  const [items, setItems] = React.useState<PayrollOffcycleItem[]>([]);
  const [thrDate, setThrDate] = React.useState(() => getTodayInTimezoneISO(activeTimezone));
  const [thrIdemKey, setThrIdemKey] = React.useState(
    () => `THR-${getTodayInTimezoneISO(activeTimezone)}`,
  );
  const [selectedOffboardingId, setSelectedOffboardingId] = React.useState('');
  const [settlementIdemKey, setSettlementIdemKey] = React.useState(
    () => `SETTLE-${getTodayInTimezoneISO(activeTimezone)}`,
  );
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    setSelectedRun((prev) => runs.find((r) => r.id === prev?.id) ?? runs[0] ?? null);
  }, [runs]);

  React.useEffect(() => {
    if (!selectedOffboardingId && offboardings.length > 0) {
      setSelectedOffboardingId(offboardings[0].id);
    }
  }, [offboardings, selectedOffboardingId]);

  React.useEffect(() => {
    let active = true;
    async function loadItems() {
      if (!selectedRun || typeof payrollService.listOffcycleItems !== 'function') {
        setItems([]);
        return;
      }
      try {
        const res = await payrollService.listOffcycleItems(selectedRun.id);
        if (active) setItems(res);
      } catch {
        if (active) setItems([]);
      }
    }
    void loadItems();
    return () => {
      active = false;
    };
  }, [selectedRun]);

  const handleGenerateThr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId) return;
    onError(null);
    onToast(null);
    if (thrIdemKey.trim().length < 4) {
      onError('Kunci idempotensi THR minimal 4 karakter.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await payrollService.generateThrOffcycleRun({
        companyId,
        effectiveDate: thrDate,
        idempotencyKey: thrIdemKey.trim(),
      });
      onToast(
        res.replayed
          ? `Replay idempoten: Run THR sudah ada (${formatCurrency(res.total_net, currency)}).`
          : `Draft off-cycle THR berhasil dibuat (${res.items_count ?? 0} karyawan · Net ${formatCurrency(res.total_net, currency)}).`,
      );
      await onRefresh();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal membuat run THR.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId) return;
    onError(null);
    onToast(null);
    if (!selectedOffboardingId) {
      onError('Pilih data offboarding tereksekusi terlebih dahulu.');
      return;
    }
    if (settlementIdemKey.trim().length < 4) {
      onError('Kunci idempotensi final settlement minimal 4 karakter.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await payrollService.generateFinalSettlementRun({
        companyId,
        offboardingId: selectedOffboardingId,
        idempotencyKey: settlementIdemKey.trim(),
      });
      onToast(
        res.replayed
          ? `Replay idempoten: Final Settlement sudah tercatat (${formatCurrency(res.total_net, currency)}).`
          : `Draft Final Settlement berhasil dihitung (Net ${formatCurrency(res.total_net, currency)}).`,
      );
      await onRefresh();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal membuat Final Settlement.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinalize = async (run: PayrollOffcycleRun) => {
    onError(null);
    onToast(null);
    setSubmitting(true);
    try {
      await payrollService.finalizeOffcycleRun(run.id);
      onToast(`Off-cycle run (${run.run_type.toUpperCase()}) berhasil difinalisasi & dikunci immutable.`);
      await onRefresh();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal memfinalisasi off-cycle run.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-2.5 text-xs text-[var(--info-text)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Gunakan <strong>Off-Cycle</strong> untuk pembayaran di luar jadwal gaji bulanan — seperti
          THR proporsional berdasarkan masa kerja maupun kompensasi akhir (Final Settlement) bagi
          karyawan yang telah menyelesaikan offboarding.
        </p>
      </div>
      {canManage ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <form
            onSubmit={handleGenerateThr}
            className="rounded-[10px] border border-border bg-card p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Gift className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2>Generate Off-Cycle THR Proporsional</h2>
            </div>
            <p className="text-xs text-muted-foreground">
              Masa kerja &lt;1 bln = 0, 1–11 bln = proporsional (m/12), &ge;12 bln = 100% upah tetap.
              Simulasi non-filing.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="thr-date" className="text-xs font-medium text-foreground">
                  Tanggal efektif THR
                </label>
                <Input
                  id="thr-date"
                  type="date"
                  value={thrDate}
                  onChange={(e) => setThrDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="thr-idem" className="text-xs font-medium text-foreground">
                  Idempotency key
                </label>
                <Input
                  id="thr-idem"
                  value={thrIdemKey}
                  onChange={(e) => setThrIdemKey(e.target.value)}
                  placeholder="THR-2026-Q4"
                />
              </div>
            </div>
            <Button type="submit" size="sm" disabled={submitting || !companyId}>
              {submitting ? 'Memproses…' : 'Generate draft THR'}
            </Button>
          </form>

          <form
            onSubmit={handleGenerateSettlement}
            className="rounded-[10px] border border-border bg-card p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2>Generate Final Settlement (Offboarding)</h2>
            </div>
            <p className="text-xs text-muted-foreground">
              Terhubung ke record offboarding tereksekusi, kontrak efektif, dan saldo cuti tersisa.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="settle-off" className="text-xs font-medium text-foreground">
                  Offboarding tereksekusi
                </label>
                <select
                  id="settle-off"
                  name="settlement_offboarding_id"
                  value={selectedOffboardingId}
                  onChange={(e) => setSelectedOffboardingId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
                >
                  {offboardings.length === 0 ? (
                    <option value="">Belum ada data offboarding</option>
                  ) : null}
                  {offboardings.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.employee?.employee_code ?? o.employee_id.slice(0, 8)} ·{' '}
                      {o.employee?.full_name ?? 'Karyawan'} ({o.effective_date})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="settle-idem" className="text-xs font-medium text-foreground">
                  Idempotency key
                </label>
                <Input
                  id="settle-idem"
                  value={settlementIdemKey}
                  onChange={(e) => setSettlementIdemKey(e.target.value)}
                  placeholder="SETTLE-2026-01"
                />
              </div>
            </div>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={submitting || !companyId || offboardings.length === 0}
            >
              {submitting ? 'Memproses…' : 'Generate Final Settlement'}
            </Button>
          </form>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="border-b border-border bg-secondary/40 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Daftar Off-Cycle Run ({runs.length})
          </div>
          {runs.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              Belum ada off-cycle payroll run untuk entitas aktif.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {runs.map((run) => (
                <div
                  key={run.id}
                  onClick={() => setSelectedRun(run)}
                  className={`cursor-pointer p-4 space-y-1.5 ${
                    selectedRun?.id === run.id ? 'bg-accent/60' : 'hover:bg-secondary/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground uppercase">
                      {run.run_type.replace('_', ' ')} · {run.effective_date}
                    </span>
                    <StatusChip
                      label={run.status === 'finalized' ? 'Final' : 'Draft'}
                      tone={run.status === 'finalized' ? 'info' : 'warning'}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                    <span>Key: {run.idempotency_key}</span>
                    <span className="font-semibold text-foreground">
                      Net {formatCurrency(run.total_net, currency)}
                    </span>
                  </div>
                  {run.status === 'draft' && (canApprove || canManage) ? (
                    <div className="pt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={submitting}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleFinalize(run);
                        }}
                      >
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        Finalisasi &amp; Kunci
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="border-b border-border bg-secondary/40 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Rincian Item Off-Cycle {selectedRun ? `(${selectedRun.idempotency_key})` : ''}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                  <th className="h-10 px-4">Karyawan</th>
                  <th className="h-10 px-4 text-right">Masa Kerja</th>
                  <th className="h-10 px-4 text-right">Rasio</th>
                  <th className="h-10 px-4 text-right">Gross</th>
                  <th className="h-10 px-4 text-right">Pajak</th>
                  <th className="h-10 px-4 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      Pilih off-cycle run untuk melihat rincian karyawan.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-foreground">{item.name_snapshot}</p>
                        <p className="text-xs text-muted-foreground">{item.employee_code_snapshot}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {item.service_months} bln
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {(Number(item.prorata_ratio) * 100).toFixed(1)}%
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatCurrency(item.gross_amount, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[var(--danger-text)]">
                        -{formatCurrency(item.tax_amount, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        {formatCurrency(item.net_amount, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

interface RevisionPanelProps {
  companyId: string | null;
  currency: string;
  currentUserId: string | null;
  canManage: boolean;
  canApprove: boolean;
  finalizedPeriods: PayrollPeriod[];
  initialRecordsPeriodId?: string | null;
  initialRecords?: PayrollRecord[];
  revisions: PayrollRevisionRun[];
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function PayrollRevisionPanel({
  companyId,
  currency,
  currentUserId,
  canManage,
  canApprove,
  finalizedPeriods,
  initialRecordsPeriodId = null,
  initialRecords = [],
  revisions,
  onRefresh,
  onError,
  onToast,
}: RevisionPanelProps) {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';

  const defaultSourcePeriodId =
    initialRecordsPeriodId && finalizedPeriods.some((p) => p.id === initialRecordsPeriodId)
      ? initialRecordsPeriodId
      : finalizedPeriods[0]?.id ?? '';

  const preloadedForDefault =
    defaultSourcePeriodId &&
    defaultSourcePeriodId === initialRecordsPeriodId &&
    initialRecords.length > 0
      ? initialRecords
      : [];

  const [sourcePeriodId, setSourcePeriodId] = React.useState(defaultSourcePeriodId);
  const [sourceRecords, setSourceRecords] = React.useState<PayrollRecord[]>(preloadedForDefault);
  const [loadingSourceRecords, setLoadingSourceRecords] = React.useState(
    Boolean(defaultSourcePeriodId && preloadedForDefault.length === 0),
  );
  const [selectedEmpId, setSelectedEmpId] = React.useState(
    preloadedForDefault[0]?.employee_id ?? '',
  );
  const [revType, setRevType] = React.useState<RevisionType>('supplement');
  const [reason, setReason] = React.useState('');
  const [deltaGross, setDeltaGross] = React.useState('250000');
  const [deltaDeduction, setDeltaDeduction] = React.useState('0');
  const [idemKey, setIdemKey] = React.useState(
    () => `REV-${getTodayInTimezoneISO(activeTimezone)}`,
  );
  const [submitting, setSubmitting] = React.useState(false);

  const [selectedRevision, setSelectedRevision] = React.useState<PayrollRevisionRun | null>(null);
  const [revItems, setRevItems] = React.useState<PayrollRevisionItem[]>([]);

  React.useEffect(() => {
    if (finalizedPeriods.length === 0) {
      if (sourcePeriodId) setSourcePeriodId('');
      return;
    }
    if (!sourcePeriodId || !finalizedPeriods.some((p) => p.id === sourcePeriodId)) {
      const preferred =
        initialRecordsPeriodId && finalizedPeriods.some((p) => p.id === initialRecordsPeriodId)
          ? initialRecordsPeriodId
          : finalizedPeriods[0].id;
      setSourcePeriodId(preferred);
    }
  }, [finalizedPeriods, initialRecordsPeriodId, sourcePeriodId]);

  React.useEffect(() => {
    setSelectedRevision((prev) => revisions.find((r) => r.id === prev?.id) ?? revisions[0] ?? null);
  }, [revisions]);

  React.useEffect(() => {
    let active = true;
    async function loadSourceRecs() {
      if (!sourcePeriodId) {
        setSourceRecords([]);
        setSelectedEmpId('');
        setLoadingSourceRecords(false);
        return;
      }
      if (sourcePeriodId === initialRecordsPeriodId && initialRecords.length > 0) {
        setSourceRecords(initialRecords);
        setSelectedEmpId((prev) =>
          initialRecords.some((r) => r.employee_id === prev)
            ? prev
            : initialRecords[0]?.employee_id ?? '',
        );
        setLoadingSourceRecords(false);
        return;
      }
      setLoadingSourceRecords(true);
      try {
        const recs = await payrollService.listPayrollRecordsByPeriod(sourcePeriodId);
        if (active) {
          setSourceRecords(recs);
          setSelectedEmpId((prev) =>
            recs.some((r) => r.employee_id === prev) ? prev : recs[0]?.employee_id ?? '',
          );
        }
      } catch {
        if (active) setSourceRecords([]);
      } finally {
        if (active) setLoadingSourceRecords(false);
      }
    }
    void loadSourceRecs();
    return () => {
      active = false;
    };
  }, [sourcePeriodId, initialRecordsPeriodId, initialRecords]);

  React.useEffect(() => {
    let active = true;
    async function loadRevItems() {
      if (!selectedRevision || typeof payrollService.listRevisionItems !== 'function') {
        setRevItems([]);
        return;
      }
      try {
        const data = await payrollService.listRevisionItems(selectedRevision.id);
        if (active) setRevItems(data);
      } catch {
        if (active) setRevItems([]);
      }
    }
    void loadRevItems();
    return () => {
      active = false;
    };
  }, [selectedRevision]);

  const handleCreateRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId || !sourcePeriodId || !selectedEmpId) {
      onError('Pilih periode final dan karyawan sumber revisi.');
      return;
    }
    if (reason.trim().length < 10) {
      onError('Alasan revisi wajib minimal 10 karakter.');
      return;
    }
    const dg = Number(deltaGross.trim() || '0');
    const dd = Number(deltaDeduction.trim() || '0');
    if (!Number.isInteger(dg) || !Number.isInteger(dd)) {
      onError('Delta gross dan delta potongan harus berupa bilangan bulat.');
      return;
    }

    onError(null);
    onToast(null);
    setSubmitting(true);
    try {
      const res = await payrollService.createPayrollRevisionRun({
        companyId,
        sourcePeriodId,
        revisionType: revType,
        reason: reason.trim(),
        idempotencyKey: idemKey.trim(),
        items: [{ employee_id: selectedEmpId, delta_gross: dg, delta_deduction: dd }],
      });
      onToast(
        res.replayed
          ? `Replay idempoten: Revisi #${res.revision_no} sudah terdaftar.`
          : `Draft Revisi #${res.revision_no} dibuat (append-only, periode asal tetap immutable). Menunggu approver berbeda (SoD).`,
      );
      setReason('');
      await onRefresh();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal membuat revisi terkontrol.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveRevision = async (rev: PayrollRevisionRun) => {
    onError(null);
    onToast(null);
    setSubmitting(true);
    try {
      await payrollService.approveAndFinalizeRevisionRun(rev.id);
      onToast(`Revisi #${rev.revision_no} berhasil disetujui & difinalisasi (SoD terverifikasi).`);
      await onRefresh();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal menyetujui revisi payroll.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/60 px-4 py-3 text-xs text-[var(--info-text)]">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-semibold">Append-Only Lineage &amp; Segregation of Duties (SoD)</p>
          <p className="text-muted-foreground">
            Revisi mencatat selisih susulan tanpa mengubah angka periode final asal. Demi keamanan
            pemisahan tugas (SoD), orang yang mengajukan revisi tidak boleh menyetujuinya sendiri —
            minta rekan approver lain untuk menyetujui.
          </p>
        </div>
      </div>

      {canManage ? (
        <form
          onSubmit={handleCreateRevision}
          className="rounded-[10px] border border-border bg-card p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <GitBranch className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2>Buat Revision Run (Append-Only)</h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label htmlFor="rev-period" className="text-xs font-medium text-foreground">
                Periode final sumber
              </label>
              <select
                id="rev-period"
                name="revision_source_period_id"
                value={sourcePeriodId}
                onChange={(e) => setSourcePeriodId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                {finalizedPeriods.length === 0 ? (
                  <option value="">Belum ada periode final</option>
                ) : null}
                {finalizedPeriods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.period_start.slice(0, 7)} (Final)
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-type" className="text-xs font-medium text-foreground">
                Jenis revisi
              </label>
              <select
                id="rev-type"
                name="revision_type"
                value={revType}
                onChange={(e) => setRevType(e.target.value as RevisionType)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="supplement">Supplement (Penambahan)</option>
                <option value="correction">Correction (Koreksi)</option>
                <option value="reversal">Reversal (Pembalikan)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-emp" className="text-xs font-medium text-foreground">
                Karyawan
              </label>
              <select
                id="rev-emp"
                name="revision_employee_id"
                value={selectedEmpId}
                onChange={(e) => setSelectedEmpId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                {loadingSourceRecords && sourceRecords.length === 0 ? (
                  <option value="">Memuat daftar karyawan…</option>
                ) : sourceRecords.length === 0 ? (
                  <option value="">Tidak ada record</option>
                ) : null}
                {sourceRecords.map((r) => (
                  <option key={r.employee_id} value={r.employee_id}>
                    {r.employee_code_snapshot} · {r.name_snapshot}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-idem" className="text-xs font-medium text-foreground">
                Idempotency key
              </label>
              <Input
                id="rev-idem"
                value={idemKey}
                onChange={(e) => setIdemKey(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="rev-dg" className="text-xs font-medium text-foreground">
                Delta Gross ({currency})
              </label>
              <Input
                id="rev-dg"
                type="number"
                value={deltaGross}
                onChange={(e) => setDeltaGross(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-dd" className="text-xs font-medium text-foreground">
                Delta Potongan ({currency})
              </label>
              <Input
                id="rev-dd"
                type="number"
                value={deltaDeduction}
                onChange={(e) => setDeltaDeduction(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-reason" className="text-xs font-medium text-foreground">
                Alasan audit (min. 10 karakter)
              </label>
              <Input
                id="rev-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Koreksi lembur pasca-finalisasi periode"
              />
            </div>
          </div>

          <Button
            type="submit"
            size="sm"
            disabled={submitting || finalizedPeriods.length === 0 || sourceRecords.length === 0}
          >
            {submitting ? 'Memproses…' : 'Ajukan Revision Run'}
          </Button>
        </form>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="border-b border-border bg-secondary/40 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Riwayat Revision Run ({revisions.length})
          </div>
          {revisions.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              Belum ada revision run untuk entitas aktif.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {revisions.map((rev) => {
                const isSameRequester = Boolean(currentUserId && rev.requested_by === currentUserId);
                return (
                  <div
                    key={rev.id}
                    onClick={() => setSelectedRevision(rev)}
                    className={`cursor-pointer p-4 space-y-1.5 ${
                      selectedRevision?.id === rev.id ? 'bg-accent/60' : 'hover:bg-secondary/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        Rev #{rev.revision_no} · {rev.revision_type}
                      </span>
                      <StatusChip
                        label={rev.status === 'finalized' ? 'Final (SoD OK)' : rev.status}
                        tone={rev.status === 'finalized' ? 'success' : 'warning'}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">{rev.reason}</p>
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-muted-foreground">
                        {formatDateID(rev.created_at)}
                      </span>
                      <span className="font-semibold text-foreground">
                        Delta Net {formatCurrency(rev.total_delta_net, currency)}
                      </span>
                    </div>
                    {rev.status === 'draft' && canApprove ? (
                      <div className="pt-2 flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={submitting}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleApproveRevision(rev);
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Setujui &amp; Finalisasi (SoD)
                        </Button>
                        {isSameRequester ? (
                          <span className="text-[11px] text-[var(--warning-text)]">
                            Anda pemohon — self-approve akan ditolak PostgreSQL
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="border-b border-border bg-secondary/40 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Item Delta Revisi {selectedRevision ? `(Rev #${selectedRevision.revision_no})` : ''}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                  <th className="h-10 px-4">Karyawan</th>
                  <th className="h-10 px-4 text-right">Delta Gross</th>
                  <th className="h-10 px-4 text-right">Delta Potongan</th>
                  <th className="h-10 px-4 text-right">Delta Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {revItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      Pilih revision run untuk melihat item delta.
                    </td>
                  </tr>
                ) : (
                  revItems.map((it) => (
                    <tr key={it.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-foreground">{it.name_snapshot}</p>
                        <p className="text-xs text-muted-foreground">{it.employee_code_snapshot}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatCurrency(it.delta_gross, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[var(--danger-text)]">
                        {formatCurrency(it.delta_deduction, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        {formatCurrency(it.delta_net, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

interface BankBatchPanelProps {
  companyId: string | null;
  currency: string;
  canManage: boolean;
  canApprove: boolean;
  finalizedPeriods: PayrollPeriod[];
  finalizedOffcycleRuns: PayrollOffcycleRun[];
  finalizedRevisions: PayrollRevisionRun[];
  batches: PayrollBankBatch[];
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function PayrollBankBatchPanel({
  companyId,
  currency,
  canManage,
  canApprove,
  finalizedPeriods,
  finalizedOffcycleRuns,
  finalizedRevisions,
  batches,
  onRefresh,
  onError,
  onToast,
}: BankBatchPanelProps) {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const [sourceType, setSourceType] = React.useState<BankBatchSourceType>('regular');
  const [sourceId, setSourceId] = React.useState('');
  const [idemKey, setIdemKey] = React.useState(
    () => `BANK-${getTodayInTimezoneISO(activeTimezone)}`,
  );
  const [submitting, setSubmitting] = React.useState(false);

  const sourceOptions = React.useMemo(() => {
    if (sourceType === 'regular') {
      return finalizedPeriods.map((p) => ({
        id: p.id,
        label: `Reguler ${p.period_start.slice(0, 7)} (Final)`,
      }));
    }
    if (sourceType === 'offcycle') {
      return finalizedOffcycleRuns.map((r) => ({
        id: r.id,
        label: `Off-Cycle ${r.run_type.toUpperCase()} ${r.effective_date} (${r.idempotency_key})`,
      }));
    }
    return finalizedRevisions.map((rv) => ({
      id: rv.id,
      label: `Revisi #${rv.revision_no} (${rv.revision_type} · ${rv.idempotency_key})`,
    }));
  }, [sourceType, finalizedPeriods, finalizedOffcycleRuns, finalizedRevisions]);

  React.useEffect(() => {
    setSourceId((prev) =>
      sourceOptions.some((o) => o.id === prev) ? prev : sourceOptions[0]?.id ?? '',
    );
  }, [sourceOptions]);

  const handleGenerateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId || !sourceId) {
      onError('Pilih sumber payroll final terlebih dahulu.');
      return;
    }
    if (idemKey.trim().length < 4) {
      onError('Kunci idempotensi bank batch minimal 4 karakter.');
      return;
    }
    onError(null);
    onToast(null);
    setSubmitting(true);
    try {
      const res = await payrollService.generateSyntheticBankBatch({
        companyId,
        sourceType,
        sourceId,
        idempotencyKey: idemKey.trim(),
      });
      onToast(
        res.replayed
          ? `Replay idempoten: Bank Batch CSV tersedia (SHA-256: ${res.payload_sha256.slice(0, 12)}…).`
          : `Bank Batch CSV sintetis berhasil dibuat (${res.row_count} baris · SHA-256: ${res.payload_sha256.slice(0, 12)}…).`,
      );
      await onRefresh();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal membuat Bank Batch CSV.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadCsv = (batch: PayrollBankBatch) => {
    const blob = new Blob([batch.csv_payload], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bank-batch-simulasi-${batch.source_type}-${batch.idempotency_key}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-2.5 text-xs text-[var(--info-text)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          File <strong>Bank Batch CSV</strong> di sini berstatus <code>SIMULATION_ONLY</code>{' '}
          (dilengkapi sidik jari integritas <code>SHA-256</code>) hanya untuk simulasi rekonsiliasi
          dan tidak pernah memicu transfer dana ke bank sungguhan.
        </p>
      </div>
      {canManage || canApprove ? (
        <form
          onSubmit={handleGenerateBatch}
          className="rounded-[10px] border border-border bg-card p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2>Generate Bank Transfer Batch CSV (Sintetis)</h2>
            </div>
            <StatusChip label="SIMULATION_ONLY" tone="info" />
          </div>
          <p className="text-xs text-muted-foreground">
            Hanya menerima sumber berstatus <strong>finalized</strong>. Menghasilkan CSV berlabel{' '}
            <code>SIMULATION_ONLY</code> lengkap dengan checksum <code>SHA-256</code> tanpa koneksi
            bank riil.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="bank-src-type" className="text-xs font-medium text-foreground">
                Tipe sumber
              </label>
              <select
                id="bank-src-type"
                name="bank_batch_source_type"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as BankBatchSourceType)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="regular">Payroll Reguler (Final)</option>
                <option value="offcycle">Off-Cycle Run (Final)</option>
                <option value="revision">Revision Run (Final)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="bank-src-id" className="text-xs font-medium text-foreground">
                Sumber final
              </label>
              <select
                id="bank-src-id"
                name="bank_batch_source_id"
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                {sourceOptions.length === 0 ? (
                  <option value="">Belum ada sumber final</option>
                ) : null}
                {sourceOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="bank-idem" className="text-xs font-medium text-foreground">
                Idempotency key
              </label>
              <Input
                id="bank-idem"
                value={idemKey}
                onChange={(e) => setIdemKey(e.target.value)}
              />
            </div>
          </div>

          <Button type="submit" size="sm" disabled={submitting || !sourceId}>
            {submitting ? 'Memproses…' : 'Generate Bank Batch CSV'}
          </Button>
        </form>
      ) : null}

      <div className="rounded-[10px] border border-border bg-card overflow-hidden">
        <div className="border-b border-border bg-secondary/40 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Log Bank Batch CSV Sintetis ({batches.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                <th className="h-10 px-4">Sumber &amp; Key</th>
                <th className="h-10 px-4 text-right">Baris</th>
                <th className="h-10 px-4 text-right">Total Transfer</th>
                <th className="h-10 px-4">SHA-256</th>
                <th className="h-10 px-4">Mode</th>
                <th className="h-10 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    Belum ada bank batch CSV sintetis yang dibuat.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground uppercase">{b.source_type}</p>
                      <p className="text-xs text-muted-foreground">{b.idempotency_key}</p>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{b.row_count}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatCurrency(b.total_transfer_amount, b.currency || currency)}
                    </td>
                    <td
                      className="px-4 py-3 font-mono text-xs text-muted-foreground"
                      title={b.payload_sha256}
                    >
                      {b.payload_sha256.slice(0, 16)}…
                    </td>
                    <td className="px-4 py-3">
                      <StatusChip label="SIMULATION_ONLY" tone="info" />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDownloadCsv(b)}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Unduh CSV
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
