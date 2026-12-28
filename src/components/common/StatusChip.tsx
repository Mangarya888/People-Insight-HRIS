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

const SUBTLE_TEXT_STYLES: Record<StatusTone, string> = {
  success: 'text-foreground',
  warning: 'text-[var(--warning-text)]',
  danger: 'text-[var(--danger-text)]',
  neutral: 'text-muted-foreground',
  info: 'text-foreground',
};

const SUBTLE_DOT_STYLES: Record<StatusTone, string> = {
  success: 'bg-[var(--success-accent)]',
  warning: 'bg-[var(--warning-accent)]',
  danger: 'bg-[var(--destructive)]',
  neutral: 'bg-muted-foreground/60',
  info: 'bg-primary',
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
  if (variant === 'subtle') {
    return (
      <span
        data-chip-variant="subtle"
        className={cn(
          'inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap',
          SUBTLE_TEXT_STYLES[tone],
          className,
        )}
      >
        <span
          className={cn('h-1.5 w-1.5 shrink-0 rounded-full', SUBTLE_DOT_STYLES[tone])}
          aria-hidden="true"
        />
        <span>{label}</span>
      </span>
    );
  }

  const Icon = TONE_ICONS[tone];
  return (
    <span
      data-chip-variant="badge"
      className={cn(
        'inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE_STYLES[tone],
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
