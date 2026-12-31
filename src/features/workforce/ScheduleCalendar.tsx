import * as React from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Grid3X3, List, Plus, UserCheck } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  findStandbyReplacements,
  getMondayOfIsoWeek,
  getWeekDaysMonToSun,
  shiftIsoDateDays,
} from '@/features/workforce/components/rosterMatrixHelpers';
import { assignScheduleSchema } from '@/features/workforce/workforceSchemas';
import { assignEmployeeSchedule } from '@/features/workforce/workforceService';
import { formatDateID } from '@/lib/format';
import type {
  CompanyHoliday,
  Department,
  Employee,
  EmployeeSchedule,
  Shift,
} from '@/types/domain';

interface ScheduleCalendarProps {
  schedules: EmployeeSchedule[];
  employees: Employee[];
  departments?: Department[];
  holidays?: CompanyHoliday[];
  departmentFilter?: string;
  onDepartmentFilterChange?: (deptId: string) => void;
  shifts: Shift[];
  viewMode: 'week' | 'month';
  anchorDate: string;
  onViewModeChange: (mode: 'week' | 'month') => void;
  onAnchorDateChange: (date: string) => void;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function ScheduleCalendar({
  schedules,
  employees,
  departments = [],
  holidays = [],
  departmentFilter = '',
  onDepartmentFilterChange,
  shifts,
  viewMode,
  anchorDate,
  onViewModeChange,
  onAnchorDateChange,
  loading,
  onRefresh,
}: ScheduleCalendarProps) {
  const [displayMode, setDisplayMode] = React.useState<'matrix' | 'list'>('matrix');
  const [empFilter, setEmpFilter] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);

