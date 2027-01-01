import { z } from 'zod';

export const approvalStepSchema = z
  .object({
    step_order: z.number().int().min(1).max(20),
    parallel_group_key: z.string().trim().min(1).max(40),
    approval_mode: z.enum(['all', 'any']),
    step_name: z.string().trim().min(2, 'Nama langkah minimal 2 karakter').max(120),
    approver_type: z.enum([
      'solid_manager',
      'department_head',
      'hr',
      'finance',
      'specific_role',
      'specific_employee',
    ]),
    target_role_code: z.string().trim().nullable().optional(),
    target_employee_id: z.string().uuid().nullable().optional(),
    allow_delegation: z.boolean().default(true),
    skip_if_unassigned: z.boolean().default(false),
    sla_hours: z.number().int().min(1, 'SLA minimal 1 jam').max(720, 'SLA maksimal 720 jam'),
    escalation_target: z.enum(['hr', 'finance', 'company_admin', 'super_admin']),
  })
  .superRefine((val, ctx) => {
    if (val.approver_type === 'specific_role' && !val.target_role_code) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Role target wajib dipilih untuk tipe specific_role.',
        path: ['target_role_code'],
      });
    }
    if (val.approver_type === 'specific_employee' && !val.target_employee_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Karyawan target wajib dipilih untuk tipe specific_employee.',
        path: ['target_employee_id'],
      });
    }
  });

export const approvalWorkflowFormSchema = z
  .object({
    workflow_code: z
      .string()
      .trim()
      .regex(
        /^[a-z][a-z0-9_]{1,59}$/,
        'Kode workflow harus huruf kecil, angka, atau underscore (2–60 karakter).',
      ),
    module_type: z.enum(['leave', 'overtime', 'attendance_correction', 'payroll']),
    name: z.string().trim().min(2, 'Nama workflow minimal 2 karakter').max(120),
    description: z.string().trim().max(400).optional(),
    scope_type: z.enum(['global', 'company', 'business_unit', 'department', 'branch']),
    scope_id: z.string().uuid().nullable().optional(),
    effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal efektif tidak valid.'),
    effective_to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    is_active: z.boolean().default(true),
    steps: z.array(approvalStepSchema).min(1, 'Minimal 1 langkah persetujuan wajib ditambahkan.'),
  })
  .superRefine((val, ctx) => {
    if (val.scope_type !== 'global' && !val.scope_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Target scope wajib dipilih untuk scope non-global.',
        path: ['scope_id'],
      });
    }
  });

export type ApprovalWorkflowFormValues = z.infer<typeof approvalWorkflowFormSchema>;
export type ApprovalStepFormValues = z.infer<typeof approvalStepSchema>;

/**
 * Generates a valid lowercase snake_case workflow code (`^[a-z][a-z0-9_]{1,59}$`)
 * from a human-readable Indonesian/English workflow title.
 */
export function slugifyWorkflowCode(name: string, fallbackPrefix = 'wf'): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!normalized) return '';

  const safePrefix = fallbackPrefix.toLowerCase().replace(/[^a-z]/g, '') || 'wf';
  let candidate = /^[a-z]/.test(normalized) ? normalized : `${safePrefix}_${normalized}`;
  if (candidate.length < 2) {
    candidate = `${safePrefix}_${candidate}`;
  }
  candidate = candidate.slice(0, 60).replace(/_+$/g, '');
  if (candidate.length < 2) {
    return `${safePrefix}_custom`;
  }
  return candidate;
}
