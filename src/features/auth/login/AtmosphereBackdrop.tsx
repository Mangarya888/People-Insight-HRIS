import * as React from 'react';
import type { DiurnalLightingState } from '@/features/auth/login/diurnalTheme';

interface StarSpec {
  left: string;
  top: string;
  size: number;
  dur: string;
  delay: string;
}

const STARS: readonly StarSpec[] = Array.from({ length: 66 }, (_, i) => {
  const x = Math.abs((Math.sin(i * 127.1) * 43758.5453) % 1) * 100;
  const y = Math.abs((Math.sin(i * 311.7) * 43758.5453) % 1) * 60;
  const size = i % 5 === 0 ? 2.2 : i % 2 === 0 ? 1.4 : 1.0;
  return {
    left: `${x.toFixed(2)}%`,
    top: `${y.toFixed(2)}%`,
    size,
    dur: `${(3.4 + (i % 5) * 0.8).toFixed(1)}s`,
    delay: `${((i % 7) * 0.45).toFixed(2)}s`,
  };
});

interface AtmosphereBackdropProps {
  lighting: DiurnalLightingState;
}

export function AtmosphereBackdrop({ lighting }: AtmosphereBackdropProps) {
  return (
    <div className="pi-at-sky-stage" aria-hidden="true">
      <div
        className="pi-at-sky-gradient"
        style={{ background: lighting.skyBackground }}
      />
      <div className="pi-at-dot-matrix" />
      <div
        className="pi-at-horizon-band"
        style={{ opacity: lighting.horizonBandOpacity }}
      />

      <div
        className="pi-at-starfield"
        style={{ opacity: lighting.starfieldOpacity }}
      >
        {STARS.map((star, idx) => (
          <span
            key={idx}
            className="pi-at-star"
            style={
              {
                left: star.left,
                top: star.top,
                width: `${star.size}px`,
                height: `${star.size}px`,
                '--dur': star.dur,
                '--delay': star.delay,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      <div
        className="pi-at-sun"
        style={{
          left: `${lighting.sunLeftPct.toFixed(2)}%`,
          top: `${lighting.sunTopPct.toFixed(2)}%`,
          opacity: lighting.sunOpacity.toFixed(3),
        }}
      />
      <div
        className="pi-at-moon"
        style={{
          left: `${lighting.moonLeftPct.toFixed(2)}%`,
          top: `${lighting.moonTopPct.toFixed(2)}%`,
          opacity: lighting.moonOpacity.toFixed(3),
        }}
      />

      <div className="pi-at-cloud-layer">
        <div className="pi-at-cloud-wisp pi-at-cloud-wisp-1" />
        <div className="pi-at-cloud-wisp pi-at-cloud-wisp-2" />
      </div>

      <div className="pi-at-data-waves">
        <svg viewBox="0 0 1440 220" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path
            className="pi-at-wave-line pi-at-wave-tertiary"
            d="M0,152 C190,118 360,162 580,126 C790,92 1030,148 1240,112 C1340,94 1400,118 1440,126"
          />
          <path
            className="pi-at-wave-line pi-at-wave-secondary"
            d="M0,134 C220,164 410,98 670,122 C930,146 1120,86 1440,114"
          />
          <path
            className="pi-at-wave-line pi-at-wave-primary"
            d="M0,168 C260,138 490,174 740,140 C990,106 1210,154 1440,128"
          />
        </svg>
      </div>

      <div className="pi-at-horizon-silhouette">
        <svg viewBox="0 0 1440 200" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path
            className="pi-at-horizon-far"
            d="M0,128 C220,96 420,148 700,118 C980,88 1210,136 1440,108 L1440,200 L0,200 Z"
          />
          <path
            className="pi-at-horizon-near"
            d="M0,152 C280,128 540,168 860,144 C1120,124 1300,156 1440,140 L1440,200 L0,200 Z"
          />
        </svg>
      </div>

      <div className="pi-at-film-grain" />
    </div>
  );
}
