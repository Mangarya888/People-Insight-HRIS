import { cn } from '@/lib/utils';

export interface PageTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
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
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'flex items-center gap-5 overflow-x-auto border-b border-border',
        className,
      )}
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
              'shrink-0 whitespace-nowrap border-b-2 pb-2.5 text-sm font-medium transition-all duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-ring rounded-t',
              active
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' ? (
              <span className="ml-1.5 rounded-full bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
