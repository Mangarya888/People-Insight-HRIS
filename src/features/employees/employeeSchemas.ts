import { z } from 'zod';

export const departmentSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Kode departemen wajib diisi.')
    .max(20, 'Kode departemen maksimal 20 karakter.'),
  name: z
    .string()
    .trim()
    .min(2, 'Nama departemen minimal 2 karakter.')
    .max(100, 'Nama departemen maksimal 100 karakter.'),
  is_active: z.boolean(),
});

export interface PhoneValidationResult {
  valid: boolean;
  normalized: string | null;
  error?: string;
}

/**
 * Normalizes optional Indonesian / international phone numbers for storage & WhatsApp links.
 * Examples:
 * - "0812-3456-7890" -> "+6281234567890"
 * - "+62 812 3456 7890" -> "+6281234567890"
 * - "6281234567890" -> "+6281234567890"
 * - "+65 8123 4567" -> "+6581234567"
 */
export function validateAndNormalizeOptionalPhone(
  raw: string | null | undefined,
): PhoneValidationResult {
  if (typeof raw !== 'string') {
    return { valid: true, normalized: null };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { valid: true, normalized: null };
  }

  if (!/^\+?[0-9][0-9\s\-()]{6,22}$/.test(trimmed)) {
    return {
      valid: false,
      normalized: null,
      error:
        'Format nomor HP tidak valid. Gunakan 8–15 digit angka (contoh: 0812xxxxxxxx atau +62812xxxxxxxx).',
    };
  }

  const hasLeadingPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    return {
      valid: false,
      normalized: null,
      error: 'Nomor HP harus berisi 8–15 digit angka.',
    };
  }

  let normalized: string;
  if (hasLeadingPlus) {
    normalized = `+${digitsOnly}`;
  } else if (digitsOnly.startsWith('0')) {
    normalized = `+62${digitsOnly.slice(1)}`;
  } else if (digitsOnly.startsWith('62') && digitsOnly.length >= 10) {
    normalized = `+${digitsOnly}`;
  } else {
    normalized = digitsOnly;
  }

  if (normalized.length > 20) {
    return {
      valid: false,
      normalized: null,
      error: 'Nomor HP terlalu panjang (maksimal 20 karakter).',
    };
  }

  return { valid: true, normalized };
}

export function normalizePhoneNumber(raw: string | null | undefined): string | null {
  const res = validateAndNormalizeOptionalPhone(raw);
  return res.valid ? res.normalized : null;
}

export const employeeSchema = z
  .object({
    employee_code: z
      .string()
      .trim()
      .min(2, 'Kode karyawan minimal 2 karakter.')
      .max(30, 'Kode karyawan maksimal 30 karakter.'),
    full_name: z
      .string()
      .trim()
      .min(2, 'Nama lengkap minimal 2 karakter.')
      .max(100, 'Nama lengkap maksimal 100 karakter.'),
    department_id: z.string().uuid('Departemen wajib dipilih.'),
    position: z
      .string()
      .trim()
      .min(2, 'Jabatan minimal 2 karakter.')
      .max(100, 'Jabatan maksimal 100 karakter.'),
    hire_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal bergabung tidak valid.'),
    end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal selesai tidak valid.')
      .optional()
      .or(z.literal('')),
    employment_type: z.enum(['permanent', 'contract', 'intern'], {
      message: 'Jenis kepegawaian tidak valid.',
    }),
    phone: z.string().optional().or(z.literal('')),
    profile_id: z.string().uuid().optional().or(z.literal('')),
    manager_id: z.string().uuid('Atasan langsung tidak valid.').optional().or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.end_date && data.end_date < data.hire_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Tanggal selesai tidak boleh sebelum tanggal bergabung.',
        path: ['end_date'],
      });
    }
    const phoneCheck = validateAndNormalizeOptionalPhone(data.phone);
    if (!phoneCheck.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          phoneCheck.error ??
          'Format nomor HP tidak valid (contoh: 0812xxxxxxxx atau +62812xxxxxxxx).',
        path: ['phone'],
      });
    }
  });

export const changePasswordSchema = z
  .object({
    new_password: z
      .string()
      .min(8, 'Kata sandi baru minimal 8 karakter.')
      .max(128, 'Kata sandi terlalu panjang.'),
    confirm_password: z.string(),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: 'Konfirmasi kata sandi tidak cocok.',
    path: ['confirm_password'],
  });
