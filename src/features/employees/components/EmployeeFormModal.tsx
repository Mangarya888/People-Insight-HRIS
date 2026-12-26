import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { employeeSchema } from '@/features/employees/employeeSchemas';
import { upsertEmployee } from '@/features/employees/employeeService';
import type {
  Department,
  Employee,
  EmploymentType,
  ProvisionedProfile,
} from '@/types/domain';

interface EmployeeFormModalProps {
  open: boolean;
  editingEmployee: Employee | null;
  employees: Employee[];
  departments: Department[];
  profiles: ProvisionedProfile[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

export function EmployeeFormModal({
  open,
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
  const [empProfileId, setEmpProfileId] = React.useState('');
  const [empManagerId, setEmpManagerId] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (editingEmployee) {
      setEmpCode(editingEmployee.employee_code);
      setEmpName(editingEmployee.full_name);
      setEmpDeptId(editingEmployee.department_id);
      setEmpPos(editingEmployee.position);
      setEmpHireDate(editingEmployee.hire_date);
      setEmpEndDate(editingEmployee.end_date ?? '');
      setEmpType(editingEmployee.employment_type);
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
      setEmpProfileId('');
      setEmpManagerId('');
    }
  }, [open, editingEmployee, departments]);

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
    setFormError(null);

    const parsed = employeeSchema.safeParse({
      employee_code: empCode,
      full_name: empName,
      department_id: empDeptId,
      position: empPos,
      hire_date: empHireDate,
      end_date: empEndDate,
      employment_type: empType,
      profile_id: empProfileId,
      manager_id: empManagerId,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali input karyawan.');
      return;
    }

    setSubmitting(true);
    try {
      await upsertEmployee({
        id: editingEmployee?.id ?? null,
        employee_code: parsed.data.employee_code,
        full_name: parsed.data.full_name,
        department_id: parsed.data.department_id,
        position: parsed.data.position,
        hire_date: parsed.data.hire_date,
        end_date: parsed.data.end_date || null,
        employment_type: parsed.data.employment_type,
        profile_id: parsed.data.profile_id || null,
        manager_id: parsed.data.manager_id || null,
      });
      onClose();
      await onSaved(
        editingEmployee
          ? 'Data karyawan berhasil diperbarui.'
          : 'Karyawan baru berhasil disimpan.',
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan karyawan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingEmployee ? 'Edit karyawan' : 'Tambah karyawan'}
      size="lg"
      closeButtonLabel="Tutup form karyawan"
    >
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
            placeholder="Nama sintetis karyawan"
          />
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

        <div className="space-y-1">
          <label htmlFor="emp-profile" className="text-xs font-medium text-foreground">
            Tautkan akun Auth terprovision (opsional)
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
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Batal
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
