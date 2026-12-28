import {
  buildDiurnalCurvePaths,
  normalizeMinutes,
  sampleDiurnalY,
} from '@/features/auth/login/diurnalTheme';

const { linePath: CURVE_LINE_PATH, areaPath: CURVE_AREA_PATH } = buildDiurnalCurvePaths();

interface DiurnalSparkCurveProps {
  currentMinutes: number;
  beamColor: string;
}

export function DiurnalSparkCurve({ currentMinutes, beamColor }: DiurnalSparkCurveProps) {
  const m = normalizeMinutes(currentMinutes);
  const cx = (m / 1440) * 400;
  const cy = sampleDiurnalY(m);
  const crosshairTop = Math.max(4, cy - 6);

  return (
    <div className="pi-at-diurnal-wrap pi-at-dimmable" aria-hidden="true">
      <div className="pi-at-diurnal-box">
        <svg
          className="pi-at-diurnal-svg"
          viewBox="0 0 400 58"
          preserveAspectRatio="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="piAtDiurnalAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={beamColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={beamColor} stopOpacity="0.01" />
            </linearGradient>
            <clipPath id="piAtDiurnalProgressClip">
              <rect x="0" y="0" width={cx.toFixed(2)} height="58" />
            </clipPath>
          </defs>

          <rect className="pi-at-work-band" x="133.3" y="4" width="150" height="54" rx="2" />

          <line className="pi-at-axis-tick" x1="0" y1="12" x2="0" y2="58" />
          <line className="pi-at-axis-tick" x1="100" y1="26" x2="100" y2="58" />
          <line className="pi-at-axis-tick" x1="200" y1="8" x2="200" y2="58" />
          <line className="pi-at-axis-tick" x1="300" y1="26" x2="300" y2="58" />
          <line className="pi-at-axis-tick" x1="399.5" y1="12" x2="399.5" y2="58" />

          <path className="pi-at-curve-base" d={CURVE_LINE_PATH} />

          <g clipPath="url(#piAtDiurnalProgressClip)">
            <path fill="url(#piAtDiurnalAreaGrad)" d={CURVE_AREA_PATH} />
            <path className="pi-at-curve-active" d={CURVE_LINE_PATH} />
          </g>

          <line
            className="pi-at-crosshair"
            x1={cx.toFixed(2)}
            y1={crosshairTop.toFixed(2)}
            x2={cx.toFixed(2)}
            y2="58"
          />
          <circle className="pi-at-dot-halo" cx={cx.toFixed(2)} cy={cy.toFixed(2)} r="7.5" />
          <circle className="pi-at-dot-core" cx={cx.toFixed(2)} cy={cy.toFixed(2)} r="3" />
        </svg>
      </div>
      <div className="pi-at-axis-labels">
        <span>00</span>
        <span>06</span>
        <span className="pi-at-axis-window">08–17</span>
        <span>18</span>
        <span className="pi-at-axis-end">24</span>
      </div>
    </div>
  );
}
