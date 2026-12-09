import * as React from 'react';
import { Download } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { getMyPayslips } from '@/features/payroll/payrollService';
import { downloadPayslipPdf } from '@/features/payroll/payslipPdf';
import { formatDateID, formatIDR } from '@/lib/format';
import type { EmployeePayslip } from '@/types/domain';

export function EmployeePayrollPage() {
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [slips, setSlips] = React.useState<EmployeePayslip[]>([]);
  const [selected, setSelected] = React.useState<EmployeePayslip | null>(null);

  React.useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const data = await getMyPayslips();
        if (active) {
          setSlips(data);
          setSelected(data[0] ?? null);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat slip gaji.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppShell role="employee" pageTitle="Gaji & Slip">
      <div className="space-y-5">
        <PageHeader
          title="Gaji & slip"
          description="Menampilkan slip gaji yang telah difinalisasi HR (Simulasi akademik)."
          action={
            selected ? (
              <Button onClick={() => downloadPayslipPdf(selected)}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Unduh slip PDF
              </Button>
            ) : undefined
          }
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat daftar slip gaji…
          </div>
        ) : slips.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Slip gaji belum tersedia. Slip akan muncul setelah HR memfinalisasi periode payroll.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {slips.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelected(s)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    selected?.id === s.id
                      ? 'border-primary bg-accent text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {s.period_start.slice(0, 7)} · {formatIDR(s.net)}
                </button>
              ))}
            </div>

            {selected ? (
              <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      SIMULASI SLIP GAJI · {formatDateID(selected.period_start)} –{' '}
                      {formatDateID(selected.period_end)}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold text-foreground">
                      {selected.name_snapshot} ({selected.employee_code_snapshot})
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {selected.department_name_snapshot}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusChip label="Final" tone="info" />
                    <StatusChip
                      label={selected.payment_status === 'paid' ? 'Dibayar (Simulasi)' : 'Belum dibayar'}
                      tone={selected.payment_status === 'paid' ? 'success' : 'neutral'}
                    />
                  </div>
                </div>

                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Gaji pokok</dt>
                    <dd className="tabular-nums">{formatIDR(selected.base_salary)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Tunjangan tetap</dt>
                    <dd className="tabular-nums">{formatIDR(selected.fixed_allowance)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">
                      Uang makan ({selected.present_days} hari hadir × {formatIDR(selected.meal_rate)})
                    </dt>
                    <dd className="tabular-nums">{formatIDR(selected.meal_total)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Lembur</dt>
                    <dd className="tabular-nums">{formatIDR(selected.overtime)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Bonus</dt>
                    <dd className="tabular-nums">{formatIDR(selected.bonus)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-t border-border pt-2.5 font-medium">
                    <dt>Total gross</dt>
                    <dd className="tabular-nums">{formatIDR(selected.gross)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 text-[var(--danger-text)]">
                    <dt>Potongan simulasi</dt>
                    <dd className="tabular-nums">-{formatIDR(selected.deduction)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-t border-border pt-3 text-base font-semibold text-foreground">
                    <dt>Take-home pay</dt>
                    <dd className="tabular-nums">{formatIDR(selected.net)}</dd>
                  </div>
                </dl>
              </section>
            ) : null}
          </div>
        )}
      </div>
    </AppShell>
  );
}
