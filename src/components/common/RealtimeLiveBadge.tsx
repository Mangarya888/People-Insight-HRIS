import type { RealtimeSyncStatus } from '@/hooks/useCompanyRealtimeSync';

interface RealtimeLiveBadgeProps {
  status: RealtimeSyncStatus;
}

/**
 * Subtle Prussian & Celadon live connection indicator shown only when
 * Supabase Realtime channel is actively SUBSCRIBED.
 * Respects `prefers-reduced-motion` via `motion-safe:animate-pulse`.
 */
export function RealtimeLiveBadge({ status }: RealtimeLiveBadgeProps) {
  if (status !== 'live') return null;

  return (
    <span
      data-testid="realtime-live-badge"
      aria-live="polite"
      title="Sinkronisasi realtime aktif (RLS terisolasi per perusahaan)"
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--success-text)] select-none"
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full bg-[var(--success-accent)] motion-safe:animate-pulse"
      />
      Live
    </span>
  );
}
