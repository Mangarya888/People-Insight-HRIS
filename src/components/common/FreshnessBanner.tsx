import { Info } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface FreshnessBannerProps {
  lastRefreshed: string;
  rangeLabel: string;
  isStale?: boolean;
  onRefresh?: () => void;
  refreshDisabled?: boolean;
}

export function FreshnessBanner({
  lastRefreshed,
  rangeLabel,
  isStale = false,
  onRefresh,
  refreshDisabled = false,
}: FreshnessBannerProps) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <span className="font-medium text-foreground">
            {isStale ? 'Data perlu diperbarui · ' : 'Cakupan ETL: '}
          </span>
          <span>{rangeLabel}</span>
          <span className="mx-1.5" aria-hidden="true">
            ·
          </span>
          <span>Terakhir diperbarui: {lastRefreshed}</span>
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
