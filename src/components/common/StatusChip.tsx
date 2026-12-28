import {
  AlertTriangle,
  CheckCircle2,
  Info,
  MinusCircle,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

const TONE_STYLES: Record<StatusTone, string> = {
  success: 'bg-[var(--success-bg)] text-[var(--success-text)] border-[var(--success-border)]',
  warning: 'bg-[var(--warning-bg)] text-[var(--warning-text)] border-[var(--warning-border)]',
  danger: 'bg-[var(--danger-bg)] text-[var(--danger-text)] border-[var(--danger-border)]',
  neutral: 'bg-[var(--neutral-bg)] text-[var(--neutral-text)] border-[var(--neutral-border)]',
  info: 'bg-[var(--info-bg)] text-[var(--info-text)] border-[var(--info-border)]',
};

const TONE_ICONS: Record<StatusTone, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
  neutral: MinusCircle,
  info: Info,
};

export type StatusChipVariant = 'badge' | 'subtle';

const SUBTLE_TONE_STYLES: Record<StatusTone, string> = {
  success: 'text-[var(--success-text)]',
  warning: 'text-[var(--warning-text)]',
  danger: 'text-[var(--danger-text)]',
  neutral: 'text-[var(--neutral-text)]',
  info: 'text-[var(--info-text)]',
};

interface StatusChipProps {
  label: string;
  tone: StatusTone;
  variant?: StatusChipVariant;
  className?: string;
}

export function StatusChip({
  label,
  tone,
  variant = 'badge',
  className,
}: StatusChipProps) {
  const Icon = TONE_ICONS[tone];
  return (
    <span
      data-chip-variant={variant}
      className={cn(
        variant === 'subtle'
          ? 'inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap'
          : 'inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        variant === 'subtle' ? SUBTLE_TONE_STYLES[tone] : TONE_STYLES[tone],
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
