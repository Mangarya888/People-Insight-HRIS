-- PeopleInsight — Synthetic Business Seed Data (No passwords or auth secrets)
-- Kompatibel dengan indeks unik per perusahaan (migrasi 0016+):
--   uq_departments_company_code ON public.departments(company_id, upper(code))
--   uq_employees_company_code   ON public.employees(company_id, upper(employee_code))
-- Default company PI-HQ: '00000000-0000-4000-8000-000000000010'::uuid

INSERT INTO public.departments (company_id, code, name, is_active)
VALUES
  ('00000000-0000-4000-8000-000000000010'::uuid, 'ENG', 'Teknologi Informasi', true),
  ('00000000-0000-4000-8000-000000000010'::uuid, 'OPS', 'Operasional', true),
  ('00000000-0000-4000-8000-000000000010'::uuid, 'FIN', 'Keuangan & SDM', true)
ON CONFLICT (company_id, upper(code)) DO NOTHING;

-- Catatan:
-- 4 master karyawan dapat dibuat oleh HR melalui UI /admin/employees dan ditautkan ke
-- 4 akun employee yang diprovision oleh pemilik proyek, atau di-seed tanpa profile_id terlebih dahulu.
INSERT INTO public.employees (
  company_id,
  employee_code,
  full_name,
  department_id,
  position,
  hire_date,
  employment_type,
  status
)
VALUES
  (
    '00000000-0000-4000-8000-000000000010'::uuid,
    'PI-001',
    'Andi Pratama',
    (SELECT id FROM public.departments WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND upper(code) = 'ENG'),
    'Software Engineer',
    '2025-02-03',
    'permanent',
    'active'
  ),
  (
    '00000000-0000-4000-8000-000000000010'::uuid,
    'PI-002',
    'Siti Rahmawati',
    (SELECT id FROM public.departments WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND upper(code) = 'OPS'),
    'Koordinator Operasional',
    '2025-03-10',
    'permanent',
    'active'
  ),
  (
    '00000000-0000-4000-8000-000000000010'::uuid,
    'PI-003',
    'Budi Santoso',
    (SELECT id FROM public.departments WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND upper(code) = 'ENG'),
    'Data Analyst',
    '2025-07-01',
    'contract',
    'active'
  ),
  (
    '00000000-0000-4000-8000-000000000010'::uuid,
    'PI-004',
    'Dewi Lestari',
    (SELECT id FROM public.departments WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid AND upper(code) = 'FIN'),
    'Staf Administrasi',
    '2026-01-12',
    'intern',
    'active'
  )
ON CONFLICT (company_id, upper(employee_code)) DO NOTHING;
