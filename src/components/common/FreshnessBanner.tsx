import { Info } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <span className="font-medium text-foreground">
            {isStale ? 'Data perlu diperbarui · ' : 'Cakupan ETL: '}
          </span>
          <span>{rangeLabel}</span>
          {timezone ? (
            <>
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              <span className="tabular-nums">{timezone}</span>
            </>
          ) : null}
          <span className="mx-1.5" aria-hidden="true">
            ·
          </span>
          <span className="tabular-nums">Terakhir diperbarui: {normalizedLastRefreshed}</span>
        </div>
      </div>
      {onRefresh ? (
        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={refreshDisabled}
        >
          Perbarui analitik
        </Button>
      ) : null}
    </div>
  );
}
