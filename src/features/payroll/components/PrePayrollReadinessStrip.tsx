import * as React from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ClipboardList, Clock, UserCog } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import type { PayrollReadinessSummary } from '@/features/payroll/components/payrollReadinessHelpers';

function RouterSafeLink({
  to,
  className,
  children,
}: {
  to: string;
  className?: string;
  children: React.ReactNode;
}) {
  const inRouter = useInRouterContext();
  if (!inRouter) {
    return (
      <a href={to} className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link to={to} className={className}>
      {children}
    </Link>
  );
}

interface PrePayrollReadinessStripProps {
  summary: PayrollReadinessSummary;
  activeCurrency: string;
  loading?: boolean;
  onSwitchToComponentsTab: () => void;
}

export function PrePayrollReadinessStrip({
  summary,
  activeCurrency,
  loading = false,
  onSwitchToComponentsTab,
}: PrePayrollReadinessStripProps) {
  const taxProfileLabel = activeCurrency === 'SGD' ? 'CPF' : 'PTKP';

  return (
    <section
      aria-label="Checklist Kesiapan Pra-Payroll"
      className="rounded-[10px] border border-border bg-card p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {summary.hasAnyWarning ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warning-text)]" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success-text)]" aria-hidden="true" />
          )}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Kesiapan Pra-Payroll · Periode {summary.periodMonth}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Pemeriksaan cepat non-blocking sebelum generate draft, hitung statutory, atau finalisasi.
            </p>
          </div>
        </div>
        <StatusChip
          variant="subtle"
          tone={loading ? 'neutral' : summary.hasAnyWarning ? 'warning' : 'success'}
          label={
            loading
              ? 'Memeriksa kesiapan…'
              : summary.hasAnyWarning
                ? 'Perlu ditinjau sebelum finalisasi'
                : 'Siap diproses'
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {/* a) Pending leaves / overtime / attendance corrections */}
        <div className="rounded-lg border border-border bg-secondary/30 px-3 py-2.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <ClipboardList className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              Pengajuan Menunggu
            </span>
            <StatusChip
              variant={summary.totalPendingApprovals > 0 ? 'badge' : 'subtle'}
              tone={summary.totalPendingApprovals > 0 ? 'warning' : 'success'}
              label={`${summary.totalPendingApprovals} antrean`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
            <RouterSafeLink
              to="/admin/leaves"
              className="underline-offset-2 hover:text-foreground hover:underline"
            >
              Izin ({summary.pendingLeavesCount})
            </RouterSafeLink>
            <RouterSafeLink
              to="/admin/overtime"
              className="underline-offset-2 hover:text-foreground hover:underline"
            >
              Lembur ({summary.pendingOvertimeCount})
            </RouterSafeLink>
            <RouterSafeLink
              to="/admin/attendance-corrections"
              className="underline-offset-2 hover:text-foreground hover:underline"
            >
              Koreksi ({summary.pendingCorrectionsCount})
            </RouterSafeLink>
          </div>
        </div>

        {/* b) Incomplete check-outs on past dates */}
        <div className="rounded-lg border border-border bg-secondary/30 px-3 py-2.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              Belum Check-out
            </span>
            <StatusChip
              variant={summary.incompleteCheckoutsCount > 0 ? 'badge' : 'subtle'}
              tone={summary.incompleteCheckoutsCount > 0 ? 'warning' : 'success'}
              label={`${summary.incompleteCheckoutsCount} sesi`}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>Hari lampau tanpa jam pulang</span>
            <RouterSafeLink
              to="/admin/attendance"
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Tinjau absensi
            </RouterSafeLink>
          </div>
        </div>

        {/* c) Active employees missing base salary or PTKP/CPF profile */}
        <div className="rounded-lg border border-border bg-secondary/30 px-3 py-2.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <UserCog className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              Kelengkapan Gaji &amp; {taxProfileLabel}
            </span>
            <StatusChip
              variant={summary.totalMissingSetupCount > 0 ? 'badge' : 'subtle'}
              tone={summary.totalMissingSetupCount > 0 ? 'warning' : 'success'}
              label={
                summary.totalMissingSetupCount > 0
                  ? `${summary.missingBaseSalaryCount} gaji · ${summary.missingTaxProfileCount} ${taxProfileLabel}`
                  : 'Lengkap'
              }
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
            <span>
              Tanpa gaji pokok: {summary.missingBaseSalaryCount} · Tanpa {taxProfileLabel}:{' '}
              {summary.missingTaxProfileCount}
            </span>
            <button
              type="button"
              onClick={onSwitchToComponentsTab}
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Lengkapi profil
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
