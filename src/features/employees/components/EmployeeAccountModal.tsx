import * as React from 'react';
import {
  Check,
  Copy,
  Info,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
} from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { formatDateID } from '@/lib/format';
import {
  formatEffectiveAccountRole,
  isValidAccountEmail,
  provisionEmployeeAccount,
  resetEmployeePassword,
  setEmployeeAccountStatus,
  updateEmployeeAccountRole,
  type AssignableAccountRole,
  type EmployeeAccountStatus,
} from '@/services/accountLifecycleService';
import type { Employee } from '@/types/domain';

export interface OneTimeCredentialCardProps {
  employeeName: string;
  email: string;
  temporaryPassword: string;
  roleLabel?: string;
  onDone: () => void;
}

export function OneTimeCredentialCard({
  employeeName,
  email,
  temporaryPassword,
  roleLabel,
  onDone,
}: OneTimeCredentialCardProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    const snippet = `Email Login: ${email}\nKata Sandi Sementara: ${temporaryPassword}`;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(snippet);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-3.5 py-3 text-xs text-[var(--success-text)]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">Kredensial login sementara berhasil dibuat</p>
          <p className="mt-0.5">
            Bagikan kredensial di bawah ini kepada <strong>{employeeName}</strong> melalui saluran
            internal yang aman.
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-secondary/45 p-4 space-y-3">
        <div className="space-y-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Email Login
          </p>
          <p className="font-mono text-sm font-medium text-foreground break-all">{email}</p>
        </div>
        <div className="space-y-1 border-t border-border pt-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Kata Sandi Sementara
          </p>
          <p className="font-mono text-base font-semibold tracking-wider text-foreground tabular-nums select-all">
            {temporaryPassword}
          </p>
        </div>
        {roleLabel ? (
          <div className="flex items-center justify-between border-t border-border pt-2.5 text-xs">
            <span className="text-muted-foreground">Peran Akses</span>
            <span className="font-medium text-foreground">{roleLabel}</span>
          </div>
        ) : null}
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/60 px-3 py-2.5 text-xs text-[var(--info-text)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Kata sandi sementara ini hanya ditampilkan <strong>satu kali</strong> dan tidak disimpan
          di browser. Karyawan akan diminta mengganti kata sandi saat login pertama.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
        <Button type="button" variant="outline" onClick={() => void handleCopy()}>
          {copied ? (
            <>
              <Check className="h-4 w-4" aria-hidden="true" />
              Tersalin!
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" aria-hidden="true" />
              Salin Email &amp; Kata Sandi
            </>
          )}
        </Button>
        <Button type="button" onClick={onDone}>
          Selesai &amp; Tutup
        </Button>
      </div>
    </div>
  );
}

interface EmployeeAccountModalProps {
  open: boolean;
  companyId: string | null | undefined;
  employee: Employee | null;
  accountStatus: EmployeeAccountStatus | null;
  currentUserId: string | null | undefined;
  onClose: () => void;
  onChanged: (toastMessage: string) => Promise<void>;
}

interface OneTimeCredentialState {
  email: string;
  temporaryPassword: string;
  roleLabel?: string;
}

