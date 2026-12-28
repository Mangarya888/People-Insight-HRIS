import type * as React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';

type DeltaTone = 'positive' | 'negative' | 'neutral';
export type MetricCardVariant = 'card' | 'strip';

interface MetricCardProps {
  label: string;
  value: string;
  helper?: string;
  delta?: string;
  deltaTone?: DeltaTone;
  target?: string;
  sparklineData?: number[];
  loading?: boolean;
  variant?: MetricCardVariant;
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
  variant = 'card',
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
    variant === 'strip'
      ? 'min-w-0 bg-transparent p-4 md:px-5 md:py-4 transition-colors duration-150'
      : 'min-w-0 rounded-[10px] border border-border bg-card p-4 md:p-5 transition-colors duration-150',
    isInteractive &&
      (variant === 'strip'
        ? 'group block w-full text-left hover:bg-secondary/45 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring'
        : 'group block w-full text-left hover:border-primary/45 hover:bg-secondary/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'),
    className,
  );

  const innerContent = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] font-medium tracking-[0.01em] text-muted-foreground">
          {label}
        </p>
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
        <p className="mt-1.5 min-w-0 break-words text-xl xl:text-2xl leading-tight font-semibold tracking-[-0.025em] text-foreground tabular-nums">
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
        <div className="mt-1 space-y-0.5">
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

export function KpiStrip({
  children,
  columns = 4,
  ariaLabel,
  className,
}: {
  children: React.ReactNode;
  columns?: 3 | 4 | 5;
  ariaLabel?: string;
  className?: string;
}) {
  const gridCols =
    columns === 3
      ? 'sm:grid-cols-3'
      : columns === 5
        ? 'sm:grid-cols-2 lg:grid-cols-5'
        : 'sm:grid-cols-2 xl:grid-cols-4';
  return (
    <section
      aria-label={ariaLabel}
      data-kpi-strip="true"
      className={cn(
        'grid grid-cols-1 divide-y sm:divide-y-0 sm:divide-x divide-border overflow-hidden rounded-[10px] border border-border bg-card',
        gridCols,
        className,
      )}
    >
      {children}
    </section>
  );
}
