import * as React from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, LogOut, MapPin } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { PageTabs, type PageTabItem } from '@/components/common/PageTabs';
import { TimePicker24h } from '@/components/common/TimePicker24h';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { adminSetOffice, getActiveOffice } from '@/features/attendance/attendanceService';
import { useAuth } from '@/features/auth/useAuth';
import { changePasswordSchema } from '@/features/employees/employeeSchemas';
import { resolveActiveCompanyRoleLabel } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { requestBrowserLocation } from '@/lib/geo';
import { requireSupabaseClient } from '@/lib/supabase';
import type { UserRole } from '@/types/domain';

interface SettingsPageProps {
  role: UserRole;
}

const TIME_24H_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidTime24h(val: string): boolean {
  return TIME_24H_REGEX.test(val.trim());
}

export function SettingsPage({ role }: SettingsPageProps) {
  const { context, permissions, signOut, companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const accountRoleLabel = resolveActiveCompanyRoleLabel(
    permissions,
    activeCompanyId,
    context?.role ?? role,
  );

  // Admin settings tab (isolates company geofence config from personal account security)
  const [adminTab, setAdminTab] = React.useState<'office' | 'security'>('office');

  // Office settings (Admin only)
  const [officeName, setOfficeName] = React.useState('');
  const [latitude, setLatitude] = React.useState('');
  const [longitude, setLongitude] = React.useState('');
  const [radiusM, setRadiusM] = React.useState('100');
  const [workStart, setWorkStart] = React.useState('08:00');
  const [workEnd, setWorkEnd] = React.useState('17:00');
  const [graceMinutes, setGraceMinutes] = React.useState('0');
  const [officeLoading, setOfficeLoading] = React.useState(role === 'admin');
  const [officeSaving, setOfficeSaving] = React.useState(false);
  const [locatingOffice, setLocatingOffice] = React.useState(false);
  const [officeError, setOfficeError] = React.useState<string | null>(null);
  const [officeSuccess, setOfficeSuccess] = React.useState<string | null>(null);

  // Password change
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showNewPassword, setShowNewPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (role !== 'admin') return;
    let active = true;
    async function loadOffice() {
      try {
        const office = await getActiveOffice();
        if (active && office) {
          setOfficeName(office.name);
          setLatitude(String(office.latitude));
          setLongitude(String(office.longitude));
          setRadiusM(String(office.radius_m));
          setWorkStart(office.work_start.slice(0, 5));
          setWorkEnd(office.work_end.slice(0, 5));
          setGraceMinutes(String(office.late_grace_minutes));
        }
      } catch (err) {
        if (active) {
          setOfficeError(mapFriendlyError(err, 'Gagal memuat pengaturan kantor.'));
        }
      } finally {
        if (active) setOfficeLoading(false);
      }
    }
    void loadOffice();
    return () => {
      active = false;
    };
  }, [role]);

  const handleUseCurrentLocation = async () => {
    setOfficeError(null);
    setOfficeSuccess(null);
    setLocatingOffice(true);
    try {
      const pos = await requestBrowserLocation();
      setLatitude(pos.latitude.toFixed(6));
      setLongitude(pos.longitude.toFixed(6));
      setOfficeSuccess(
        `Koordinat perangkat diambil (akurasi ~${Math.round(pos.accuracy)} m). Klik "Simpan lokasi kantor" untuk menerapkan.`,
      );
    } catch (err) {
      setOfficeError(err instanceof Error ? err.message : 'Gagal mengambil lokasi perangkat.');
    } finally {
      setLocatingOffice(false);
    }
  };

  const handleSaveOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    setOfficeError(null);
    setOfficeSuccess(null);

    const latNum = Number(latitude);
    const lngNum = Number(longitude);
    const radNum = Number(radiusM);
    const graceNum = Number(graceMinutes);

    if (officeName.trim().length < 2) {
      setOfficeError('Nama kantor minimal 2 karakter.');
      return;
    }
    if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      setOfficeError('Latitude harus berupa angka valid antara -90 dan 90.');
      return;
    }
    if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
      setOfficeError('Longitude harus berupa angka valid antara -180 dan 180.');
      return;
    }
    if (!Number.isInteger(radNum) || radNum < 50 || radNum > 500) {
      setOfficeError('Radius absensi harus bilangan bulat antara 50–500 meter.');
      return;
    }
    if (!isValidTime24h(workStart) || !isValidTime24h(workEnd)) {
      setOfficeError('Gunakan format waktu 24 jam HH:MM (contoh: 08:00 atau 23:59).');
      return;
    }
    if (workStart.trim() >= workEnd.trim()) {
      setOfficeError(
        'Jam masuk harus lebih awal dari jam pulang untuk jadwal kantor reguler (gunakan menu Shift & Jadwal untuk shift lintas malam).',
      );
      return;
    }
    if (!Number.isInteger(graceNum) || graceNum < 0 || graceNum > 60) {
      setOfficeError('Toleransi keterlambatan harus 0–60 menit.');
      return;
    }

    setOfficeSaving(true);
    try {
      await adminSetOffice({
        name: officeName.trim(),
        latitude: latNum,
        longitude: lngNum,
        radius_m: radNum,
        work_start: `${workStart.trim()}:00`,
        work_end: `${workEnd.trim()}:00`,
        late_grace_minutes: graceNum,
      });
      setOfficeSuccess(
        'Pengaturan lokasi kantor dan jam kerja disimpan. Perubahan berlaku untuk absensi berikutnya.',
      );
    } catch (err) {
      setOfficeError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan kantor.');
    } finally {
      setOfficeSaving(false);
    }
  };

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

    let client;
    try {
      client = requireSupabaseClient();
    } catch {
      setErrorMsg('Koneksi Supabase belum tersedia.');
      return;
    }

    setSubmitting(true);
    const { error } = await client.auth.updateUser({
      password: parsed.data.new_password,
      data: { must_change_password: false },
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

  const pageHeading = role === 'admin' ? 'Pengaturan Kantor' : 'Pengaturan';
  const pageDescription =
    role === 'admin'
      ? 'Kelola konfigurasi lokasi geofence kantor, jam kerja reguler, dan keamanan akun Anda.'
      : 'Kelola keamanan kata sandi dan sesi akun Anda';

  const adminTabs: PageTabItem<'office' | 'security'>[] = [
    { id: 'office', label: 'Lokasi & Geofence Kantor' },
    { id: 'security', label: 'Keamanan Akun Saya' },
  ];

  const showOfficeSection = role === 'admin' && adminTab === 'office';
  const showSecuritySection = role !== 'admin' || adminTab === 'security';

  return (
    <AppShell role={role} pageTitle={pageHeading}>
      <div className={role === 'admin' ? 'space-y-6 max-w-4xl' : 'space-y-6 max-w-2xl'}>
        <PageHeader
          title={pageHeading}
          description={pageDescription}
        />

        {role === 'admin' ? (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Peran akun: <strong className="text-foreground">{accountRoleLabel}</strong>
              {context?.employee_code ? ` · Kode: ${context.employee_code}` : ''}
            </p>
            <PageTabs<'office' | 'security'>
              items={adminTabs}
              value={adminTab}
              onChange={setAdminTab}
              ariaLabel="Tab pengaturan kantor dan akun"
            />
          </div>
        ) : null}

        <div className="space-y-6">
        {showOfficeSection ? (
          <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Lokasi kantor &amp; jam kerja ({activeTimezone})
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Atur koordinat geofence dan jam kerja reguler kantor. Perubahan hanya berlaku untuk
                absensi berikutnya dan tidak mengubah riwayat yang sudah tercatat.
              </p>
            </div>

            {officeError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {officeError}
              </div>
            ) : null}
            {officeSuccess ? (
              <div
                role="status"
                className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success-text)]"
              >
                {officeSuccess}
              </div>
            ) : null}

            {officeLoading ? (
              <p className="text-xs text-muted-foreground">Memuat konfigurasi kantor…</p>
            ) : (
              <form onSubmit={handleSaveOffice} className="space-y-4">
                <div className="space-y-1">
                  <label htmlFor="office-name" className="text-xs font-medium text-foreground">
                    Nama kantor *
                  </label>
                  <Input
                    id="office-name"
                    value={officeName}
                    onChange={(e) => setOfficeName(e.target.value)}
                    placeholder="Kantor Pusat"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleUseCurrentLocation()}
                    disabled={locatingOffice || officeSaving}
                  >
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    {locatingOffice ? 'Mengambil koordinat…' : 'Gunakan lokasi perangkat saat ini'}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Atau salin koordinat latitude/longitude dari aplikasi peta perangkat Anda.
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="office-lat" className="text-xs font-medium text-foreground">
                      Latitude (-90 s.d. 90) *
                    </label>
                    <Input
                      id="office-lat"
                      type="number"
                      step="any"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      placeholder="-5.147665"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="office-lng" className="text-xs font-medium text-foreground">
                      Longitude (-180 s.d. 180) *
                    </label>
                    <Input
                      id="office-lng"
                      type="number"
                      step="any"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      placeholder="119.432731"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
                  <div className="min-w-0 space-y-1">
                    <label
                      htmlFor="office-radius"
                      className="block truncate text-xs font-medium text-foreground"
                    >
                      Radius (50–500 m) *
                    </label>
                    <Input
                      id="office-radius"
                      type="number"
                      min={50}
                      max={500}
                      value={radiusM}
                      onChange={(e) => setRadiusM(e.target.value)}
                    />
                  </div>
                  <TimePicker24h
                    id="office-start"
                    label="Jam masuk (24 jam) *"
                    value={workStart}
                    onChange={setWorkStart}
                    disabled={officeSaving}
                  />
                  <TimePicker24h
                    id="office-end"
                    label="Jam pulang (24 jam) *"
                    value={workEnd}
                    onChange={setWorkEnd}
                    disabled={officeSaving}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Format 24 jam (<code>00:00</code>–<code>23:59</code>) untuk jadwal reguler hari
                  yang sama. Untuk jadwal multi-shift atau shift malam, atur di{' '}
                  <Link
                    to="/admin/workforce-scheduling"
                    className="font-medium text-primary hover:underline"
                  >
                    Shift &amp; Jadwal →
                  </Link>
                </p>

                <div className="space-y-1 max-w-xs">
                  <label htmlFor="office-grace" className="text-xs font-medium text-foreground">
                    Toleransi terlambat (0–60 menit)
                  </label>
                  <Input
                    id="office-grace"
                    type="number"
                    min={0}
                    max={60}
                    value={graceMinutes}
                    onChange={(e) => setGraceMinutes(e.target.value)}
                  />
                </div>

                <Button type="submit" disabled={officeSaving}>
                  {officeSaving ? 'Menyimpan…' : 'Simpan lokasi kantor'}
                </Button>
              </form>
            )}
          </section>
        ) : null}

        {showSecuritySection ? (
        <div className={role === 'admin' ? 'grid grid-cols-1 gap-6 lg:grid-cols-2 items-start' : 'space-y-6'}>
        <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Ubah kata sandi</h2>
            {role !== 'admin' ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                Peran akun: <strong>{accountRoleLabel}</strong>
                {context?.employee_code ? ` · Kode: ${context.employee_code}` : ''}
              </p>
            ) : null}
          </div>

          <form onSubmit={handleChangePassword} className="space-y-4">
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {errorMsg}
              </div>
            ) : null}
            {successMsg ? (
              <div
                role="status"
                className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success-text)]"
              >
                {successMsg}
              </div>
            ) : null}

            <div className="space-y-1">
              <label htmlFor="new-pw" className="text-xs font-medium text-foreground">
                Kata sandi baru (minimal 8 karakter)
              </label>
              <div className="relative">
                <Input
                  id="new-pw"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={submitting}
                  className="pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={
                    showNewPassword ? 'Sembunyikan kata sandi baru' : 'Tampilkan kata sandi baru'
                  }
                  aria-pressed={showNewPassword}
                  className="absolute inset-y-0 right-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="confirm-pw" className="text-xs font-medium text-foreground">
                Konfirmasi kata sandi baru
              </label>
              <div className="relative">
                <Input
                  id="confirm-pw"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={submitting}
                  className="pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword
                      ? 'Sembunyikan konfirmasi kata sandi'
                      : 'Tampilkan konfirmasi kata sandi'
                  }
                  aria-pressed={showConfirmPassword}
                  className="absolute inset-y-0 right-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="pt-1">
              <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
                {submitting ? 'Menyimpan…' : 'Simpan kata sandi'}
              </Button>
            </div>
          </form>
        </section>

        <div className="space-y-6">
        <section className="rounded-[10px] border border-border bg-card p-5 space-y-1.5">
          <h2 className="text-sm font-semibold text-foreground">Privasi &amp; keamanan</h2>
          <p className="text-xs text-muted-foreground">
            Kamera dan lokasi hanya digunakan saat proses absensi mandiri berlangsung dan tidak
            melakukan pelacakan di latar belakang.
          </p>
        </section>

        <section className="rounded-[10px] border border-[var(--danger-border)] bg-card p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Zona Sesi</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Keluar dari sesi aktif pada perangkat ini. Anda perlu masuk kembali untuk mengakses
              portal.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => void signOut()}
            className="w-full sm:w-auto border-[var(--danger-border)] text-[var(--danger-text)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Keluar dari sesi
          </Button>
        </section>
        </div>
        </div>
        ) : null}
        </div>
      </div>
    </AppShell>
  );
}
