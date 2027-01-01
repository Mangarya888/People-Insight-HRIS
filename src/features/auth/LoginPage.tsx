import * as React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { useAuth } from '@/features/auth/useAuth';
import { AtmosphereBackdrop } from '@/features/auth/login/AtmosphereBackdrop';
import { DiurnalSparkCurve } from '@/features/auth/login/DiurnalSparkCurve';
import {
  FirefliesCanvas,
  GlassSunGlint,
} from '@/features/auth/login/FirefliesOverlay';
import { SkyPhaseButton } from '@/features/auth/login/SkyPhaseButton';
import {
  OFFICE_ZONES,
  ZONE_ECHO_MAP,
  clamp,
  computeDiurnalLighting,
  detectLocalZoneCode,
  easeOutCubic,
  formatHHMM,
  getGreetingAndRhythm,
  getLocalMinutesFromMs,
  getZoneMinutesFromMs,
  isZoneOpen,
  normalizeMinutes,
  shortestDeltaMinutes,
  type FireflyInteractionState,
  type ZoneCode,
  type ZoneMeta,
} from '@/features/auth/login/diurnalTheme';
import { canAccessAdminPortal } from '@/features/rbac/usePermission';
import { isSupabaseConfigured } from '@/lib/supabase';
import { cn } from '@/lib/utils';

type SkyMode = 'realtime' | 'playing' | 'returning' | 'peek';

const REMEMBER_EMAIL_STORAGE_KEY = 'pi_login_remembered_email';
const REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RETURN_DURATION_MS = 650;
const ZONE_SWITCH_DURATION_MS = 240;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

