import * as React from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  formatThousandInput,
  parseNonNegativeInt,
  sanitizeSalaryAmountInput,
} from '@/features/payroll/components/payrollHelpers';
import * as payrollService from '@/features/payroll/payrollService';
import { formatCurrency } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type { Employee, EmployeeTaxProfile, SalaryComponent } from '@/types/domain';

interface SalaryComponentsTabProps {
  employees: Employee[];
  components: SalaryComponent[];
  taxProfiles: EmployeeTaxProfile[];
  activeCurrency: string;
  activeTimezone?: string;
  onSaved: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function SalaryComponentsTab({
  employees,
  components,
  taxProfiles,
  activeCurrency,
  activeTimezone = 'Asia/Makassar',
  onSaved,
  onError,
  onToast,
}: SalaryComponentsTabProps) {
  const [compEmpId, setCompEmpId] = React.useState('');
  const [compMonth, setCompMonth] = React.useState(() =>
    getTodayInTimezoneISO(activeTimezone).slice(0, 7),
  );
  const [compBase, setCompBase] = React.useState('');
  const [compFixed, setCompFixed] = React.useState('');
  const [compMeal, setCompMeal] = React.useState('');
  const [baseError, setBaseError] = React.useState<string | null>(null);
  const [fixedError, setFixedError] = React.useState<string | null>(null);
  const [mealError, setMealError] = React.useState<string | null>(null);
  const [savingComp, setSavingComp] = React.useState(false);

  React.useEffect(() => {
    if (compEmpId && !employees.some((e) => e.id === compEmpId)) {
      setCompEmpId('');
      setCompBase('');
      setCompFixed('');
      setCompMeal('');
      setBaseError(null);
      setFixedError(null);
      setMealError(null);
    }
  }, [compEmpId, employees]);

  const handleSelectComponentEmployee = (nextEmpId: string) => {
    setCompEmpId(nextEmpId);
    onError(null);
    setBaseError(null);
    setFixedError(null);
    setMealError(null);
    if (!nextEmpId) {
      setCompBase('');
      setCompFixed('');
      setCompMeal('');
      return;
    }
    const latestComp = [...components]
      .filter((c) => c.employee_id === nextEmpId)
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
    if (latestComp) {
      setCompBase(formatThousandInput(latestComp.base_salary));
      setCompFixed(formatThousandInput(latestComp.fixed_allowance));
      setCompMeal(formatThousandInput(latestComp.meal_rate));
      if (latestComp.effective_from.length >= 7) {
        setCompMonth(latestComp.effective_from.slice(0, 7));
      }
    } else {
      setCompBase('');
      setCompFixed('');
      setCompMeal('');
    }
  };

  const handleSaveSalaryComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    onToast(null);
    if (!compEmpId || !/^\d{4}-\d{2}$/.test(compMonth)) {
      onError('Pilih karyawan dan bulan efektif.');
      return;
    }
    if (compBase.trim() === '') {
      onError('Gaji pokok wajib diisi.');
      return;
    }
    const inlineErr = baseError ?? fixedError ?? mealError;
    if (inlineErr) {
      onError(inlineErr);
      return;
    }
    const baseParsed = parseNonNegativeInt(compBase, 'Gaji pokok');
    const fixedParsed = parseNonNegativeInt(compFixed, 'Tunjangan tetap');
    const mealParsed = parseNonNegativeInt(compMeal, 'Rate makan');
    const firstErr = baseParsed.error ?? fixedParsed.error ?? mealParsed.error;
    if (firstErr) {
      onError(firstErr);
      return;
    }

    setSavingComp(true);
    try {
      await payrollService.setSalaryComponent({
        employeeId: compEmpId,
        effectiveFrom: `${compMonth}-01`,
        baseSalary: baseParsed.value,
        fixedAllowance: fixedParsed.value,
        mealRate: mealParsed.value,
      });
      onToast('Komponen gaji berhasil disimpan.');
      await onSaved();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal menyimpan komponen gaji.'));
    } finally {
      setSavingComp(false);
    }
  };

