import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal wajib berformat YYYY-MM-DD');

export const businessUnitSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  code: z.string().trim().min(1, 'Kode wajib diisi').max(24, 'Maksimal 24 karakter'),
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(120, 'Maksimal 120 karakter'),
  description: z.string().trim().max(300).optional(),
  head_employee_id: z.string().uuid().nullable().optional(),
  is_active: z.boolean().default(true),
});

export const branchSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  code: z.string().trim().min(1, 'Kode cabang wajib diisi').max(24),
  name: z.string().trim().min(2, 'Nama cabang minimal 2 karakter').max(120),
  office_location_id: z.string().uuid().nullable().optional(),
  city: z.string().trim().max(80).optional(),
  address: z.string().trim().max(250).optional(),
  timezone: z.string().trim().min(2).max(60).default('Asia/Makassar'),
  is_headquarters: z.boolean().default(false),
  is_active: z.boolean().default(true),
});

export const departmentHierarchySchema = z
  .object({
    id: z.string().uuid().nullable().optional(),
    code: z.string().trim().min(1, 'Kode departemen wajib diisi').max(20),
    name: z.string().trim().min(2, 'Nama departemen minimal 2 karakter').max(100),
    parent_department_id: z.string().uuid().nullable().optional(),
    business_unit_id: z.string().uuid().nullable().optional(),
    branch_id: z.string().uuid().nullable().optional(),
    head_employee_id: z.string().uuid().nullable().optional(),
    is_active: z.boolean().default(true),
  })
  .refine((v) => !v.id || v.parent_department_id !== v.id, {
    message: 'Departemen tidak dapat menjadi induk bagi dirinya sendiri.',
    path: ['parent_department_id'],
  });

export const jobGradeSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  code: z.string().trim().min(1, 'Kode grade wajib diisi').max(24),
  name: z.string().trim().min(2, 'Nama grade minimal 2 karakter').max(100),
  grade_level: z.coerce.number().int().min(1, 'Minimal level 1').max(99, 'Maksimal level 99'),
  description: z.string().trim().max(300).optional(),
  is_active: z.boolean().default(true),
});

export const jobPositionSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  code: z.string().trim().min(1, 'Kode posisi wajib diisi').max(24),
  title: z.string().trim().min(2, 'Nama posisi minimal 2 karakter').max(120),
  department_id: z.string().uuid().nullable().optional(),
  business_unit_id: z.string().uuid().nullable().optional(),
  job_grade_id: z.string().uuid().nullable().optional(),
  employment_classification: z.enum([
    'executive',
    'managerial',
    'specialist',
    'staff',
    'operational',
    'intern',
  ]),
  description: z.string().trim().max(300).optional(),
  is_active: z.boolean().default(true),
});

export const employeeAssignmentSchema = z
  .object({
    employee_id: z.string().uuid('Pilih karyawan terlebih dahulu'),
    assignment_type: z.enum(['primary', 'secondary', 'acting']),
    department_id: z.string().uuid('Pilih departemen'),
    job_position_id: z.string().uuid().nullable().optional(),
    job_grade_id: z.string().uuid().nullable().optional(),
    branch_id: z.string().uuid().nullable().optional(),
    business_unit_id: z.string().uuid().nullable().optional(),
    effective_from: isoDate,
    effective_to: z.string().optional().nullable(),
    allocation_pct: z.coerce.number().int().min(1).max(100),
    note: z.string().trim().max(300).optional(),
    auto_close_previous: z.boolean().default(true),
  })
  .refine(
    (v) =>
      !v.effective_to ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v.effective_to) && v.effective_to >= v.effective_from),
    {
      message: 'Tanggal selesai harus >= tanggal mulai.',
      path: ['effective_to'],
    },
  )
  .refine((v) => v.assignment_type !== 'acting' || Boolean(v.effective_to), {
    message: 'Penugasan acting wajib memiliki tanggal berakhir.',
    path: ['effective_to'],
  });

export const reportingLineSchema = z
  .object({
    id: z.string().uuid().nullable().optional(),
    employee_id: z.string().uuid('Pilih karyawan'),
    manager_employee_id: z.string().uuid('Pilih atasan pelaporan'),
    line_type: z.enum(['solid', 'dotted']),
    department_id: z.string().uuid().nullable().optional(),
    effective_from: isoDate,
    effective_to: z.string().optional().nullable(),
    note: z.string().trim().max(300).optional(),
    is_active: z.boolean().default(true),
    auto_close_previous: z.boolean().default(true),
  })
  .refine((v) => v.employee_id !== v.manager_employee_id, {
    message: 'Karyawan tidak dapat melapor ke dirinya sendiri.',
    path: ['manager_employee_id'],
  })
  .refine(
    (v) =>
      !v.effective_to ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v.effective_to) && v.effective_to >= v.effective_from),
    {
      message: 'Tanggal selesai harus >= tanggal mulai.',
      path: ['effective_to'],
    },
  );
