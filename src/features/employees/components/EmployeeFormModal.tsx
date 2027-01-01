import * as React from 'react';
import { AlertTriangle, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { OneTimeCredentialCard } from '@/features/employees/components/EmployeeAccountModal';
import {
  employeeSchema,
  normalizePhoneNumber,
} from '@/features/employees/employeeSchemas';
import { upsertEmployee } from '@/features/employees/employeeService';
import {
  formatEffectiveAccountRole,
  isValidAccountEmail,
  provisionEmployeeAccount,
  type AssignableAccountRole,
} from '@/services/accountLifecycleService';
import type {
  Department,
  Employee,
  EmploymentType,
  ProvisionedProfile,
} from '@/types/domain';

interface EmployeeFormModalProps {
  open: boolean;
  companyId?: string | null;
  editingEmployee: Employee | null;
  employees: Employee[];
  departments: Department[];
  profiles: ProvisionedProfile[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

export function EmployeeFormModal({
  open,
  companyId,
  editingEmployee,
  employees,
  departments,
  profiles,
  onClose,
  onSaved,
}: EmployeeFormModalProps) {
  const [empCode, setEmpCode] = React.useState('');
  const [empName, setEmpName] = React.useState('');
  const [empDeptId, setEmpDeptId] = React.useState('');
  const [empPos, setEmpPos] = React.useState('');
  const [empHireDate, setEmpHireDate] = React.useState('');
  const [empEndDate, setEmpEndDate] = React.useState('');
  const [empType, setEmpType] = React.useState<EmploymentType>('permanent');
  const [empPhone, setEmpPhone] = React.useState('');
  const [empProfileId, setEmpProfileId] = React.useState('');
  const [empManagerId, setEmpManagerId] = React.useState('');

  // Optional immediate account provisioning (Add New Employee mode only)
  const [createAccountNow, setCreateAccountNow] = React.useState(false);
  const [accountEmail, setAccountEmail] = React.useState('');
  const [accountRole, setAccountRole] = React.useState<AssignableAccountRole>('employee');
  const [provisionedCredential, setProvisionedCredential] = React.useState<{
    employeeName: string;
    email: string;
    temporaryPassword: string;
    roleLabel: string;
  } | null>(null);
  const [partialSaveNotice, setPartialSaveNotice] = React.useState<string | null>(null);

  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  const prevOpenRef = React.useRef(false);
  const prevEditingIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      prevOpenRef.current = false;
      prevEditingIdRef.current = null;
      setProvisionedCredential(null);
      setPartialSaveNotice(null);
      return;
    }

    const nextEditingId = editingEmployee?.id ?? null;
    const shouldReset = !prevOpenRef.current || prevEditingIdRef.current !== nextEditingId;
    prevOpenRef.current = true;
    prevEditingIdRef.current = nextEditingId;

    if (!shouldReset) {
      return;
    }

    setFormError(null);
    setProvisionedCredential(null);
    setPartialSaveNotice(null);
    setCreateAccountNow(false);
    setAccountEmail('');
    setAccountRole('employee');
    if (editingEmployee) {
      setEmpCode(editingEmployee.employee_code);
      setEmpName(editingEmployee.full_name);
      setEmpDeptId(editingEmployee.department_id);
      setEmpPos(editingEmployee.position);
      setEmpHireDate(editingEmployee.hire_date);
      setEmpEndDate(editingEmployee.end_date ?? '');
      setEmpType(editingEmployee.employment_type);
      setEmpPhone(editingEmployee.phone ?? '');
      setEmpProfileId(editingEmployee.profile_id ?? '');
      setEmpManagerId(editingEmployee.manager_id ?? '');
    } else {
      setEmpCode('');
      setEmpName('');
      setEmpDeptId(departments.find((d) => d.is_active)?.id ?? '');
      setEmpPos('');
      setEmpHireDate('');
      setEmpEndDate('');
      setEmpType('permanent');
      setEmpPhone('');
      setEmpProfileId('');
      setEmpManagerId('');
    }
  }, [open, editingEmployee, departments]);

  React.useEffect(() => {
    if (!open || editingEmployee) return;
    const defaultDeptId = departments.find((d) => d.is_active)?.id ?? '';
    if (!defaultDeptId) return;
    setEmpDeptId((prev) => (prev ? prev : defaultDeptId));
  }, [open, editingEmployee, departments]);

  const handleClose = () => {
    setProvisionedCredential(null);
    setPartialSaveNotice(null);
    onClose();
  };

  const availableProfiles = React.useMemo(() => {
    return profiles.filter(
      (p) =>
        p.role === 'employee' &&
        (!p.linked_employee_id || p.linked_employee_id === editingEmployee?.id),
    );
  }, [profiles, editingEmployee]);

  const availableManagers = React.useMemo(() => {
    return employees.filter(
      (emp) =>
        emp.status === 'active' && Boolean(emp.profile_id) && emp.id !== editingEmployee?.id,
    );
  }, [employees, editingEmployee]);

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setFormError(null);

    const shouldProvision = !editingEmployee && createAccountNow;
    const parsed = employeeSchema.safeParse({
      employee_code: empCode,
      full_name: empName,
      department_id: empDeptId,
      position: empPos,
      hire_date: empHireDate,
      end_date: empEndDate,
      employment_type: empType,
      phone: empPhone,
      profile_id: shouldProvision ? '' : empProfileId,
      manager_id: empManagerId,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali input karyawan.');
      return;
    }

    if (shouldProvision) {
      if (!companyId) {
        setFormError('Perusahaan aktif belum tersedia untuk membuat akun login.');
        return;
      }
      if (!isValidAccountEmail(accountEmail)) {
        setFormError('Masukkan alamat email login yang valid.');
        return;
      }
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const normalizedPhone = normalizePhoneNumber(parsed.data.phone);
      const savedEmployee = await upsertEmployee({
        id: editingEmployee?.id ?? null,
        employee_code: parsed.data.employee_code,
        full_name: parsed.data.full_name,
        department_id: parsed.data.department_id,
        position: parsed.data.position,
        hire_date: parsed.data.hire_date,
        end_date: parsed.data.end_date || null,
        employment_type: parsed.data.employment_type,
        phone: normalizedPhone,
        profile_id: shouldProvision ? null : parsed.data.profile_id || null,
        manager_id: parsed.data.manager_id || null,
      });

      if (shouldProvision && companyId) {
        try {
          const prov = await provisionEmployeeAccount({
            companyId,
            employeeId: savedEmployee.id,
            email: accountEmail,
            role: accountRole,
          });
          setProvisionedCredential({
            employeeName: savedEmployee.full_name,
            email: prov.email,
            temporaryPassword: prov.temporary_password,
            roleLabel: formatEffectiveAccountRole(prov.role),
          });
          await onSaved(
            `Karyawan ${savedEmployee.full_name} dan akun login berhasil dibuat.`,
          );
          return;
        } catch (provErr) {
          const reason =
            provErr instanceof Error
              ? provErr.message
              : 'Layanan pembuatan akun sedang tidak tersedia.';
          setPartialSaveNotice(
            `Profil karyawan ${savedEmployee.full_name} berhasil disimpan, namun pembuatan akun login gagal: ${reason} Anda dapat mengulang pembuatan akun dari tombol "Buat Akun" pada daftar karyawan tanpa membuat data ganda.`,
          );
          await onSaved(
            `Profil karyawan ${savedEmployee.full_name} berhasil disimpan (akun login belum dibuat).`,
          );
          return;
        }
      }

      handleClose();
      await onSaved(
        editingEmployee
          ? 'Data karyawan berhasil diperbarui.'
          : 'Karyawan baru berhasil disimpan.',
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan karyawan.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const modalTitle = provisionedCredential
    ? `Kredensial Login · ${provisionedCredential.employeeName}`
    : partialSaveNotice
      ? 'Profil Tersimpan · Akun Belum Dibuat'
      : editingEmployee
        ? 'Edit karyawan'
        : 'Tambah karyawan';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={modalTitle}
      size="lg"
      closeButtonLabel="Tutup form karyawan"
    >
      {provisionedCredential ? (
        <OneTimeCredentialCard
          employeeName={provisionedCredential.employeeName}
          email={provisionedCredential.email}
          temporaryPassword={provisionedCredential.temporaryPassword}
          roleLabel={provisionedCredential.roleLabel}
          onDone={handleClose}
        />
      ) : partialSaveNotice ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3.5 py-3 text-xs text-[var(--warning-text)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{partialSaveNotice}</p>
          </div>
          <div className="flex justify-end border-t border-border pt-3">
            <Button type="button" onClick={handleClose}>
              Tutup
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSaveEmployee} className="space-y-4">
        {formError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
          >
            {formError}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="emp-code" className="text-xs font-medium text-foreground">
              Kode karyawan *
            </label>
            <Input
              id="emp-code"
              value={empCode}
              onChange={(e) => setEmpCode(e.target.value)}
              placeholder="PI-001"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="emp-type" className="text-xs font-medium text-foreground">
              Jenis kepegawaian *
            </label>
            <select
              id="emp-type"
              name="emp_type"
              value={empType}
              onChange={(e) => setEmpType(e.target.value as EmploymentType)}
              className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="permanent">Tetap</option>
              <option value="contract">Kontrak</option>
              <option value="intern">Magang</option>
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="emp-name" className="text-xs font-medium text-foreground">
            Nama lengkap *
          </label>
          <Input
            id="emp-name"
            value={empName}
            onChange={(e) => setEmpName(e.target.value)}
            placeholder="Nama lengkap karyawan"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="emp-phone" className="text-xs font-medium text-foreground">
            Nomor HP / WhatsApp (opsional)
          </label>
          <Input
            id="emp-phone"
            name="emp_phone"
            type="tel"
            value={empPhone}
            onChange={(e) => setEmpPhone(e.target.value)}
            placeholder="0812xxxxxxxx atau +62812xxxxxxxx"
          />
          <p className="text-[11px] text-muted-foreground">
            Digunakan untuk aksi cepat WhatsApp &amp; Salin HP pada panel Belum Hadir di Ringkasan SDM.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="emp-dept" className="text-xs font-medium text-foreground">
              Departemen *
            </label>
            <select
              id="emp-dept"
              name="emp_dept"
              value={empDeptId}
              onChange={(e) => setEmpDeptId(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="">Pilih departemen</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id} disabled={!d.is_active && d.id !== empDeptId}>
                  {d.name} {!d.is_active ? '(Nonaktif)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="emp-pos" className="text-xs font-medium text-foreground">
              Jabatan *
            </label>
            <Input
              id="emp-pos"
              value={empPos}
              onChange={(e) => setEmpPos(e.target.value)}
              placeholder="Software Engineer"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="emp-hire" className="text-xs font-medium text-foreground">
              Tanggal bergabung *
            </label>
            <Input
              id="emp-hire"
              type="date"
              value={empHireDate}
              onChange={(e) => setEmpHireDate(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="emp-end" className="text-xs font-medium text-foreground">
              Tanggal selesai (opsional)
            </label>
            <Input
              id="emp-end"
              type="date"
              value={empEndDate}
              onChange={(e) => setEmpEndDate(e.target.value)}
            />
          </div>
        </div>

        {!editingEmployee ? (
          <div className="space-y-3 rounded-lg border border-border bg-secondary/35 p-3.5">
            <label
              htmlFor="emp-create-account"
              className="flex cursor-pointer items-start gap-2.5 text-xs font-medium text-foreground"
            >
              <input
                id="emp-create-account"
                type="checkbox"
                checked={createAccountNow}
                onChange={(e) => setCreateAccountNow(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
              />
              <span className="flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                Sekaligus buat akun login portal (kata sandi di-generate otomatis)
              </span>
            </label>

            {createAccountNow ? (
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="emp-account-email"
                    className="text-xs font-medium text-foreground"
                  >
                    Email login *
                  </label>
                  <Input
                    id="emp-account-email"
                    name="emp_account_email"
                    type="email"
                    placeholder="nama.karyawan@perusahaan.demo"
                    value={accountEmail}
                    onChange={(e) => setAccountEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="emp-account-role"
                    className="text-xs font-medium text-foreground"
                  >
                    Peran akses portal *
                  </label>
                  <select
                    id="emp-account-role"
                    name="emp_account_role"
                    value={accountRole}
                    onChange={(e) => setAccountRole(e.target.value as AssignableAccountRole)}
                    className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="employee">Karyawan (ESS)</option>
                    <option value="company_admin">Admin Perusahaan</option>
                  </select>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {!(!editingEmployee && createAccountNow) ? (
          <div className="space-y-1">
            <label htmlFor="emp-profile" className="text-xs font-medium text-foreground">
              Tautkan akun login terdaftar (opsional)
            </label>
            <select
              id="emp-profile"
              name="emp_profile"
              value={empProfileId}
              onChange={(e) => setEmpProfileId(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="">Belum ditautkan</option>
              {availableProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  Profile {p.id.slice(0, 8)}… ({p.role})
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="emp-manager" className="text-xs font-medium text-foreground">
            Atasan langsung (opsional)
          </label>
          <select
            id="emp-manager"
            name="emp_manager"
            value={empManagerId}
            onChange={(e) => setEmpManagerId(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="">Tanpa atasan langsung (langsung ke HR)</option>
            {availableManagers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.employee_code} · {m.full_name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={handleClose} disabled={submitting}>
            Batal
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting
              ? 'Menyimpan…'
              : !editingEmployee && createAccountNow
                ? 'Simpan & Buat Akun'
                : 'Simpan'}
          </Button>
        </div>
      </form>
      )}
    </Modal>
  );
}
