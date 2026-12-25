import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus berformat YYYY-MM-DD');

export const roleMatrixSchema = z.object({
  role_code: z.string().trim().min(2, 'Kode role minimal 2 karakter').max(40),
  role_name: z.string().trim().min(2, 'Nama role minimal 2 karakter').max(100).optional(),
  description: z.string().trim().max(300).optional(),
  hierarchy_rank: z.coerce.number().int().min(1).max(100).optional(),
  permission_codes: z.array(z.string().trim().min(3)),
});

export const userRoleAssignmentSchema = z
  .object({
    id: z.string().uuid().nullable().optional(),
    profile_id: z.string().uuid('Pilih akun pengguna'),
    role_code: z.string().trim().min(2, 'Pilih role'),
    scope_type: z.enum(['global', 'company', 'business_unit', 'department', 'branch']),
    scope_id: z.string().uuid().nullable().optional(),
    effective_from: isoDate,
    effective_to: z.string().optional().nullable(),
    note: z.string().trim().max(300).optional(),
    is_active: z.boolean().default(true),
  })
  .refine(
    (v) =>
      (v.scope_type === 'global' && !v.scope_id) ||
      (v.scope_type !== 'global' && Boolean(v.scope_id)),
    {
      message: 'Pilih entitas scope organisasi yang sesuai.',
      path: ['scope_id'],
    },
  )
  .refine(
    (v) =>
      !v.effective_to ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v.effective_to) && v.effective_to >= v.effective_from),
    {
      message: 'Tanggal selesai harus >= tanggal mulai.',
      path: ['effective_to'],
    },
  );

export const permissionDelegationSchema = z
  .object({
    delegator_profile_id: z.string().uuid('Pilih pemberi delegasi'),
    delegate_profile_id: z.string().uuid('Pilih penerima delegasi'),
    delegated_permissions: z
      .array(z.string().trim().min(3))
      .min(1, 'Pilih minimal satu izin yang didelegasikan'),
    scope_type: z.enum(['global', 'company', 'business_unit', 'department', 'branch']),
    scope_id: z.string().uuid().nullable().optional(),
    valid_from: z.string().min(10, 'Waktu mulai wajib diisi'),
    valid_until: z.string().min(10, 'Waktu selesai wajib diisi'),
    reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(400),
    allow_sensitive_delegation: z.boolean().default(false),
  })
  .refine((v) => v.delegator_profile_id !== v.delegate_profile_id, {
    message: 'Self-delegation tidak diperbolehkan.',
    path: ['delegate_profile_id'],
  })
  .refine(
    (v) =>
      (v.scope_type === 'global' && !v.scope_id) ||
      (v.scope_type !== 'global' && Boolean(v.scope_id)),
    {
      message: 'Entitas scope wajib dipilih untuk scope non-global.',
      path: ['scope_id'],
    },
  )
  .refine((v) => new Date(v.valid_until).getTime() > new Date(v.valid_from).getTime(), {
    message: 'Waktu berakhir delegasi harus lebih lambat dari waktu mulai.',
    path: ['valid_until'],
  });