function readRememberedEmail(): { email: string; remembered: boolean } {
  try {
    const raw = window.localStorage.getItem(REMEMBER_EMAIL_STORAGE_KEY);
    if (!raw) return { email: '', remembered: false };
    const parsed = JSON.parse(raw) as { email?: unknown; expiresAt?: unknown };
    if (
      typeof parsed.email === 'string' &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      return { email: parsed.email, remembered: true };
    }
    window.localStorage.removeItem(REMEMBER_EMAIL_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
  return { email: '', remembered: false };
}

function persistRememberedEmail(email: string, remember: boolean): void {
  try {
    if (remember && email.trim()) {
      window.localStorage.setItem(
        REMEMBER_EMAIL_STORAGE_KEY,
        JSON.stringify({
          email: email.trim(),
          expiresAt: Date.now() + REMEMBER_TTL_MS,
        }),
      );
    } else {
      window.localStorage.removeItem(REMEMBER_EMAIL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function checkPrefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

interface SlotDigitProps {
  digit: string;
}

function SlotDigit({ digit }: SlotDigitProps) {
  const num = Number(digit) || 0;
  return (
    <span className="pi-at-digit-slot" aria-hidden="true">
      <span
        className="pi-at-digit-reel"
        style={{ transform: `translateY(-${num * 1.04}em)` }}
      >
        {DIGITS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </span>
    </span>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const {
    loading,
    permissionsLoading,
    context,
    permissions,
    activeCompanyId,
    membershipRevoked,
    authNotice,
    signIn,
    clearNotice,
  } = useAuth();

  const initialRemembered = React.useMemo(() => readRememberedEmail(), []);
  const localZoneCode = React.useMemo(() => detectLocalZoneCode(), []);

  // Auth form state
  const [email, setEmail] = React.useState(initialRemembered.email);
  const [password, setPassword] = React.useState('');
  const [rememberDevice, setRememberDevice] = React.useState(initialRemembered.remembered);
  const [showPassword, setShowPassword] = React.useState(false);
  const [helpOpen, setHelpOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [emailInvalid, setEmailInvalid] = React.useState(false);
  const [pwInvalid, setPwInvalid] = React.useState(false);
  const [emailFocused, setEmailFocused] = React.useState(false);
  const [pwFocused, setPwFocused] = React.useState(false);
  const [capsLockOn, setCapsLockOn] = React.useState(false);
  const [shaking, setShaking] = React.useState(false);

  // Single timestamp source so the large clock & all 4 timezone chips never drift across minute boundaries
  const [nowMs, setNowMs] = React.useState<number>(() => Date.now());
  const [skyMode, setSkyMode] = React.useState<SkyMode>('realtime');
  const [peekZone, setPeekZone] = React.useState<ZoneMeta | null>(null);
  const [isReturningHalo, setIsReturningHalo] = React.useState(false);
  const [animMinutes, setAnimMinutes] = React.useState<number>(() => getLocalMinutesFromMs(Date.now()));
  const [fireflyState, setFireflyState] = React.useState<FireflyInteractionState>('idle');
  const [happySignal, setHappySignal] = React.useState(0);

  const emailInputRef = React.useRef<HTMLInputElement | null>(null);
  const passwordInputRef = React.useRef<HTMLInputElement | null>(null);

  const liveMinutes = peekZone
    ? getZoneMinutesFromMs(nowMs, peekZone.offsetHours)
    : getLocalMinutesFromMs(nowMs);
  const currentMinutes =
    skyMode === 'playing' || skyMode === 'returning' ? animMinutes : liveMinutes;

  const minutesRef = React.useRef(currentMinutes);
  minutesRef.current = currentMinutes;

  const skyModeRef = React.useRef<SkyMode>(skyMode);
  skyModeRef.current = skyMode;

  const peekZoneRef = React.useRef<ZoneMeta | null>(peekZone);
  peekZoneRef.current = peekZone;

  const rafRef = React.useRef<number | null>(null);
  const returnMetaRef = React.useRef({
    startTs: 0,
    fromMin: 0,
    targetMin: 0,
    durationMs: RETURN_DURATION_MS,
    nextMode: 'realtime' as SkyMode,
  });
  const returnTimerRef = React.useRef<number | null>(null);
  const shakeTimerRef = React.useRef<number | null>(null);

  const stopLoop = React.useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const startLoop = React.useCallback(() => {
    if (rafRef.current !== null) return;
    let lastTs = 0;

    const tick = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dtSec = Math.min((ts - lastTs) / 1000, 0.1);
      lastTs = ts;

      if (skyModeRef.current === 'playing') {
        const next = normalizeMinutes(minutesRef.current + dtSec * 210);
        minutesRef.current = next;
        setAnimMinutes(next);
        rafRef.current = window.requestAnimationFrame(tick);
      } else if (skyModeRef.current === 'returning') {
        const reduced = checkPrefersReducedMotion();
        const meta = returnMetaRef.current;
        const p = reduced ? 1 : clamp((ts - meta.startTs) / meta.durationMs, 0, 1);
        const eased = easeOutCubic(p);
        const freshNow = Date.now();
        const target =
          meta.nextMode === 'realtime' ? getLocalMinutesFromMs(freshNow) : meta.targetMin;
        const delta = shortestDeltaMinutes(meta.fromMin, target);
        const next = normalizeMinutes(meta.fromMin + delta * eased);
        minutesRef.current = next;
        setAnimMinutes(next);

        if (p >= 1) {
          setNowMs(freshNow);
          skyModeRef.current = meta.nextMode;
          setSkyMode(meta.nextMode);
          minutesRef.current = target;
          setAnimMinutes(target);
          rafRef.current = null;
        } else {
          rafRef.current = window.requestAnimationFrame(tick);
        }
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, []);

  const startReturnToTarget = React.useCallback(
    (targetMin: number, nextMode: SkyMode, durationMs = RETURN_DURATION_MS) => {
      setAnimMinutes(normalizeMinutes(minutesRef.current));
      skyModeRef.current = 'returning';
      setSkyMode('returning');
      returnMetaRef.current = {
        startTs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
        fromMin: normalizeMinutes(minutesRef.current),
        targetMin,
        durationMs,
        nextMode,
      };
      if (!checkPrefersReducedMotion() && durationMs >= RETURN_DURATION_MS) {
        setIsReturningHalo(true);
        if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
        returnTimerRef.current = window.setTimeout(() => {
          setIsReturningHalo(false);
        }, durationMs);
      }
      startLoop();
    },
    [startLoop],
  );

  // Sync single nowMs timestamp precisely on minute rollovers (zero drift, minimal renders)
  React.useEffect(() => {
    const intervalId = window.setInterval(() => {
      const nextNow = Date.now();
      setNowMs((prev) =>
        Math.floor(nextNow / 60_000) !== Math.floor(prev / 60_000) ? nextNow : prev,
      );
    }, 1_000);

    return () => {
      stopLoop();
      if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      window.clearInterval(intervalId);
    };
  }, [stopLoop]);

  if (!loading && !permissionsLoading && context) {
    return (
      <Navigate
        to={
          !membershipRevoked &&
          canAccessAdminPortal(permissions, context.role, activeCompanyId)
            ? '/admin/dashboard'
            : '/employee/dashboard'
        }
        replace
      />
    );
  }

  const lighting = computeDiurnalLighting(currentMinutes);
  const clockDigits = formatHHMM(currentMinutes);
  const greetingCopy = getGreetingAndRhythm(
    currentMinutes,
    peekZone ? peekZone.entityLabel : null,
    nowMs,
    peekZone ? peekZone.offsetHours : undefined,
  );
  const echoCode: ZoneCode = peekZone ? peekZone.code : (localZoneCode ?? 'WITA');
  const echoZone = OFFICE_ZONES.find((z) => z.code === echoCode) ?? OFFICE_ZONES[1];
  const echoIsOpen = isZoneOpen(getZoneMinutesFromMs(nowMs, echoZone.offsetHours));
  const activeError = errorMessage ?? authNotice;
  const emailRatio = clamp(email.length / 26, 0, 1);

  const handleToggleCycle = () => {
    const freshNow = Date.now();
    setNowMs(freshNow);
    if (skyMode === 'playing') {
      setPeekZone(null);
      peekZoneRef.current = null;
      startReturnToTarget(getLocalMinutesFromMs(freshNow), 'realtime', RETURN_DURATION_MS);
    } else {
      setPeekZone(null);
      peekZoneRef.current = null;
      setAnimMinutes(normalizeMinutes(minutesRef.current));
      skyModeRef.current = 'playing';
      setSkyMode('playing');
      setIsReturningHalo(false);
      startLoop();
    }
  };

  const handleSelectZone = (zone: ZoneMeta) => {
    const freshNow = Date.now();
    setNowMs(freshNow);
    if (peekZone && peekZone.code === zone.code) {
      setPeekZone(null);
      peekZoneRef.current = null;
      startReturnToTarget(getLocalMinutesFromMs(freshNow), 'realtime', ZONE_SWITCH_DURATION_MS);
      return;
    }
    setPeekZone(zone);
    peekZoneRef.current = zone;
    startReturnToTarget(
      getZoneMinutesFromMs(freshNow, zone.offsetHours),
      'peek',
      ZONE_SWITCH_DURATION_MS,
    );
  };

  const validateEmailField = (val: string): boolean => {
    const trimmed = val.trim();
    const invalid = trimmed.length > 0 && !EMAIL_REGEX.test(trimmed);
    setEmailInvalid(invalid);
    return !invalid && trimmed.length > 0;
  };

  const validatePwField = (val: string): boolean => {
    const invalid = val.length > 0 && val.length < 6;
    setPwInvalid(invalid);
    return !invalid && val.length >= 6;
  };

  const handleCapsLockEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const handleTogglePassword = () => {
    const nextShowing = !showPassword;
    setShowPassword(nextShowing);
    if (pwFocused) {
      setFireflyState(nextShowing ? 'peeking' : 'covering');
    } else if (nextShowing) {
      setFireflyState('peeking');
    } else {
      setFireflyState('idle');
    }
  };

  const triggerShake = () => {
    setShaking(false);
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    window.requestAnimationFrame(() => {
      setShaking(true);
      shakeTimerRef.current = window.setTimeout(() => setShaking(false), 380);
    });
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearNotice();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setEmailInvalid(!trimmedEmail);
      setPwInvalid(!password);
      setErrorMessage('Email dan kata sandi wajib diisi.');
      triggerShake();
      (!trimmedEmail ? emailInputRef.current : passwordInputRef.current)?.focus();
      return;
    }

    const okEmail = EMAIL_REGEX.test(trimmedEmail);
    const okPw = password.length >= 6;
    setEmailInvalid(!okEmail);
    setPwInvalid(!okPw);

    if (!okEmail || !okPw) {
      triggerShake();
      (!okEmail ? emailInputRef.current : passwordInputRef.current)?.focus();
      return;
    }

    setSubmitting(true);
    const result = await signIn(email, password);
    setSubmitting(false);

    if (!result.ok) {
      setErrorMessage(result.error ?? 'Email atau kata sandi tidak valid.');
      triggerShake();
      return;
    }

    setFireflyState('happy');
    setHappySignal((s) => s + 1);
    persistRememberedEmail(email, rememberDevice);

    const goAdmin =
      Boolean(result.hasAdminPortalAccess) ||
      canAccessAdminPortal(permissions, result.role, activeCompanyId);

    navigate(goAdmin ? '/admin/dashboard' : '/employee/dashboard', {
      replace: true,
    });
  };

  return (
    <div
      className={cn(
        'pi-atelier-root',
        pwFocused && 'is-password-focused',
        skyMode === 'playing' && 'is-cycle-active',
        submitting && 'is-verifying',
      )}
      data-polarity={lighting.isDarkUI ? 'dark' : 'light'}
      style={lighting.cssVars}
    >
      {/* Living 24-hour Sky + BI Telemetry Backdrop */}
      <AtmosphereBackdrop lighting={lighting} />

      {/* Standalone Top-Right 5-Phase Sky Button */}
      <SkyPhaseButton
        phase={lighting.phase}
        isPlaying={skyMode === 'playing'}
        isReturning={isReturningHalo}
        onToggle={handleToggleCycle}
      />

      <main className="pi-at-viewport">
        <section className="pi-at-split-grid" aria-label="Halaman Login PeopleInsight">
          {/* LEFT EDITORIAL HORIZON + BI VISUALIZATION LANGUAGE */}
          <div className="pi-at-left">
            <div
              className="pi-at-brand-wordmark pi-at-dimmable pi-at-reveal"
              style={{ '--d': 0 } as React.CSSProperties}
            >
              <BrandLogo
                variant={lighting.isDarkUI ? 'light' : 'dark'}
                size="sm"
                showWordmark={false}
              />
              <span className="pi-at-brand-name">
                PeopleInsight
                <span className="pi-at-brand-dot" aria-hidden="true" />
              </span>
              <span className="pi-at-brand-tag">HRIS</span>
              <span className="pi-at-insight-spark" aria-hidden="true">
                <span className="pi-at-spark-bar" />
                <span className="pi-at-spark-bar" />
                <span className="pi-at-spark-bar" />
              </span>
            </div>

            <div className="pi-at-reveal" style={{ '--d': 1 } as React.CSSProperties}>
              <div
                className="pi-at-slot-clock"
                aria-label={`Jam saat ini ${clockDigits.slice(0, 2)}:${clockDigits.slice(2)}`}
              >
                <span className="sr-only">
                  {clockDigits.slice(0, 2)}:{clockDigits.slice(2)}
                </span>
                <SlotDigit digit={clockDigits[0]} />
                <SlotDigit digit={clockDigits[1]} />
                <span className="pi-at-clock-colon" aria-hidden="true">
                  :
                </span>
                <SlotDigit digit={clockDigits[2]} />
                <SlotDigit digit={clockDigits[3]} />
              </div>

              <DiurnalSparkCurve
                currentMinutes={currentMinutes}
                beamColor={lighting.beamColor}
              />
            </div>

            <div
              className="pi-at-greeting pi-at-dimmable pi-at-reveal"
              style={{ '--d': 2 } as React.CSSProperties}
            >
              <h1>{greetingCopy.greeting}</h1>
              <p className="pi-at-rhythm">{greetingCopy.rhythm}</p>
            </div>

            <div
              data-testid="multi-zone-clock-strip"
              className="pi-at-tz-strip pi-at-dimmable pi-at-reveal"
              style={{ '--d': 3 } as React.CSSProperties}
              role="group"
              aria-label="Zona waktu kantor"
            >
              {OFFICE_ZONES.map((zone) => {
                const zMin = getZoneMinutesFromMs(nowMs, zone.offsetHours);
                const hhmm = formatHHMM(zMin);
                const open = isZoneOpen(zMin);
                const isSelected = peekZone?.code === zone.code;
                const isLocal = zone.code === localZoneCode;

                return (
                  <button
                    key={zone.code}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectZone(zone)}
                    className={cn(
                      'pi-at-tz-chip',
                      isSelected && 'is-selected',
                      isLocal && 'is-local',
                    )}
                  >
                    <span
                      className={cn('pi-at-op-dot', open && 'is-open')}
                      aria-hidden="true"
                    />
                    <span className="pi-at-tz-col">
                      <span className="pi-at-tz-top">
                        <span className="pi-at-tz-code">{zone.code}</span>
                        <span className="pi-at-tz-time tabular-nums">
                          {hhmm.slice(0, 2)}:{hhmm.slice(2)}
                        </span>
                      </span>
                      <span className="pi-at-tz-state">
                        {open ? 'Aktif' : 'Tutup'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* RIGHT REFRACTIVE GLASS AUTH CARD + DIURNAL SUN-GLINT / FIREFLIES */}
          <div
            className="pi-at-card-stage pi-at-reveal"
            style={{ '--d': 2 } as React.CSSProperties}
          >
            <FirefliesCanvas
              currentMinutes={currentMinutes}
              interactionState={fireflyState}
              emailRatio={emailRatio}
              happySignal={happySignal}
            />

            <section
              data-testid="login-card"
              aria-label="Formulir masuk akun"
              className={cn('pi-at-glass-card', shaking && 'pi-at-shake')}
            >
              <span className="pi-at-card-tick pi-at-tick-tl" aria-hidden="true" />
              <span className="pi-at-card-tick pi-at-tick-tr" aria-hidden="true" />
              <span className="pi-at-card-tick pi-at-tick-bl" aria-hidden="true" />
              <span className="pi-at-card-tick pi-at-tick-br" aria-hidden="true" />

              <GlassSunGlint
                currentMinutes={currentMinutes}
                interactionState={fireflyState}
                emailRatio={emailRatio}
              />

              <div className="pi-at-card-mobile-brand md:hidden">
                <BrandLogo
                  variant={lighting.isDarkUI ? 'light' : 'dark'}
                  size="sm"
                  showWordmark={false}
                />
                <span className="pi-at-brand-name">
                  PeopleInsight
                  <span className="pi-at-brand-dot" aria-hidden="true" />
                </span>
                <span className="pi-at-brand-tag">HRIS</span>
              </div>

              <div className="pi-at-eyebrow-row pi-at-dimmable">
                <span className="pi-at-eyebrow-label">Portal Autentikasi</span>
                <span className="pi-at-entity-echo" aria-live="polite">
                  <span
                    className={cn('pi-at-entity-dot', !echoIsOpen && 'is-closed')}
                    aria-hidden="true"
                  />
                  <span>{ZONE_ECHO_MAP[echoCode]}</span>
                </span>
              </div>

              <div className="pi-at-card-header">
                <h2>Masuk</h2>
                <p>Gunakan akun kerja PeopleInsight Anda</p>
              </div>

              {!isSupabaseConfigured ? (
                <div role="status" className="pi-at-alert-warn">
                  Environment Supabase (<code>VITE_SUPABASE_URL</code> dan{' '}
                  <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>) belum dikonfigurasi pada{' '}
                  <code>.env.local</code>.
                </div>
              ) : null}

              {activeError ? (
                <div role="alert" className="pi-at-alert-error">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{activeError}</span>
                </div>
              ) : null}

              <form onSubmit={handleSubmit} className="pi-at-auth-form" noValidate>
                <div
                  className={cn(
                    'pi-at-field-group',
                    emailFocused && 'is-focused',
                    emailInvalid && 'is-invalid',
                  )}
                >
                  <div className="pi-at-field-label-row">
                    <label htmlFor="login-email" className="pi-at-field-label">
                      Email Kerja
                    </label>
                  </div>
                  <div className="pi-at-input-shell">
                    <Mail className="pi-at-leading-icon" aria-hidden="true" />
                    <input
                      ref={emailInputRef}
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="username"
                      placeholder="nama@perusahaan.co.id"
                      value={email}
                      aria-invalid={emailInvalid}
                      aria-describedby={emailInvalid ? 'login-email-err' : undefined}
                      onFocus={() => {
                        setEmailFocused(true);
                        setFireflyState('watching');
                      }}
                      onBlur={() => {
                        setEmailFocused(false);
                        validateEmailField(email);
                        if (!pwFocused) setFireflyState('idle');
                      }}
                      onChange={(e) => {
                        const next = e.target.value;
                        setEmail(next);
                        setFireflyState('watching');
                        if (emailInvalid) validateEmailField(next);
                      }}
                      disabled={submitting}
                      className={cn('pi-at-input', emailInvalid && 'is-invalid')}
                    />
                    <span className="pi-at-input-beam" aria-hidden="true" />
                  </div>
                  {emailInvalid ? (
                    <span id="login-email-err" className="pi-at-field-error">
                      Masukkan alamat email kerja yang valid.
                    </span>
                  ) : null}
                </div>

                <div
                  className={cn(
                    'pi-at-field-group',
                    pwFocused && 'is-focused',
                    pwInvalid && 'is-invalid',
                  )}
                >
                  <div className="pi-at-field-label-row">
                    <label htmlFor="login-password" className="pi-at-field-label">
                      Kata Sandi
                    </label>
                    {capsLockOn ? (
                      <span className="pi-at-caps-badge" role="status">
                        Caps Lock aktif
                      </span>
                    ) : null}
                  </div>
                  <div className="pi-at-input-shell">
                    <Lock className="pi-at-leading-icon" aria-hidden="true" />
                    <input
                      ref={passwordInputRef}
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Masukkan kata sandi"
                      value={password}
                      aria-invalid={pwInvalid}
                      aria-describedby={pwInvalid ? 'login-pw-err' : undefined}
                      onFocus={() => {
                        setPwFocused(true);
                        setFireflyState(showPassword ? 'peeking' : 'covering');
                      }}
                      onBlur={() => {
                        setPwFocused(false);
                        validatePwField(password);
                        setFireflyState('idle');
                      }}
                      onChange={(e) => {
                        const next = e.target.value;
                        setPassword(next);
                        if (pwInvalid) validatePwField(next);
                      }}
                      onKeyDown={handleCapsLockEvent}
                      onKeyUp={handleCapsLockEvent}
                      disabled={submitting}
                      className={cn('pi-at-input', pwInvalid && 'is-invalid')}
                    />
                    <button
                      type="button"
                      className="pi-at-eye-btn"
                      onMouseDown={(e) => {
                        if (pwFocused) e.preventDefault();
                      }}
                      onClick={handleTogglePassword}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? (
                        <EyeOff className="h-[18px] w-[18px]" aria-hidden="true" />
                      ) : (
                        <Eye className="h-[18px] w-[18px]" aria-hidden="true" />
                      )}
                    </button>
                    <span className="pi-at-input-beam" aria-hidden="true" />
                  </div>
                  {pwInvalid ? (
                    <span id="login-pw-err" className="pi-at-field-error">
                      Kata sandi minimal 6 karakter.
                    </span>
                  ) : null}
                </div>

                <div className="pi-at-meta-row pi-at-dimmable">
                  <label htmlFor="login-remember" className="pi-at-remember">
                    <input
                      id="login-remember"
                      name="remember"
                      type="checkbox"
                      checked={rememberDevice}
                      onChange={(e) => setRememberDevice(e.target.checked)}
                      disabled={submitting}
                    />
                    <span>Ingat sesi ini</span>
                  </label>
                  <button
                    type="button"
                    aria-expanded={helpOpen}
                    onClick={() => setHelpOpen((prev) => !prev)}
                    className="pi-at-link-btn"
                  >
                    Kendala masuk?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="pi-at-submit-btn"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Memverifikasi…</span>
                    </>
                  ) : (
                    <span>Masuk</span>
                  )}
                </button>
              </form>

              {helpOpen ? (
                <div role="status" className="pi-at-help-drawer">
                  Hubungi <strong>Admin HR entitas Anda</strong> untuk reset kata sandi atau
                  aktivasi akun baru pada portal PeopleInsight.
                </div>
              ) : null}

              <div
                className="pi-at-role-footer pi-at-dimmable"
                aria-label="Peran yang didukung"
              >
                <span>Admin HR</span>
                <span className="pi-at-role-sep" aria-hidden="true" />
                <span>Manajer</span>
                <span className="pi-at-role-sep" aria-hidden="true" />
                <span>Karyawan</span>
              </div>
            </section>
          </div>
        </section>
      </main>
    </div>
  );
}
