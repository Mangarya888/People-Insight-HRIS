import type { CSSProperties } from 'react';

export type SkyPhase = 'morning' | 'day' | 'sunset' | 'evening' | 'night';
export type ZoneCode = 'WIB' | 'WITA' | 'WIT' | 'SGT';
export type FireflyInteractionState = 'idle' | 'watching' | 'covering' | 'peeking' | 'happy';

export interface ZoneMeta {
  code: ZoneCode;
  offsetHours: number;
  entityLabel: string;
  echoLabel: string;
}

export const OFFICE_ZONES: readonly ZoneMeta[] = [
  { code: 'WIB', offsetHours: 7, entityLabel: 'PI-JKT · Jakarta', echoLabel: 'PI-JKT · WIB' },
  { code: 'WITA', offsetHours: 8, entityLabel: 'PI-HQ · Bali', echoLabel: 'PI-HQ · WITA' },
  { code: 'WIT', offsetHours: 9, entityLabel: 'WIT · Timur', echoLabel: 'WIT · Timur' },
  { code: 'SGT', offsetHours: 8, entityLabel: 'PI-SG · Singapura', echoLabel: 'PI-SG · SGT' },
];

export const ZONE_ECHO_MAP: Record<ZoneCode, string> = {
  WIB: 'PI-JKT · WIB',
  WITA: 'PI-HQ · WITA',
  WIT: 'WIT · Timur',
  SGT: 'PI-SG · SGT',
};

type RGBTuple = readonly [number, number, number];

interface SkyStop {
  m: number;
  top: RGBTuple;
  mid: RGBTuple;
  bot: RGBTuple;
}

interface FireflyPaletteStop {
  min: number;
  c1: RGBTuple;
  c2: RGBTuple;
  alpha: number;
}

const SKY_STOPS: readonly SkyStop[] = [
  { m: 0, top: [10, 18, 30], mid: [16, 28, 44], bot: [22, 38, 56] },
  { m: 270, top: [15, 25, 42], mid: [24, 38, 60], bot: [42, 54, 74] },
  { m: 345, top: [46, 64, 92], mid: [120, 110, 128], bot: [230, 170, 130] },
  { m: 420, top: [112, 152, 182], mid: [180, 206, 216], bot: [238, 226, 210] },
  { m: 570, top: [168, 200, 216], mid: [214, 230, 234], bot: [240, 245, 244] },
  { m: 780, top: [156, 194, 212], mid: [208, 226, 232], bot: [238, 244, 243] },
  { m: 960, top: [136, 174, 200], mid: [198, 212, 216], bot: [242, 228, 208] },
  { m: 1065, top: [56, 74, 106], mid: [142, 114, 122], bot: [232, 160, 118] },
  { m: 1145, top: [22, 34, 54], mid: [40, 50, 72], bot: [82, 72, 88] },
  { m: 1230, top: [12, 21, 35], mid: [19, 32, 48], bot: [28, 43, 60] },
  { m: 1440, top: [10, 18, 30], mid: [16, 28, 44], bot: [22, 38, 56] },
];

const FIREFLY_PALETTES: readonly FireflyPaletteStop[] = [
  { min: 0, c1: [228, 255, 134], c2: [142, 244, 214], alpha: 0.96 },
  { min: 300, c1: [238, 252, 160], c2: [164, 238, 216], alpha: 0.90 },
  { min: 390, c1: [255, 224, 152], c2: [240, 248, 236], alpha: 0.72 },
  { min: 1035, c1: [255, 186, 102], c2: [255, 222, 142], alpha: 0.88 },
  { min: 1110, c1: [255, 206, 108], c2: [244, 255, 148], alpha: 0.95 },
  { min: 1200, c1: [234, 255, 134], c2: [250, 214, 118], alpha: 0.96 },
  { min: 1440, c1: [228, 255, 134], c2: [142, 244, 214], alpha: 0.96 },
];

const DAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function lerpRGB(c1: RGBTuple, c2: RGBTuple, t: number): RGBTuple {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
  ];
}

