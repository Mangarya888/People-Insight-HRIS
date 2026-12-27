import * as React from 'react';
import { CalendarDays, Plus, X } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { assignScheduleSchema } from '@/features/workforce/workforceSchemas';
import { assignEmployeeSchedule } from '@/features/workforce/workforceService';
import { formatDateID } from '@/lib/format';
import type { Department, Employee, EmployeeSchedule, Shift } from '@/types/domain';

interface ScheduleCalendarProps {
  schedules: EmployeeSchedule[];
  employees: Employee[];
  departments?: Department[];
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

  const activeEmployees = React.useMemo(() => employees.filter((e) => e.status === 'active'), [employees]);
  const activeShifts = React.useMemo(() => shifts.filter((s) => s.is_active), [shifts]);

  const visibleSchedules = React.useMemo(
    () => (empFilter ? schedules.filter((s) => s.employee_id === empFilter) : schedules),
    [schedules, empFilter],
  );

  const openAssignModal = (preset?: EmployeeSchedule) => {
    setFormEmpId(preset?.employee_id ?? activeEmployees[0]?.id ?? '');
    setFormDate(preset?.work_date ?? anchorDate);
    setFormDayOff(preset?.is_day_off ?? false);
    setFormShiftId(preset?.shift_id ?? activeShifts[0]?.id ?? '');
    setFormNote(preset?.note ?? '');
    setAllowOverwrite(true);
    setFormError(null);
    setModalOpen(true);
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

        <Button onClick={() => openAssignModal()}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Atur Jadwal Karyawan
        </Button>
      </div>

      {toastMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
        >
          {toastMsg}
        </div>
      ) : null}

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
                  <td className="px-4 py-3 text-muted-foreground">{formatDateID(row.work_date)}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-foreground">
                      {row.employee?.full_name ?? row.employee_id}
                    </div>
                    <div className="text-xs text-muted-foreground">{row.employee?.employee_code}</div>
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

      {modalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Atur jadwal karyawan"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">Atur Jadwal Karyawan</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                aria-label="Tutup modal jadwal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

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
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Menyimpan…' : 'Simpan Jadwal'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
