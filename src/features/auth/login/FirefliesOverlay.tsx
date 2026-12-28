import * as React from 'react';
import {
  clamp,
  getFireflyPalette,
  getFireflyPresence,
  getSunGlintPresence,
  lerp,
  normalizeMinutes,
  rgbStr,
  type FireflyInteractionState,
} from '@/features/auth/login/diurnalTheme';

interface FireflyParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseR: number;
  glowR: number;
  phase: number;
  pulseSpeed: number;
  wanderSeed: number;
  wanderSpeed: number;
  useSecondary: boolean;
  curious: boolean;
  emergeThreshold: number;
  trail: Array<{ x: number; y: number }>;
}

function createInitialFireflies(): FireflyParticle[] {
  return Array.from({ length: 12 }, (_, fi) => {
    const angle = (fi / 12) * Math.PI * 2 + (fi % 3) * 0.4;
    const dist = 20 + ((fi * 17) % 58);
    return {
      x: 168 + Math.cos(angle) * dist,
      y: 48 + Math.sin(angle) * (dist * 0.36),
      vx: Math.sin(fi * 4.13) * 0.5 * 0.35,
      vy: Math.cos(fi * 7.21) * 0.5 * 0.25,
      baseR: 1.45 + (fi % 4) * 0.45,
      glowR: 8 + (fi % 4) * 3.5,
      phase: (fi * 1.37) % (Math.PI * 2),
      pulseSpeed: 0.9 + ((fi * 29) % 100) / 74,
      wanderSeed: fi * 8.31,
      wanderSpeed: 0.45 + ((fi * 19) % 100) / 180,
      useSecondary: fi % 3 === 1,
      curious: fi < 5,
      emergeThreshold: (fi / 12) * 0.72,
      trail: [],
    };
  });
}

interface FirefliesCanvasProps {
  currentMinutes: number;
  interactionState: FireflyInteractionState;
  emailRatio: number;
  happySignal: number;
}

