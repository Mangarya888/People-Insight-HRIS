import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface FreshnessBannerProps {
  lastRefreshed: string;
  rangeLabel: string;
  timezone?: string;
  isStale?: boolean;
  onRefresh?: () => void;
  refreshDisabled?: boolean;
}

export function FreshnessBanner({
  lastRefreshed,
  rangeLabel,
  timezone,
  isStale = false,
  onRefresh,
  refreshDisabled = false,
}: FreshnessBannerProps) {
  const normalizedLastRefreshed =
    timezone && lastRefreshed.includes('WITA')
      ? lastRefreshed.replace(/\bWITA\b/g, `(${timezone})`)
      : lastRefreshed;

  return (
    <div
      data-freshness-bar="hairline"
      className="flex flex-wrap items-center justify-between gap-2 border-y border-border/70 py-2 text-xs text-muted-foreground"
    >
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span
          className={cn(
            'font-medium',
            isStale ? 'text-[var(--warning-text)]' : 'text-foreground',
          )}
        >
          {isStale ? 'Data perlu diperbarui · ' : 'Periode data: '}
        </span>
        <span>{rangeLabel}</span>
        {timezone ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{timezone}</span>
          </>
        ) : null}
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">Terakhir diperbarui: {normalizedLastRefreshed}</span>
      </div>
      {onRefresh ? (
        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={refreshDisabled}
        >
          Segarkan data
        </Button>
      ) : null}
    </div>
  );
}
