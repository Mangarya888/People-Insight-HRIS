import * as React from 'react';
import { BarChart3 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ChartCardProps {
  title: string;
  subtitle?: string;
  tableToggleLabel?: string;
  tableView?: React.ReactNode;
  isEmpty?: boolean;
  emptyMessage?: string;
  emptyDescription?: string;
  children: React.ReactNode;
  className?: string;
}

export function ChartCard({
  title,
  subtitle,
  tableView,
  isEmpty = false,
  emptyMessage = 'Belum ada data untuk ditampilkan pada periode ini.',
  emptyDescription,
  children,
  className,
}: ChartCardProps) {
  const [showTable, setShowTable] = React.useState(false);

  return (
    <section
      className={cn(
        'rounded-[10px] border border-border bg-card p-4 md:p-5',
        className,
      )}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          {subtitle ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
        {tableView ? (
          <button
            type="button"
            onClick={() => setShowTable((prev) => !prev)}
            className="text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring rounded px-1.5 py-1"
          >
            {showTable ? 'Lihat grafik' : 'Lihat tabel'}
          </button>
        ) : null}
      </div>
      {showTable && tableView ? (
        tableView
      ) : isEmpty ? (
        <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-secondary/30 px-4 py-8 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary">
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-foreground">{emptyMessage}</p>
          {emptyDescription ? (
            <p className="max-w-sm text-xs text-muted-foreground">{emptyDescription}</p>
          ) : null}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
