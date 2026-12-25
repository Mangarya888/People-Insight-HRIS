import { z } from 'zod';

export const leaveTypeSchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{1,49}$/, 'Kode harus huruf kecil, angka, atau underscore (2–50 karakter).'),
  name: z
    .string()
    .trim()
    .min(2, 'Nama jenis izin minimal 2 karakter.')
    .max(80, 'Nama jenis izin maksimal 80 karakter.'),
  description: z.string().trim().max(300, 'Deskripsi maksimal 300 karakter.').optional().default(''),
  is_paid: z.boolean(),
  deducts_balance: z.boolean(),
  requires_evidence: z.boolean(),
  evidence_required_after_days: z
    .union([z.number().int().min(1).max(30), z.null(), z.literal('')])
    .transform((v) => (v === '' ? null : v)),
  max_days_per_request: z.number().int().min(1, 'Minimal 1 hari.').max(30, 'Maksimal 30 hari.'),
  is_active: z.boolean(),
});

export const policyEligibilitySchema = z.object({
  employment_types: z
    .array(z.enum(['permanent', 'contract', 'intern']))
    .min(1, 'Pilih minimal 1 status kepegawaian.'),
  min_tenure_months: z.number().int().min(0, 'Masa kerja minimal 0 bulan.'),
  department_id: z.string().uuid().nullable().or(z.literal('')).transform((v) => (v === '' ? null : v)),
});

export const leavePolicySchema = z
  .object({
    policy_code: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{1,49}$/, 'Kode kebijakan harus huruf kecil, angka, atau underscore (2–50 karakter).'),
    leave_type_id: z.string().uuid('Pilih jenis izin yang valid.'),
    name: z
      .string()
      .trim()
      .min(2, 'Nama kebijakan minimal 2 karakter.')
      .max(100, 'Nama kebijakan maksimal 100 karakter.'),
    effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal mulai berlaku wajib diisi.'),
    effective_to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal tidak valid.')
      .or(z.literal(''))
      .transform((v) => (v === '' ? null : v)),
    annual_entitlement_days: z.number().min(0, 'Kuota tahunan minimal 0 hari.').max(365),
    accrual_method: z.enum(['none', 'upfront_annual', 'monthly_pro_rata']),
    proration_cutoff_day: z.number().int().min(1).max(28),
    require_full_month_end: z.boolean(),
    rounding_mode: z.enum(['half_up_2dp', 'half_day_floor', 'half_day_nearest']),
    allow_carry_forward: z.boolean(),
    max_carry_forward_days: z.number().min(0).max(365),
    carry_forward_expiry_months: z
      .union([z.number().int().min(1).max(12), z.null(), z.literal('')])
      .transform((v) => (v === '' ? null : v)),
    is_active: z.boolean(),
    eligibilities: z.array(policyEligibilitySchema).min(1, 'Tambahkan minimal 1 aturan kelayakan.'),
  })
  .refine((d) => !d.effective_to || d.effective_to >= d.effective_from, {
    message: 'Tanggal berakhir harus sama atau setelah tanggal mulai berlaku.',
    path: ['effective_to'],
  })
  .refine((d) => d.allow_carry_forward || d.max_carry_forward_days === 0, {
    message: 'Maksimal carry-forward harus 0 jika carry-forward tidak diaktifkan.',
    path: ['max_carry_forward_days'],
  });

export const employeePolicyAssignmentSchema = z
  .object({
    employee_id: z.string().uuid('Pilih karyawan yang valid.'),
    policy_id: z.string().uuid('Pilih versi kebijakan yang valid.'),
    effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal mulai efektif wajib diisi.'),
    effective_to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal tidak valid.')
      .or(z.literal(''))
      .transform((v) => (v === '' ? null : v)),
  })
  .refine((d) => !d.effective_to || d.effective_to >= d.effective_from, {
    message: 'Tanggal berakhir harus sama atau setelah tanggal mulai.',
    path: ['effective_to'],
  });

export const balanceAdjustmentSchema = z.object({
  employee_id: z.string().uuid('Pilih karyawan.'),
  leave_type_id: z.string().uuid('Pilih jenis cuti.'),
  entry_type: z.enum(['opening_balance', 'hr_adjustment']),
  delta_days: z.number().refine((v) => v !== 0, 'Jumlah hari tidak boleh 0.'),
  effective_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal efektif wajib diisi.'),
  expires_at: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal(''))
    .transform((v) => (v === '' ? null : v)),
  note: z.string().trim().min(5, 'Alasan penyesuaian wajib minimal 5 karakter.'),
});

export const reverseDeductionSchema = z.object({
  original_debit_ledger_id: z.string().uuid('Pilih transaksi debit yang valid.'),
  reverse_days: z.number().positive('Jumlah reversal harus lebih dari 0.'),
  note: z.string().trim().min(5, 'Alasan reversal wajib minimal 5 karakter.'),
});
