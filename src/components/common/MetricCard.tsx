import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';

type DeltaTone = 'positive' | 'negative' | 'neutral';

interface MetricCardProps {
  label: string;
  value: string;
  helper?: string;
  delta?: string;
  deltaTone?: DeltaTone;
  target?: string;
  sparklineData?: number[];
  loading?: boolean;
  className?: string;
  to?: string;
  onClick?: () => void;
}

function buildSparklinePoints(data: number[]): string {
  const width = 48;
  const height = 20;
  const padX = 2;
  const padY = 3;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;
  const stepX = (width - padX * 2) / Math.max(1, data.length - 1);

  return data
    .map((val, idx) => {
      const x = padX + idx * stepX;
      const ratio = range === 0 ? 0.5 : (val - min) / range;
      const y = height - padY - ratio * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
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
  sparklineData,
  loading = false,
  className,
  to,
  onClick,
}: MetricCardProps) {
  const validSparkline =
    sparklineData && sparklineData.length >= 2
      ? sparklineData.filter((n) => typeof n === 'number' && Number.isFinite(n))
      : [];
  const showSparkline = !loading && validSparkline.length >= 2;
  const sparklineStroke =
    showSparkline && validSparkline[validSparkline.length - 1] < validSparkline[0]
      ? 'var(--destructive)'
      : 'var(--chart-1)';
  const isInteractive = Boolean(to || onClick);

  const cardClassName = cn(
    'min-w-0 rounded-[10px] border border-border bg-card p-4 md:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md',
    isInteractive &&
      'group block w-full text-left hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
    className,
  );

  const innerContent = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs font-medium text-muted-foreground">{label}</p>
        <div className="flex shrink-0 items-center gap-1.5">
          {showSparkline ? (
            <svg
              width="48"
              height="20"
              viewBox="0 0 48 20"
              aria-hidden="true"
              className="shrink-0 overflow-visible"
            >
              <polyline
                fill="none"
                stroke={sparklineStroke}
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={buildSparklinePoints(validSparkline)}
              />
            </svg>
          ) : null}
          {isInteractive ? (
            <ArrowUpRight
              className="h-3.5 w-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>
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
    </>
  );

  if (to) {
    return (
      <Link to={to} className={cardClassName} aria-busy={loading || undefined}>
        {innerContent}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cardClassName}
        aria-busy={loading || undefined}
      >
        {innerContent}
      </button>
    );
  }

  return (
    <div className={cardClassName} aria-busy={loading || undefined}>
      {innerContent}
    </div>
  );
}
