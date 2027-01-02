import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { formatDateID } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  recordEmployeeAssignment,
  type EmployeeAssignmentHistoryItem,
  type OfficeLocationOption,
} from '@/services/employeeAssignmentService';
import type { Department, Employee } from '@/types/domain';

interface RecordAssignmentModalProps {
  open: boolean;
  employee: Employee;
  latestAssignment: EmployeeAssignmentHistoryItem | null;
  departments: Department[];
  officeLocations: OfficeLocationOption[];
  activeCurrency: string;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}

function suggestCostCenterForDept(dept: Department | undefined): string {
  if (!dept?.code) return 'GEN-000';
  const cleaned = dept.code.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-');
  return cleaned ? `CC-${cleaned.slice(0, 30)}` : 'GEN-000';
}

function addOneDayISO(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  const outY = dt.getUTCFullYear();
  const outM = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const outD = String(dt.getUTCDate()).padStart(2, '0');
  return `${outY}-${outM}-${outD}`;
}

export function RecordAssignmentModal({
  open,
  employee,
  latestAssignment,
  departments,
  officeLocations,
  activeCurrency,
  onClose,
  onSaved,
}: RecordAssignmentModalProps) {
  const [effectiveFrom, setEffectiveFrom] = React.useState('');
  const [departmentId, setDepartmentId] = React.useState('');
  const [officeLocationId, setOfficeLocationId] = React.useState('');
  const [costCenterCode, setCostCenterCode] = React.useState('GEN-000');
  const [jobTitle, setJobTitle] = React.useState('');
  const [employmentStatus, setEmploymentStatus] = React.useState('permanent');
  const [baseSalaryRaw, setBaseSalaryRaw] = React.useState('0');
  const [changeReason, setChangeReason] = React.useState('');
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const prevOpenRef = React.useRef(false);

  React.useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;

    const todayIso = new Date().toISOString().slice(0, 10);
    const minValid = latestAssignment?.effective_from
      ? addOneDayISO(latestAssignment.effective_from)
      : todayIso;
    const defaultDate = todayIso >= minValid ? todayIso : minValid;

    setEffectiveFrom(defaultDate);
    setDepartmentId(latestAssignment?.department_id ?? employee.department_id ?? '');
    setOfficeLocationId(
      latestAssignment?.office_location_id ?? officeLocations[0]?.id ?? '',
    );
    setCostCenterCode(
      latestAssignment?.cost_center_code ??
        suggestCostCenterForDept(departments.find((d) => d.id === employee.department_id)),
    );
    setJobTitle(latestAssignment?.job_title ?? employee.position ?? '');
    setEmploymentStatus(
      latestAssignment?.employment_status ?? employee.employment_type ?? 'permanent',
    );
    setBaseSalaryRaw(
      String(latestAssignment ? Math.round(latestAssignment.base_salary) : 0),
    );
    setChangeReason('');
    setErrorMsg(null);
  }, [open, employee, latestAssignment, departments, officeLocations]);

  const handleDepartmentChange = (nextDeptId: string) => {
    setDepartmentId(nextDeptId);
    const nextDept = departments.find((d) => d.id === nextDeptId);
    if (nextDept) {
      setCostCenterCode(suggestCostCenterForDept(nextDept));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
      setErrorMsg('Tanggal efektif wajib diisi dengan format YYYY-MM-DD.');
      return;
    }
    if (latestAssignment?.effective_from && effectiveFrom <= latestAssignment.effective_from) {
      setErrorMsg(
        `Tanggal efektif harus setelah penugasan aktif terakhir (${formatDateID(latestAssignment.effective_from)}).`,
      );
      return;
    }
    if (!departmentId) {
      setErrorMsg('Departemen wajib dipilih.');
      return;
    }
    const cleanCostCenter = costCenterCode.trim().toUpperCase();
    if (cleanCostCenter.length < 2 || cleanCostCenter.length > 40) {
      setErrorMsg('Kode Cost Center harus 2–40 karakter.');
      return;
    }
    const cleanTitle = jobTitle.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 120) {
      setErrorMsg('Jabatan harus 2–120 karakter.');
      return;
    }
    const cleanSalaryText = baseSalaryRaw.trim().replace(/,/g, '');
    if (cleanSalaryText.includes('-')) {
      setErrorMsg('Gaji pokok tidak boleh bernilai negatif.');
      return;
    }
    const parsedSalary = cleanSalaryText === '' ? 0 : Number(cleanSalaryText);
    if (!Number.isFinite(parsedSalary) || parsedSalary < 0 || parsedSalary > 10_000_000_000) {
      setErrorMsg('Gaji pokok harus berupa angka valid antara 0 hingga 10.000.000.000.');
      return;
    }

    setSubmitting(true);
    try {
      await recordEmployeeAssignment({
        employeeId: employee.id,
        effectiveFrom,
        departmentId,
        officeLocationId: officeLocationId || null,
        costCenterCode: cleanCostCenter,
        jobTitle: cleanTitle,
        employmentStatus,
        baseSalary: parsedSalary,
        currency: activeCurrency,
        changeReason: changeReason.trim() || null,
      });
      await onSaved(
        `Mutasi / promosi ${employee.full_name} efektif ${formatDateID(effectiveFrom)} berhasil dicatat.`,
      );
      onClose();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menyimpan riwayat penugasan baru.'));
    } finally {
      setSubmitting(false);
    }
  };

  const minDateAttr = latestAssignment?.effective_from
    ? addOneDayISO(latestAssignment.effective_from)
    : undefined;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title="Catat Mutasi / Promosi"
      subtitle={`${employee.employee_code} · ${employee.full_name}`}
      size="lg"
      closeButtonLabel="Tutup form catat mutasi atau promosi"
      closeOnBackdrop={!submitting}
      closeOnEscape={!submitting}
      closeDisabled={submitting}
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="asg-effective-from" className="block text-xs font-medium text-foreground">
              Tanggal efektif <span className="text-[var(--danger-text)]">*</span>
            </label>
            <Input
              id="asg-effective-from"
              type="date"
              required
              min={minDateAttr}
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              className="min-h-[44px] md:min-h-[40px] text-[16px] md:text-sm"
            />
            {latestAssignment?.effective_from ? (
              <p className="text-[11px] text-muted-foreground tabular-nums">
                Penugasan aktif terakhir mulai {formatDateID(latestAssignment.effective_from)} akan
                ditutup otomatis H-1.
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label htmlFor="asg-cost-center" className="block text-xs font-medium text-foreground">
              Kode Cost Center <span className="text-[var(--danger-text)]">*</span>
            </label>
            <Input
              id="asg-cost-center"
              required
              maxLength={40}
              placeholder="mis. CC-ENG atau CC-OPS"
              value={costCenterCode}
              onChange={(e) => setCostCenterCode(e.target.value)}
              className="min-h-[44px] md:min-h-[40px] font-mono text-[16px] md:text-sm uppercase"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="asg-department" className="block text-xs font-medium text-foreground">
              Departemen <span className="text-[var(--danger-text)]">*</span>
            </label>
            <select
              id="asg-department"
              name="assignment_department_id"
              required
              value={departmentId}
              onChange={(e) => handleDepartmentChange(e.target.value)}
              className="min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-input bg-card pl-3 pr-9 text-[16px] md:text-sm text-foreground"
            >
              <option value="">-- Pilih departemen --</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} · {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="asg-office" className="block text-xs font-medium text-foreground">
              Lokasi kantor
            </label>
            <select
              id="asg-office"
              name="assignment_office_location_id"
              value={officeLocationId}
              onChange={(e) => setOfficeLocationId(e.target.value)}
              className="min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-input bg-card pl-3 pr-9 text-[16px] md:text-sm text-foreground"
            >
              <option value="">— Tanpa lokasi khusus —</option>
              {officeLocations.map((ol) => (
                <option key={ol.id} value={ol.id}>
                  {ol.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="asg-job-title" className="block text-xs font-medium text-foreground">
              Jabatan <span className="text-[var(--danger-text)]">*</span>
            </label>
            <Input
              id="asg-job-title"
              required
              maxLength={120}
              placeholder="mis. Senior Software Engineer"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              className="min-h-[44px] md:min-h-[40px] text-[16px] md:text-sm"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="asg-emp-status" className="block text-xs font-medium text-foreground">
              Status kepegawaian
            </label>
            <select
              id="asg-emp-status"
              name="assignment_employment_status"
              value={employmentStatus}
              onChange={(e) => setEmploymentStatus(e.target.value)}
              className="min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-input bg-card pl-3 pr-9 text-[16px] md:text-sm text-foreground"
            >
              <option value="permanent">Tetap</option>
              <option value="contract">Kontrak</option>
              <option value="intern">Magang</option>
              <option value="probation">Masa Percobaan</option>
            </select>
          </div>

          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="asg-base-salary" className="block text-xs font-medium text-foreground">
              Gaji pokok ({activeCurrency})
            </label>
            <Input
              id="asg-base-salary"
              type="text"
              inputMode="numeric"
              value={baseSalaryRaw}
              onChange={(e) => setBaseSalaryRaw(e.target.value)}
              placeholder="0"
              className="min-h-[44px] md:min-h-[40px] text-[16px] md:text-sm tabular-nums"
            />
          </div>

          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="asg-reason" className="block text-xs font-medium text-foreground">
              Alasan perubahan
            </label>
            <Input
              id="asg-reason"
              maxLength={240}
              placeholder="mis. Promosi jabatan Q1 / Mutasi antar departemen"
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              className="min-h-[44px] md:min-h-[40px] text-[16px] md:text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Batal
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Menyimpan…' : 'Simpan Penugasan'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
