import { CalendarClock, CheckCircle2 } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import type { GroupExpiringContractRadarItem } from '@/features/companies/companyService';
import { formatDateID } from '@/lib/format';

interface GroupContractRadarStripProps {
  items: GroupExpiringContractRadarItem[];
  loading?: boolean;
  switchingCompanyId?: string | null;
  onSelectCompany: (companyId: string) => void;
}

function formatContractTypeLabel(type: string): string {
  switch (type) {
    case 'contract':
      return 'PKWT / Kontrak';
    case 'intern':
      return 'Probation / Magang';
    case 'permanent':
      return 'PKWTT / Evaluasi';
    default:
      return type;
  }
}

export function GroupContractRadarStrip({
  items,
  loading = false,
  switchingCompanyId = null,
  onSelectCompany,
}: GroupContractRadarStripProps) {
  return (
    <section
      aria-label="Radar Kontrak dan Probation Grup"
      className="rounded-[10px] border border-border bg-card p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {items.length > 0 ? (
            <CalendarClock
              className="h-4 w-4 shrink-0 text-[var(--warning-text)]"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-[var(--success-text)]"
              aria-hidden="true"
            />
          )}
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Radar Kontrak &amp; Probation Grup (≤ 60 Hari)
            </h2>
            <p className="text-xs text-muted-foreground">
              Konsolidasi masa berakhir PKWT, magang, dan evaluasi lintas seluruh perusahaan terotorisasi.
            </p>
          </div>
        </div>
        <StatusChip
          variant={items.length > 0 ? 'badge' : 'subtle'}
          tone={loading ? 'neutral' : items.length > 0 ? 'warning' : 'success'}
          label={
            loading
              ? 'Memuat radar…'
              : items.length > 0
                ? `${items.length} segera berakhir`
                : '0 kontrak ≤ 60 hari'
          }
        />
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Tidak ada kontrak atau masa probation aktif yang berakhir dalam 60 hari ke depan pada entitas terpilih.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => {
            const urgencyTone =
              item.days_remaining <= 14
                ? 'danger'
                : item.days_remaining <= 30
                  ? 'warning'
                  : 'info';
            const remainingLabel =
              item.days_remaining <= 0 ? 'Hari ini' : `${item.days_remaining} hari lagi`;

            return (
              <div
                key={`${item.company_id}:${item.employee_id}`}
                className="flex items-start justify-between gap-2.5 rounded-lg border border-border bg-secondary/30 px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                      {item.company_code}
                    </span>
                    <span className="font-semibold text-foreground truncate">
                      {item.full_name}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {item.employee_code} · {item.department_name} ·{' '}
                    {formatContractTypeLabel(item.contract_type)}
                  </p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    Berakhir: {formatDateID(item.end_date)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <StatusChip variant="badge" tone={urgencyTone} label={remainingLabel} />
                  <button
                    type="button"
                    disabled={switchingCompanyId === item.company_id}
                    onClick={() => onSelectCompany(item.company_id)}
                    className="text-[11px] font-medium text-primary underline-offset-2 hover:underline disabled:opacity-50"
                  >
                    Tinjau karyawan
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
