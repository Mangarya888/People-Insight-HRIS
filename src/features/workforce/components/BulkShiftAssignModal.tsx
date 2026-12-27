import * as React from 'react';
import { AlertTriangle, CalendarRange, CheckCircle2, Loader2, Search, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  bulkAssignEmployeeSchedules,
  countDaysInRange,
  countLeaveConflictDaysInRange,
  countMatchingWeekdaysInRange,
  formatScheduleConflictReason,
  listLeaveConflictsForScheduleRange,
  type BulkScheduleResult,
  type ScheduleLeaveConflictItem,
} from '@/features/workforce/workforceService';
import { formatDateID } from '@/lib/format';
import { addDaysISO } from '@/lib/geo';
import type { Department, Employee, Shift } from '@/types/domain';

const ISO_WEEKDAYS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: 'Sen' },
  { value: 2, label: 'Sel' },
  { value: 3, label: 'Rab' },
  { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' },
  { value: 6, label: 'Sab' },
  { value: 7, label: 'Min' },
];

export interface BulkShiftAssignModalProps {
  open: boolean;
  onClose: () => void;
  companyId: string | null | undefined;
  defaultStartDate: string;
  employees: Employee[];
  departments: Department[];
  shifts: Shift[];
  onApplied: () => Promise<void>;
}

