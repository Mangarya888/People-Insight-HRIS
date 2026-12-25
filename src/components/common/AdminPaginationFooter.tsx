import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DEFAULT_ADMIN_PAGE_SIZE } from '@/lib/pagination';

interface AdminPaginationFooterProps {
  loadedCount: number;
  totalCount: number;
  hasMore: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  itemLabel?: string;
  pageSize?: number;
}

export function AdminPaginationFooter({
  loadedCount,
  totalCount,
  hasMore,
  loadingMore = false,
  onLoadMore,
  itemLabel = 'data',
  pageSize = DEFAULT_ADMIN_PAGE_SIZE,
}: AdminPaginationFooterProps) {
  if (loadedCount === 0 && totalCount === 0) {
    return null;
  }

  const effectiveTotal = Math.max(loadedCount, totalCount);

  return (
    <div
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground"
    >
      <span className="tabular-nums">
        Menampilkan <strong className="font-semibold text-foreground">{loadedCount}</strong> dari{' '}
        <strong className="font-semibold text-foreground">{effectiveTotal}</strong> {itemLabel}{' '}
        <span className="text-muted-foreground">(batas aman {pageSize} baris/muat)</span>
      </span>

      {hasMore && onLoadMore ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loadingMore}
          onClick={onLoadMore}
          className="h-8 gap-1.5 text-xs"
        >
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          {loadingMore ? 'Memuat…' : 'Muat berikutnya'}
        </Button>
      ) : null}
    </div>
  );
}
