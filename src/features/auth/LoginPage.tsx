import * as React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  Sunrise,
  Sunset,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/useAuth';
import { canAccessAdminPortal } from '@/features/rbac/usePermission';
import { isSupabaseConfigured } from '@/lib/supabase';
import { cn } from '@/lib/utils';

type LoginMood = 'morning' | 'day' | 'evening' | 'night';

interface MoodMeta {
  id: LoginMood;
  label: string;
  greeting: string;
  subtitle: string;
  isDark: boolean;
  bgClass: string;
  accentClass: string;
  icon: React.ComponentType<{ className?: string }>;
}

const MOOD_LIST: readonly MoodMeta[] = [
  {
    id: 'morning',
    label: 'Pagi',
    greeting: 'Selamat pagi.',
    subtitle: 'Mulai hari kerja dengan ruang SDM yang tenang dan tertata.',
    isDark: false,
    bgClass: 'pi-mood-morning',
    accentClass: 'pi-login-accent-morning',
    icon: Sunrise,
  },
  {
    id: 'day',
    label: 'Siang',
    greeting: 'Selamat siang.',
    subtitle: 'Kelola kehadiran, persetujuan, dan analitik tim dalam satu tempat.',
    isDark: false,
    bgClass: 'pi-mood-day',
    accentClass: 'pi-login-accent-day',
    icon: Sun,
  },
  {
    id: 'evening',
    label: 'Sore',
    greeting: 'Selamat sore.',
    subtitle: 'Selesaikan rekap harian dan persetujuan tim dengan lebih cepat.',
    isDark: false,
    bgClass: 'pi-mood-evening',
    accentClass: 'pi-login-accent-evening',
    icon: Sunset,
  },
  {
    id: 'night',
    label: 'Malam',
    greeting: 'Selamat malam.',
    subtitle: 'Tinjau laporan dan data perusahaan dengan fokus penuh.',
    isDark: true,
    bgClass: 'pi-mood-night',
    accentClass: 'pi-login-accent-night',
    icon: Moon,
  },
];

const REMEMBER_EMAIL_STORAGE_KEY = 'pi_login_remembered_email';
const REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function detectInitialMood(): LoginMood {
  let hour: number;
  try {
    const raw = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Makassar',
      hour: 'numeric',
      hour12: false,
    }).format(new Date());
    const parsed = Number.parseInt(raw, 10);
    hour = Number.isFinite(parsed) ? parsed % 24 : new Date().getHours();
  } catch {
    hour = new Date().getHours();
  }

  if (hour >= 5 && hour <= 10) return 'morning';
  if (hour >= 11 && hour <= 14) return 'day';
  if (hour >= 15 && hour <= 17) return 'evening';
  return 'night';
}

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
    // Ignore storage access errors in restricted environments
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
    // Ignore storage access errors in restricted environments
  }
}

function formatClockHHmm(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .format(date)
      .replace('.', ':');
  } catch {
    return date.toTimeString().slice(0, 5);
  }
}