  const [formEmpId, setFormEmpId] = React.useState('');
  const [formDate, setFormDate] = React.useState(anchorDate);
  const [formShiftId, setFormShiftId] = React.useState('');
  const [formDayOff, setFormDayOff] = React.useState(false);
  const [formNote, setFormNote] = React.useState('');
  const [allowOverwrite, setAllowOverwrite] = React.useState(true);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const activeEmployees = React.useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees],
  );
  const activeShifts = React.useMemo(() => shifts.filter((s) => s.is_active), [shifts]);

  const weekMonday = React.useMemo(() => getMondayOfIsoWeek(anchorDate), [anchorDate]);
  const weekDays = React.useMemo(() => getWeekDaysMonToSun(anchorDate), [anchorDate]);

  const holidayByDate = React.useMemo(() => {
    const map = new Map<string, CompanyHoliday>();
    for (const h of holidays) {
      if (h.is_active) {
        map.set(h.holiday_date.slice(0, 10), h);
      }
    }
    return map;
  }, [holidays]);

  const filteredEmployees = React.useMemo(
    () =>
      activeEmployees.filter((emp) => {
        if (departmentFilter && emp.department_id !== departmentFilter) return false;
        if (empFilter && emp.id !== empFilter) return false;
        return true;
      }),
    [activeEmployees, departmentFilter, empFilter],
  );

  const scheduleByEmpDate = React.useMemo(() => {
    const map = new Map<string, EmployeeSchedule>();
    for (const s of schedules) {
      map.set(`${s.employee_id}:${s.work_date.slice(0, 10)}`, s);
    }
    return map;
  }, [schedules]);

  const visibleSchedules = React.useMemo(() => {
    const weekStart = weekDays[0]?.dateIso;
    const weekEnd = weekDays[6]?.dateIso;
    return schedules.filter((s) => {
      if (empFilter && s.employee_id !== empFilter) return false;
      if (viewMode === 'week' && weekStart && weekEnd) {
        const wDate = s.work_date.slice(0, 10);
        return wDate >= weekStart && wDate <= weekEnd;
      }
      return true;
    });
  }, [schedules, empFilter, viewMode, weekDays]);

  const standbyCandidates = React.useMemo(
    () =>
      findStandbyReplacements({
        targetEmployeeId: formEmpId,
        targetDateIso: formDate,
        employees: activeEmployees,
        schedules,
      }),
    [formEmpId, formDate, activeEmployees, schedules],
  );

  const selectedModalEmployee = React.useMemo(
    () => activeEmployees.find((e) => e.id === formEmpId) ?? null,
    [activeEmployees, formEmpId],
  );

  const openAssignModal = (preset?: EmployeeSchedule, fallback?: { employeeId: string; workDate: string }) => {
    setFormEmpId(preset?.employee_id ?? fallback?.employeeId ?? activeEmployees[0]?.id ?? '');
    setFormDate(preset?.work_date ?? fallback?.workDate ?? anchorDate);
    setFormDayOff(preset?.is_day_off ?? false);
    setFormShiftId(preset?.shift_id ?? activeShifts[0]?.id ?? '');
    setFormNote(preset?.note ?? '');
    setAllowOverwrite(true);
    setFormError(null);
    setModalOpen(true);
  };

  const handlePickStandbyReplacement = (replacement: Employee) => {
    const originalName = selectedModalEmployee?.full_name;
    setFormEmpId(replacement.id);
    setFormDayOff(false);
    if (!formShiftId && activeShifts[0]) {
      setFormShiftId(activeShifts[0].id);
    }
    if (!formNote.trim() && originalName) {
      setFormNote(`Pengganti shift ${originalName}`);
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setToastMsg(null);

    const parsed = assignScheduleSchema.safeParse({
      employee_id: formEmpId,
      work_date: formDate,
      shift_id: formDayOff ? null : formShiftId,
      is_day_off: formDayOff,
      note: formNote,
      allow_overwrite: allowOverwrite,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Data jadwal tidak valid.');
      return;
    }

    setSubmitting(true);
    try {
      const saved = await assignEmployeeSchedule(parsed.data);
      setToastMsg(
        `Jadwal tanggal ${formatDateID(saved.work_date)} berhasil disimpan (v${saved.version}).`,
      );
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal karyawan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Mode tampilan kalender jadwal"
            className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs"
          >
            <button
              type="button"
              aria-pressed={displayMode === 'matrix'}
              onClick={() => {
                setDisplayMode('matrix');
                if (viewMode !== 'week') onViewModeChange('week');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${
                displayMode === 'matrix'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
              Matriks Mingguan
            </button>
            <button
              type="button"
              aria-pressed={displayMode === 'list'}
              onClick={() => setDisplayMode('list')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${
                displayMode === 'list'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              Tabel Daftar
            </button>
          </div>

          {displayMode === 'list' ? (
            <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onViewModeChange('week')}
                className={`rounded-md px-3 py-1.5 font-medium ${
                  viewMode === 'week'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Mingguan
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('month')}
                className={`rounded-md px-3 py-1.5 font-medium ${
                  viewMode === 'month'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Bulanan
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Minggu sebelumnya"
                onClick={() => onAnchorDateChange(shiftIsoDateDays(weekMonday, -7))}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Minggu berikutnya"
                onClick={() => onAnchorDateChange(shiftIsoDateDays(weekMonday, 7))}
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          )}

          <Input
            type="date"
            value={anchorDate}
            onChange={(e) => onAnchorDateChange(e.target.value)}
            aria-label="Tanggal acuan kalender"
            className="w-40"
          />
          {departments.length > 0 && onDepartmentFilterChange ? (
            <select
              id="sched-cal-dept-filter"
              name="schedule_calendar_department_filter"
              value={departmentFilter}
              onChange={(e) => {
                onDepartmentFilterChange(e.target.value);
                setEmpFilter('');
              }}
              aria-label="Filter departemen kalender"
              className="h-9 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="">Semua Departemen</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>
          ) : null}
          <select
            id="sched-cal-emp-filter"
            name="schedule_calendar_employee_filter"
            value={empFilter}
            onChange={(e) => setEmpFilter(e.target.value)}
            aria-label="Filter karyawan kalender"
            className="h-9 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="">Semua Karyawan</option>
            {employees
              .filter((emp) => !departmentFilter || emp.department_id === departmentFilter)
              .map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employee_code} · {emp.full_name}
                </option>
              ))}
          </select>
        </div>

        {displayMode === 'list' ? (
          <Button onClick={() => openAssignModal()}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Atur Jadwal Karyawan
          </Button>
        ) : null}
      </div>

      {toastMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
        >
          {toastMsg}
        </div>
      ) : null}

      {displayMode === 'matrix' ? (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/35 px-4 py-2.5 text-xs">
            <span className="font-medium text-foreground tabular-nums">
              Matriks Mingguan: {formatDateID(weekDays[0]?.dateIso ?? anchorDate)} –{' '}
              {formatDateID(weekDays[6]?.dateIso ?? anchorDate)}
            </span>
            <span className="text-muted-foreground">
              Klik sel untuk ubah shift atau cari pengganti se-departemen.
            </span>
          </div>
          <div className="overflow-x-auto">
            <table
              aria-label="Matriks roster mingguan karyawan"
              className="w-full min-w-[780px] border-collapse text-left text-xs"
            >
              <thead>
                <tr className="border-b border-border bg-secondary/40 text-muted-foreground">
                  <th className="sticky left-0 z-10 min-w-[180px] border-r border-border bg-card px-3 py-2.5 font-medium">
                    Karyawan
                  </th>
                  {weekDays.map((col) => {
                    const holiday = holidayByDate.get(col.dateIso);
                    return (
                      <th
                        key={col.dateIso}
                        className={`min-w-[84px] px-2 py-2.5 text-center font-medium ${
                          holiday
                            ? 'bg-[var(--info-bg)]/60 text-[var(--info-text)]'
                            : col.isWeekend
                              ? 'bg-secondary/60'
                              : ''
                        }`}
                      >
                        <div className="font-semibold text-foreground">{col.dayShort}</div>
                        <div className="text-[11px] tabular-nums">{col.dayNum}</div>
                        {holiday ? (
                          <div
                            title={holiday.name}
                            className="mt-0.5 truncate max-w-[96px] mx-auto rounded bg-card/80 px-1 text-[10px] font-medium text-[var(--info-text)]"
                          >
                            {holiday.name}
                          </div>
                        ) : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                      Memuat matriks roster mingguan…
                    </td>
                  </tr>
                ) : filteredEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                      Tidak ada karyawan aktif yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredEmployees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-secondary/20">
                      <td className="sticky left-0 z-10 border-r border-border bg-card px-3 py-2.5">
                        <div className="font-medium text-foreground truncate max-w-[170px]">
                          {emp.full_name}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate max-w-[170px]">
                          {emp.employee_code}
                          {emp.department?.name ? ` · ${emp.department.name}` : ''}
                        </div>
                      </td>
                      {weekDays.map((col) => {
                        const cellSched = scheduleByEmpDate.get(`${emp.id}:${col.dateIso}`);
                        const holiday = holidayByDate.get(col.dateIso);
                        const cellAriaLabel = `Atur jadwal ${emp.full_name} ${col.dayShort} ${col.dateIso}`;
                        return (
                          <td
                            key={col.dateIso}
                            className={`px-1.5 py-2 text-center align-middle ${
                              col.isWeekend ? 'bg-secondary/25' : ''
                            }`}
                          >
                            <button
                              type="button"
                              aria-label={cellAriaLabel}
                              onClick={() =>
                                openAssignModal(cellSched, {
                                  employeeId: emp.id,
                                  workDate: col.dateIso,
                                })
                              }
                              className={`w-full min-h-[42px] rounded-lg border px-1.5 py-1 text-center transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                                cellSched?.is_day_off
                                  ? 'border-border bg-secondary/70 text-muted-foreground hover:border-primary/40'
                                  : cellSched?.shift?.is_overnight
                                    ? 'border-[var(--info-border)] bg-[var(--info-bg)]/70 text-[var(--info-text)] hover:border-primary/50'
                                    : cellSched?.shift
                                      ? 'border-primary/30 bg-accent/65 text-foreground hover:border-primary'
                                      : holiday
                                        ? 'border-[var(--info-border)]/70 bg-[var(--info-bg)]/35 text-[var(--info-text)] hover:border-primary/40'
                                        : 'border-dashed border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground'
                              }`}
                            >
                              {cellSched?.is_day_off ? (
                                <span className="font-medium">Libur</span>
                              ) : cellSched?.shift ? (
                                <div className="space-y-0.5 leading-tight">
                                  <div className="font-semibold truncate">
                                    {cellSched.shift.code || cellSched.shift.name}
                                  </div>
                                  <div className="text-[10px] opacity-80 tabular-nums">
                                    {cellSched.shift.start_time.slice(0, 5)}–
                                    {cellSched.shift.end_time.slice(0, 5)}
                                  </div>
                                </div>
                              ) : holiday ? (
                                <span className="text-[11px] font-medium">Libur Nas.</span>
                              ) : (
                                <span className="text-[11px]">Std</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Karyawan</th>
                <th className="px-4 py-3">Shift / Status</th>
                <th className="px-4 py-3">Jam Kerja</th>
                <th className="px-4 py-3">Sumber / Versi</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    Memuat kalender jadwal…
                  </td>
                </tr>
              ) : visibleSchedules.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    <CalendarDays className="mx-auto mb-2 h-6 w-6 opacity-50" />
                    Belum ada jadwal khusus pada rentang tanggal ini (karyawan menggunakan jadwal
                    kantor standar Senin–Jumat).
                  </td>
                </tr>
              ) : (
                visibleSchedules.map((row) => (
                  <tr key={row.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDateID(row.work_date)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">
                        {row.employee?.full_name ?? row.employee_id}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {row.employee?.employee_code}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {row.is_day_off ? (
                        <StatusChip label="Hari Libur (Off)" tone="neutral" />
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">
                            {row.shift?.name ?? 'Shift'}
                          </span>
                          {row.shift?.is_overnight ? (
                            <StatusChip label="Overnight" tone="info" />
                          ) : null}
                          {row.shift?.is_flexible ? (
                            <StatusChip label="Fleksibel" tone="warning" />
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground tabular-nums">
                      {row.is_day_off || !row.shift
                        ? '—'
                        : `${row.shift.start_time.slice(0, 5)} – ${row.shift.end_time.slice(0, 5)}`}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {row.source_type} · v{row.version}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button variant="outline" size="sm" onClick={() => openAssignModal(row)}>
                        Ubah
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!submitting) setModalOpen(false);
        }}
        title="Atur Jadwal Karyawan"
        ariaLabel="Atur jadwal karyawan"
        size="md"
        closeButtonLabel="Tutup modal jadwal"
        closeOnBackdrop={!submitting}
        closeOnEscape={!submitting}
        closeDisabled={submitting}
        bodyClassName="space-y-4"
      >
        {formError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
          >
            {formError}
          </div>
        ) : null}

        <form onSubmit={handleAssignSubmit} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="sched-emp" className="text-xs font-medium text-foreground">
              Karyawan
            </label>
            <select
              id="sched-emp"
              name="schedule_employee_id"
              value={formEmpId}
              onChange={(e) => setFormEmpId(e.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employee_code} · {emp.full_name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="sched-date" className="text-xs font-medium text-foreground">
              Tanggal Kerja
            </label>
            <Input
              id="sched-date"
              type="date"
              value={formDate}
              onChange={(e) => setFormDate(e.target.value)}
            />
          </div>

          {selectedModalEmployee ? (
            <div
              aria-label="Rekomendasi Pengganti Hari Ini"
              className="rounded-lg border border-border bg-secondary/35 p-3 space-y-2"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <UserCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Rekomendasi Pengganti Hari Ini</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Rekan se-departemen yang sedang libur/bebas shift pada {formatDateID(formDate)} dan
                tidak bekerja shift malam kemarin.
              </p>
              {standbyCandidates.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Belum ada kandidat pengganti se-departemen yang tersedia pada tanggal ini.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {standbyCandidates.map(({ employee: cand, availabilityLabel }) => (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => handlePickStandbyReplacement(cand)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                    >
                      <span>{cand.full_name}</span>
                      <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {availabilityLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={formDayOff}
              onChange={(e) => setFormDayOff(e.target.checked)}
            />
            Tandai sebagai Hari Libur (Day Off)
          </label>

          {!formDayOff ? (
            <div className="space-y-1">
              <label htmlFor="sched-shift" className="text-xs font-medium text-foreground">
                Pilih Shift
              </label>
              <select
                id="sched-shift"
                name="schedule_shift_id"
                value={formShiftId}
                onChange={(e) => setFormShiftId(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                {activeShifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="space-y-1">
            <label htmlFor="sched-note" className="text-xs font-medium text-foreground">
              Catatan Perubahan (opsional)
            </label>
            <Input
              id="sched-note"
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
              placeholder="Alasan penjadwalan…"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={allowOverwrite}
              onChange={(e) => setAllowOverwrite(e.target.checked)}
            />
            Izinkan menimpa jadwal yang sudah ada (jika belum ada absensi)
          </label>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalOpen(false)}
              disabled={submitting}
            >
              Batal
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Menyimpan…' : 'Simpan Jadwal'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
