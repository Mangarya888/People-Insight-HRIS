import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  CalendarOff,
  CheckCircle2,
  ClockAlert,
  Search,
  UserX,
} from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Input } from '@/components/ui/input';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { AttendanceRecord, Employee, LeaveRequest, LeaveType } from '@/types/domain';

export type TodayExceptionTab = 'not_present' | 'late' | 'on_leave' | 'present';

const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  annual_leave: 'Cuti tahunan',
  sick: 'Sakit',
  permission: 'Izin pribadi',
};

export interface ClassifiedAttendanceEntry {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  departmentName: string;
  attendance: AttendanceRecord;
}

export interface ClassifiedLeaveEntry {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  departmentName: string;
  leave: LeaveRequest;
}

export interface TodayAttendanceClassification {
  notCheckedIn: Employee[];
  late: ClassifiedAttendanceEntry[];
  onLeave: ClassifiedLeaveEntry[];
  present: ClassifiedAttendanceEntry[];
}

function classifyTodayAttendance(input: {
  activeEmployees: Employee[];
  todayAttendances: AttendanceRecord[];
  approvedLeavesToday: LeaveRequest[];
}): TodayAttendanceClassification {
  const empById = new Map<string, Employee>();
  for (const emp of input.activeEmployees) {
    if (emp.status === 'active') {
      empById.set(emp.id, emp);
    }
  }

  // Deduplicate today's attendances by employee_id
  const attByEmpId = new Map<string, AttendanceRecord>();
  for (const att of input.todayAttendances) {
    if (!attByEmpId.has(att.employee_id)) {
      attByEmpId.set(att.employee_id, att);
    }
  }

  // Deduplicate approved leaves covering today, excluding employees who already checked in
  const leaveByEmpId = new Map<string, LeaveRequest>();
  for (const lv of input.approvedLeavesToday) {
    if (attByEmpId.has(lv.employee_id)) continue;
    if (!leaveByEmpId.has(lv.employee_id)) {
      leaveByEmpId.set(lv.employee_id, lv);
    }
  }

  const notCheckedIn: Employee[] = [];
  for (const emp of empById.values()) {
    if (!attByEmpId.has(emp.id) && !leaveByEmpId.has(emp.id)) {
      notCheckedIn.push(emp);
    }
  }
  notCheckedIn.sort((a, b) => a.full_name.localeCompare(b.full_name, 'id'));

  const present: ClassifiedAttendanceEntry[] = [];
  const late: ClassifiedAttendanceEntry[] = [];

  for (const [empId, att] of attByEmpId.entries()) {
    if (!empById.has(empId)) continue;
    const emp = empById.get(empId);
    const entry: ClassifiedAttendanceEntry = {
      employeeId: empId,
      employeeName: emp?.full_name ?? att.employee?.full_name ?? '—',
      employeeCode: emp?.employee_code ?? att.employee?.employee_code ?? '—',
      departmentName: emp?.department?.name ?? att.department?.name ?? '—',
      attendance: att,
    };
    present.push(entry);
    if (att.late_minutes > 0) {
      late.push(entry);
    }
  }

  late.sort((a, b) => b.attendance.late_minutes - a.attendance.late_minutes);
  present.sort((a, b) =>
    (b.attendance.check_in_at ?? '').localeCompare(a.attendance.check_in_at ?? ''),
  );

  const onLeave: ClassifiedLeaveEntry[] = [];
  for (const [empId, lv] of leaveByEmpId.entries()) {
    if (!empById.has(empId)) continue;
    const emp = empById.get(empId);
    onLeave.push({
      employeeId: empId,
      employeeName: emp?.full_name ?? lv.employee?.full_name ?? '—',
      employeeCode: emp?.employee_code ?? lv.employee?.employee_code ?? '—',
      departmentName: emp?.department?.name ?? '—',
      leave: lv,
    });
  }
  onLeave.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'id'));

  return { notCheckedIn, late, onLeave, present };
}

interface TodayAttendanceExceptionPanelProps {
  activeEmployees: Employee[];
  todayAttendances: AttendanceRecord[];
  approvedLeavesToday: LeaveRequest[];
  todayIso: string;
  activeTimezone: string;
  loading?: boolean;
}

export function TodayAttendanceExceptionPanel({
  activeEmployees,
  todayAttendances,
  approvedLeavesToday,
  todayIso,
  activeTimezone,
  loading = false,
}: TodayAttendanceExceptionPanelProps) {
  const classified = React.useMemo(
    () =>
      classifyTodayAttendance({
        activeEmployees,
        todayAttendances,
        approvedLeavesToday,
      }),
    [activeEmployees, todayAttendances, approvedLeavesToday],
  );

  const defaultTab: TodayExceptionTab =
    classified.notCheckedIn.length > 0
      ? 'not_present'
      : classified.late.length > 0
        ? 'late'
        : 'present';

  const [activeTab, setActiveTab] = React.useState<TodayExceptionTab>(defaultTab);
  const [searchQuery, setSearchQuery] = React.useState('');
  const userPickedTabRef = React.useRef(false);

  React.useEffect(() => {
    if (!userPickedTabRef.current) {
      setActiveTab(defaultTab);
    }
  }, [defaultTab]);

  const handleSelectTab = (tab: TodayExceptionTab) => {
    userPickedTabRef.current = true;
    setActiveTab(tab);
  };

  const q = searchQuery.trim().toLowerCase();
  const matchesQuery = (name: string, code: string, dept: string) =>
    !q ||
    name.toLowerCase().includes(q) ||
    code.toLowerCase().includes(q) ||
    dept.toLowerCase().includes(q);

  const filteredNotCheckedIn = classified.notCheckedIn.filter((emp) =>
    matchesQuery(emp.full_name, emp.employee_code, emp.department?.name ?? ''),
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
    { id: 'not_present', label: 'Belum Hadir', count: classified.notCheckedIn.length, icon: UserX },
    { id: 'late', label: 'Terlambat', count: classified.late.length, icon: ClockAlert },
    { id: 'on_leave', label: 'Sedang Izin/Cuti', count: classified.onLeave.length, icon: CalendarOff },
    { id: 'present', label: 'Sudah Hadir', count: classified.present.length, icon: CheckCircle2 },
  ];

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
            {formatDateID(todayIso)} · Klasifikasi seluruh karyawan aktif hari ini untuk tindak
            lanjut cepat.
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
        <div className="max-h-[340px] overflow-y-auto divide-y divide-border rounded-lg border border-border">
          {activeTab === 'not_present' ? (
            filteredNotCheckedIn.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                {classified.notCheckedIn.length === 0
                  ? 'Seluruh karyawan aktif sudah check-in atau tercatat izin/cuti hari ini.'
                  : 'Tidak ada karyawan pada tab Belum Hadir yang cocok dengan pencarian.'}
              </p>
            ) : (
              filteredNotCheckedIn.map((emp) => (
                <div
                  key={emp.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-secondary/35"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">{emp.full_name}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {emp.employee_code} · {emp.department?.name ?? '—'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <StatusChip label="Belum check-in" tone="neutral" />
                    <Link
                      to={`/admin/attendance?date=${todayIso}`}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                    >
                      <span>Periksa</span>
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              ))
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