function formatHeroDateID(date: Date): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Makassar',
      weekday: 'long',
      day: 'numeric',
      month: 'short',
    }).format(date);
  } catch {
    return date.toDateString();
  }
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
  const [mood, setMood] = React.useState<LoginMood>(() => detectInitialMood());
  const [now, setNow] = React.useState<Date>(() => new Date());
  const [email, setEmail] = React.useState(initialRemembered.email);
  const [password, setPassword] = React.useState('');
  const [rememberDevice, setRememberDevice] = React.useState(initialRemembered.remembered);
  const [showPassword, setShowPassword] = React.useState(false);
  const [showForgot, setShowForgot] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(new Date());
    }, 15_000);
    return () => window.clearInterval(intervalId);
  }, []);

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

  const activeMood = MOOD_LIST.find((m) => m.id === mood) ?? MOOD_LIST[1];
  const isDark = activeMood.isDark;
  const activeError = errorMessage ?? authNotice;

  const wibTime = formatClockHHmm(now, 'Asia/Jakarta');
  const witaTime = formatClockHHmm(now, 'Asia/Makassar');
  const witTime = formatClockHHmm(now, 'Asia/Jayapura');
  const heroDate = formatHeroDateID(now);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearNotice();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Email dan kata sandi wajib diisi.');
      return;
    }

    setSubmitting(true);
    const result = await signIn(email, password);
    setSubmitting(false);

    if (!result.ok) {
      setErrorMessage(result.error ?? 'Email atau kata sandi tidak valid.');
      return;
    }

    persistRememberedEmail(email, rememberDevice);

    const goAdmin =
      Boolean(result.hasAdminPortalAccess) ||
      canAccessAdminPortal(permissions, result.role, activeCompanyId);

    navigate(goAdmin ? '/admin/dashboard' : '/employee/dashboard', {
      replace: true,
    });
  };

  return (
    <div className={cn('min-h-screen flex flex-col justify-between', activeMood.bgClass)}>
      {/* Zona A — Bar Atas */}
      <header className="w-full px-4 pt-5 sm:px-6 md:px-8 md:pt-7">
        <div className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center justify-between gap-3">
          <BrandLogo
            variant={isDark ? 'light' : 'dark'}
            size="md"
            subtitle="HRIS & People Analytics"
          />

          <div
            role="group"
            aria-label="Simulasi suasana waktu"
            className={cn(
              'inline-flex items-center gap-1 rounded-full p-1',
              isDark ? 'pi-login-pill-wrap-dark' : 'pi-login-pill-wrap-light',
            )}
          >
            {MOOD_LIST.map((item) => {
              const Icon = item.icon;
              const isActive = mood === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setMood(item.id)}
                  className={cn(
                    'inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-2.5 sm:px-3 text-xs font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-ring',
                    isActive
                      ? isDark
                        ? 'pi-login-pill-active-dark'
                        : 'pi-login-pill-active-light'
                      : isDark
                        ? 'pi-login-pill-btn-dark'
                        : 'pi-login-pill-btn-light',
                  )}
                >
                  <Icon
                    className={cn('h-3.5 w-3.5 shrink-0', isActive ? item.accentClass : '')}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Zona B — Hero Atmosfer & Kartu Frosted Glass */}
      <main className="pi-fade-in flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6 sm:py-10">
        <div className="w-full max-w-[436px]">
          {/* Date & Live WITA Pill + Greeting Hero */}
          <div className="mb-6 text-center space-y-2.5">
            <div
              className={cn(
                'inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-medium',
                isDark ? 'pi-login-badge-dark' : 'pi-login-badge-light',
              )}
            >
              <span className="pi-live-dot" aria-hidden="true" />
              <span>{heroDate}</span>
              <span aria-hidden="true" className="opacity-45">
                ·
              </span>
              <span className={cn('font-semibold tabular-nums', activeMood.accentClass)}>
                {witaTime} WITA
              </span>
            </div>

            <h1
              className={cn(
                'text-[28px] sm:text-[32px] font-semibold leading-tight tracking-tight',
                isDark ? 'pi-login-heading-dark' : 'pi-login-heading-light',
              )}
            >
              {activeMood.greeting}
            </h1>
            <p
              className={cn(
                'mx-auto max-w-[380px] text-sm leading-relaxed',
                isDark ? 'pi-login-muted-dark' : 'pi-login-muted-light',
              )}
            >
              {activeMood.subtitle}
            </p>
          </div>

          {/* Frosted Glass Auth Card */}
          <section
            data-testid="login-card"
            aria-label="Formulir masuk akun"
            className={cn(
              'overflow-hidden rounded-2xl transition-all duration-300',
              isDark ? 'pi-glass-dark' : 'pi-glass-light',
            )}
          >
            <div className="p-6 sm:p-7">
              {!isSupabaseConfigured ? (
                <div
                  role="status"
                  className={cn(
                    'mb-4 rounded-xl px-3.5 py-2.5 text-xs leading-relaxed',
                    isDark ? 'pi-login-alert-warn-dark' : 'pi-login-alert-warn-light',
                  )}
                >
                  Environment Supabase (<code>VITE_SUPABASE_URL</code> dan{' '}
                  <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>) belum dikonfigurasi pada{' '}
                  <code>.env.local</code>.
                </div>
              ) : null}

              {activeError ? (
                <div
                  role="alert"
                  className={cn(
                    'mb-4 flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-xs sm:text-sm leading-snug',
                    isDark ? 'pi-login-alert-error-dark' : 'pi-login-alert-error-light',
                  )}
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{activeError}</span>
                </div>
              ) : null}

              {showForgot ? (
                <div
                  role="status"
                  className={cn(
                    'mb-4 flex items-start justify-between gap-2.5 rounded-xl px-3.5 py-3 text-xs leading-relaxed',
                    isDark ? 'pi-login-alert-info-dark' : 'pi-login-alert-info-light',
                  )}
                >
                  <div className="flex items-start gap-2">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Pengaturan ulang kata sandi dikelola oleh HR Admin perusahaan Anda.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowForgot(false)}
                    aria-label="Tutup info lupa kata sandi"
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md opacity-75 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {/* Email perusahaan */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-email"
                    className={cn(
                      'block text-xs font-semibold',
                      isDark ? 'pi-login-heading-dark' : 'pi-login-heading-light',
                    )}
                  >
                    Email perusahaan
                  </label>
                  <div className="relative">
                    <Mail
                      className={cn(
                        'pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2',
                        isDark ? 'pi-login-muted-dark' : 'pi-login-muted-light',
                      )}
                      aria-hidden="true"
                    />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="username"
                      placeholder="nama@perusahaan.co.id"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={submitting}
                      className={cn(
                        'flex min-h-[45px] w-full rounded-xl pl-10 pr-3.5 py-2 text-sm transition-all disabled:cursor-not-allowed disabled:opacity-60',
                        isDark ? 'pi-login-input-dark' : 'pi-login-input-light',
                      )}
                    />
                  </div>
                </div>

                {/* Kata sandi */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="login-password"
                      className={cn(
                        'block text-xs font-semibold',
                        isDark ? 'pi-login-heading-dark' : 'pi-login-heading-light',
                      )}
                    >
                      Kata sandi
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowForgot((prev) => !prev)}
                      className={cn(
                        'text-xs font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring rounded',
                        activeMood.accentClass,
                      )}
                    >
                      Lupa kata sandi?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock
                      className={cn(
                        'pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2',
                        isDark ? 'pi-login-muted-dark' : 'pi-login-muted-light',
                      )}
                      aria-hidden="true"
                    />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Masukkan kata sandi"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={submitting}
                      className={cn(
                        'flex min-h-[45px] w-full rounded-xl pl-10 pr-12 py-2 text-sm transition-all disabled:cursor-not-allowed disabled:opacity-60',
                        isDark ? 'pi-login-input-dark' : 'pi-login-input-light',
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      aria-pressed={showPassword}
                      className={cn(
                        'absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl transition-opacity hover:opacity-100 opacity-80 focus-visible:outline-2 focus-visible:outline-ring',
                        isDark ? 'pi-login-muted-dark' : 'pi-login-muted-light',
                      )}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Ingat perangkat (email saja) */}
                <label
                  htmlFor="login-remember"
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 pt-0.5 text-xs select-none',
                    isDark ? 'pi-login-muted-dark' : 'pi-login-muted-light',
                  )}
                >
                  <input
                    id="login-remember"
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(e) => setRememberDevice(e.target.checked)}
                    disabled={submitting}
                    className="h-4 w-4 rounded accent-[var(--primary)]"
                  />
                  <span>Ingat perangkat ini selama 7 hari</span>
                </label>

                {/* Primary CTA */}
                <Button
                  type="submit"
                  size="lg"
                  disabled={submitting}
                  className="min-h-[46px] w-full rounded-xl font-semibold shadow-sm"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Memverifikasi akun…</span>
                    </>
                  ) : (
                    <>
                      <span>Masuk ke Ruang Kerja</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </Button>
              </form>
            </div>

            {/* Footer Strip Kartu */}
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 px-6 py-3 text-[11px] font-medium',
                isDark ? 'pi-login-footer-dark' : 'pi-login-footer-light',
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck
                  className={cn('h-3.5 w-3.5 shrink-0', activeMood.accentClass)}
                  aria-hidden="true"
                />
                <span>Enkripsi TLS &amp; Isolasi RLS</span>
              </span>
              <span className="tracking-wide">Multi-Tenant</span>
            </div>
          </section>

          <p
            className={cn(
              'mt-4 text-center text-xs',
              isDark ? 'pi-login-muted-dark' : 'pi-login-muted-light',
            )}
          >
            Butuh bantuan akses? Hubungi HR Admin entitas Anda.
          </p>
        </div>
      </main>

      {/* Zona C — Strip Jam Multi-Zona Bawah */}
      <footer
        data-testid="multi-zone-clock-strip"
        className={cn(
          'w-full px-4 py-3.5 text-xs',
          isDark ? 'pi-login-clockbar-dark' : 'pi-login-clockbar-light',
        )}
      >
        <div className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <span>WIB</span>
            <strong className="font-semibold tabular-nums">{wibTime}</strong>
          </span>
          <span aria-hidden="true" className="opacity-40">
            ·
          </span>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 font-semibold',
              isDark ? 'pi-login-heading-dark' : 'pi-login-heading-light',
            )}
          >
            <span className="pi-live-dot" aria-hidden="true" />
            <span>WITA</span>
            <span className="tabular-nums">{witaTime}</span>
          </span>
          <span aria-hidden="true" className="opacity-40">
            ·
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span>WIT</span>
            <strong className="font-semibold tabular-nums">{witTime}</strong>
          </span>
        </div>
      </footer>
    </div>
  );
}
