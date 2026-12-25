import { z } from 'zod';
import { addDaysISO, buildLocalTimestampIso } from '@/lib/geo';

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const attendanceCorrectionSchema = z
  .object({
    work_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal absensi wajib diisi.'),
    correction_type: z.enum([
      'missing_checkin',
      'missing_checkout',
      'incorrect_checkin',
      'incorrect_checkout',
      'both_times',
    ]),
    check_in_time: z.string().regex(TIME_REGEX).or(z.literal('')),
    check_out_time: z.string().regex(TIME_REGEX).or(z.literal('')),
    is_overnight_checkout: z.boolean(),
    reason: z
      .string()
      .trim()
      .min(5, 'Alasan koreksi minimal 5 karakter.')
      .max(500, 'Alasan koreksi maksimal 500 karakter.'),
  })
  .refine(
    (d) =>
      (d.correction_type !== 'missing_checkin' &&
        d.correction_type !== 'incorrect_checkin' &&
        d.correction_type !== 'both_times') ||
      TIME_REGEX.test(d.check_in_time),
    {
      message: 'Jam masuk usulan (24 jam HH:mm) wajib diisi.',
      path: ['check_in_time'],
    },
  )
  .refine(
    (d) =>
      (d.correction_type !== 'missing_checkout' &&
        d.correction_type !== 'incorrect_checkout' &&
        d.correction_type !== 'both_times') ||
      TIME_REGEX.test(d.check_out_time),
    {
      message: 'Jam pulang usulan (24 jam HH:mm) wajib diisi.',
      path: ['check_out_time'],
    },
  );

export function buildCorrectionTimestampsWita(input: {
  workDate: string;
  checkInTime: string;
  checkOutTime: string;
  isOvernightCheckout?: boolean;
  timeZone?: string;
}): { proposedCheckInAt: string | null; proposedCheckOutAt: string | null } {
  const tz = input.timeZone && input.timeZone.trim() ? input.timeZone.trim() : 'Asia/Makassar';
  const proposedCheckInAt = TIME_REGEX.test(input.checkInTime)
    ? buildLocalTimestampIso(input.workDate, input.checkInTime, tz)
    : null;

  let proposedCheckOutAt: string | null = null;
  if (TIME_REGEX.test(input.checkOutTime)) {
    const overnight =
      Boolean(input.isOvernightCheckout) ||
      (TIME_REGEX.test(input.checkInTime) && input.checkOutTime < input.checkInTime);
    const outDate = overnight ? addDaysISO(input.workDate, 1) : input.workDate;
    proposedCheckOutAt = buildLocalTimestampIso(outDate, input.checkOutTime, tz);
  }

  return { proposedCheckInAt, proposedCheckOutAt };
}

export const buildCorrectionTimestamps = buildCorrectionTimestampsWita;
