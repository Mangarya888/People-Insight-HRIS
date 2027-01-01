import { cn } from '@/lib/utils';

export interface PageTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number | string;
}

interface PageTabsProps<T extends string = string> {
  items: PageTabItem<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function PageTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel = 'Navigasi tab halaman',
  className,
}: PageTabsProps<T>) {
  return (
    <div className={cn('relative', className)}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="no-scrollbar flex flex-nowrap items-center gap-5 overflow-x-auto whitespace-nowrap border-b border-border pr-6 md:pr-0"
      >
        {items.map((item) => {
          const active = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.id)}
              className={cn(
                'inline-flex min-h-[44px] md:min-h-0 shrink-0 items-center whitespace-nowrap border-b-2 pt-1 pb-2.5 text-sm font-medium transition-all duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-ring rounded-t',
                active
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              <span>{item.label}</span>
              {typeof item.count === 'number' || typeof item.count === 'string' ? (
                <span className="ml-1.5 rounded-full bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                  {item.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-background to-transparent md:hidden"
      />
    </div>
  );
}
