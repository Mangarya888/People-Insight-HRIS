import { cn } from '@/lib/utils';

interface MetricCardProps {
  label: string;
  value: string;
  helper?: string;
  className?: string;
}

export function MetricCard({ label, value, helper, className }: MetricCardProps) {
  return (
    <div
      className={cn(
        'rounded-[10px] border border-border bg-card p-4 md:p-5',
        className,
      )}
    >
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-[28px] leading-9 font-semibold tracking-tight text-foreground tabular-nums">
        {value}
      </p>
      {helper ? (
        <p className="mt-1 text-xs text-muted-foreground">{helper}</p>
      ) : null}
    </div>
  );
}