export function BulkShiftAssignModal({
  open,
  onClose,
  companyId,
  defaultStartDate,
  employees,
  departments,
  shifts,
  onApplied,
}: BulkShiftAssignModalProps) {
  const activeEmployees = React.useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees],
  );
  const activeShifts = React.useMemo(() => shifts.filter((s) => s.is_active), [shifts]);

  const [targetMode, setTargetMode] = React.useState<'department' | 'employees'>('department');
  const [departmentId, setDepartmentId] = React.useState('');
  const [selectedEmpIds, setSelectedEmpIds] = React.useState<Set<string>>(() => new Set());
  const [empSearch, setEmpSearch] = React.useState('');

  const [startDate, setStartDate] = React.useState(defaultStartDate);
  const [endDate, setEndDate] = React.useState(() => addDaysISO(defaultStartDate, 4));
  const [weekdays, setWeekdays] = React.useState<number[]>([1, 2, 3, 4, 5]);
  const [shiftId, setShiftId] = React.useState('');
  const [isDayOff, setIsDayOff] = React.useState(false);
  const [allowOverwrite, setAllowOverwrite] = React.useState(false);
  const [skipLeaveConflicts, setSkipLeaveConflicts] = React.useState(true);
  const [note, setNote] = React.useState('');

  const [leaveConflicts, setLeaveConflicts] = React.useState<ScheduleLeaveConflictItem[]>([]);
  const [checkingLeaves, setCheckingLeaves] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [result, setResult] = React.useState<BulkScheduleResult | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setTargetMode(departments.length > 0 ? 'department' : 'employees');
    setDepartmentId(departments[0]?.id ?? '');
    setSelectedEmpIds(new Set());
    setEmpSearch('');
    setStartDate(defaultStartDate);
    setEndDate(addDaysISO(defaultStartDate, 4));
    setWeekdays([1, 2, 3, 4, 5]);
    setShiftId(activeShifts[0]?.id ?? '');
    setIsDayOff(false);
    setAllowOverwrite(false);
    setSkipLeaveConflicts(true);
    setNote('');
    setErrorMsg(null);
    setResult(null);
    setLeaveConflicts([]);
  }, [open, defaultStartDate, departments, activeShifts]);

  const filteredEmployees = React.useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return activeEmployees;
    return activeEmployees.filter(
      (e) =>
        e.full_name.toLowerCase().includes(q) ||
        e.employee_code.toLowerCase().includes(q),
    );
  }, [activeEmployees, empSearch]);

  const targetEmployeeIds = React.useMemo(() => {
    if (targetMode === 'department') {
      if (!departmentId) return [];
      return activeEmployees
        .filter((e) => e.department_id === departmentId)
        .map((e) => e.id);
    }
    return Array.from(selectedEmpIds);
  }, [targetMode, departmentId, activeEmployees, selectedEmpIds]);

  const targetEmployeeIdsKey = targetEmployeeIds.join(',');
  const spanDays = countDaysInRange(startDate, endDate);
  const matchingDays = React.useMemo(
    () => (spanDays > 0 && spanDays <= 93 ? countMatchingWeekdaysInRange(startDate, endDate, weekdays) : 0),
    [startDate, endDate, weekdays, spanDays],
  );
  const estimatedSlots = targetEmployeeIds.length * matchingDays;

  React.useEffect(() => {
    if (!open || result || !startDate || !endDate || spanDays <= 0 || spanDays > 93) {
      setLeaveConflicts([]);
      return;
    }
    const ids = targetEmployeeIdsKey ? targetEmployeeIdsKey.split(',') : [];
    if (ids.length === 0) {
      setLeaveConflicts([]);
      return;
    }

    let cancelled = false;
    setCheckingLeaves(true);
    listLeaveConflictsForScheduleRange(companyId, startDate, endDate, ids)
      .then((rows) => {
        if (!cancelled) setLeaveConflicts(rows);
      })
      .catch(() => {
        if (!cancelled) setLeaveConflicts([]);
      })
      .finally(() => {
        if (!cancelled) setCheckingLeaves(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, result, companyId, startDate, endDate, spanDays, targetEmployeeIdsKey]);

  const leaveConflictDayCount = React.useMemo(
    () => countLeaveConflictDaysInRange(leaveConflicts, startDate, endDate, weekdays),
    [leaveConflicts, startDate, endDate, weekdays],
  );

  const toggleWeekday = (isoDay: number) => {
    setWeekdays((prev) =>
      prev.includes(isoDay)
        ? prev.filter((d) => d !== isoDay)
        : [...prev, isoDay].sort((a, b) => a - b),
    );
  };

  const toggleEmployee = (empId: string) => {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      if (next.has(empId)) {
        next.delete(empId);
      } else {
        next.add(empId);
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (targetMode === 'department' && !departmentId) {
      setErrorMsg('Pilih departemen target terlebih dahulu.');
      return;
    }
    if (targetMode === 'employees' && selectedEmpIds.size === 0) {
      setErrorMsg('Pilih minimal 1 karyawan target.');
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setErrorMsg('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
      return;
    }
    if (spanDays > 93) {
      setErrorMsg('Rentang tanggal maksimal 93 hari per eksekusi penjadwalan massal.');
      return;
    }
    if (weekdays.length === 0) {
      setErrorMsg('Pilih minimal 1 hari kerja.');
      return;
    }
    if (!isDayOff && !shiftId) {
      setErrorMsg('Pilih shift aktif atau tandai sebagai Hari Libur.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await bulkAssignEmployeeSchedules({
        employee_ids: targetMode === 'employees' ? Array.from(selectedEmpIds) : null,
        department_id: targetMode === 'department' ? departmentId : null,
        start_date: startDate,
        end_date: endDate,
        shift_id: isDayOff ? null : shiftId,
        is_day_off: isDayOff,
        weekdays,
        allow_overwrite: allowOverwrite,
        skip_leave_conflicts: skipLeaveConflicts,
        note: note.trim() || null,
      });
      setResult(res);
      await onApplied();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menerapkan shift massal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={result ? 'Ringkasan Penjadwalan Massal' : 'Atur Shift Massal'}
      subtitle={
        result
          ? 'Seluruh jadwal diproses dalam 1 transaksi batch dengan proteksi konflik otomatis.'
          : 'Tetapkan jadwal shift ke seluruh departemen atau karyawan terpilih dalam 1 aksi.'
      }
      size="xl"
      showCloseButton={!submitting}
      closeButtonLabel="Tutup modal atur shift massal"
    >
      {result ? (
        <div className="space-y-4">
          <div
            role="status"
            className="grid grid-cols-3 gap-3 text-center"
          >
            <div className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)]/70 p-3">
              <div className="text-xs text-[var(--success-text)]">Ditambahkan</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--success-text)]">
                {result.inserted}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/70 p-3">
              <div className="text-xs text-[var(--info-text)]">Diperbarui</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--info-text)]">
                {result.updated}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-secondary/50 p-3">
              <div className="text-xs text-muted-foreground">Dilewati</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                {result.skipped}
              </div>
            </div>
          </div>

          {result.conflicts.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)]/60 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning-text)]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Catatan Konflik ({result.conflicts.length})
                {result.leave_conflicts > 0
                  ? ` · ${result.leave_conflicts} bentrok cuti`
                  : ''}
              </p>
              <ul className="max-h-52 space-y-1.5 overflow-y-auto text-xs">
                {result.conflicts.map((c, idx) => (
                  <li
                    key={`${c.employee_id}-${c.work_date ?? 'all'}-${idx}`}
                    className="rounded border border-border bg-card px-2.5 py-1.5"
                  >
                    <span className="font-medium text-foreground">
                      {c.employee_code ?? c.employee_id}
                    </span>
                    {c.work_date ? (
                      <span className="text-muted-foreground"> · {formatDateID(c.work_date)}</span>
                    ) : null}
                    <p className="text-[var(--warning-text)]">{formatScheduleConflictReason(c)}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)]/50 px-3 py-2.5 text-xs text-[var(--success-text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Semua slot jadwal berhasil diterapkan tanpa konflik.
            </div>
          )}

          <div className="flex justify-end border-t border-border pt-3">
            <Button type="button" onClick={onClose}>
              Selesai &amp; Tutup
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMsg ? (
            <div
              role="alert"
              className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
            >
              {errorMsg}
            </div>
          ) : null}

          {/* Target Mode Selector */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-foreground">1. Target Karyawan</p>
            <div className="inline-flex rounded-lg border border-border bg-secondary/40 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTargetMode('department')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  targetMode === 'department'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Per Departemen
              </button>
              <button
                type="button"
                onClick={() => setTargetMode('employees')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  targetMode === 'employees'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Pilih Karyawan ({selectedEmpIds.size})
              </button>
            </div>

            {targetMode === 'department' ? (
              <div className="space-y-1">
                <label htmlFor="bulk-shift-dept" className="text-xs font-medium text-foreground">
                  Departemen Target
                </label>
                <select
                  id="bulk-shift-dept"
                  name="bulk_shift_department_id"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">-- Pilih departemen --</option>
                  {departments.map((d) => {
                    const count = activeEmployees.filter((e) => e.department_id === d.id).length;
                    return (
                      <option key={d.id} value={d.id}>
                        {d.name} ({count} karyawan aktif)
                      </option>
                    );
                  })}
                </select>
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="bulk-shift-emp-search"
                      type="search"
                      aria-label="Cari karyawan target shift"
                      placeholder="Cari nama atau kode karyawan…"
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                      className="h-9 pl-8 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setSelectedEmpIds(new Set(filteredEmployees.map((e) => e.id)))
                      }
                    >
                      Pilih semua
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedEmpIds(new Set())}
                    >
                      Reset
                    </Button>
                  </div>
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto rounded border border-border bg-card p-2">
                  {filteredEmployees.length === 0 ? (
                    <p className="py-3 text-center text-xs text-muted-foreground">
                      Tidak ada karyawan aktif yang cocok.
                    </p>
                  ) : (
                    filteredEmployees.map((emp) => (
                      <label
                        key={emp.id}
                        className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-secondary/40"
                      >
                        <input
                          type="checkbox"
                          checked={selectedEmpIds.has(emp.id)}
                          onChange={() => toggleEmployee(emp.id)}
                          className="h-4 w-4 rounded border-input accent-primary"
                        />
                        <span className="font-mono text-muted-foreground">{emp.employee_code}</span>
                        <span className="font-medium text-foreground">{emp.full_name}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Date Range & Weekdays */}
          <div className="space-y-3 border-t border-border pt-3">
            <p className="text-xs font-semibold text-foreground">2. Rentang Tanggal &amp; Pola Shift</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="bulk-shift-start" className="text-xs font-medium text-foreground">
                  Tanggal Mulai
                </label>
                <Input
                  id="bulk-shift-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="bulk-shift-end" className="text-xs font-medium text-foreground">
                  Tanggal Selesai (maks 93 hari)
                </label>
                <Input
                  id="bulk-shift-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-foreground">Hari Kerja</span>
              <div className="flex flex-wrap gap-1.5">
                {ISO_WEEKDAYS.map((day) => {
                  const active = weekdays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleWeekday(day.value)}
                      className={`min-w-[44px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-muted-foreground hover:bg-secondary/50 hover:text-foreground'
                      }`}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={isDayOff}
                onChange={(e) => setIsDayOff(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Tandai sebagai Hari Libur (Day Off)
            </label>

            {!isDayOff ? (
              <div className="space-y-1">
                <label htmlFor="bulk-shift-select" className="text-xs font-medium text-foreground">
                  Pilih Shift Aktif
                </label>
                <select
                  id="bulk-shift-select"
                  name="bulk_shift_id"
                  value={shiftId}
                  onChange={(e) => setShiftId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">-- Pilih shift --</option>
                  {activeShifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={allowOverwrite}
                  onChange={(e) => setAllowOverwrite(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                Timpa jadwal yang sudah ada (jika belum absen)
              </label>
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={skipLeaveConflicts}
                  onChange={(e) => setSkipLeaveConflicts(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                Lewati tanggal yang bentrok cuti
              </label>
            </div>

            <div className="space-y-1">
              <label htmlFor="bulk-shift-note" className="text-xs font-medium text-foreground">
                Catatan Penjadwalan (opsional)
              </label>
              <Input
                id="bulk-shift-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="mis. Roster operasional Februari 2027"
              />
            </div>
          </div>

          {/* Preview Strip & Leave Conflict Warning */}
          <div className="space-y-2 rounded-lg border border-border bg-secondary/35 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Users className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Pratinjau Estimasi
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {targetEmployeeIds.length} karyawan × {matchingDays} hari = {estimatedSlots} slot
                jadwal
              </span>
            </div>
            {checkingLeaves ? (
              <p className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Memeriksa bentrok cuti karyawan…
              </p>
            ) : leaveConflictDayCount > 0 ? (
              <div
                role="status"
                className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-[var(--warning-text)]"
              >
                <p className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Terdeteksi {leaveConflictDayCount} hari cuti pada rentang ini —{' '}
                  {skipLeaveConflicts
                    ? 'akan dilewati otomatis karena opsi aktif.'
                    : 'tetap dijadwalkan (opsi lewati cuti nonaktif).'}
                </p>
              </div>
            ) : (
              <p className="inline-flex items-center gap-1.5 text-muted-foreground">
                <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
                Tidak ada bentrok cuti pada target dan rentang tanggal ini.
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Menerapkan…' : 'Terapkan Shift Massal'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
