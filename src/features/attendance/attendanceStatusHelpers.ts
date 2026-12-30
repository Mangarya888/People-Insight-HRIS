import type { AttendanceRecord } from '@/types/domain';

export const GPS_WARMUP_DELAY_MS = 2500;

export type AttendanceHistoryStatus = 'hadir' | 'terlambat' | 'belum_pulang' | 'alpa';

export function getAttendanceHistoryStatus(
  row: AttendanceRecord,
  todayIso?: string,
): AttendanceHistoryStatus {
  const rawStatus = (row as { status?: string }).status;
  if (rawStatus === 'absent' || !row.check_in_at) return 'alpa';
  if (!row.check_out_at && todayIso && row.work_date < todayIso) {
    return 'belum_pulang';
  }
  if (row.late_minutes > 0) return 'terlambat';
  return 'hadir';
}

export function getAttendanceStatusBadge(status: AttendanceHistoryStatus) {
  if (status === 'alpa') return { label: 'Alpa', tone: 'danger' as const };
  if (status === 'belum_pulang') return { label: 'Belum Check-out', tone: 'warning' as const };
  if (status === 'terlambat') return { label: 'Terlambat', tone: 'warning' as const };
  return { label: 'Hadir', tone: 'success' as const };
}
