import type { SkyPhase } from '@/features/auth/login/diurnalTheme';
import { cn } from '@/lib/utils';

interface SkyPhaseButtonProps {
  phase: SkyPhase;
  isPlaying: boolean;
  isReturning: boolean;
  onToggle: () => void;
}

export function SkyPhaseButton({
  phase,
  isPlaying,
  isReturning,
  onToggle,
}: SkyPhaseButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'pi-at-phase-trigger',
        isPlaying && 'is-playing',
        isReturning && 'is-returning',
      )}
      onClick={onToggle}
      aria-label={
        isPlaying ? 'Berhenti dan kembali ke waktu sekarang' : 'Putar siklus cahaya 24 jam'
      }
      aria-pressed={isPlaying}
      title="Klik untuk putar siklus 24 jam · Klik lagi untuk kembali halus ke waktu sekarang"
    >
      <svg className="pi-at-phase-halo" viewBox="0 0 56 56" fill="none" aria-hidden="true">
        <circle
          cx="28"
          cy="28"
          r="26"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeDasharray="44 120"
          strokeLinecap="round"
          opacity="0.82"
        />
      </svg>

      <span className="pi-at-phase-stack" aria-hidden="true">
        {/* Pagi: Matahari berawan (05:30–10:29) */}
        <svg
          className={cn('pi-at-phase-svg', phase === 'morning' && 'is-visible')}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 3v1.6M5.6 5.6l1.1 1.1M18.4 5.6l-1.1 1.1M3.5 12h1.6" />
          <path d="M8.5 13.5a4 4 0 1 1 6.7-3" />
          <path d="M10.5 19h7a3.2 3.2 0 0 0 .3-6.4 4.4 4.4 0 0 0-8.4-1.2A3 3 0 0 0 10.5 19Z" />
        </svg>

        {/* Siang: Matahari penuh (10:30–15:59) */}
        <svg
          className={cn('pi-at-phase-svg', phase === 'day' && 'is-visible')}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.8v2.2M12 19v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.8 12H5M19 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
        </svg>

        {/* Sore: Matahari terbenam (16:00–17:59) */}
        <svg
          className={cn('pi-at-phase-svg', phase === 'sunset' && 'is-visible')}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 4.5v2M5.8 7.8l1.4 1.4M18.2 7.8l-1.4 1.4" />
          <path d="M7.5 16a4.5 4.5 0 0 1 9 0" />
          <path d="M3.5 16h17M6.5 19.2h11" />
        </svg>

        {/* Petang: Bulan sabit berawan (18:00–19:29) */}
        <svg
          className={cn('pi-at-phase-svg', phase === 'evening' && 'is-visible')}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14.8 4.4a5.2 5.2 0 0 0 5.1 6.3 5.2 5.2 0 0 1-3.3 1.4" />
          <path d="M14.8 4.4a5.2 5.2 0 0 0-5.4 5" />
          <path d="M7.2 19h9.2a3 3 0 0 0 .3-6 4.2 4.2 0 0 0-8-1.1 2.8 2.8 0 0 0-1.5 7.1Z" />
        </svg>

        {/* Malam: Bulan sabit berbintang (19:30–05:29) */}
        <svg
          className={cn('pi-at-phase-svg', phase === 'night' && 'is-visible')}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M19.2 14.4A7.2 7.2 0 0 1 9.6 4.8a7.4 7.4 0 1 0 9.6 9.6Z" />
          <path d="M16.8 5.2v2.4M15.6 6.4H18" />
          <circle cx="19.5" cy="9.2" r="0.8" fill="currentColor" stroke="none" />
        </svg>
      </span>
    </button>
  );
}
