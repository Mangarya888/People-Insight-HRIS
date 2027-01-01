import * as React from 'react';
import { cn } from '@/lib/utils';

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, children, id, name, ...props }, ref) => {
    const generatedId = React.useId();
    const resolvedId = id ?? generatedId;
    const resolvedName = name ?? resolvedId;

    return (
      <select
        ref={ref}
        id={resolvedId}
        name={resolvedName}
        className={cn(
          'flex min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-input bg-card pl-3 pr-9 py-2 text-[16px] md:text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-secondary disabled:opacity-60',
          className,
        )}
        {...props}
      >
        {children}
      </select>
    );
  },
);
Select.displayName = 'Select';
