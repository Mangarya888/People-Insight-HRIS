import { z } from 'zod';
import { addDaysISO, buildLocalTimestampIso } from '@/lib/geo';

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const overtimePolicySchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{1,49}$/, 'Kode kebijakan lembur harus huruf kecil/angka/underscore.'),
  name: z.string().trim().min(2, 'Nama kebijakan lembur minimal 2 karakter.').max(100),
  rounding_minutes: z.union([z.literal(1), z.literal(15), z.literal(30)]),
  rounding_mode: z.enum(['floor', 'nearest', 'ceil']),
  min_overtime_minutes: z.number().int().min(0).max(240),
  salary_basis_divisor: z.number().int().min(1).max(500),
  weekday_first_hour_multiplier: z.number().min(1).max(10),
  weekday_subsequent_multiplier: z.number().min(1).max(10),
  holiday_first_hour_multiplier: z.number().min(1).max(10),
  holiday_subsequent_multiplier: z.number().min(1).max(10),
  max_daily_minutes: z.number().int().min(30).max(720),
  max_weekly_minutes: z.number().int().min(30).max(3600),
  is_active: z.boolean(),
});

export const overtimeRequestSchema = z.object({
  work_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal lembur wajib diisi.'),
  start_time: z.string().regex(TIME_REGEX, 'Format jam mulai 24 jam (HH:mm).'),
  end_time: z.string().regex(TIME_REGEX, 'Format jam selesai 24 jam (HH:mm).'),
  is_overnight: z.boolean(),
  reason: z.string().trim().min(5, 'Alasan lembur minimal 5 karakter.').max(500, 'Maksimal 500 karakter.'),
});

/**
 * Convert company-local date + 24h start/end times to ISO offset strings using the active company's timezone.
 * Overnight is automatically supported when end_time <= start_time or isOvernight = true.
 */
export function buildOvertimeTimestampsWita(input: {
  workDate: string;
  startTime: string;
  endTime: string;
  isOvernight?: boolean;
  timeZone?: string;
}): { startAtIso: string; endAtIso: string; estimatedMinutes: number } {
  const tz = input.timeZone && input.timeZone.trim() ? input.timeZone.trim() : 'Asia/Makassar';
  const overnight = Boolean(input.isOvernight) || input.endTime <= input.startTime;
  const startAt = buildLocalTimestampIso(input.workDate, input.startTime, tz);
  const endDate = overnight ? addDaysISO(input.workDate, 1) : input.workDate;
  const endAt = buildLocalTimestampIso(endDate, input.endTime, tz);
  const estimatedMinutes = Math.floor((Date.parse(endAt) - Date.parse(startAt)) / 60_000);
  return { startAtIso: startAt, endAtIso: endAt, estimatedMinutes };
}

export const buildOvertimeTimestamps = buildOvertimeTimestampsWita;
