import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/AuthContext';
import { changePasswordSchema } from '@/features/employees/employeeSchemas';
import { supabase } from '@/lib/supabase';
import type { UserRole } from '@/types/domain';

interface SettingsPageProps {
  role: UserRole;
}

export function SettingsPage({ role }: SettingsPageProps) {
  const { context, signOut } = useAuth();
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsed = changePasswordSchema.safeParse({
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Periksa kata sandi baru Anda.');
      return;
    }

    if (!supabase) {
      setErrorMsg('Koneksi Supabase belum tersedia.');
      return;
    }

    setSubmitting(true);
    const { error } = await supabase.auth.updateUser({
      password: parsed.data.new_password,
    });
    setSubmitting(false);

    if (error) {
      setErrorMsg('Gagal memperbarui kata sandi. Pastikan sesi Anda masih aktif.');
      return;
    }

    setNewPassword('');
    setConfirmPassword('');
    setSuccessMsg('Kata sandi berhasil diperbarui.');
  };

  return (
    <AppShell role={role} pageTitle="Pengaturan">
      <div className="space-y-6 max-w-2xl">
        <PageHeader
          title="Pengaturan akun"
          description="Kelola kata sandi dan keamanan sesi Anda."
        />

        {role === 'admin' ? (
          <section className="rounded-[10px] border border-border bg-card p-5 space-y-2">
            <h2 className="text-base font-semibold text-foreground">
              Lokasi kantor &amp; jam kerja
            </h2>
            <p className="text-sm text-muted-foreground">
              Konfigurasi koordinat kantor, radius absensi (50–500 m), dan jam kerja WITA akan
              diaktifkan pada Gate G3 bersama modul Smart Attendance.
            </p>
          </section>
        ) : null}

        <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Ubah kata sandi</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Peran akun: <strong>{context?.role === 'admin' ? 'HR Admin' : 'Karyawan'}</strong>
              {context?.employee_code ? ` · Kode: ${context.employee_code}` : ''}
            </p>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-4">
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {errorMsg}
              </div>
            ) : null}
            {successMsg ? (
              <div
                role="status"
                className="rounded-lg border border-[#BBF7D0] bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success-text)]"
              >
                {successMsg}
              </div>
            ) : null}

            <div className="space-y-1">
              <label htmlFor="new-pw" className="text-xs font-medium text-foreground">
                Kata sandi baru (minimal 8 karakter)
              </label>
              <Input
                id="new-pw"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="confirm-pw" className="text-xs font-medium text-foreground">
                Konfirmasi kata sandi baru
              </label>
              <Input
                id="confirm-pw"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Menyimpan…' : 'Simpan kata sandi'}
              </Button>
              <Button variant="outline" onClick={() => void signOut()}>
                Keluar dari sesi
              </Button>
            </div>
          </form>
        </section>

        <section className="rounded-[10px] border border-border bg-card p-5 space-y-1.5">
          <h2 className="text-sm font-semibold text-foreground">Pemberitahuan privasi &amp; simulasi</h2>
          <p className="text-xs text-muted-foreground">
            PeopleInsight adalah aplikasi demonstrasi akademik dengan data sintetis. Kamera dan
            lokasi hanya digunakan saat absensi mandiri dan tidak melakukan pelacakan latar
            belakang.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
