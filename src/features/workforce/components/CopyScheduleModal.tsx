import * as React from 'react';
import { AlertTriangle, CalendarCheck2, CheckCircle2, Copy, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  computeCopySchedulePreset,
  copyEmployeeSchedules,
  countDaysInRange,
  countLeaveConflictDaysInRange,
  formatScheduleConflictReason,
  listLeaveConflictsForScheduleRange,
  type BulkScheduleResult,
  type CopySchedulePreset,
  type ScheduleLeaveConflictItem,
} from '@/features/workforce/workforceService';
import { formatDateID } from '@/lib/format';
import { addDaysISO } from '@/lib/geo';
import type { Department, Employee } from '@/types/domain';

export interface CopyScheduleModalProps {
  open: boolean;
  onClose: () => void;
  companyId: string | null | undefined;
  todayIso: string;
  employees: Employee[];
  departments: Department[];
  onApplied: () => Promise<void>;
}

export function CopyScheduleModal({
  open,
  onClose,
  companyId,
  todayIso,
  employees,
  departments,
  onApplied,
}: CopyScheduleModalProps) {
  const activeEmployees = React.useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees],
  );

  const initialPreset = React.useMemo(
    () => computeCopySchedulePreset('last_week_to_this', todayIso),
    [todayIso],
  );

  const [sourceStart, setSourceStart] = React.useState(initialPreset.sourceStart);
  const [sourceEnd, setSourceEnd] = React.useState(initialPreset.sourceEnd);
  const [targetStart, setTargetStart] = React.useState(initialPreset.targetStart);

  const [scopeMode, setScopeMode] = React.useState<'all' | 'department' | 'employees'>('all');
  const [departmentId, setDepartmentId] = React.useState('');
  const [selectedEmpIds, setSelectedEmpIds] = React.useState<Set<string>>(() => new Set());
  const [empSearch, setEmpSearch] = React.useState('');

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
    const preset = computeCopySchedulePreset('last_week_to_this', todayIso);
    setSourceStart(preset.sourceStart);
    setSourceEnd(preset.sourceEnd);
    setTargetStart(preset.targetStart);
    setScopeMode('all');
    setDepartmentId(departments[0]?.id ?? '');
    setSelectedEmpIds(new Set());
    setEmpSearch('');
    setAllowOverwrite(false);
    setSkipLeaveConflicts(true);
    setNote('');
    setErrorMsg(null);
    setResult(null);
    setLeaveConflicts([]);
  }, [open, todayIso, departments]);

  const spanDays = countDaysInRange(sourceStart, sourceEnd);
  const targetEnd = React.useMemo(
    () => (targetStart && spanDays > 0 ? addDaysISO(targetStart, spanDays - 1) : ''),
    [targetStart, spanDays],
  );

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
    if (scopeMode === 'all') return activeEmployees.map((e) => e.id);
    if (scopeMode === 'department') {
      return departmentId
        ? activeEmployees.filter((e) => e.department_id === departmentId).map((e) => e.id)
        : [];
    }
    return Array.from(selectedEmpIds);
  }, [scopeMode, departmentId, activeEmployees, selectedEmpIds]);

  const targetEmpKey = targetEmployeeIds.join(',');

  React.useEffect(() => {
    if (!open || result || !targetStart || !targetEnd || spanDays <= 0 || spanDays > 93) {
      setLeaveConflicts([]);
      return;
    }
    const ids = targetEmpKey ? targetEmpKey.split(',') : [];
    if (ids.length === 0) {
      setLeaveConflicts([]);
      return;
    }

    let cancelled = false;
    setCheckingLeaves(true);
    listLeaveConflictsForScheduleRange(
      companyId,
      targetStart,
      targetEnd,
      scopeMode === 'all' ? undefined : ids,
    )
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
  }, [open, result, companyId, targetStart, targetEnd, spanDays, scopeMode, targetEmpKey]);

  const leaveConflictDayCount = React.useMemo(
    () => countLeaveConflictDaysInRange(leaveConflicts, targetStart, targetEnd),
    [leaveConflicts, targetStart, targetEnd],
  );

  const applyPreset = (preset: CopySchedulePreset) => {
    const next = computeCopySchedulePreset(preset, todayIso);
    setSourceStart(next.sourceStart);
    setSourceEnd(next.sourceEnd);
    setTargetStart(next.targetStart);
    setErrorMsg(null);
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

    if (!sourceStart || !sourceEnd || !targetStart) {
      setErrorMsg('Lengkapi tanggal sumber dan tanggal mulai target.');
      return;
    }
    if (sourceEnd < sourceStart) {
      setErrorMsg('Tanggal selesai sumber tidak boleh lebih awal dari tanggal mulai sumber.');
      return;
    }
    if (spanDays > 93) {
      setErrorMsg('Rentang salin jadwal maksimal 93 hari per eksekusi.');
      return;
    }
    if (targetStart === sourceStart) {
      setErrorMsg('Tanggal mulai target tidak boleh sama dengan tanggal mulai sumber.');
      return;
    }
    if (scopeMode === 'department' && !departmentId) {
      setErrorMsg('Pilih departemen target terlebih dahulu.');
      return;
    }
    if (scopeMode === 'employees' && selectedEmpIds.size === 0) {
      setErrorMsg('Pilih minimal 1 karyawan target.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await copyEmployeeSchedules({
        source_start: sourceStart,
        source_end: sourceEnd,
        target_start: targetStart,
        employee_ids: scopeMode === 'employees' ? Array.from(selectedEmpIds) : null,
        department_id: scopeMode === 'department' ? departmentId : null,
        allow_overwrite: allowOverwrite,
        skip_leave_conflicts: skipLeaveConflicts,
        note: note.trim() || null,
      });
      setResult(res);
      await onApplied();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyalin jadwal.');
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
      title={result ? 'Ringkasan Salin Jadwal' : 'Salin Jadwal Antar Periode'}
      subtitle={
        result
          ? 'Pola jadwal sumber telah digeser dan diterapkan ke periode target.'
          : 'Gunakan preset 1-klik atau rentang kustom untuk menyalin pola jadwal secara massal.'
      }
      size="xl"
      showCloseButton={!submitting}
      closeButtonLabel="Tutup modal salin jadwal"
    >
      {result ? (
        <div className="space-y-4">
          <div role="status" className="grid grid-cols-3 gap-3 text-center">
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
              {result.inserted + result.updated > 0
                ? 'Seluruh jadwal sumber berhasil disalin tanpa konflik.'
                : 'Tidak ada jadwal sumber pada rentang tanggal yang dipilih.'}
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

          {/* 1-Click Presets */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-foreground">Preset Cepat HR</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyPreset('last_week_to_this')}
              >
                <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Minggu Lalu → Minggu Ini
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyPreset('this_week_to_next')}
              >
                <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Minggu Ini → Minggu Depan
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyPreset('last_month_to_this')}
              >
                <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Bulan Lalu → Bulan Ini
              </Button>
            </div>
          </div>

          {/* Source & Target Dates */}
          <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label htmlFor="copy-src-start" className="text-xs font-medium text-foreground">
                Sumber Mulai
              </label>
              <Input
                id="copy-src-start"
                type="date"
                value={sourceStart}
                onChange={(e) => setSourceStart(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="copy-src-end" className="text-xs font-medium text-foreground">
                Sumber Selesai
              </label>
              <Input
                id="copy-src-end"
                type="date"
                value={sourceEnd}
                onChange={(e) => setSourceEnd(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="copy-tgt-start" className="text-xs font-medium text-foreground">
                Target Mulai
              </label>
              <Input
                id="copy-tgt-start"
                type="date"
                value={targetStart}
                onChange={(e) => setTargetStart(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="copy-tgt-end" className="text-xs font-medium text-muted-foreground">
                Target Selesai (Otomatis)
              </label>
              <Input
                id="copy-tgt-end"
                type="date"
                value={targetEnd}
                readOnly
                className="bg-secondary/40 text-muted-foreground"
              />
            </div>
          </div>

          {/* Optional Scope Filter */}
          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-xs font-semibold text-foreground">Cakupan Karyawan</p>
            <div className="inline-flex flex-wrap rounded-lg border border-border bg-secondary/40 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setScopeMode('all')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  scopeMode === 'all'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Semua Karyawan ({activeEmployees.length})
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('department')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  scopeMode === 'department'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Per Departemen
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('employees')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  scopeMode === 'employees'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Karyawan Terpilih ({selectedEmpIds.size})
              </button>
            </div>

            {scopeMode === 'department' ? (
              <select
                id="copy-sched-dept"
                name="copy_schedule_department_id"
                aria-label="Departemen salin jadwal"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                <option value="">-- Pilih departemen --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            ) : scopeMode === 'employees' ? (
              <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="copy-sched-emp-search"
                    type="search"
                    aria-label="Cari karyawan salin jadwal"
                    placeholder="Cari nama atau kode karyawan…"
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                    className="h-9 pl-8 text-xs"
                  />
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded border border-border bg-card p-2">
                  {filteredEmployees.map((emp) => (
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
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={allowOverwrite}
                onChange={(e) => setAllowOverwrite(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Timpa jadwal target yang sudah ada
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={skipLeaveConflicts}
                onChange={(e) => setSkipLeaveConflicts(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Lewati tanggal target yang bentrok cuti
            </label>
          </div>

          <div className="space-y-1">
            <label htmlFor="copy-sched-note" className="text-xs font-medium text-foreground">
              Catatan (opsional)
            </label>
            <Input
              id="copy-sched-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="mis. Salin jadwal operasional minggu sebelumnya"
            />
          </div>

          {/* Preview & Conflict Check */}
          <div className="space-y-2 rounded-lg border border-border bg-secondary/35 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <CalendarCheck2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Rentang Salin ({spanDays} hari)
              </span>
              <span className="tabular-nums text-foreground">
                {sourceStart && sourceEnd ? `${formatDateID(sourceStart)}–${formatDateID(sourceEnd)}` : '—'}
                {' → '}
                {targetStart && targetEnd ? `${formatDateID(targetStart)}–${formatDateID(targetEnd)}` : '—'}
              </span>
            </div>
            {checkingLeaves ? (
              <p className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Memeriksa bentrok cuti pada periode target…
              </p>
            ) : leaveConflictDayCount > 0 ? (
              <div
                role="status"
                className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-[var(--warning-text)]"
              >
                <p className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Terdeteksi {leaveConflictDayCount} hari cuti pada periode target —{' '}
                  {skipLeaveConflicts
                    ? 'akan dilewati otomatis saat salin jadwal.'
                    : 'tetap disalin (opsi lewati cuti nonaktif).'}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground">
                Tidak ada bentrok cuti terdeteksi pada periode target.
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Menyalin…' : 'Salin Jadwal Sekarang'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
