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
    profile_id: z.string().uuid().optional().or(z.literal('')),
    manager_id: z.string().uuid('Atasan langsung tidak valid.').optional().or(z.literal('')),
  })
  .refine(
    (data) => !data.end_date || data.end_date >= data.hire_date,
    {
      message: 'Tanggal selesai tidak boleh sebelum tanggal bergabung.',
      path: ['end_date'],
    },
  );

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
