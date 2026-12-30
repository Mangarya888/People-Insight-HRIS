import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  CalendarClock,
  CalendarHeart,
  CalendarOff,
  Check,
  CheckCircle2,
  ClockAlert,
  Copy,
  MessageCircle,
  Search,
  UserX,
} from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Input } from '@/components/ui/input';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import {
  classifyTodayAttendance,
  getNowHHMMInTimezone,
  LEAVE_TYPE_LABEL,
  normalizeWhatsAppPhone,
  type TodayExceptionTab,
} from '@/features/dashboard/components/todayAttendanceHelpers';
import type {
  AttendanceRecord,
  CompanyHoliday,
  Employee,
  EmployeeSchedule,
  LeaveRequest,
} from '@/types/domain';

interface TodayAttendanceExceptionPanelProps {
  activeEmployees: Employee[];
  todayAttendances: AttendanceRecord[];
  approvedLeavesToday: LeaveRequest[];
  todaySchedules?: EmployeeSchedule[];
  todayHoliday?: CompanyHoliday | null;
  nowLocalTimeHHMM?: string;
  canManageSchedules?: boolean;
  todayIso: string;
  activeTimezone: string;
  loading?: boolean;
}

export function TodayAttendanceExceptionPanel({
  activeEmployees,
  todayAttendances,
  approvedLeavesToday,
  todaySchedules,
  todayHoliday = null,
  nowLocalTimeHHMM,
  canManageSchedules = true,
  todayIso,
  activeTimezone,
  loading = false,
}: TodayAttendanceExceptionPanelProps) {
  const isCompanyHolidayToday = Boolean(todayHoliday && todayHoliday.is_active !== false);
  const effectiveNowHHMM = React.useMemo(
    () => nowLocalTimeHHMM ?? getNowHHMMInTimezone(activeTimezone),
    [nowLocalTimeHHMM, activeTimezone],
  );

  const classified = React.useMemo(
    () =>
      classifyTodayAttendance({
        activeEmployees,
        todayAttendances,
        approvedLeavesToday,
        todaySchedules,
        todayIso,
        nowLocalTimeHHMM: effectiveNowHHMM,
      }),
    [
      activeEmployees,
      todayAttendances,
      approvedLeavesToday,
      todaySchedules,
      todayIso,
      effectiveNowHHMM,
    ],
  );

  const defaultTab: TodayExceptionTab = isCompanyHolidayToday
    ? 'present'
    : classified.notCheckedIn.length > 0 || classified.upcomingShift.length > 0
      ? 'not_present'
      : classified.late.length > 0
        ? 'late'
        : 'present';

  const [activeTab, setActiveTab] = React.useState<TodayExceptionTab>(defaultTab);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [copiedEmpId, setCopiedEmpId] = React.useState<string | null>(null);
  const copyTimerRef = React.useRef<number | null>(null);
  const userPickedTabRef = React.useRef(false);

  React.useEffect(() => {
    if (!userPickedTabRef.current) {
      setActiveTab(defaultTab);
    }
  }, [defaultTab]);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleSelectTab = (tab: TodayExceptionTab) => {
    userPickedTabRef.current = true;
    setActiveTab(tab);
  };

  const handleCopyPhone = async (empId: string, rawPhone: string) => {
    try {
      await navigator.clipboard?.writeText(rawPhone.trim());
      setCopiedEmpId(empId);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedEmpId(null);
      }, 1800);
    } catch {
      // Clipboard API unavailable in non-secure / mocked contexts
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const matchesQuery = (name: string, code: string, dept: string) =>
    !q ||
    name.toLowerCase().includes(q) ||
    code.toLowerCase().includes(q) ||
    dept.toLowerCase().includes(q);

  const filteredOverdue = classified.overdueEntries.filter(({ employee }) =>
    matchesQuery(employee.full_name, employee.employee_code, employee.department?.name ?? ''),
  );
  const filteredUpcoming = classified.upcomingShift.filter(({ employee }) =>
    matchesQuery(employee.full_name, employee.employee_code, employee.department?.name ?? ''),
  );
  const filteredDayOff = classified.dayOff.filter(({ employee }) =>
    matchesQuery(employee.full_name, employee.employee_code, employee.department?.name ?? ''),
  );
  const filteredLate = classified.late.filter((row) =>
    matchesQuery(row.employeeName, row.employeeCode, row.departmentName),
  );
  const filteredOnLeave = classified.onLeave.filter((row) =>
    matchesQuery(row.employeeName, row.employeeCode, row.departmentName),
  );
  const filteredPresent = classified.present.filter((row) =>
    matchesQuery(row.employeeName, row.employeeCode, row.departmentName),
  );

  const tabs: Array<{
    id: TodayExceptionTab;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  }> = [
    {
      id: 'not_present',
      label: 'Belum Hadir',
      count: isCompanyHolidayToday ? 0 : classified.notCheckedIn.length,
      icon: UserX,
    },
    { id: 'late', label: 'Terlambat', count: classified.late.length, icon: ClockAlert },
    { id: 'on_leave', label: 'Sedang Izin/Cuti', count: classified.onLeave.length, icon: CalendarOff },
    { id: 'present', label: 'Sudah Hadir', count: classified.present.length, icon: CheckCircle2 },
  ];

  const renderFollowUpActions = (emp: Employee) => {
    const waPhone = normalizeWhatsAppPhone(emp.phone);
    const isCopied = copiedEmpId === emp.id;

    return (
      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        {waPhone && emp.phone ? (
          <>
            <a
              href={`https://wa.me/${waPhone}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Hubungi ${emp.full_name} via WhatsApp`}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--success-border)] bg-[var(--success-bg)]/70 px-2.5 py-1 text-xs font-medium text-[var(--success-text)] transition-colors hover:bg-[var(--success-bg)]"
            >
              <MessageCircle className="h-3 w-3" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => void handleCopyPhone(emp.id, emp.phone!)}
              aria-label={`Salin nomor HP ${emp.full_name}`}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
            >
              {isCopied ? (
                <Check className="h-3 w-3 text-primary" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{isCopied ? 'Tersalin' : 'Salin HP'}</span>
            </button>
          </>
        ) : null}
        {canManageSchedules ? (
          <Link
            to="/admin/workforce-scheduling"
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
          >
            <span>Ubah Shift</span>
          </Link>
        ) : null}
        <Link
          to="/admin/leaves"
          className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
        >
          <span>Izin</span>
        </Link>
      </div>
    );
  };

  return (
    <section
      aria-label="Pemantauan Kehadiran Hari Ini (Per Status)"
      className="rounded-[10px] border border-border bg-card p-4 md:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Pemantauan Kehadiran Hari Ini (Per Status)
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatDateID(todayIso)} · Klasifikasi seluruh karyawan aktif hari ini berdasarkan shift
            &amp; kehadiran untuk tindak lanjut cepat.
          </p>
        </div>
        <Link
          to={`/admin/attendance?date=${todayIso}`}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          <span>Lihat semua di Absensi</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {isCompanyHolidayToday && todayHoliday ? (
        <div
          role="status"
          data-testid="company-holiday-banner"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/60 px-4 py-3 text-xs text-[var(--info-text)]"
        >
          <CalendarHeart className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Hari Libur Perusahaan: {todayHoliday.name}
            </p>
            <p className="mt-0.5">
              Hari ini ({formatDateID(todayIso)}) terdaftar sebagai hari libur aktif perusahaan.
              Karyawan tidak ditandai sebagai Belum Hadir dan tidak memotong kuota cuti tahunan.
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter status kehadiran hari ini"
          className="flex flex-wrap gap-1.5"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleSelectTab(tab.id)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  selected
                    ? 'border-primary bg-accent text-foreground font-semibold'
                    : 'border-border bg-card text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                <span>{tab.label}</span>
                <span
                  className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] tabular-nums leading-none ${
                    selected
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary text-foreground'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-56">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Cari karyawan kehadiran hari ini"
            placeholder="Cari nama, kode, dept…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8"
          />
        </div>
      </div>

      {loading ? (
        <div
          className="rounded-lg border border-border bg-secondary/25 p-6 text-center text-xs text-muted-foreground"
          aria-busy="true"
        >
          Memuat status kehadiran hari ini…
        </div>
      ) : (
        <div className="max-h-[380px] overflow-y-auto divide-y divide-border rounded-lg border border-border">
          {activeTab === 'not_present' ? (
            isCompanyHolidayToday && todayHoliday ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                Tidak ada peringatan Belum Hadir karena hari ini adalah Hari Libur Perusahaan (
                {todayHoliday.name}).
              </p>
            ) : filteredOverdue.length === 0 &&
              filteredUpcoming.length === 0 &&
              filteredDayOff.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                {classified.notCheckedIn.length === 0 &&
                classified.upcomingShift.length === 0 &&
                classified.dayOff.length === 0
                  ? 'Seluruh karyawan aktif sudah check-in atau tercatat izin/cuti hari ini.'
                  : 'Tidak ada karyawan pada tab Belum Hadir yang cocok dengan pencarian.'}
              </p>
            ) : (
              <>
                {filteredOverdue.map(({ employee: emp, shiftLabel }) => (
                  <div
                    key={emp.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-secondary/35"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate">{emp.full_name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {emp.employee_code} · {emp.department?.name ?? '—'}
                        {shiftLabel ? ` · ${shiftLabel}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <StatusChip label="Belum Masuk" tone="warning" variant="subtle" />
                      {renderFollowUpActions(emp)}
                    </div>
                  </div>
                ))}

                {filteredUpcoming.length > 0 ? (
                  <div
                    data-testid="upcoming-shift-group"
                    className="bg-secondary/20 divide-y divide-border"
                  >
                    <div className="flex items-center gap-1.5 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <CalendarClock className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                      <span>Belum Mulai Shift ({filteredUpcoming.length})</span>
                    </div>
                    {filteredUpcoming.map(({ employee: emp, shiftLabel }) => (
                      <div
                        key={emp.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-secondary/35"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-foreground truncate">{emp.full_name}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {emp.employee_code} · {emp.department?.name ?? '—'}
                            {shiftLabel ? ` · ${shiftLabel}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <StatusChip label="Belum Mulai Shift" tone="info" variant="subtle" />
                          {renderFollowUpActions(emp)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {filteredDayOff.length > 0 ? (
                  <div
                    data-testid="day-off-group"
                    className="bg-secondary/30 divide-y divide-border"
                  >
                    <div className="flex items-center gap-1.5 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <CalendarOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Libur Shift Hari Ini ({filteredDayOff.length})</span>
                    </div>
                    {filteredDayOff.map(({ employee: emp }) => (
                      <div
                        key={emp.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm text-muted-foreground"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-foreground truncate">{emp.full_name}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {emp.employee_code} · {emp.department?.name ?? '—'}
                          </p>
                        </div>
                        <StatusChip label="Libur Shift" tone="neutral" />
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            )
          ) : null}

          {activeTab === 'late' ? (
            filteredLate.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                {classified.late.length === 0
                  ? 'Tidak ada karyawan terlambat hari ini.'
                  : 'Tidak ada karyawan terlambat yang cocok dengan pencarian.'}
              </p>
            ) : (
              filteredLate.map((row) => (
                <div
                  key={row.employeeId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-secondary/35"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">{row.employeeName}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {row.employeeCode} · {row.departmentName} · Masuk{' '}
                      {formatTimeInTimezone(row.attendance.check_in_at, activeTimezone)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <StatusChip
                      label={`Terlambat ${row.attendance.late_minutes} mnt`}
                      tone="warning"
                    />
                    <Link
                      to={`/admin/attendance?date=${todayIso}&status=late`}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                    >
                      <span>Tinjau</span>
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              ))
            )
          ) : null}

          {activeTab === 'on_leave' ? (
            filteredOnLeave.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                {classified.onLeave.length === 0
                  ? 'Tidak ada karyawan yang sedang izin/cuti disetujui hari ini.'
                  : 'Tidak ada karyawan izin/cuti yang cocok dengan pencarian.'}
              </p>
            ) : (
              filteredOnLeave.map((row) => (
                <div
                  key={row.employeeId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-secondary/35"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">{row.employeeName}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {row.employeeCode} · {row.departmentName} ·{' '}
                      {LEAVE_TYPE_LABEL[row.leave.leave_type]} ({formatDateID(row.leave.start_date)}{' '}
                      – {formatDateID(row.leave.end_date)})
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <StatusChip label="Disetujui" tone="info" variant="subtle" />
                    <Link
                      to="/admin/leaves?status=approved"
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                    >
                      <span>Detail</span>
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              ))
            )
          ) : null}

          {activeTab === 'present' ? (
            filteredPresent.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                {classified.present.length === 0
                  ? 'Belum ada karyawan yang tercatat check-in hari ini.'
                  : 'Tidak ada karyawan hadir yang cocok dengan pencarian.'}
              </p>
            ) : (
              filteredPresent.map((row) => {
                const isLate = row.attendance.late_minutes > 0;
                return (
                  <div
                    key={row.employeeId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-secondary/35"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate">{row.employeeName}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {row.employeeCode} · {row.departmentName} · Masuk{' '}
                        {formatTimeInTimezone(row.attendance.check_in_at, activeTimezone)}
                        {row.attendance.check_out_at
                          ? ` · Pulang ${formatTimeInTimezone(row.attendance.check_out_at, activeTimezone)}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <StatusChip
                        label={
                          isLate ? `Terlambat ${row.attendance.late_minutes} mnt` : 'Tepat waktu'
                        }
                        tone={isLate ? 'warning' : 'success'}
                        variant={isLate ? 'badge' : 'subtle'}
                      />
                      <Link
                        to={`/admin/attendance?date=${todayIso}&status=${isLate ? 'late' : 'present'}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                      >
                        <span>Absensi</span>
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                );
              })
            )
          ) : null}
        </div>
      )}
    </section>
  );
}