export function rgbStr(c: RGBTuple, a?: number): string {
  if (a === undefined) return `rgb(${c[0]},${c[1]},${c[2]})`;
  return `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
}

export function normalizeMinutes(minutes: number): number {
  return ((minutes % 1440) + 1440) % 1440;
}

export function getLocalMinutesFromMs(nowMs: number): number {
  const now = new Date(nowMs);
  return now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
}

export function getZoneMinutesFromMs(nowMs: number, offsetHours: number): number {
  const now = new Date(nowMs);
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60;
  return normalizeMinutes(utcMin + offsetHours * 60);
}

export function getRealLocalMinutes(): number {
  return getLocalMinutesFromMs(Date.now());
}

export function getZoneMinutes(offsetHours: number): number {
  return getZoneMinutesFromMs(Date.now(), offsetHours);
}

export function detectLocalZoneCode(): ZoneCode | null {
  const offsetHours = -new Date().getTimezoneOffset() / 60;
  if (offsetHours === 7) return 'WIB';
  if (offsetHours === 8) return 'WITA';
  if (offsetHours === 9) return 'WIT';
  return null;
}

export function formatHHMM(minutes: number): string {
  const m = Math.floor(normalizeMinutes(minutes));
  return String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
}

export function shortestDeltaMinutes(fromMin: number, toMin: number): number {
  return normalizeMinutes(toMin - fromMin + 720) - 720;
}

/** Clean glass polarity switch: dark from 17:35 (1055m) through 06:34 (394m). */
export function resolveIsDarkUI(minutes: number): boolean {
  const m = normalizeMinutes(minutes);
  return m < 395 || m >= 1055;
}

/** 5-phase sky icon ranges matching peopleinsight-login-pm-spec.md Section 3A. */
export function resolveSkyPhase(minutes: number): SkyPhase {
  const m = normalizeMinutes(minutes);
  if (m >= 330 && m < 630) return 'morning'; // 05:30 – 10:29
  if (m >= 630 && m < 960) return 'day'; // 10:30 – 15:59
  if (m >= 960 && m < 1080) return 'sunset'; // 16:00 – 17:59
  if (m >= 1080 && m < 1170) return 'evening'; // 18:00 – 19:29
  return 'night'; // 19:30 – 05:29
}

export function getGreetingAndRhythm(
  minutes: number,
  peekEntityLabel: string | null,
  nowMs: number = Date.now(),
  offsetHours?: number,
): { greeting: string; rhythm: string } {
  const phase = resolveSkyPhase(minutes);
  const dateLabel =
    typeof offsetHours === 'number'
      ? (() => {
          const shifted = new Date(nowMs + offsetHours * 3_600_000);
          return `${DAYS_ID[shifted.getUTCDay()]}, ${shifted.getUTCDate()} ${MONTHS_ID[shifted.getUTCMonth()]}`;
        })()
      : (() => {
          const now = new Date(nowMs);
          return `${DAYS_ID[now.getDay()]}, ${now.getDate()} ${MONTHS_ID[now.getMonth()]}`;
        })();
  const place = peekEntityLabel ?? 'Waktu lokal Anda';

  if (phase === 'morning') return { greeting: 'Selamat pagi', rhythm: `${dateLabel} · ${place}` };
  if (phase === 'day') return { greeting: 'Selamat siang', rhythm: `${dateLabel} · ${place}` };
  if (phase === 'sunset') return { greeting: 'Selamat sore', rhythm: `${dateLabel} · ${place}` };
  if (phase === 'evening') return { greeting: 'Selamat petang', rhythm: `${dateLabel} · ${place}` };
  return { greeting: 'Selamat malam', rhythm: `${dateLabel} · ${peekEntityLabel ?? 'Mode malam tenang'}` };
}

export function isZoneOpen(zoneMinutes: number): boolean {
  const hour = Math.floor(normalizeMinutes(zoneMinutes) / 60);
  return hour >= 8 && hour < 17;
}

/** Conceptual 24h diurnal operational rhythm curve (SVG viewBox 400 x 58). */
export function sampleDiurnalY(minutes: number): number {
  const h = normalizeMinutes(minutes) / 60;
  const morningRamp = Math.exp(-Math.pow((h - 9.8) / 2.9, 2)) * 0.82;
  const afternoonPlateau = Math.exp(-Math.pow((h - 14.5) / 3.4, 2)) * 0.72;
  const lunchDip = -Math.exp(-Math.pow((h - 12.2) / 0.9, 2)) * 0.14;
  const norm = clamp(0.08 + Math.max(morningRamp, afternoonPlateau) + lunchDip, 0.06, 0.92);
  return 54 - norm * 45;
}

export function buildDiurnalCurvePaths(): { linePath: string; areaPath: string } {
  const steps = 96;
  let linePath = '';
  for (let i = 0; i <= steps; i++) {
    const m = (i / steps) * 1440;
    const x = ((i / steps) * 400).toFixed(2);
    const y = sampleDiurnalY(m).toFixed(2);
    linePath += `${i === 0 ? 'M' : 'L'}${x},${y} `;
  }
  return { linePath: linePath.trim(), areaPath: `${linePath.trim()} L400,58 L0,58 Z` };
}

/** Zero fireflies during pure daytime (06:30 – 17:15). */
export function getFireflyPresence(minutes: number): number {
  const m = normalizeMinutes(minutes);
  if (m >= 390 && m <= 1035) return 0;
  if (m > 1035 && m < 1125) return (m - 1035) / 90;
  if (m > 315 && m < 390) return 1 - (m - 315) / 75;
  return 1;
}

/** Glass Sun-Glint active during daylight (06:15 – 17:35). */
export function getSunGlintPresence(minutes: number): number {
  const m = normalizeMinutes(minutes);
  if (m < 375 || m > 1055) return 0;
  if (m < 450) return (m - 375) / 75;
  if (m > 990) return 1 - (m - 990) / 65;
  return 1;
}

export function getFireflyPalette(minutes: number): {
  c1: RGBTuple;
  c2: RGBTuple;
  alpha: number;
  isLightDay: boolean;
} {
  const m = normalizeMinutes(minutes);
  let a = FIREFLY_PALETTES[0];
  let b = FIREFLY_PALETTES[1];
  for (let i = 0; i < FIREFLY_PALETTES.length - 1; i++) {
    if (m >= FIREFLY_PALETTES[i].min && m <= FIREFLY_PALETTES[i + 1].min) {
      a = FIREFLY_PALETTES[i];
      b = FIREFLY_PALETTES[i + 1];
      break;
    }
  }
  const t = (m - a.min) / Math.max(1, b.min - a.min);
  return {
    c1: lerpRGB(a.c1, b.c1, t),
    c2: lerpRGB(a.c2, b.c2, t),
    alpha: lerp(a.alpha, b.alpha, t),
    isLightDay: m >= 415 && m < 1035,
  };
}

export interface DiurnalLightingState {
  isDarkUI: boolean;
  phase: SkyPhase;
  skyBackground: string;
  horizonBandOpacity: number;
  starfieldOpacity: number;
  sunLeftPct: number;
  sunTopPct: number;
  sunOpacity: number;
  moonLeftPct: number;
  moonTopPct: number;
  moonOpacity: number;
  beamColor: string;
  cssVars: CSSProperties;
}

export function computeDiurnalLighting(minutes: number): DiurnalLightingState {
  const m = normalizeMinutes(minutes);

  let skyA = SKY_STOPS[0];
  let skyB = SKY_STOPS[1];
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    if (m >= SKY_STOPS[i].m && m <= SKY_STOPS[i + 1].m) {
      skyA = SKY_STOPS[i];
      skyB = SKY_STOPS[i + 1];
      break;
    }
  }
  const skyT = (m - skyA.m) / Math.max(1, skyB.m - skyA.m);
  const top = lerpRGB(skyA.top, skyB.top, skyT);
  const mid = lerpRGB(skyA.mid, skyB.mid, skyT);
  const bot = lerpRGB(skyA.bot, skyB.bot, skyT);

  const morningLight = smoothstep(320, 445, m);
  const eveningDark = smoothstep(1035, 1175, m);
  const nightBlend = clamp(1 - morningLight + eveningDark, 0, 1);

  const dawnPeak = Math.sin(smoothstep(300, 460, m) * Math.PI);
  const duskPeak = Math.sin(smoothstep(990, 1150, m) * Math.PI);
  const goldenBlend = clamp(Math.max(dawnPeak, duskPeak), 0, 1);

  const cloudRGB = lerpRGB([255, 255, 255], [255, 206, 166], goldenBlend * 0.85);
  const cloudOpacity = clamp((1 - nightBlend * 0.88) * 0.95, 0.08, 0.95);

  const sunProgress = clamp((m - 330) / 780, 0, 1);
  const sunAngle = sunProgress * Math.PI;
  const sunLeftPct = 10 + sunProgress * 80;
  const sunTopPct = 86 - Math.sin(sunAngle) * 68;
  const sunOpacity = clamp(Math.sin(sunAngle) * 1.45, 0, 1) * (1 - nightBlend * 0.85);

  const moonMin = (m + 720) % 1440;
  const moonProgress = clamp((moonMin - 330) / 780, 0, 1);
  const moonAngle = moonProgress * Math.PI;
  const moonLeftPct = 14 + moonProgress * 72;
  const moonTopPct = 82 - Math.sin(moonAngle) * 62;
  const moonOpacity = smoothstep(0.32, 0.88, nightBlend) * clamp(Math.sin(moonAngle) * 1.4, 0, 1);

  const rimDeg = lerp(110, 250, sunProgress);
  const shadowX = lerp(18, -18, sunProgress);
  const causticX = lerp(22, 78, sunProgress);

  const isDarkUI = resolveIsDarkUI(m);
  const horizonBase = lerpRGB(
    lerpRGB([19, 44, 58], [68, 42, 46], goldenBlend * 0.6),
    [6, 13, 22],
    nightBlend,
  );

  let textPrimary: RGBTuple;
  let textSecondary: RGBTuple;
  let textMuted: RGBTuple;
  let cardRGB: RGBTuple;
  let cardAlpha: number;
  let cardBorderRGB: RGBTuple;
  let cardBorderAlpha: number;
  let topRimRGB: RGBTuple;
  let inputRGB: RGBTuple;
  let inputAlpha: number;
  let inputFocusAlpha: number;
  let pillRGB: RGBTuple;
  let pillAlpha: number;
  let accentTextRGB: RGBTuple;
  let beamRGB: RGBTuple;

  if (isDarkUI) {
    textPrimary = [242, 247, 250];
    textSecondary = [216, 228, 238];
    textMuted = [196, 214, 224];
    cardRGB = lerpRGB([15, 25, 39], [28, 24, 38], goldenBlend * 0.72);
    cardAlpha = lerp(0.76, 0.74, goldenBlend);
    cardBorderRGB = lerpRGB([152, 196, 186], [244, 196, 152], goldenBlend * 0.68);
    cardBorderAlpha = lerp(0.24, 0.30, goldenBlend);
    topRimRGB = lerpRGB([152, 196, 186], [255, 206, 156], goldenBlend * 0.85);
    inputRGB = lerpRGB([9, 17, 29], [18, 16, 28], goldenBlend * 0.65);
    inputAlpha = 0.64;
    inputFocusAlpha = 0.86;
    pillRGB = lerpRGB([14, 24, 38], [26, 22, 36], goldenBlend * 0.65);
    pillAlpha = 0.72;
    accentTextRGB = lerpRGB([152, 196, 186], [244, 194, 136], goldenBlend * 0.55);
    beamRGB = lerpRGB([152, 196, 186], [240, 174, 108], goldenBlend * 0.80);
  } else {
    textPrimary = [19, 34, 46];
    textSecondary = [42, 62, 76];
    textMuted = [74, 96, 110];
    cardRGB = lerpRGB([255, 255, 255], [255, 249, 242], goldenBlend * 0.65);
    cardAlpha = 0.76;
    cardBorderRGB = [255, 255, 255];
    cardBorderAlpha = 0.78;
    topRimRGB = lerpRGB([255, 255, 255], [255, 226, 184], goldenBlend * 0.70);
    inputRGB = [255, 255, 255];
    inputAlpha = 0.72;
    inputFocusAlpha = 0.92;
    pillRGB = [255, 255, 255];
    pillAlpha = 0.66;
    accentTextRGB = lerpRGB([38, 88, 82], [156, 88, 36], goldenBlend * 0.40);
    beamRGB = lerpRGB([47, 102, 96], [206, 128, 56], goldenBlend * 0.72);
  }

  const beamColor = rgbStr(beamRGB);

  const vars: Record<string, string> = {
    '--cloud-color': rgbStr(cloudRGB, lerp(0.14, 0.06, nightBlend)),
    '--cloud-opacity': cloudOpacity.toFixed(3),
    '--rim-angle': `${rimDeg.toFixed(1)}deg`,
    '--caustic-x': `${causticX.toFixed(1)}%`,
    '--text-primary': rgbStr(textPrimary),
    '--text-secondary': rgbStr(textSecondary, isDarkUI ? 0.95 : 0.92),
    '--text-muted': rgbStr(textMuted, isDarkUI ? 0.92 : 0.86),
    '--card-bg': rgbStr(cardRGB, cardAlpha),
    '--card-border': rgbStr(cardBorderRGB, cardBorderAlpha),
    '--card-top-rim': rgbStr(topRimRGB, isDarkUI ? 0.72 : 0.94),
    '--card-shadow': `${shadowX.toFixed(1)}px 30px 70px -20px ${rgbStr(isDarkUI ? [2, 6, 14] : [19, 34, 46], isDarkUI ? 0.56 : 0.16)}`,
    '--rim-color': rgbStr(topRimRGB, isDarkUI ? 0.46 : 0.88),
    '--input-bg': rgbStr(inputRGB, inputAlpha),
    '--input-focus-bg': rgbStr(inputRGB, inputFocusAlpha),
    '--input-border': rgbStr(textPrimary, isDarkUI ? 0.20 : 0.14),
    '--accent-text': rgbStr(accentTextRGB),
    '--beam-color': beamColor,
    '--track-bg': rgbStr(textPrimary, isDarkUI ? 0.22 : 0.16),
    '--track-dot': beamColor,
    '--track-glow': rgbStr(beamRGB, 0.34),
    '--axis-hairline': rgbStr(textPrimary, isDarkUI ? 0.16 : 0.11),
    '--dot-matrix': rgbStr(textPrimary, isDarkUI ? 0.08 : 0.055),
    '--wave-stroke': rgbStr(isDarkUI ? [152, 196, 186] : [19, 44, 58], isDarkUI ? 0.12 : 0.08),
    '--wave-stroke-2': rgbStr(beamRGB, isDarkUI ? 0.20 : 0.15),
    '--pill-bg': rgbStr(pillRGB, pillAlpha),
    '--pill-border': rgbStr(cardBorderRGB, isDarkUI ? 0.22 : 0.54),
    '--pill-active-bg': rgbStr(beamRGB, isDarkUI ? 0.24 : 0.14),
    '--pill-active-border': rgbStr(beamRGB, 0.58),
    '--horizon-far': rgbStr(horizonBase, lerp(0.06, 0.24, nightBlend)),
    '--horizon-near': rgbStr(horizonBase, lerp(0.10, 0.36, nightBlend)),
  };

  return {
    isDarkUI,
    phase: resolveSkyPhase(m),
    skyBackground: `linear-gradient(180deg, ${rgbStr(top)} 0%, ${rgbStr(mid)} 54%, ${rgbStr(bot)} 100%)`,
    horizonBandOpacity: Number((goldenBlend * 0.74).toFixed(3)),
    starfieldOpacity: Number((smoothstep(0.35, 0.92, nightBlend) * 0.86).toFixed(3)),
    sunLeftPct,
    sunTopPct,
    sunOpacity,
    moonLeftPct,
    moonTopPct,
    moonOpacity,
    beamColor,
    cssVars: vars as CSSProperties,
  };
}
