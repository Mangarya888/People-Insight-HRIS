import * as React from 'react';
import { cn } from '@/lib/utils';

interface ChartCardProps {
  title: string;
  subtitle?: string;
  tableToggleLabel?: string;
  tableView?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function ChartCard({
  title,
  subtitle,
  tableView,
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
      {showTable && tableView ? tableView : children}
    </section>
  );
}
