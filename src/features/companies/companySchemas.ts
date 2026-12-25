import { z } from 'zod';

export const companyGroupSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{2,40}$/, 'Kode grup harus 2–40 karakter alfanumerik/underscore/hyphen.'),
  name: z.string().trim().min(2, 'Nama grup minimal 2 karakter.').max(120),
  description: z.string().trim().max(400).optional(),
  is_active: z.boolean().default(true),
});

export const companySchema = z.object({
  group_id: z.string().uuid('Pilih grup perusahaan yang valid.'),
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{2,40}$/, 'Kode perusahaan harus 2–40 karakter alfanumerik.'),
  legal_name: z.string().trim().min(2, 'Nama legal minimal 2 karakter.').max(160),
  display_name: z.string().trim().min(2, 'Nama tampilan minimal 2 karakter.').max(120),
  registration_number_demo: z.string().trim().max(80).optional(),
  tax_id_demo: z.string().trim().max(80).optional(),
  address: z.string().trim().max(250).optional(),
  city: z.string().trim().max(80).optional(),
  logo_url: z.string().trim().max(300).optional(),
  timezone: z.string().trim().min(3, 'Zona waktu wajib diisi.').max(60),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Kode mata uang harus 3 huruf ISO (mis. IDR, SGD, USD).'),
  is_active: z.boolean().default(true),
});

export const companyConfigSchema = z.object({
  employee_code_prefix: z.string().trim().min(1).max(12),
  default_work_start: z.string().regex(/^\d{2}:\d{2}/, 'Format jam masuk HH:MM.'),
  default_work_end: z.string().regex(/^\d{2}:\d{2}/, 'Format jam pulang HH:MM.'),
  default_late_grace_minutes: z.number().int().min(0).max(120),
  allow_cross_dept_assignments: z.boolean(),
  require_finance_overtime_approval: z.boolean(),
  enable_enterprise_approval_engine: z.boolean(),
});

export type CompanyGroupFormValues = z.infer<typeof companyGroupSchema>;
export type CompanyFormValues = z.infer<typeof companySchema>;
export type CompanyConfigFormValues = z.infer<typeof companyConfigSchema>;
