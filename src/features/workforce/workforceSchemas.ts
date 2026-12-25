import { z } from 'zod';

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const workforcePolicySchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{1,49}$/, 'Kode kebijakan harus huruf kecil/angka/underscore.'),
  name: z.string().trim().min(2, 'Nama kebijakan minimal 2 karakter.').max(100),
  default_grace_minutes: z.number().int().min(0).max(120),
  default_break_minutes: z.number().int().min(0).max(240),
  default_break_is_paid: z.boolean(),
  allow_flexible_shifts: z.boolean(),
  default_flex_window_minutes: z.number().int().min(0).max(240),
  max_daily_overtime_minutes: z.number().int().min(0).max(720),
  max_weekly_overtime_minutes: z.number().int().min(0).max(3600),
  allow_self_correction: z.boolean(),
  correction_window_days: z.number().int().min(1).max(31),
  is_active: z.boolean(),
});

export const shiftSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]{2,30}$/, 'Kode shift harus 2–30 karakter alfanumerik/dash/underscore.'),
    name: z.string().trim().min(2, 'Nama shift minimal 2 karakter.').max(100),
    start_time: z.string().regex(TIME_REGEX, 'Format jam masuk 24 jam (HH:mm).'),
    end_time: z.string().regex(TIME_REGEX, 'Format jam pulang 24 jam (HH:mm).'),
    is_overnight: z.boolean(),
    is_flexible: z.boolean(),
    flex_window_minutes: z.number().int().min(0).max(240),
    break_minutes: z.number().int().min(0).max(240),
    break_is_paid: z.boolean(),
    grace_minutes: z.number().int().min(0).max(120),
    is_active: z.boolean(),
  })
  .refine((d) => !d.is_flexible || d.flex_window_minutes > 0, {
    message: 'Shift fleksibel wajib memiliki jendela fleksibilitas lebih dari 0 menit.',
    path: ['flex_window_minutes'],
  });

export const shiftTemplateSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{2,40}$/, 'Kode template harus 2–40 karakter alfanumerik/dash/underscore.'),
  name: z.string().trim().min(2, 'Nama template minimal 2 karakter.').max(100),
  cycle_days: z.union([z.literal(7), z.literal(14), z.literal(28)]),
  description: z.string().trim().max(300).optional().default(''),
  is_active: z.boolean(),
  slots: z
    .array(
      z
        .object({
          day_offset: z.number().int().min(0).max(27),
          shift_id: z.string().uuid().nullable(),
          is_day_off: z.boolean(),
        })
        .refine((s) => s.is_day_off || Boolean(s.shift_id), {
          message: 'Hari kerja pada slot template wajib memilih shift.',
        }),
    )
    .min(1, 'Tambahkan minimal 1 slot jadwal.'),
});

export const assignScheduleSchema = z
  .object({
    employee_id: z.string().uuid('Pilih karyawan yang valid.'),
    work_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal jadwal wajib diisi.'),
    shift_id: z.string().uuid().nullable(),
    is_day_off: z.boolean(),
    note: z.string().trim().max(300).optional().default(''),
    allow_overwrite: z.boolean(),
  })
  .refine((d) => d.is_day_off || Boolean(d.shift_id), {
    message: 'Pilih shift atau tandai sebagai hari libur.',
    path: ['shift_id'],
  });

export const generateScheduleSchema = z
  .object({
    template_id: z.string().uuid('Pilih template shift.'),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal mulai wajib diisi.'),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal selesai wajib diisi.'),
    employee_id: z.string().uuid().nullable().or(z.literal('')).transform((v) => (v === '' ? null : v)),
    department_id: z.string().uuid().nullable().or(z.literal('')).transform((v) => (v === '' ? null : v)),
    overwrite: z.boolean(),
    note: z.string().trim().max(300).optional().default(''),
  })
  .refine((d) => d.end_date >= d.start_date, {
    message: 'Tanggal selesai harus sama atau setelah tanggal mulai.',
    path: ['end_date'],
  })
  .refine((d) => Boolean(d.employee_id) || Boolean(d.department_id), {
    message: 'Pilih karyawan atau departemen target.',
    path: ['employee_id'],
  });
