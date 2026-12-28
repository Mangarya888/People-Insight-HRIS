import * as React from 'react';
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
            className="rounded-md border border-border bg-secondary/40 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
          >
            {showTable ? 'Lihat grafik' : 'Lihat tabel'}
          </button>
        ) : null}
      </div>
      {showTable && tableView ? (
        tableView
      ) : isEmpty ? (
        <div
          data-ghost-chart="true"
          className="relative flex min-h-[200px] flex-col items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-secondary/20 px-4 py-8 text-center"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-5 inset-y-6 flex flex-col justify-between"
          >
            <span className="block border-t border-border/50" />
            <span className="block border-t border-border/50" />
            <span className="block border-t border-border/50" />
            <span className="block border-t border-border/50" />
          </div>
          <div className="relative z-10 space-y-1.5 rounded-md bg-card/85 px-4 py-2.5">
            <p className="text-sm font-medium text-foreground">{emptyMessage}</p>
            {emptyDescription ? (
              <p className="max-w-sm text-xs text-muted-foreground">{emptyDescription}</p>
            ) : null}
          </div>
        </div>
      ) : (
        children
      )}
    </section>
  );
}
