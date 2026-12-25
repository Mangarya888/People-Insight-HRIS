import { cn } from '@/lib/utils';

interface MetricCardProps {
  label: string;
  value: string;
  helper?: string;
  loading?: boolean;
  className?: string;
}

export function MetricCard({
  label,
  value,
  helper,
  loading = false,
  className,
}: MetricCardProps) {
  return (
    <div
      className={cn(
        'rounded-[10px] border border-border bg-card p-4 md:p-5',
        className,
      )}
      aria-busy={loading || undefined}
    >
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {loading ? (
        <div
          className="skeleton-shimmer mt-2 h-8 w-24 rounded-md"
          aria-label={`Memuat ${label}`}
        />
      ) : (
        <p className="mt-1.5 text-[28px] leading-9 font-semibold tracking-tight text-foreground tabular-nums">
          {value}
        </p>
      )}
      {loading ? (
        <div className="skeleton-shimmer mt-2 h-3.5 w-36 rounded" aria-hidden="true" />
      ) : helper ? (
        <p className="mt-1 text-xs text-muted-foreground">{helper}</p>
      ) : null}
    </div>
  );
}
