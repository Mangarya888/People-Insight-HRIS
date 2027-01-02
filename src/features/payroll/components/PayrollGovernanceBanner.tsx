import { AlertTriangle, RefreshCw, ShieldCheck, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { PayrollPeriod, PayrollPeriodGovernanceMeta } from '@/types/domain';

interface PayrollGovernanceBannerProps {
  period: PayrollPeriod;
  governanceMeta: PayrollPeriodGovernanceMeta | null;
  currentUserId: string | null;
  activeTimezone: string;
  canManagePayroll: boolean;
  canApprovePayroll: boolean;
  busy: boolean;
  onRecalculate: () => void;
}

function formatGovernanceTimestamp(iso: string | null | undefined, tz: string): string | null {
  if (!iso) return null;
  const datePart = formatDateID(iso);
  const timePart = formatTimeInTimezone(iso, tz);
  return timePart && timePart !== '—' ? `${datePart} ${timePart}` : datePart;
}

export function PayrollGovernanceBanner({
  period,
  governanceMeta,
  currentUserId,
  activeTimezone,
  canManagePayroll,
  canApprovePayroll,
  busy,
  onRecalculate,
}: PayrollGovernanceBannerProps) {
  const isDraft = period.status === 'draft';
  const isStale = isDraft && Boolean(period.is_stale);
  const staleReason = period.stale_reason ?? governanceMeta?.stale_reason ?? null;
  const staleAtLabel = formatGovernanceTimestamp(
    period.stale_at ?? governanceMeta?.stale_at,
    activeTimezone,
  );

  const calculatedBy = period.calculated_by ?? governanceMeta?.calculated_by ?? null;
  const calculatedAtLabel = formatGovernanceTimestamp(
    period.calculated_at ?? governanceMeta?.calculated_at,
    activeTimezone,
  );
  const calculatedByName =
    governanceMeta?.calculated_by_name ??
    (calculatedBy
      ? calculatedBy === currentUserId
        ? 'Anda (Akun Aktif)'
        : `Admin HR (${calculatedBy.slice(0, 8)})`
      : null);

  const approvedBy =
    period.approved_by ??
    period.finalized_by ??
    governanceMeta?.approved_by ??
    null;
  const approvedAtLabel = formatGovernanceTimestamp(
    period.approved_at ?? period.finalized_at ?? governanceMeta?.approved_at,
    activeTimezone,
  );
  const approvedByName =
    governanceMeta?.approved_by_name ??
    (approvedBy ? `Admin Approver (${approvedBy.slice(0, 8)})` : null);

  const isMakerSameAsCurrentUser = Boolean(
    isDraft && calculatedBy && currentUserId && calculatedBy === currentUserId,
  );

  const hasGovernanceInfo = Boolean(calculatedByName || approvedByName);

  if (!isStale && !hasGovernanceInfo) {
    return null;
  }

  return (
    <div className="space-y-2.5" data-testid="payroll-governance-banner">
      {isStale ? (
        <div
          id="payroll-stale-notice"
          role="alert"
          data-testid="payroll-stale-banner"
          className="flex flex-col gap-3 rounded-[10px] border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-[var(--warning-text)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5 text-xs">
              <p className="font-semibold">
                Data sumber berubah — Wajib Hitung Ulang sebelum Finalisasi
              </p>
              <p className="opacity-90 break-words">
                {staleReason
                  ? `Perubahan terdeteksi: ${staleReason}.`
                  : 'Terjadi perubahan pada absensi, izin/cuti, lembur, atau komponen gaji setelah perhitungan terakhir.'}
                {staleAtLabel ? ` (${staleAtLabel})` : ''}
              </p>
            </div>
          </div>
          {canManagePayroll ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onRecalculate}
              className="shrink-0 bg-card text-foreground"
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {busy ? 'Menghitung ulang…' : 'Hitung Ulang'}
            </Button>
          ) : null}
        </div>
      ) : null}

      {hasGovernanceInfo ? (
        <div
          data-testid="payroll-maker-checker-strip"
          className="flex flex-col gap-2 rounded-[10px] border border-border bg-secondary/35 px-4 py-2.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Tata Kelola Maker-Checker
            </span>
            {calculatedByName ? (
              <span className="tabular-nums">
                Dihitung oleh <strong className="font-medium text-foreground">{calculatedByName}</strong>
                {calculatedAtLabel ? ` · ${calculatedAtLabel}` : ''}
              </span>
            ) : null}
            {period.status === 'finalized' && approvedByName ? (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <UserCheck className="h-3.5 w-3.5 text-[var(--success-text)]" aria-hidden="true" />
                Disetujui oleh <strong className="font-medium text-foreground">{approvedByName}</strong>
                {approvedAtLabel ? ` · ${approvedAtLabel}` : ''}
              </span>
            ) : null}
          </div>

          {isMakerSameAsCurrentUser && canApprovePayroll ? (
            <p
              id="payroll-maker-checker-notice"
              data-testid="payroll-maker-checker-block-notice"
              className="font-medium text-[var(--warning-text)]"
            >
              Finalisasi dinonaktifkan (Pembuat = Penyetuju). Gunakan akun Admin/Finance berizin lain.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