  const missingSalaryEmployees = React.useMemo(() => {
    const coveredIds = new Set(components.map((c) => c.employee_id));
    return employees.filter((emp) => !coveredIds.has(emp.id));
  }, [components, employees]);

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-2.5 text-xs text-[var(--info-text)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Tetapkan gaji pokok, tunjangan tetap, dan uang makan per kehadiran di sini; tarif{' '}
          {activeCurrency === 'IDR' ? 'PPh 21 TER & BPJS' : 'SG Statutory Sim'} otomatis mengikuti
          profil pajak masing-masing karyawan.
        </p>
      </div>
      {missingSalaryEmployees.length > 0 ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-xs text-[var(--warning-text)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1.5">
            <p className="font-semibold">
              Belum memiliki komponen gaji ({missingSalaryEmployees.length} karyawan)
            </p>
            <p className="opacity-90">
              Pilih karyawan di bawah ini untuk langsung melengkapi gaji pokok sebelum generate
              payroll (termasuk karyawan nonaktif yang masih aktif selama periode payroll terkait):
            </p>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {missingSalaryEmployees.map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => handleSelectComponentEmployee(emp.id)}
                  className="rounded-md border border-[var(--warning-border)] bg-card px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  {emp.employee_code} · {emp.full_name}
                  {emp.status === 'inactive' ? ' (Nonaktif)' : ''}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSaveSalaryComponent}
          className="lg:col-span-5 rounded-[10px] border border-border bg-card p-5 space-y-4 h-fit"
        >
          <h2 className="text-base font-semibold text-foreground">
            Atur komponen gaji ({activeCurrency})
          </h2>
          <div className="space-y-1">
            <label htmlFor="comp-emp" className="text-xs font-medium text-foreground">
              Karyawan
            </label>
            <select
              id="comp-emp"
              name="comp_emp"
              value={compEmpId}
              onChange={(e) => handleSelectComponentEmployee(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="">
                {employees.length === 0 ? 'Belum ada data karyawan' : '-- Pilih karyawan --'}
              </option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employee_code} · {emp.full_name}
                  {emp.status === 'inactive' ? ' (Nonaktif)' : ''}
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
              Gaji pokok ({activeCurrency})
            </label>
            <Input
              id="comp-base"
              type="text"
              inputMode="numeric"
              placeholder="mis. 7.500.000"
              className="tabular-nums"
              aria-invalid={Boolean(baseError)}
              value={compBase}
              onChange={(e) => {
                const res = sanitizeSalaryAmountInput(e.target.value, compBase);
                setCompBase(res.display);
                setBaseError(res.error);
              }}
            />
            {baseError ? (
              <p role="alert" className="text-[11px] text-[var(--danger-text)]">
                {baseError}
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="comp-fixed" className="text-xs font-medium text-foreground">
                Tunjangan tetap
              </label>
              <Input
                id="comp-fixed"
                type="text"
                inputMode="numeric"
                placeholder="0"
                className="tabular-nums"
                aria-invalid={Boolean(fixedError)}
                value={compFixed}
                onChange={(e) => {
                  const res = sanitizeSalaryAmountInput(e.target.value, compFixed);
                  setCompFixed(res.display);
                  setFixedError(res.error);
                }}
              />
              {fixedError ? (
                <p role="alert" className="text-[11px] text-[var(--danger-text)]">
                  {fixedError}
                </p>
              ) : null}
            </div>
            <div className="space-y-1">
              <label htmlFor="comp-meal" className="text-xs font-medium text-foreground">
                Rate makan / hadir
              </label>
              <Input
                id="comp-meal"
                type="text"
                inputMode="numeric"
                placeholder="0"
                className="tabular-nums"
                aria-invalid={Boolean(mealError)}
                value={compMeal}
                onChange={(e) => {
                  const res = sanitizeSalaryAmountInput(e.target.value, compMeal);
                  setCompMeal(res.display);
                  setMealError(res.error);
                }}
              />
              {mealError ? (
                <p role="alert" className="text-[11px] text-[var(--danger-text)]">
                  {mealError}
                </p>
              ) : null}
            </div>
          </div>
          <Button
            type="submit"
            className="w-full"
            disabled={savingComp || !compEmpId || Boolean(baseError || fixedError || mealError)}
          >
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
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-sm text-muted-foreground"
                    >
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
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCurrency(c.base_salary, activeCurrency)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCurrency(c.fixed_allowance, activeCurrency)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCurrency(c.meal_rate, activeCurrency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {taxProfiles.length > 0 ? (
        <div className="rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="border-b border-border bg-secondary/40 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Profil Pajak &amp; Statutory Sintetis ({taxProfiles.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                  <th className="h-10 px-4">Karyawan</th>
                  <th className="h-10 px-4">Yurisdiksi</th>
                  <th className="h-10 px-4">PTKP / Residensi</th>
                  <th className="h-10 px-4">Metode Pajak</th>
                  <th className="h-10 px-4">
                    {activeCurrency === 'IDR' ? 'BPJS Kesehatan & TK' : 'Skema Statutory'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {taxProfiles.map((tp) => (
                  <tr key={tp.id}>
                    <td className="px-4 py-2.5 font-medium">
                      {tp.employee?.full_name ?? '—'}{' '}
                      <span className="text-xs text-muted-foreground">
                        ({tp.employee?.employee_code ?? '—'})
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusChip label={tp.country_code} tone="info" />
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">
                      {tp.country_code === 'SG' && activeCurrency !== 'IDR'
                        ? tp.sg_residency_status.toUpperCase()
                        : tp.ptkp_status}
                    </td>
                    <td className="px-4 py-2.5">{tp.tax_method}</td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">
                      {tp.country_code === 'SG' && activeCurrency !== 'IDR'
                        ? 'SG Statutory Sim'
                        : `${tp.bpjs_kesehatan_active ? 'Kes' : '—'} · ${tp.bpjs_tk_active ? 'TK' : '—'}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
