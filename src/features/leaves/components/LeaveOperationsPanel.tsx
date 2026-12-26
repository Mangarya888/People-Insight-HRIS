import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import {
  balanceAdjustmentSchema,
  reverseDeductionSchema,
} from '@/features/leaves/leavePolicySchemas';
import {
  adjustLeaveBalance,
  expireLeaveBalances,
  listEmployeeLeaveLedger,
  reverseLeaveDeduction,
  runLeaveAccrual,
  runLeaveCarryForward,
  type AccrualRunResult,
  type CarryForwardRunResult,
  type ExpiryRunResult,
} from '@/features/leaves/leaveOperationsService';
import { formatDateID } from '@/lib/format';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  Employee,
  LeaveBalanceLedgerEntry,
  LeavePolicy,
  LeaveTypeConfig,
} from '@/types/domain';

interface LeaveOperationsPanelProps {
  section: 'accrual' | 'carry_forward' | 'adjustments';
  employees: Employee[];
  leaveTypes: LeaveTypeConfig[];
  policies: LeavePolicy[];
}

export function LeaveOperationsPanel({
  section,
  employees,
  leaveTypes,
  policies,
}: LeaveOperationsPanelProps) {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const todayLocal = getTodayInTimezoneISO(activeTimezone);

  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Accrual state
  const [accrualMonth, setAccrualMonth] = React.useState(() => todayLocal.slice(0, 7));
  const [accrualPolicyId, setAccrualPolicyId] = React.useState('');
  const [confirmAccrual, setConfirmAccrual] = React.useState(false);
  const [accrualResult, setAccrualResult] = React.useState<AccrualRunResult | null>(null);

  // Carry-Forward & Expiry state
  const currentYear = Number(todayLocal.slice(0, 4)) || new Date().getFullYear();
  const [fromYear, setFromYear] = React.useState(String(currentYear - 1));
  const [cfLeaveTypeId, setCfLeaveTypeId] = React.useState('');
  const [confirmCf, setConfirmCf] = React.useState(false);
  const [cfResult, setCfResult] = React.useState<CarryForwardRunResult | null>(null);

  const [expiryAsOf, setExpiryAsOf] = React.useState(() => todayLocal);
  const [confirmExpiry, setConfirmExpiry] = React.useState(false);
  const [expiryResult, setExpiryResult] = React.useState<ExpiryRunResult | null>(null);

  // Adjustment & Reversal state
  const [adjEmpId, setAdjEmpId] = React.useState(employees[0]?.id ?? '');
  const [adjLtId, setAdjLtId] = React.useState(
    leaveTypes.find((l) => l.deducts_balance)?.id ?? leaveTypes[0]?.id ?? '',
  );
  const [adjType, setAdjType] = React.useState<'opening_balance' | 'hr_adjustment'>('opening_balance');
  const [adjDelta, setAdjDelta] = React.useState('');
  const [adjDate, setAdjDate] = React.useState(() => todayLocal);
  const [adjExpires, setAdjExpires] = React.useState('');
  const [adjNote, setAdjNote] = React.useState('');

  const [ledgerRows, setLedgerRows] = React.useState<LeaveBalanceLedgerEntry[]>([]);
  const [ledgerLoading, setLedgerLoading] = React.useState(false);
  const [selectedDebit, setSelectedDebit] = React.useState<LeaveBalanceLedgerEntry | null>(null);
  const [revDays, setRevDays] = React.useState('');
  const [revNote, setRevNote] = React.useState('');
  const [confirmRev, setConfirmRev] = React.useState(false);

  React.useEffect(() => {
    if (!adjEmpId && employees[0]?.id) setAdjEmpId(employees[0].id);
  }, [adjEmpId, employees]);

  React.useEffect(() => {
    if (!adjLtId && leaveTypes[0]?.id) {
      setAdjLtId(leaveTypes.find((l) => l.deducts_balance)?.id ?? leaveTypes[0].id);
    }
  }, [adjLtId, leaveTypes]);

  const loadLedger = React.useCallback(async () => {
    if (section !== 'adjustments' || !adjEmpId) return;
    setLedgerLoading(true);
    try {
      const rows = await listEmployeeLeaveLedger({
        employeeId: adjEmpId,
        leaveTypeId: adjLtId || null,
      });
      setLedgerRows(rows);
    } catch {
      setLedgerRows([]);
    } finally {
      setLedgerLoading(false);
    }
  }, [section, adjEmpId, adjLtId]);

  React.useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const reversibleDebits = React.useMemo(
    () =>
      ledgerRows.filter(
        (r) =>
          (r.entry_type === 'approved_deduction' || r.entry_type === 'hr_adjustment') &&
          r.delta_days < 0,
      ),
    [ledgerRows],
  );

  const handleRunAccrual = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await runLeaveAccrual({
        periodMonth: `${accrualMonth}-01`,
        policyId: accrualPolicyId || null,
      });
      setAccrualResult(res);
      setConfirmAccrual(false);
      setSuccessMsg(
        `Accrual periode ${accrualMonth} selesai: ${res.created} dibuat, ${res.skipped} dilewati.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan accrual.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunCarryForward = async () => {
    const fy = Number(fromYear);
    if (!Number.isInteger(fy) || fy < 2000) {
      setErrorMsg('Tahun sumber tidak valid.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await runLeaveCarryForward({
        fromYear: fy,
        toYear: fy + 1,
        leaveTypeId: cfLeaveTypeId || null,
      });
      setCfResult(res);
      setConfirmCf(false);
      setSuccessMsg(
        `Carry-forward ${fy} → ${fy + 1} selesai: ${res.transferred} ditransfer, ${res.expired} kedaluwarsa, ${res.skipped} dilewati.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan carry-forward.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExpireBalances = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await expireLeaveBalances(expiryAsOf);
      setExpiryResult(res);
      setConfirmExpiry(false);
      setSuccessMsg(
        `Proses kedaluwarsa selesai: ${res.expired_lots} lot kedaluwarsa, ${res.skipped} dilewati.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses kedaluwarsa saldo.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsed = balanceAdjustmentSchema.safeParse({
      employee_id: adjEmpId,
      leave_type_id: adjLtId,
      entry_type: adjType,
      delta_days: Number(adjDelta),
      effective_date: adjDate,
      expires_at: adjExpires,
      note: adjNote,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Data penyesuaian tidak valid.');
      return;
    }

    setSubmitting(true);
    try {
      await adjustLeaveBalance(parsed.data);
      setSuccessMsg('Penyesuaian saldo berhasil dicatat ke buku besar.');
      setAdjDelta('');
      setAdjNote('');
      await loadLedger();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencatat penyesuaian saldo.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverseSubmit = async () => {
    if (!selectedDebit) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsed = reverseDeductionSchema.safeParse({
      original_debit_ledger_id: selectedDebit.id,
      reverse_days: Number(revDays),
      note: revNote,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Data reversal tidak valid.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await reverseLeaveDeduction(parsed.data);
      setSuccessMsg(`Reversal +${res.delta_days} hari berhasil dicatat.`);
      setSelectedDebit(null);
      setConfirmRev(false);
      setRevDays('');
      setRevNote('');
      await loadLedger();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal melakukan reversal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2.5 text-sm text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : null}

      {successMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
        >
          {successMsg}
        </div>
      ) : null}

      {section === 'accrual' ? (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Proses Accrual & Kuota Berkala
            </h3>
            <p className="text-xs text-muted-foreground">
              Idempoten: pengulangan pada periode dan parameter yang sama akan otomatis dilewati.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="accrual-month" className="text-xs font-medium text-foreground">
                Periode Bulan
              </label>
              <Input
                id="accrual-month"
                type="month"
                value={accrualMonth}
                onChange={(e) => setAccrualMonth(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="accrual-policy" className="text-xs font-medium text-foreground">
                Cakupan Kebijakan (opsional)
              </label>
              <select
                id="accrual-policy"
                name="accrual_policy"
                value={accrualPolicyId}
                onChange={(e) => setAccrualPolicyId(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                <option value="">Semua Kebijakan Aktif</option>
                {policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.policy_code} v{p.version} — {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {confirmAccrual ? (
            <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 space-y-2 text-xs">
              <p className="font-medium text-[var(--warning-text)]">
                Konfirmasi eksekusi accrual untuk periode {accrualMonth}?
              </p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void handleRunAccrual()} disabled={submitting}>
                  {submitting ? 'Memproses…' : 'Ya, Jalankan Accrual'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmAccrual(false)}
                  disabled={submitting}
                >
                  Batal
                </Button>
              </div>
            </div>
          ) : (
            <Button onClick={() => setConfirmAccrual(true)} disabled={submitting}>
              Jalankan Accrual Periode
            </Button>
          )}

          {accrualResult ? (
            <div className="grid grid-cols-3 gap-3 border-t border-border pt-3 text-center text-xs">
              <div className="rounded-lg bg-secondary/40 p-3">
                <div className="text-muted-foreground">Diproses</div>
                <div className="text-lg font-semibold text-foreground">{accrualResult.processed}</div>
              </div>
              <div className="rounded-lg bg-secondary/40 p-3">
                <div className="text-muted-foreground">Entri Dibuat</div>
                <div className="text-lg font-semibold text-foreground">{accrualResult.created}</div>
              </div>
              <div className="rounded-lg bg-secondary/40 p-3">
                <div className="text-muted-foreground">Dilewati</div>
                <div className="text-lg font-semibold text-foreground">{accrualResult.skipped}</div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === 'carry_forward' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Carry-Forward Akhir Tahun
              </h3>
              <p className="text-xs text-muted-foreground">
                Memindahkan sisa saldo per 31 Desember ke tahun berikutnya sesuai batas kebijakan dan
                menghanguskan kelebihannya.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="cf-year" className="text-xs font-medium text-foreground">
                  Tahun Sumber
                </label>
                <Input
                  id="cf-year"
                  type="number"
                  min={2020}
                  max={2100}
                  value={fromYear}
                  onChange={(e) => setFromYear(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="cf-lt" className="text-xs font-medium text-foreground">
                  Jenis Cuti (opsional)
                </label>
                <select
                  id="cf-lt"
                  name="cf_lt"
                  value={cfLeaveTypeId}
                  onChange={(e) => setCfLeaveTypeId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">Semua Jenis Cuti</option>
                  {leaveTypes.map((lt) => (
                    <option key={lt.id} value={lt.id}>
                      {lt.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {confirmCf ? (
              <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 space-y-2 text-xs">
                <p className="font-medium text-[var(--warning-text)]">
                  Konfirmasi carry-forward dari tahun {fromYear} ke {Number(fromYear) + 1}?
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => void handleRunCarryForward()}
                    disabled={submitting}
                  >
                    {submitting ? 'Memproses…' : 'Ya, Proses Carry-Forward'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmCf(false)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                </div>
              </div>
            ) : (
              <Button onClick={() => setConfirmCf(true)} disabled={submitting}>
                Proses Carry-Forward
              </Button>
            )}
            {cfResult ? (
              <div className="grid grid-cols-3 gap-2 border-t border-border pt-3 text-center text-xs">
                <div className="rounded-lg bg-secondary/40 p-2">
                  <div className="text-muted-foreground">Ditransfer</div>
                  <div className="font-semibold text-foreground">{cfResult.transferred}</div>
                </div>
                <div className="rounded-lg bg-secondary/40 p-2">
                  <div className="text-muted-foreground">Hangus</div>
                  <div className="font-semibold text-foreground">{cfResult.expired}</div>
                </div>
                <div className="rounded-lg bg-secondary/40 p-2">
                  <div className="text-muted-foreground">Dilewati</div>
                  <div className="font-semibold text-foreground">{cfResult.skipped}</div>
                </div>
              </div>
            ) : null}
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Kedaluwarsa Saldo Lot
              </h3>
              <p className="text-xs text-muted-foreground">
                Menghanguskan sisa lot saldo yang melewati tanggal kedaluwarsa sebelum tanggal cutoff.
              </p>
            </div>
            <div className="space-y-1">
              <label htmlFor="exp-date" className="text-xs font-medium text-foreground">
                Tanggal Cutoff Kedaluwarsa
              </label>
              <Input
                id="exp-date"
                type="date"
                value={expiryAsOf}
                onChange={(e) => setExpiryAsOf(e.target.value)}
              />
            </div>
            {confirmExpiry ? (
              <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 space-y-2 text-xs">
                <p className="font-medium text-[var(--warning-text)]">
                  Konfirmasi proses kedaluwarsa saldo per {formatDateID(expiryAsOf)}?
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => void handleExpireBalances()}
                    disabled={submitting}
                  >
                    {submitting ? 'Memproses…' : 'Ya, Proses Kedaluwarsa'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmExpiry(false)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                </div>
              </div>
            ) : (
              <Button onClick={() => setConfirmExpiry(true)} disabled={submitting}>
                Jalankan Kedaluwarsa Saldo
              </Button>
            )}
            {expiryResult ? (
              <div className="grid grid-cols-2 gap-2 border-t border-border pt-3 text-center text-xs">
                <div className="rounded-lg bg-secondary/40 p-2">
                  <div className="text-muted-foreground">Lot Kedaluwarsa</div>
                  <div className="font-semibold text-foreground">{expiryResult.expired_lots}</div>
                </div>
                <div className="rounded-lg bg-secondary/40 p-2">
                  <div className="text-muted-foreground">Dilewati</div>
                  <div className="font-semibold text-foreground">{expiryResult.skipped}</div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {section === 'adjustments' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <form
              onSubmit={handleAdjustSubmit}
              className="rounded-xl border border-border bg-card p-5 space-y-3"
            >
              <h3 className="text-base font-semibold text-foreground">
                Penyesuaian Saldo / Saldo Awal
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="adj-emp" className="text-xs font-medium text-foreground">
                    Karyawan
                  </label>
                  <select
                    id="adj-emp"
                    name="adj_emp"
                    value={adjEmpId}
                    onChange={(e) => setAdjEmpId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.employee_code} · {emp.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="adj-lt" className="text-xs font-medium text-foreground">
                    Jenis Cuti
                  </label>
                  <select
                    id="adj-lt"
                    name="adj_lt"
                    value={adjLtId}
                    onChange={(e) => setAdjLtId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    {leaveTypes.map((lt) => (
                      <option key={lt.id} value={lt.id}>
                        {lt.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="adj-type" className="text-xs font-medium text-foreground">
                    Tipe Entri
                  </label>
                  <select
                    id="adj-type"
                    name="adj_type"
                    value={adjType}
                    onChange={(e) =>
                      setAdjType(e.target.value as 'opening_balance' | 'hr_adjustment')
                    }
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="opening_balance">opening_balance</option>
                    <option value="hr_adjustment">hr_adjustment</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="adj-delta" className="text-xs font-medium text-foreground">
                    Jumlah Hari (+/-)
                  </label>
                  <Input
                    id="adj-delta"
                    type="number"
                    step="0.5"
                    value={adjDelta}
                    onChange={(e) => setAdjDelta(e.target.value)}
                    placeholder="mis. 5 atau -2"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="adj-date" className="text-xs font-medium text-foreground">
                    Tanggal Efektif
                  </label>
                  <Input
                    id="adj-date"
                    type="date"
                    value={adjDate}
                    onChange={(e) => setAdjDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="adj-exp" className="text-xs font-medium text-foreground">
                    Kedaluwarsa Lot (opsional)
                  </label>
                  <Input
                    id="adj-exp"
                    type="date"
                    value={adjExpires}
                    onChange={(e) => setAdjExpires(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="adj-note" className="text-xs font-medium text-foreground">
                    Alasan Wajib (min 5 karakter)
                  </label>
                  <Input
                    id="adj-note"
                    value={adjNote}
                    onChange={(e) => setAdjNote(e.target.value)}
                    placeholder="Catatan audit penyesuaian…"
                  />
                </div>
              </div>

              <Button type="submit" disabled={submitting}>
                {submitting ? 'Menyimpan…' : 'Catat Penyesuaian Saldo'}
              </Button>
            </form>

            <div className="rounded-xl border border-border bg-card p-5 space-y-3">
              <h3 className="text-base font-semibold text-foreground">
                Reversal Potongan Cuti
              </h3>
              <p className="text-xs text-muted-foreground">
                Hanya berlaku untuk transaksi debit bertipe `approved_deduction` atau
                `hr_adjustment`. Transaksi `expiry` dan `carry_forward` tidak dapat di-reverse.
              </p>

              <div className="space-y-1">
                <label htmlFor="rev-debit" className="text-xs font-medium text-foreground">
                  Pilih Transaksi Debit Asal
                </label>
                <select
                  id="rev-debit"
                  name="rev_debit"
                  value={selectedDebit?.id ?? ''}
                  onChange={(e) => {
                    const found = reversibleDebits.find((d) => d.id === e.target.value) ?? null;
                    setSelectedDebit(found);
                    setConfirmRev(false);
                  }}
                  className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">-- Pilih transaksi debit --</option>
                  {reversibleDebits.map((d) => (
                    <option key={d.id} value={d.id}>
                      {formatDateID(d.effective_date)} · {d.entry_type} ({d.delta_days} hr) —{' '}
                      {d.note ?? 'Tanpa catatan'}
                    </option>
                  ))}
                </select>
              </div>

              {selectedDebit ? (
                <div className="space-y-3 rounded-lg border border-border bg-secondary/20 p-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="rev-days" className="text-xs font-medium text-foreground">
                        Jumlah Hari Reversal
                      </label>
                      <Input
                        id="rev-days"
                        type="number"
                        step="0.5"
                        min="0.5"
                        max={Math.abs(selectedDebit.delta_days)}
                        value={revDays}
                        onChange={(e) => setRevDays(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="rev-note" className="text-xs font-medium text-foreground">
                        Alasan Reversal (min 5 karakter)
                      </label>
                      <Input
                        id="rev-note"
                        value={revNote}
                        onChange={(e) => setRevNote(e.target.value)}
                      />
                    </div>
                  </div>
                  {confirmRev ? (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        onClick={() => void handleReverseSubmit()}
                        disabled={submitting}
                      >
                        {submitting ? 'Memproses…' : 'Konfirmasi Reversal'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setConfirmRev(false)}
                        disabled={submitting}
                      >
                        Batal
                      </Button>
                    </div>
                  ) : (
                    <Button size="sm" onClick={() => setConfirmRev(true)}>
                      Ajukan Reversal
                    </Button>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Tanggal Efektif</th>
                  <th className="px-4 py-3">Tipe</th>
                  <th className="px-4 py-3">Delta</th>
                  <th className="px-4 py-3">Kedaluwarsa</th>
                  <th className="px-4 py-3">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {ledgerLoading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                      Memuat buku besar saldo…
                    </td>
                  </tr>
                ) : ledgerRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                      Belum ada transaksi saldo untuk karyawan/jenis cuti ini.
                    </td>
                  </tr>
                ) : (
                  ledgerRows.map((row) => (
                    <tr key={row.id} className="hover:bg-secondary/20">
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {formatDateID(row.effective_date)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                        {row.entry_type}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-semibold ${
                          row.delta_days > 0 ? 'text-[var(--success-text)]' : 'text-[var(--danger-text)]'
                        }`}
                      >
                        {row.delta_days > 0 ? `+${row.delta_days}` : row.delta_days} hr
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {row.expires_at ? formatDateID(row.expires_at) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">{row.note ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