export function EmployeeAccountModal({
  open,
  companyId,
  employee,
  accountStatus,
  currentUserId,
  onClose,
  onChanged,
}: EmployeeAccountModalProps) {
  const [emailInput, setEmailInput] = React.useState('');
  const [provisionRole, setProvisionRole] = React.useState<AssignableAccountRole>('employee');
  const [manageRole, setManageRole] = React.useState<AssignableAccountRole>('employee');
  const [confirmingReset, setConfirmingReset] = React.useState(false);
  const [confirmingSuspend, setConfirmingSuspend] = React.useState(false);
  const [localSuspendedOverride, setLocalSuspendedOverride] = React.useState<boolean | null>(null);

  const [busyAction, setBusyAction] = React.useState<
    'provision' | 'reset' | 'role' | 'status' | null
  >(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = React.useState<string | null>(null);
  // Kept strictly in local component memory while modal is open (never persisted)
  const [credential, setCredential] = React.useState<OneTimeCredentialState | null>(null);

  const prevOpenRef = React.useRef(false);
  const prevEmployeeIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!open || !employee) {
      prevOpenRef.current = false;
      prevEmployeeIdRef.current = null;
      setCredential(null);
      setErrorMsg(null);
      setFeedbackMsg(null);
      setConfirmingReset(false);
      setConfirmingSuspend(false);
      setLocalSuspendedOverride(null);
      setBusyAction(null);
      return;
    }

    const shouldReset = !prevOpenRef.current || prevEmployeeIdRef.current !== employee.id;
    prevOpenRef.current = true;
    prevEmployeeIdRef.current = employee.id;

    if (!shouldReset) {
      return;
    }

    setCredential(null);
    setErrorMsg(null);
    setFeedbackMsg(null);
    setConfirmingReset(false);
    setConfirmingSuspend(false);
    setLocalSuspendedOverride(null);
    setEmailInput('');
    setProvisionRole('employee');
    setManageRole(accountStatus?.role === 'company_admin' ? 'company_admin' : 'employee');
  }, [open, employee, accountStatus?.role]);

  React.useEffect(() => {
    if (!open || credential || busyAction === 'role' || !accountStatus?.role) return;
    setManageRole(accountStatus.role === 'company_admin' ? 'company_admin' : 'employee');
  }, [open, credential, busyAction, accountStatus?.role]);

  React.useEffect(() => {
    if (
      localSuspendedOverride !== null &&
      typeof accountStatus?.is_suspended === 'boolean' &&
      accountStatus.is_suspended === localSuspendedOverride
    ) {
      setLocalSuspendedOverride(null);
    }
  }, [accountStatus?.is_suspended, localSuspendedOverride]);

  const handleClose = () => {
    setCredential(null);
    setConfirmingReset(false);
    setConfirmingSuspend(false);
    setLocalSuspendedOverride(null);
    setErrorMsg(null);
    setFeedbackMsg(null);
    onClose();
  };

  if (!employee) return null;

  const hasAccount = Boolean(employee.profile_id);
  const isSelfAccount = Boolean(currentUserId && employee.profile_id === currentUserId);
  const isSuspended = localSuspendedOverride ?? Boolean(accountStatus?.is_suspended);
  const isElevatedProtected =
    accountStatus?.role === 'global_super_admin' || accountStatus?.role === 'group_admin';

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);
    if (!companyId) {
      setErrorMsg('Perusahaan aktif belum dipilih.');
      return;
    }
    if (!isValidAccountEmail(emailInput)) {
      setErrorMsg('Masukkan alamat email login yang valid (contoh: nama@perusahaan.com).');
      return;
    }

    setBusyAction('provision');
    try {
      const res = await provisionEmployeeAccount({
        companyId,
        employeeId: employee.id,
        email: emailInput,
        role: provisionRole,
      });
      setCredential({
        email: res.email,
        temporaryPassword: res.temporary_password,
        roleLabel: formatEffectiveAccountRole(res.role),
      });
      await onChanged(`Akun login untuk ${employee.full_name} berhasil dibuat.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat akun login karyawan.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmResetPassword = async () => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    if (!companyId) {
      setErrorMsg('Perusahaan aktif belum dipilih.');
      return;
    }

    setBusyAction('reset');
    try {
      const res = await resetEmployeePassword({
        companyId,
        employeeId: employee.id,
      });
      setConfirmingReset(false);
      setCredential({
        email: res.email || accountStatus?.email || '',
        temporaryPassword: res.temporary_password,
      });
      await onChanged(`Kata sandi sementara baru dibuat untuk ${employee.full_name}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mereset kata sandi sementara.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveRole = async () => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    if (!companyId) {
      setErrorMsg('Perusahaan aktif belum dipilih.');
      return;
    }

    setBusyAction('role');
    try {
      const res = await updateEmployeeAccountRole({
        companyId,
        employeeId: employee.id,
        role: manageRole,
      });
      const label = formatEffectiveAccountRole(res.role);
      setFeedbackMsg(`Peran akses berhasil diperbarui menjadi ${label}.`);
      await onChanged(`Peran akun ${employee.full_name} diperbarui menjadi ${label}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui peran akun.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleSuspend = async () => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    if (!companyId) {
      setErrorMsg('Perusahaan aktif belum dipilih.');
      return;
    }

    const nextSuspended = !isSuspended;
    setBusyAction('status');
    try {
      await setEmployeeAccountStatus({
        companyId,
        employeeId: employee.id,
        suspended: nextSuspended,
      });
      setLocalSuspendedOverride(nextSuspended);
      setConfirmingSuspend(false);
      const msg = nextSuspended
        ? `Akses login ${employee.full_name} ditangguhkan.`
        : `Akses login ${employee.full_name} diaktifkan kembali.`;
      setFeedbackMsg(msg);
      await onChanged(msg);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memperbarui status penangguhan akun.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const modalTitle = credential
    ? `Kredensial Login · ${employee.full_name}`
    : hasAccount
      ? `Kelola Akun · ${employee.full_name}`
      : `Buat Akun Login · ${employee.full_name}`;

  const lastSignInDisplay = accountStatus?.last_sign_in_at
    ? formatDateID(accountStatus.last_sign_in_at)
    : 'Belum pernah login';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={modalTitle}
      subtitle={`${employee.employee_code} · ${employee.position}`}
      size="lg"
      closeButtonLabel="Tutup modal pengelolaan akun"
    >
      {credential ? (
        <OneTimeCredentialCard
          employeeName={employee.full_name}
          email={credential.email}
          temporaryPassword={credential.temporaryPassword}
          roleLabel={credential.roleLabel}
          onDone={handleClose}
        />
      ) : !hasAccount ? (
        <form onSubmit={handleProvision} className="space-y-4">
          {errorMsg ? (
            <div
              role="alert"
              className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
            >
              {errorMsg}
            </div>
          ) : null}

          <div className="flex items-start gap-2 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/60 px-3 py-2.5 text-xs text-[var(--info-text)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Sistem akan membuat akun login dan meng-generate kata sandi sementara 12 karakter
              secara otomatis. Karyawan akan diminta mengganti kata sandi saat login pertama.
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="acct-provision-email" className="text-xs font-medium text-foreground">
              Email login *
            </label>
            <Input
              id="acct-provision-email"
              name="acct_provision_email"
              type="email"
              placeholder="nama.karyawan@perusahaan.demo"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              disabled={busyAction !== null}
              required
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="acct-provision-role" className="text-xs font-medium text-foreground">
              Peran akses portal *
            </label>
            <select
              id="acct-provision-role"
              name="acct_provision_role"
              value={provisionRole}
              onChange={(e) => setProvisionRole(e.target.value as AssignableAccountRole)}
              disabled={busyAction !== null}
              className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="employee">Karyawan (ESS)</option>
              <option value="company_admin">Admin Perusahaan</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={busyAction !== null}
            >
              Batal
            </Button>
            <Button type="submit" disabled={busyAction !== null}>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              {busyAction === 'provision'
                ? 'Membuat akun…'
                : 'Buat Akun & Generate Kata Sandi'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          {errorMsg ? (
            <div
              role="alert"
              className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
            >
              {errorMsg}
            </div>
          ) : null}
          {feedbackMsg ? (
            <div
              role="status"
              className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success-text)]"
            >
              {feedbackMsg}
            </div>
          ) : null}

          {isSelfAccount ? (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2.5 text-xs text-[var(--warning-text)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <strong>Ini adalah akun Anda sendiri.</strong> Aksi reset kata sandi, ubah peran,
                dan penangguhan dinonaktifkan untuk mencegah penguncian akun.
              </p>
            </div>
          ) : null}

          {/* Ringkasan Status Akun */}
          <dl className="grid grid-cols-1 gap-2.5 rounded-lg border border-border bg-secondary/35 p-3.5 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Email Login</dt>
              <dd className="mt-0.5 font-mono font-medium text-foreground break-all">
                {accountStatus?.email || 'Tidak tersedia'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status Akses</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-1.5">
                <StatusChip
                  label={isSuspended ? 'Ditangguhkan' : 'Aktif'}
                  tone={isSuspended ? 'danger' : 'success'}
                />
                {accountStatus?.must_change_password ? (
                  <StatusChip label="Wajib ganti sandi" tone="warning" />
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Peran Saat Ini</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {formatEffectiveAccountRole(accountStatus?.role)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Login Terakhir</dt>
              <dd className="mt-0.5 text-foreground tabular-nums">{lastSignInDisplay}</dd>
            </div>
          </dl>

          {/* Aksi 1: Reset Kata Sandi (Konfirmasi Inline 2-Klik) */}
          <div className="rounded-lg border border-border bg-card p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-foreground flex items-center gap-1.5">
                  <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
                  Reset Kata Sandi
                </p>
                <p className="text-xs text-muted-foreground">
                  Generate kata sandi sementara 12 karakter baru dan tandai wajib ganti sandi saat
                  login berikutnya.
                </p>
              </div>
              {!confirmingReset ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isSelfAccount || busyAction !== null}
                  onClick={() => setConfirmingReset(true)}
                >
                  Reset Kata Sandi
                </Button>
              ) : null}
            </div>
            {confirmingReset ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-xs text-[var(--warning-text)]">
                <span>Kata sandi lama akan langsung diganti dengan kata sandi sementara baru.</span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmingReset(false)}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSelfAccount || busyAction !== null}
                    onClick={() => void handleConfirmResetPassword()}
                  >
                    {busyAction === 'reset' ? 'Memproses…' : 'Ya, Reset Kata Sandi'}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Aksi 2: Ubah Peran */}
          <div className="rounded-lg border border-border bg-card p-3.5 space-y-2.5">
            <p className="text-sm font-medium text-foreground flex items-center gap-1.5">
              <UserCog className="h-4 w-4 text-primary" aria-hidden="true" />
              Ubah Peran Akses
            </p>
            {isElevatedProtected ? (
              <p className="text-xs text-muted-foreground">
                Peran {formatEffectiveAccountRole(accountStatus?.role)} dilindungi dan tidak dapat
                diturunkan melalui dialog ini.
              </p>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1">
                  <label
                    htmlFor="acct-manage-role"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Peran akses portal
                  </label>
                  <select
                    id="acct-manage-role"
                    name="acct_manage_role"
                    value={manageRole}
                    disabled={isSelfAccount || busyAction !== null}
                    onChange={(e) => setManageRole(e.target.value as AssignableAccountRole)}
                    className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="employee">Karyawan (ESS)</option>
                    <option value="company_admin">Admin Perusahaan</option>
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSelfAccount || busyAction !== null}
                  onClick={() => void handleSaveRole()}
                >
                  {busyAction === 'role' ? 'Menyimpan…' : 'Simpan Peran'}
                </Button>
              </div>
            )}
          </div>

          {/* Aksi 3: Tangguhkan / Aktifkan Login (Konfirmasi Inline 2-Klik saat Tangguhkan) */}
          <div className="rounded-lg border border-border bg-card p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="max-w-md space-y-0.5">
                <p className="text-sm font-medium text-foreground flex items-center gap-1.5">
                  <Lock className="h-4 w-4 text-primary" aria-hidden="true" />
                  {isSuspended ? 'Aktifkan Kembali Akses Login' : 'Tangguhkan Akses Login'}
                </p>
                <p className="text-xs text-muted-foreground">
                  Menangguhkan akses hanya memblokir login ke portal; seluruh histori absensi, izin,
                  dan payroll tetap utuh.
                </p>
              </div>
              {isSuspended ? (
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={isSelfAccount || busyAction !== null}
                  onClick={() => void handleToggleSuspend()}
                >
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                  {busyAction === 'status' ? 'Memproses…' : 'Aktifkan Kembali Login'}
                </Button>
              ) : !confirmingSuspend ? (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={isSelfAccount || busyAction !== null}
                  onClick={() => setConfirmingSuspend(true)}
                >
                  <UserX className="h-4 w-4" aria-hidden="true" />
                  Tangguhkan Akses Login
                </Button>
              ) : null}
            </div>
            {!isSuspended && confirmingSuspend ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                <span>
                  Yakin ingin menangguhkan akses login <strong>{employee.full_name}</strong>? Sesi
                  aktif akan dihentikan hingga diaktifkan kembali.
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmingSuspend(false)}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={isSelfAccount || busyAction !== null}
                    onClick={() => void handleToggleSuspend()}
                  >
                    {busyAction === 'status' ? 'Memproses…' : 'Ya, Tangguhkan Akses'}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex justify-end border-t border-border pt-3">
            <Button type="button" variant="outline" onClick={handleClose}>
              Tutup
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
