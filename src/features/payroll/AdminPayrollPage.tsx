import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { listEmployees } from '@/features/employees/employeeService';
import {
  finalizePayroll,
  generatePayroll,
  listPayrollPeriods,
  listPayrollRecordsByPeriod,
  listSalaryComponents,
  markPayrollPaid,
  setSalaryComponent,
  updatePayrollDraft,
} from '@/features/payroll/payrollService';
import { formatDateID, formatIDR } from '@/lib/format';
import type {
  Employee,
  PayrollPeriod,
  PayrollRecord,
  SalaryComponent,
} from '@/types/domain';

export function AdminPayrollPage() {
  const [tab, setTab] = React.useState<'periods' | 'components'>('periods');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [components, setComponents] = React.useState<SalaryComponent[]>([]);
  const [periods, setPeriods] = React.useState<PayrollPeriod[]>([]);
  const [selectedPeriod, setSelectedPeriod] = React.useState<PayrollPeriod | null>(null);
  const [records, setRecords] = React.useState<PayrollRecord[]>([]);
  const [selectedRecord, setSelectedRecord] = React.useState<PayrollRecord | null>(null);

  // Generate period input (YYYY-MM)
  const [monthInput, setMonthInput] = React.useState('2026-11');
  const [generating, setGenerating] = React.useState(false);

  // Draft adjustment form
  const [adjOvertime, setAdjOvertime] = React.useState('0');
  const [adjBonus, setAdjBonus] = React.useState('0');
  const [adjDeduction, setAdjDeduction] = React.useState('0');
  const [savingDraft, setSavingDraft] = React.useState(false);

  // Finalize modal
  const [showFinalizeConfirm, setShowFinalizeConfirm] = React.useState(false);
  const [finalizing, setFinalizing] = React.useState(false);

  // Salary component form
  const [compEmpId, setCompEmpId] = React.useState('');
  const [compMonth, setCompMonth] = React.useState('2026-11');
  const [compBase, setCompBase] = React.useState('4000000');
  const [compFixed, setCompFixed] = React.useState('300000');
  const [compMeal, setCompMeal] = React.useState('25000');
  const [savingComp, setSavingComp] = React.useState(false);

  const loadPeriodRecords = React.useCallback(async (period: PayrollPeriod | null) => {
    if (!period) {
      setRecords([]);
      setSelectedRecord(null);
      return;
    }
    const recs = await listPayrollRecordsByPeriod(period.id);
    setRecords(recs);
    setSelectedRecord((prev) => recs.find((r) => r.id === prev?.id) ?? recs[0] ?? null);
  }, []);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [empRes, compRes, periodRes] = await Promise.allSettled([
        listEmployees(),
        listSalaryComponents(),
        listPayrollPeriods(),
      ]);

      const errors: string[] = [];

      if (empRes.status === 'fulfilled') {
        setEmployees(empRes.value);
        if (!compEmpId && empRes.value.length > 0) {
          setCompEmpId(empRes.value[0].id);
        }
      } else {
        errors.push(
          empRes.reason instanceof Error ? empRes.reason.message : 'Gagal memuat daftar karyawan.',
        );
      }

      if (compRes.status === 'fulfilled') {
        setComponents(compRes.value);
      } else {
        errors.push(
          compRes.reason instanceof Error
            ? compRes.reason.message
            : 'Gagal memuat komponen gaji.',
        );
      }

      if (periodRes.status === 'fulfilled') {
        setPeriods(periodRes.value);
        const activePer =
          periodRes.value.find((p) => p.id === selectedPeriod?.id) ?? periodRes.value[0] ?? null;
        setSelectedPeriod(activePer);
        await loadPeriodRecords(activePer);
      } else {
        errors.push(
          periodRes.reason instanceof Error
            ? periodRes.reason.message
            : 'Gagal memuat periode payroll.',
        );
      }

      if (errors.length > 0) {
        setErrorMsg(errors[0]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data payroll.');
    } finally {
      setLoading(false);
    }
  }, [compEmpId, loadPeriodRecords, selectedPeriod?.id]);

  React.useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (selectedRecord) {
      setAdjOvertime(String(selectedRecord.overtime));
      setAdjBonus(String(selectedRecord.bonus));
      setAdjDeduction(String(selectedRecord.deduction));
    }
  }, [selectedRecord]);

  const handleSelectPeriod = async (p: PayrollPeriod) => {
    setSelectedPeriod(p);
    await loadPeriodRecords(p);
  };

  const handleGenerate = async () => {
    if (!/^\d{4}-\d{2}$/.test(monthInput)) {
      setErrorMsg('Pilih bulan kalender terlebih dahulu.');
      return;
    }
    setErrorMsg(null);
    setToastMsg(null);
    setGenerating(true);
    try {
      const per = await generatePayroll(`${monthInput}-01`);
      setSelectedPeriod(per);
      setToastMsg(`Draft payroll periode ${monthInput} berhasil di-generate.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal generate payroll.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveDraftAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;
    setErrorMsg(null);
    setToastMsg(null);
    setSavingDraft(true);
    try {
      const updated = await updatePayrollDraft({
        recordId: selectedRecord.id,
        overtime: Math.max(0, Math.trunc(Number(adjOvertime) || 0)),
        bonus: Math.max(0, Math.trunc(Number(adjBonus) || 0)),
        deduction: Math.max(0, Math.trunc(Number(adjDeduction) || 0)),
      });
      setSelectedRecord(updated);
      setToastMsg(`Draft ${updated.name_snapshot} berhasil diperbarui.`);
      await loadPeriodRecords(selectedPeriod);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan penyesuaian draft.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleFinalize = async () => {
    if (!selectedPeriod) return;
    setErrorMsg(null);
    setFinalizing(true);
    try {
      const finalized = await finalizePayroll(selectedPeriod.id);
      setShowFinalizeConfirm(false);
      setSelectedPeriod(finalized);
      setToastMsg('Periode payroll berhasil difinalisasi dan dipublikasikan ke karyawan.');
      await loadAll();
    } catch (err) {
      setShowFinalizeConfirm(false);
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memfinalisasi payroll.');
    } finally {
      setFinalizing(false);
    }
  };

  const handleMarkPaid = async (rec: PayrollRecord) => {
    setErrorMsg(null);
    try {
      await markPayrollPaid(rec.id);
      setToastMsg(`Status pembayaran simulasi ${rec.name_snapshot} ditandai Dibayar.`);
      await loadPeriodRecords(selectedPeriod);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status pembayaran.');
    }
  };

  const handleSaveSalaryComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setToastMsg(null);
    if (!compEmpId || !/^\d{4}-\d{2}$/.test(compMonth)) {
      setErrorMsg('Pilih karyawan dan bulan efektif.');
      return;
    }
    setSavingComp(true);
    try {
      await setSalaryComponent({
        employeeId: compEmpId,
        effectiveFrom: `${compMonth}-01`,
        baseSalary: Math.trunc(Number(compBase) || 0),
        fixedAllowance: Math.trunc(Number(compFixed) || 0),
        mealRate: Math.trunc(Number(compMeal) || 0),
      });
      setToastMsg('Komponen gaji berhasil disimpan.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan komponen gaji.');
    } finally {
      setSavingComp(false);
    }
  };

  const totalGross = records.reduce((sum, r) => sum + r.gross, 0);
  const totalNet = records.reduce((sum, r) => sum + r.net, 0);

  return (
    <AppShell role="admin" pageTitle="Payroll">
      <div className="space-y-5">
        <PageHeader
          title="Payroll"
          description="Simulasi akademik — tidak melakukan pembayaran nyata atau pemotongan pajak/BPJS."
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {toastMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[#BBF7D0] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {toastMsg}
          </div>
        ) : null}

        <div className="border-b border-border flex gap-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'periods'}
            onClick={() => setTab('periods')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'periods'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Periode payroll
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'components'}
            onClick={() => setTab('components')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'components'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Komponen gaji ({components.length})
          </button>
        </div>

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Memuat data payroll…
          </div>
        ) : tab === 'periods' ? (
          <div className="space-y-5">
            {/* Generate Toolbar */}
            <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-4">
              <div className="space-y-1">
                <label htmlFor="pay-month" className="text-xs font-medium text-foreground">
                  Bulan kalender selesai (WITA)
                </label>
                <Input
                  id="pay-month"
                  type="month"
                  value={monthInput}
                  onChange={(e) => setMonthInput(e.target.value)}
                  className="w-44"
                />
              </div>
              <Button onClick={() => void handleGenerate()} disabled={generating}>
                {generating ? 'Memproses…' : 'Generate draft payroll'}
              </Button>
              {selectedPeriod && selectedPeriod.status === 'draft' ? (
                <Button
                  variant="outline"
                  onClick={() => setShowFinalizeConfirm(true)}
                  disabled={records.length === 0}
                >
                  Finalisasi periode
                </Button>
              ) : null}
            </div>

            {periods.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {periods.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void handleSelectPeriod(p)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      selectedPeriod?.id === p.id
                        ? 'border-primary bg-accent text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {p.period_start.slice(0, 7)} ({p.status === 'finalized' ? 'Final' : 'Draft'})
                  </button>
                ))}
              </div>
            ) : null}

            {selectedPeriod ? (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <MetricCard
                    label="Periode dipilih"
                    value={selectedPeriod.period_start.slice(0, 7)}
                    helper={`Status: ${selectedPeriod.status === 'finalized' ? 'Final (immutable)' : 'Draft'}`}
                  />
                  <MetricCard
                    label="Total gross"
                    value={formatIDR(totalGross)}
                    helper={`${records.length} karyawan eligible`}
                  />
                  <MetricCard
                    label="Total net"
                    value={formatIDR(totalNet)}
                    helper="Integer IDR"
                  />
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-7 rounded-[10px] border border-border bg-card overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[540px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                            <th className="h-11 px-4">Karyawan</th>
                            <th className="h-11 px-4 text-right">Hadir</th>
                            <th className="h-11 px-4 text-right">Gross</th>
                            <th className="h-11 px-4 text-right">Net</th>
                            <th className="h-11 px-4">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {records.map((rec) => (
                            <tr
                              key={rec.id}
                              onClick={() => setSelectedRecord(rec)}
                              className={`cursor-pointer ${
                                selectedRecord?.id === rec.id
                                  ? 'bg-accent/60'
                                  : 'hover:bg-secondary/40'
                              }`}
                            >
                              <td className="px-4 py-3">
                                <p className="font-medium">{rec.name_snapshot}</p>
                                <p className="text-xs text-muted-foreground">
                                  {rec.employee_code_snapshot} · {rec.department_name_snapshot}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-right tabular-nums">{rec.present_days} hr</td>
                              <td className="px-4 py-3 text-right tabular-nums">{formatIDR(rec.gross)}</td>
                              <td className="px-4 py-3 text-right font-semibold tabular-nums">
                                {formatIDR(rec.net)}
                              </td>
                              <td className="px-4 py-3">
                                <StatusChip
                                  label={rec.payment_status === 'paid' ? 'Dibayar' : 'Belum dibayar'}
                                  tone={rec.payment_status === 'paid' ? 'success' : 'neutral'}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {selectedRecord ? (
                    <aside className="lg:col-span-5 rounded-[10px] border border-border bg-card p-5 space-y-4">
                      <div className="flex items-start justify-between border-b border-border pb-3">
                        <div>
                          <h2 className="text-base font-semibold text-foreground">
                            {selectedRecord.name_snapshot}
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            {selectedRecord.employee_code_snapshot} ·{' '}
                            {formatDateID(selectedPeriod.period_start)} –{' '}
                            {formatDateID(selectedPeriod.period_end)}
                          </p>
                        </div>
                        <StatusChip
                          label={selectedPeriod.status === 'finalized' ? 'Final' : 'Draft'}
                          tone={selectedPeriod.status === 'finalized' ? 'info' : 'neutral'}
                        />
                      </div>

                      <dl className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground">Gaji pokok</dt>
                          <dd className="tabular-nums">{formatIDR(selectedRecord.base_salary)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground">Tunjangan tetap</dt>
                          <dd className="tabular-nums">{formatIDR(selectedRecord.fixed_allowance)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground">
                            Uang makan ({selectedRecord.present_days} × {formatIDR(selectedRecord.meal_rate)})
                          </dt>
                          <dd className="tabular-nums">{formatIDR(selectedRecord.meal_total)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground">Lembur</dt>
                          <dd className="tabular-nums">{formatIDR(selectedRecord.overtime)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground">Bonus</dt>
                          <dd className="tabular-nums">{formatIDR(selectedRecord.bonus)}</dd>
                        </div>
                        <div className="flex justify-between border-t border-border pt-2 font-medium">
                          <dt>Total gross</dt>
                          <dd className="tabular-nums">{formatIDR(selectedRecord.gross)}</dd>
                        </div>
                        <div className="flex justify-between text-[var(--danger-text)]">
                          <dt>Potongan</dt>
                          <dd className="tabular-nums">-{formatIDR(selectedRecord.deduction)}</dd>
                        </div>
                        <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
                          <dt>Gaji bersih (Net)</dt>
                          <dd className="tabular-nums">{formatIDR(selectedRecord.net)}</dd>
                        </div>
                      </dl>

                      {selectedPeriod.status === 'draft' ? (
                        <form onSubmit={handleSaveDraftAdjustment} className="space-y-3 border-t border-border pt-4">
                          <p className="text-xs font-semibold text-foreground">Penyesuaian draft</p>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label htmlFor="adj-ot" className="text-[11px] text-muted-foreground">
                                Lembur
                              </label>
                              <Input
                                id="adj-ot"
                                type="number"
                                min={0}
                                value={adjOvertime}
                                onChange={(e) => setAdjOvertime(e.target.value)}
                              />
                            </div>
                            <div>
                              <label htmlFor="adj-bonus" className="text-[11px] text-muted-foreground">
                                Bonus
                              </label>
                              <Input
                                id="adj-bonus"
                                type="number"
                                min={0}
                                value={adjBonus}
                                onChange={(e) => setAdjBonus(e.target.value)}
                              />
                            </div>
                            <div>
                              <label htmlFor="adj-ded" className="text-[11px] text-muted-foreground">
                                Potongan
                              </label>
                              <Input
                                id="adj-ded"
                                type="number"
                                min={0}
                                value={adjDeduction}
                                onChange={(e) => setAdjDeduction(e.target.value)}
                              />
                            </div>
                          </div>
                          <Button type="submit" size="sm" className="w-full" disabled={savingDraft}>
                            {savingDraft ? 'Menghitung…' : 'Simpan penyesuaian'}
                          </Button>
                        </form>
                      ) : selectedRecord.payment_status === 'unpaid' ? (
                        <div className="border-t border-border pt-4">
                          <Button
                            size="sm"
                            className="w-full"
                            onClick={() => void handleMarkPaid(selectedRecord)}
                          >
                            Tandai dibayar (simulasi)
                          </Button>
                        </div>
                      ) : null}
                    </aside>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                Belum ada periode payroll. Pilih bulan selesai lalu klik Generate draft payroll.
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSaveSalaryComponent}
              className="lg:col-span-5 rounded-[10px] border border-border bg-card p-5 space-y-4 h-fit"
            >
              <h2 className="text-base font-semibold text-foreground">Atur komponen gaji</h2>
              <div className="space-y-1">
                <label htmlFor="comp-emp" className="text-xs font-medium text-foreground">
                  Karyawan
                </label>
                <select
                  id="comp-emp"
                  value={compEmpId}
                  onChange={(e) => setCompEmpId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  {employees.length === 0 ? (
                    <option value="">Belum ada data karyawan</option>
                  ) : null}
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employee_code} · {emp.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="comp-month" className="text-xs font-medium text-foreground">
                  Berlaku mulai (tanggal 1 bulan)
                </label>
                <Input
                  id="comp-month"
                  type="month"
                  value={compMonth}
                  onChange={(e) => setCompMonth(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="comp-base" className="text-xs font-medium text-foreground">
                  Gaji pokok (IDR)
                </label>
                <Input
                  id="comp-base"
                  type="number"
                  min={0}
                  value={compBase}
                  onChange={(e) => setCompBase(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="comp-fixed" className="text-xs font-medium text-foreground">
                    Tunjangan tetap
                  </label>
                  <Input
                    id="comp-fixed"
                    type="number"
                    min={0}
                    value={compFixed}
                    onChange={(e) => setCompFixed(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="comp-meal" className="text-xs font-medium text-foreground">
                    Rate makan / hadir
                  </label>
                  <Input
                    id="comp-meal"
                    type="number"
                    min={0}
                    value={compMeal}
                    onChange={(e) => setCompMeal(e.target.value)}
                  />
                </div>
              </div>
              <Button type="submit" className="w-full" disabled={savingComp}>
                {savingComp ? 'Menyimpan…' : 'Simpan komponen'}
              </Button>
            </form>

            <div className="lg:col-span-7 rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                      <th className="h-11 px-4">Karyawan</th>
                      <th className="h-11 px-4">Efektif</th>
                      <th className="h-11 px-4 text-right">Pokok</th>
                      <th className="h-11 px-4 text-right">Tetap</th>
                      <th className="h-11 px-4 text-right">Makan/hr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {components.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-sm text-muted-foreground">
                          Belum ada komponen gaji terdaftar.
                        </td>
                      </tr>
                    ) : (
                      components.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-3 font-medium">
                            {c.employee?.full_name ?? '—'}{' '}
                            <span className="text-xs text-muted-foreground">
                              ({c.employee?.employee_code ?? '—'})
                            </span>
                          </td>
                          <td className="px-4 py-3 tabular-nums">{c.effective_from}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{formatIDR(c.base_salary)}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{formatIDR(c.fixed_allowance)}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{formatIDR(c.meal_rate)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Finalize Confirmation Dialog */}
        {showFinalizeConfirm && selectedPeriod ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi finalisasi payroll"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg">
              <h2 className="text-lg font-semibold text-foreground">
                Finalisasi periode {selectedPeriod.period_start.slice(0, 7)}?
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Finalisasi mengunci nilai dan memublikasikan slip ke{' '}
                <strong>{records.length} karyawan</strong> dengan total net{' '}
                <strong className="tabular-nums">{formatIDR(totalNet)}</strong>. Record final
                tidak dapat diedit ulang.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowFinalizeConfirm(false)}
                  disabled={finalizing}
                >
                  Batal
                </Button>
                <Button onClick={() => void handleFinalize()} disabled={finalizing}>
                  {finalizing ? 'Memfinalisasi…' : 'Ya, finalisasi'}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
