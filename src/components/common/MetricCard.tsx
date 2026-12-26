import { cn } from '@/lib/utils';

type DeltaTone = 'positive' | 'negative' | 'neutral';

interface MetricCardProps {
  label: string;
  value: string;
  helper?: string;
  delta?: string;
  deltaTone?: DeltaTone;
  target?: string;
  loading?: boolean;
  className?: string;
}

const DELTA_TONE_CLASS: Record<DeltaTone, string> = {
  positive:
    'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]',
  negative:
    'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]',
  neutral:
    'border-[var(--neutral-border)] bg-[var(--neutral-bg)] text-[var(--neutral-text)]',
};

export function MetricCard({
  label,
  value,
  helper,
  delta,
  deltaTone = 'neutral',
  target,
  loading = false,
  className,
}: MetricCardProps) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-[10px] border border-border bg-card p-4 md:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md',
        className,
      )}
      aria-busy={loading || undefined}
    >
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {loading ? (
        <div
          className="skeleton-shimmer pi-shimmer mt-2 h-8 w-24 rounded-md"
          aria-label={`Memuat ${label}`}
        />
      ) : (
        <p className="mt-1.5 min-w-0 break-words text-xl xl:text-2xl leading-tight font-semibold tracking-tight text-foreground tabular-nums">
          {value}
        </p>
      )}
      {!loading && delta ? (
        <div className="mt-1.5 min-w-0 flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-tight tabular-nums',
              DELTA_TONE_CLASS[deltaTone],
            )}
          >
            {delta}
          </span>
        </div>
      ) : null}
      {loading ? (
        <div className="skeleton-shimmer pi-shimmer mt-2 h-3.5 w-36 rounded" aria-hidden="true" />
      ) : (
        <div className="mt-1.5 space-y-0.5">
          {helper ? <p className="text-xs text-muted-foreground">{helper}</p> : null}
          {target ? (
            <p className="text-[11px] font-medium text-primary tabular-nums">{target}</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
