import * as React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, UsersRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { isSupabaseConfigured } from '@/lib/supabase';

export function LoginPage() {
  const navigate = useNavigate();
  const { loading, context, authNotice, signIn, clearNotice } = useAuth();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  if (!loading && context) {
    return (
      <Navigate
        to={context.role === 'admin' ? '/admin/dashboard' : '/employee/dashboard'}
        replace
      />
    );
  }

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

    navigate(result.role === 'admin' ? '/admin/dashboard' : '/employee/dashboard', {
      replace: true,
    });
  };

  const activeError = errorMessage ?? authNotice;

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-12">
      {/* Left 40% Brand Panel (Desktop) */}
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-sidebar px-10 py-12 text-sidebar-foreground">
        <div className="flex items-center gap-3">
          <UsersRound className="h-6 w-6 text-brand-celadon" aria-hidden="true" />
          <span className="text-xl font-bold tracking-tight text-white">
            PeopleInsight
          </span>
        </div>

        <div className="max-w-md space-y-4">
          <p className="text-xs font-medium uppercase tracking-wider text-brand-celadon">
            Manage People. Understand Data.
          </p>
          <h2 className="text-2xl font-semibold leading-snug text-white">
            Sistem informasi SDM terintegrasi untuk operasional harian dan analitik kehadiran.
          </h2>
          <p className="text-sm leading-relaxed text-sidebar-foreground/90">
            Mengelola data karyawan, absensi berbasis lokasi dan kamera, pengajuan izin,
            simulasi payroll, serta ringkasan analitik dalam satu ruang kerja.
          </p>
        </div>

        <p className="text-xs text-sidebar-muted">
          Enterprise Multi-Company HRIS · Data sintetis · Zona waktu per entitas
        </p>
      </div>

      {/* Right 60% Form Panel */}
      <main className="flex min-h-screen flex-col justify-center px-4 py-10 sm:px-8 lg:col-span-7 lg:px-16">
        <div className="mx-auto w-full max-w-[420px]">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <UsersRound className="h-5 w-5 text-primary" aria-hidden="true" />
            <span className="text-lg font-bold tracking-tight text-foreground">
              PeopleInsight
            </span>
          </div>

          <h1 className="text-2xl md:text-[28px] font-semibold tracking-tight text-foreground">
            Masuk ke PeopleInsight
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Gunakan akun yang telah disediakan pengelola proyek. Pendaftaran publik dinonaktifkan.
          </p>

          {!isSupabaseConfigured ? (
            <div
              role="status"
              className="mt-4 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]"
            >
              Environment Supabase (<code>VITE_SUPABASE_URL</code> dan{' '}
              <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>) belum dikonfigurasi pada{' '}
              <code>.env.local</code>.
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {activeError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger-text)]"
              >
                {activeError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="login-email" className="block text-sm font-medium text-foreground">
                Email
              </label>
              <Input
                id="login-email"
                type="email"
                autoComplete="username"
                placeholder="nama@perusahaan-demo.id"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="block text-sm font-medium text-foreground">
                Kata sandi
              </label>
              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  className="pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Memproses…' : 'Masuk'}
            </Button>
          </form>

          <p className="mt-4 text-xs text-muted-foreground">
            Hubungi pengelola akun jika lupa kata sandi.
          </p>
        </div>
      </main>
    </div>
  );
}
