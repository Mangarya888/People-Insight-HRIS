import { cn } from '@/lib/utils';

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

const TONE_STYLES: Record<StatusTone, string> = {
  success: 'bg-[var(--success-bg)] text-[var(--success-text)] border-[#BBF7D0]',
  warning: 'bg-[var(--warning-bg)] text-[var(--warning-text)] border-[#FDE68A]',
  danger: 'bg-[var(--danger-bg)] text-[var(--danger-text)] border-[#FECACA]',
  neutral: 'bg-[var(--neutral-bg)] text-[var(--neutral-text)] border-border',
  info: 'bg-[var(--info-bg)] text-[var(--info-text)] border-[#CBD5E1]',
};

interface StatusChipProps {
  label: string;
  tone: StatusTone;
  className?: string;
}

export function StatusChip({ label, tone, className }: StatusChipProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-[6px] border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE_STYLES[tone],
        className,
      )}
    >
      {label}
    </span>
  );
}
