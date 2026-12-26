import { cn } from '@/lib/utils';

export interface BrandLogoProps {
  variant?: 'dark' | 'light';
  showWordmark?: boolean;
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
  className?: string;
}

const SIZE_CONFIG = {
  sm: {
    mark: 'h-7 w-7',
    wordmark: 'text-base',
    subtitle: 'text-[10px]',
    gap: 'gap-2.5',
  },
  md: {
    mark: 'h-8 w-8',
    wordmark: 'text-lg',
    subtitle: 'text-[11px]',
    gap: 'gap-2.5',
  },
  lg: {
    mark: 'h-10 w-10',
    wordmark: 'text-xl',
    subtitle: 'text-xs',
    gap: 'gap-3',
  },
} as const;

export function BrandLogo({
  variant = 'dark',
  showWordmark = true,
  size = 'md',
  subtitle,
  className,
}: BrandLogoProps) {
  const cfg = SIZE_CONFIG[size];
  const isLight = variant === 'light';

  const badgeFill = isLight ? 'var(--primary)' : 'var(--sidebar)';
  const badgeStroke = isLight ? 'var(--brand-celadon)' : 'var(--primary)';
  const peopleFill = 'var(--brand-celadon)';
  const midBarFill = 'var(--primary-foreground)';
  const peakFill = isLight ? 'var(--brand-celadon)' : 'var(--primary-foreground)';

  return (
    <span className={cn('inline-flex items-center select-none', cfg.gap, className)}>
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={cn(cfg.mark, 'shrink-0')}
        role={showWordmark ? undefined : 'img'}
        aria-label={showWordmark ? undefined : 'PeopleInsight'}
        aria-hidden={showWordmark ? true : undefined}
      >
        <rect x="1" y="1" width="30" height="30" rx="8" fill={badgeFill} />
        <rect
          x="1.75"
          y="1.75"
          width="28.5"
          height="28.5"
          rx="7.25"
          stroke={badgeStroke}
          strokeOpacity={isLight ? 0.45 : 0.65}
          strokeWidth="1.5"
        />
        {/* People node + pillar */}
        <circle cx="10" cy="10.25" r="2.25" fill={peopleFill} />
        <rect x="7.75" y="14.75" width="4.5" height="10.25" rx="2.25" fill={peopleFill} />
        {/* Center ascending analytics bar */}
        <rect
          x="13.75"
          y="12"
          width="4.5"
          height="13"
          rx="2.25"
          fill={midBarFill}
          fillOpacity={0.94}
        />
        {/* Peak insight prism */}
        <path
          d="M19.75 10.25L22 6.75L24.25 10.25V22.75C24.25 23.9926 23.2426 25 22 25C20.7574 25 19.75 23.9926 19.75 22.75V10.25Z"
          fill={peakFill}
        />
      </svg>

      {showWordmark ? (
        <span className="flex min-w-0 flex-col leading-none">
          <span
            className={cn(
              cfg.wordmark,
              'font-semibold tracking-tight',
              isLight ? 'text-white' : 'text-foreground',
            )}
          >
            PeopleInsight
          </span>
          {subtitle ? (
            <span
              className={cn(
                cfg.subtitle,
                'mt-0.5 font-medium tracking-normal',
                isLight ? 'text-sidebar-muted' : 'text-muted-foreground',
              )}
            >
              {subtitle}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
