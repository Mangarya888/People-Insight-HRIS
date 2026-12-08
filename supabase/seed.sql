-- PeopleInsight — Synthetic Business Seed Data (No passwords or auth secrets)
-- Jalankan setelah 0001_g1_foundation.sql pada database dev/demo yang disetujui.

INSERT INTO public.departments (code, name, is_active)
VALUES
  ('ENG', 'Teknologi Informasi', true),
  ('OPS', 'Operasional', true),
  ('FIN', 'Keuangan & SDM', true)
ON CONFLICT (code) DO NOTHING;

-- Catatan:
-- 4 master karyawan dapat dibuat oleh HR melalui UI /admin/employees dan ditautkan ke
-- 4 akun employee yang diprovision oleh pemilik proyek, atau di-seed tanpa profile_id terlebih dahulu.
INSERT INTO public.employees (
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
    'PI-001',
    'Andi Pratama',
    (SELECT id FROM public.departments WHERE code = 'ENG'),
    'Software Engineer',
    '2025-02-03',
    'permanent',
    'active'
  ),
  (
    'PI-002',
    'Siti Rahmawati',
    (SELECT id FROM public.departments WHERE code = 'OPS'),
    'Koordinator Operasional',
    '2025-03-10',
    'permanent',
    'active'
  ),
  (
    'PI-003',
    'Budi Santoso',
    (SELECT id FROM public.departments WHERE code = 'ENG'),
    'Data Analyst',
    '2025-07-01',
    'contract',
    'active'
  ),
  (
    'PI-004',
    'Dewi Lestari',
    (SELECT id FROM public.departments WHERE code = 'FIN'),
    'Staf Administrasi',
    '2026-01-12',
    'intern',
    'active'
  )
ON CONFLICT (employee_code) DO NOTHING;