/** Dusk-to-dawn (17:15–06:30) High-DPI 2D Canvas organic fireflies overlay. */
export function FirefliesCanvas({
  currentMinutes,
  interactionState,
  emailRatio,
  happySignal,
}: FirefliesCanvasProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const particlesRef = React.useRef<FireflyParticle[]>(createInitialFireflies());
  const minutesRef = React.useRef(currentMinutes);
  const stateRef = React.useRef<FireflyInteractionState>(interactionState);
  const emailRatioRef = React.useRef(emailRatio);
  const happyBoostRef = React.useRef(0);
  const prevHappySignalRef = React.useRef(happySignal);

  minutesRef.current = currentMinutes;
  stateRef.current = interactionState;
  emailRatioRef.current = emailRatio;

  if (happySignal !== prevHappySignalRef.current) {
    prevHappySignalRef.current = happySignal;
    if (happySignal > 0) happyBoostRef.current = 1.0;
  }

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      return;
    }
    if (!ctx) return; // Safe guard for jsdom / unsupported environments

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 290;
    let height = 128;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(180, rect.width || 290);
      height = Math.max(100, rect.height || 128);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      if (typeof ctx?.setTransform === 'function') {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    const drawFrame = (nowMs: number) => {
      if (!ctx) return;
      const tSec = nowMs * 0.001;
      const m = minutesRef.current;
      const ffPresence = getFireflyPresence(m);

      ctx.clearRect(0, 0, width, height);
      if (ffPresence <= 0.005) return; // Pure daytime: zero fireflies rendered

      const pal = getFireflyPalette(m);
      const ffState = stateRef.current;
      const ratio = emailRatioRef.current;
      ctx.globalCompositeOperation = 'lighter';

      // Anchored strictly above the card's top-right edge so glow never crosses the entity pill
      const homeX = width * 0.58;
      const homeY = height * 0.36;
      const minY = 18;
      const maxY = Math.max(minY + 12, height - 30);
      if (happyBoostRef.current > 0.01) happyBoostRef.current *= 0.96;

      for (const f of particlesRef.current) {
        let tx = homeX;
        let ty = homeY;
        let dimFactor = 1.0;

        if (ffState === 'watching' && f.curious) {
          tx = lerp(width * 0.24, width * 0.56, ratio);
          ty = Math.min(maxY - 6, height * 0.50);
          dimFactor = 1.12;
        } else if (ffState === 'covering') {
          const outAngle = Math.atan2(f.y - homeY, f.x - homeX);
          tx = homeX + Math.cos(outAngle) * 52 + 16;
          ty = clamp(homeY + Math.sin(outAngle) * 18 - 16, minY, maxY - 12);
          dimFactor = 0.36;
        } else if (ffState === 'peeking' && f.curious) {
          tx = width * 0.42;
          ty = Math.min(maxY - 6, height * 0.48);
          dimFactor = 1.15;
        } else if (ffState === 'peeking') {
          dimFactor = 0.44;
        }

        if (!reducedMotion) {
          const wx =
            Math.sin(tSec * f.wanderSpeed + f.wanderSeed) * 0.042 +
            Math.cos(tSec * (f.wanderSpeed * 1.7) + f.wanderSeed * 1.3) * 0.025;
          const wy =
            Math.cos(tSec * (f.wanderSpeed * 0.9) + f.wanderSeed * 0.7) * 0.028 +
            Math.sin(tSec * (f.wanderSpeed * 1.5) + f.wanderSeed) * 0.016;

          const dx = tx - f.x;
          const dy = ty - f.y;
          const pull = ffState === 'watching' && f.curious ? 0.0014 : 0.00065;
          f.vx += wx + dx * pull;
          f.vy += wy + dy * pull - happyBoostRef.current * 0.08;
          f.vx *= 0.955;
          f.vy *= 0.95;

          const spd = Math.hypot(f.vx, f.vy);
          const maxSpd = ffState === 'happy' ? 1.8 : 0.85;
          if (spd > maxSpd) {
            f.vx = (f.vx / spd) * maxSpd;
            f.vy = (f.vy / spd) * maxSpd;
          }

          f.x += f.vx;
          f.y += f.vy;

          if (f.x < 18) f.vx += 0.08;
          if (f.x > width - 18) f.vx -= 0.08;
          if (f.y < minY) {
            f.y = minY;
            f.vy = Math.abs(f.vy) * 0.35 + 0.05;
          }
          if (f.y > maxY) {
            f.y = maxY;
            f.vy = -Math.abs(f.vy) * 0.45 - 0.06;
          }

          f.trail.push({ x: f.x, y: f.y });
          if (f.trail.length > 7) f.trail.shift();
        } else {
          f.y = clamp(f.y, minY, maxY);
        }

        const localPresence = clamp((ffPresence - f.emergeThreshold) / 0.28, 0, 1);
        if (localPresence <= 0.01) continue;

        const rawPulse = 0.5 + 0.5 * Math.sin(tSec * f.pulseSpeed + f.phase);
        const pulse = 0.28 + 0.72 * Math.pow(rawPulse, 1.45);
        const intensity = clamp(
          (pulse * pal.alpha * dimFactor + happyBoostRef.current * 0.35) * localPresence,
          0.02,
          1,
        );

        const rgb = f.useSecondary ? pal.c2 : pal.c1;

        if (f.trail.length > 2) {
          ctx.beginPath();
          ctx.moveTo(f.trail[0].x, f.trail[0].y);
          for (let ti = 1; ti < f.trail.length; ti++) {
            ctx.lineTo(f.trail[ti].x, f.trail[ti].y);
          }
          ctx.strokeStyle = rgbStr(rgb, intensity * 0.22);
          ctx.lineWidth = Math.max(0.8, f.baseR * 0.65);
          ctx.lineCap = 'round';
          ctx.stroke();
        }

        const haloRadius = f.glowR * (0.78 + 0.38 * pulse + happyBoostRef.current * 0.4);
        const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, haloRadius);
        grad.addColorStop(0, rgbStr(rgb, intensity * 0.85));
        grad.addColorStop(0.35, rgbStr(rgb, intensity * 0.36));
        grad.addColorStop(1, rgbStr(rgb, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(f.x, f.y, haloRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = pal.isLightDay
          ? rgbStr(rgb, clamp(intensity * 1.15, 0.3, 1))
          : rgbStr([255, 255, 244], clamp(intensity * 1.05, 0.25, 1));
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.baseR * (0.85 + 0.25 * pulse), 0, Math.PI * 2);
        ctx.fill();
      }
    };

    resize();
    window.addEventListener('resize', resize);

    let rafId: number | null = null;
    if (reducedMotion) {
      drawFrame(performance.now());
    } else {
      const loop = (ts: number) => {
        drawFrame(ts);
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pi-at-fireflies-canvas"
      aria-hidden="true"
    />
  );
}

interface GlassSunGlintProps {
  currentMinutes: number;
  interactionState: FireflyInteractionState;
  emailRatio: number;
}

/** Daytime (06:15–17:35) beveled Glass Sun-Glint along top-right card rim. */
export function GlassSunGlint({
  currentMinutes,
  interactionState,
  emailRatio,
}: GlassSunGlintProps) {
  const m = normalizeMinutes(currentMinutes);
  const glintPresence = getSunGlintPresence(m);
  const glintDim =
    interactionState === 'covering' ? 0.45 : interactionState === 'happy' ? 1.15 : 1.0;
  const opacity = clamp(glintPresence * glintDim, 0, 1);

  const dayArc = clamp((m - 390) / (1035 - 390), 0, 1);
  const shiftX =
    lerp(14, -22, dayArc) + (interactionState === 'watching' ? lerp(-10, 6, emailRatio) : 0);

  return (
    <div
      className="pi-at-sun-glint"
      style={{ opacity: Number(opacity.toFixed(3)) }}
      aria-hidden="true"
    >
      <div
        className="pi-at-sun-glint-bloom"
        style={{ transform: `translate(${(shiftX * 0.5).toFixed(1)}px, 0px)` }}
      />
      <div
        className="pi-at-sun-glint-rim"
        style={{ transform: `translateX(${shiftX.toFixed(1)}px)` }}
      />
      <svg className="pi-at-sun-glint-spark" viewBox="0 0 24 24" fill="none">
        <path
          d="M12 1 L13.4 10.6 L23 12 L13.4 13.4 L12 23 L10.6 13.4 L1 12 L10.6 10.6 Z"
          fill="currentColor"
          opacity="0.88"
        />
      </svg>
    </div>
  );
}
