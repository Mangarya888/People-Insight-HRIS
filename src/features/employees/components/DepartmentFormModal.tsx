import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { departmentSchema } from '@/features/employees/employeeSchemas';
import { upsertDepartment } from '@/features/employees/employeeService';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type { Department } from '@/types/domain';

interface DepartmentFormModalProps {
  open: boolean;
  editingDepartment: Department | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

export function DepartmentFormModal({
  open,
  editingDepartment,
  onClose,
  onSaved,
}: DepartmentFormModalProps) {
  const [deptCode, setDeptCode] = React.useState('');
  const [deptName, setDeptName] = React.useState('');
  const [deptActive, setDeptActive] = React.useState(true);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (editingDepartment) {
      setDeptCode(editingDepartment.code);
      setDeptName(editingDepartment.name);
      setDeptActive(editingDepartment.is_active);
    } else {
      setDeptCode('');
      setDeptName('');
      setDeptActive(true);
    }
  }, [open, editingDepartment]);

  const handleSaveDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = departmentSchema.safeParse({
      code: deptCode,
      name: deptName,
      is_active: deptActive,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali data departemen.');
      return;
    }

    setSubmitting(true);
    try {
      await upsertDepartment({
        id: editingDepartment?.id ?? null,
        ...parsed.data,
      });
      onClose();
      await onSaved(
        editingDepartment
          ? 'Departemen berhasil diperbarui.'
          : 'Departemen baru berhasil ditambahkan.',
      );
    } catch (err) {
      setFormError(mapFriendlyError(err, 'Gagal menyimpan departemen.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingDepartment ? 'Edit departemen' : 'Tambah departemen'}
      size="md"
      closeButtonLabel="Tutup form departemen"
    >
      <form onSubmit={handleSaveDepartment} className="space-y-4">
        {formError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
          >
            {formError}
          </div>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="dept-code" className="text-xs font-medium text-foreground">
            Kode departemen *
          </label>
          <Input
            id="dept-code"
            value={deptCode}
            onChange={(e) => setDeptCode(e.target.value)}
            placeholder="ENG"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="dept-name" className="text-xs font-medium text-foreground">
            Nama departemen *
          </label>
          <Input
            id="dept-name"
            value={deptName}
            onChange={(e) => setDeptName(e.target.value)}
            placeholder="Teknologi Informasi"
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={deptActive}
            onChange={(e) => setDeptActive(e.target.checked)}
            className="h-4 w-4 rounded border-input"
          />
          <span>Departemen aktif</span>
        </label>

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
