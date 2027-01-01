import * as React from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import type { EmployeeAccountStatus } from '@/services/accountLifecycleService';
import type { Employee } from '@/types/domain';

export interface EmployeeDeactivateContentProps {
  employee: Employee | null;
  accountStatus: EmployeeAccountStatus | null;
  currentUserId: string | null | undefined;
  canManageAccounts: boolean;
  activeTimezone: string;
  deactivating: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (options: { suspendLogin: boolean }) => Promise<void>;
}

export function EmployeeDeactivateContent({
  employee,
  accountStatus,
  currentUserId,
  canManageAccounts,
  activeTimezone,
  deactivating,
  error,
  onClose,
  onConfirm,
}: EmployeeDeactivateContentProps) {
  const hasLinkedAccount = Boolean(employee?.profile_id);
  const isSelfAccount = Boolean(currentUserId && employee?.profile_id === currentUserId);
  const isAlreadySuspended = Boolean(accountStatus?.is_suspended);
  const hasActiveLoginAccount =
    hasLinkedAccount && !isAlreadySuspended && !isSelfAccount && canManageAccounts;

  const [suspendLogin, setSuspendLogin] = React.useState(false);

  React.useEffect(() => {
    if (employee) {
      setSuspendLogin(hasActiveLoginAccount);
    } else {
      setSuspendLogin(false);
    }
  }, [employee, hasActiveLoginAccount]);

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Akses bisnis karyawan akan langsung dihentikan dan tanggal selesai diisi tanggal hari ini (
        {activeTimezone}). Catatan absensi, izin, dokumen, dan payroll historis tetap dipertahankan.
      </p>

      {hasActiveLoginAccount ? (
        <label
          htmlFor="deactivate-suspend-login"
          className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-secondary/40 px-3.5 py-3 text-xs font-medium text-foreground"
        >
          <input
            id="deactivate-suspend-login"
            type="checkbox"
            checked={suspendLogin}
            onChange={(e) => setSuspendLogin(e.target.checked)}
            disabled={deactivating}
            className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
          />
          <span className="space-y-0.5">
            <span className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
              Sekaligus tangguhkan akses login portal karyawan ini
            </span>
            <span className="block font-normal text-muted-foreground">
              Direkomendasikan saat offboarding/resign agar akun portal tidak lagi dapat login.
            </span>
          </span>
        </label>
      ) : hasLinkedAccount && isAlreadySuspended ? (
        <p className="mt-3 rounded-lg border border-border bg-secondary/30 px-3 py-2 text-xs text-muted-foreground">
          Akses login portal karyawan ini sudah dalam status ditangguhkan.
        </p>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
        >
          {error}
        </div>
      ) : null}

      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={deactivating}>
          Batal
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={() => void onConfirm({ suspendLogin: hasActiveLoginAccount && suspendLogin })}
          disabled={deactivating}
        >
          {deactivating ? 'Memproses…' : 'Ya, nonaktifkan'}
        </Button>
      </div>
    </>
  );
}

export function EmployeeDeactivateModal(props: EmployeeDeactivateContentProps) {
  return (
    <Modal
      open={Boolean(props.employee)}
      onClose={() => {
        if (!props.deactivating) props.onClose();
      }}
      title={props.employee ? `Nonaktifkan ${props.employee.full_name}?` : 'Nonaktifkan karyawan'}
      size="md"
      closeButtonLabel="Tutup konfirmasi nonaktifkan karyawan"
      closeOnBackdrop={!props.deactivating}
      closeOnEscape={!props.deactivating}
      closeDisabled={props.deactivating}
    >
      <EmployeeDeactivateContent {...props} />
    </Modal>
  );
}
