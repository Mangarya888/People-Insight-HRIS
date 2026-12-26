-- ============================================================================
-- PeopleInsight HRIS 2.0 — Showcase Demo Seed (2025–2026, Multi-Company)
-- File: supabase/seed_showcase_2025_2026.sql
-- ============================================================================
-- Tujuan:
--   Mengisi data demo realistis 2 tahun penuh (2025–2026) lintas 3 perusahaan
--   dalam 1 grup (GRP-E2E: PI-HQ, PI-JKT, PI-SG) menggunakan operasi set-based
--   cepat dan 100% idempoten untuk Supabase SQL Editor.
--
-- Jaminan Keamanan & Kompatibilitas (Schema-Verified terhadap 0001–0036):
--   1. Tidak mengubah skema, migrasi, maupun auth.users.
--   2. Mempertahankan tautan profile_id akun demo eksisting:
--      admin@peopleinsight.demo serta PI-001..PI-004 (andi/siti/budi/dewi).
--   3. Memberikan akses penuh admin/grup (group_admin + super_admin global)
--      kepada admin@peopleinsight.demo untuk PI-HQ, PI-JKT, dan PI-SG.
--   4. 100% entitas & personel fiktif/sintetis (Strict BOUNDARY-1).
--   5. Periode payroll 2025-01..2025-12 & 2026-01..2026-08 = Final (lengkap
--      dengan payroll_records & payroll_statutory_breakdowns);
--      periode 2026-09..2026-12 dibersihkan agar 0 baris & siap uji manual UI.
--   6. Antrean Pending Des 2026 di PI-HQ (3 Cuti, 2 Koreksi, 2 Lembur) lengkap
--      dengan approval_instances agar badge counter sidebar langsung aktif.
--   7. Sinkronisasi penuh attendance_daily_facts (2025-01-01..2026-12-27) +
--      etl_runs di akhir transaksi agar seluruh grafik Analitik & Group BI fresh.
--   8. 100% DML murni (0 CREATE/ALTER/DROP tabel, tanpa perubahan skema).
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_group_id        uuid;
  v_co_hq           uuid;
  v_co_jkt          uuid;
  v_co_sg           uuid;
  v_admin_uid       uuid;
  v_wf_leave_id     uuid;
  v_wf_ot_id        uuid;
  v_wf_corr_id      uuid;
  v_rec             record;
  v_steps_json      jsonb;
  v_first_step      integer;
  v_first_sla       integer;
  v_inst_id         uuid;
  v_req_profile_id  uuid;
  v_etl_start       timestamptz := clock_timestamp();
  v_fact_rows       integer;
  v_etl_dur_ms      integer;
BEGIN
  -- ==========================================================================
  -- 0. VALIDASI PRASYARAT SKEMA & IDENTIFIKASI AKUN ADMIN EKSISTING
  -- ==========================================================================
  IF to_regclass('public.companies') IS NULL
     OR to_regclass('public.payroll_statutory_breakdowns') IS NULL
     OR to_regclass('public.employee_contracts') IS NULL THEN
    RAISE EXCEPTION 'SCHEMA_PREREQUISITE_MISSING: Jalankan migrasi 0001–0036 terlebih dahulu.';
  END IF;

  SELECT u.id INTO v_admin_uid
  FROM auth.users u
  WHERE lower(u.email) = 'admin@peopleinsight.demo'
  LIMIT 1;

  IF v_admin_uid IS NULL THEN
    SELECT p.id INTO v_admin_uid
    FROM public.profiles p
    WHERE p.role = 'admin'
    ORDER BY p.created_at ASC
    LIMIT 1;
  END IF;

  -- Pastikan baris profile untuk admin@peopleinsight.demo ada bila user auth ditemukan
  IF v_admin_uid IS NOT NULL THEN
    INSERT INTO public.profiles (id, role)
    VALUES (v_admin_uid, 'admin')
    ON CONFLICT (id) DO UPDATE SET role = 'admin';
  END IF;

  -- ==========================================================================
  -- 1. GRUP & 3 PERUSAHAAN (GRP-E2E: PI-HQ, PI-JKT, PI-SG)
  -- ==========================================================================
  INSERT INTO public.company_groups (code, name, description, is_active, created_by)
  VALUES (
    'GRP-E2E',
    'PeopleInsight Enterprise Group',
    'Grup perusahaan multi-entitas regional untuk operasional SDM dan analitik.',
    true,
    v_admin_uid
  )
  ON CONFLICT (code) DO UPDATE
  SET
    name        = EXCLUDED.name,
    description = EXCLUDED.description,
    is_active   = true
  RETURNING id INTO v_group_id;

  -- 1a. PI-HQ (pertahankan ID default 00000000-0000-4000-8000-000000000010 bila sudah ada)
  SELECT id INTO v_co_hq FROM public.companies WHERE code = 'PI-HQ' LIMIT 1;
  IF v_co_hq IS NULL THEN
    INSERT INTO public.companies (
      id, group_id, code, legal_name, display_name,
      registration_number_demo, tax_id_demo, address, city,
      timezone, currency, is_active, is_default, created_by
    )
    VALUES (
      '00000000-0000-4000-8000-000000000010'::uuid,
      v_group_id,
      'PI-HQ',
      'PT PeopleInsight Nusantara',
      'PeopleInsight HQ',
      'NIB-SIM-0010',
      'NPWP-SIM-0010',
      'Jl. Jenderal Sudirman No. 18',
      'Makassar',
      'Asia/Makassar',
      'IDR',
      true,
      true,
      v_admin_uid
    )
    RETURNING id INTO v_co_hq;
  ELSE
    UPDATE public.companies
    SET
      group_id     = v_group_id,
      legal_name   = 'PT PeopleInsight Nusantara',
      display_name = 'PeopleInsight HQ',
      address      = 'Jl. Jenderal Sudirman No. 18',
      city         = 'Makassar',
      timezone     = 'Asia/Makassar',
      currency     = 'IDR',
      is_active    = true,
      is_default   = true
    WHERE id = v_co_hq;
  END IF;

  -- 1b. PI-JKT
  INSERT INTO public.companies (
    group_id, code, legal_name, display_name,
    registration_number_demo, tax_id_demo, address, city,
    timezone, currency, is_active, is_default, created_by
  )
  VALUES (
    v_group_id,
    'PI-JKT',
    'PT PeopleInsight Cabang Jakarta',
    'PeopleInsight Jakarta Branch',
    'NIB-SIM-0020',
    'NPWP-SIM-0020',
    'Jl. HR Rasuna Said Kav. 22',
    'Jakarta',
    'Asia/Jakarta',
    'IDR',
    true,
    false,
    v_admin_uid
  )
  ON CONFLICT (code) DO UPDATE
  SET
    group_id     = v_group_id,
    legal_name   = EXCLUDED.legal_name,
    display_name = EXCLUDED.display_name,
    address      = EXCLUDED.address,
    city         = EXCLUDED.city,
    timezone     = 'Asia/Jakarta',
    currency     = 'IDR',
    is_active    = true
  RETURNING id INTO v_co_jkt;

  -- 1c. PI-SG
  INSERT INTO public.companies (
    group_id, code, legal_name, display_name,
    registration_number_demo, tax_id_demo, address, city,
    timezone, currency, is_active, is_default, created_by
  )
  VALUES (
    v_group_id,
    'PI-SG',
    'PeopleInsight Regional Pte. Ltd.',
    'PeopleInsight Singapore',
    'UEN-SIM-0030',
    'TAX-SIM-0030',
    '10 Marina Boulevard Tower 2',
    'Singapore',
    'Asia/Singapore',
    'SGD',
    true,
    false,
    v_admin_uid
  )
  ON CONFLICT (code) DO UPDATE
  SET
    group_id     = v_group_id,
    legal_name   = EXCLUDED.legal_name,
    display_name = EXCLUDED.display_name,
    address      = EXCLUDED.address,
    city         = EXCLUDED.city,
    timezone     = 'Asia/Singapore',
    currency     = 'SGD',
    is_active    = true
  RETURNING id INTO v_co_sg;

  -- Sinkronkan group_id seluruh persons di 3 perusahaan ke GRP-E2E
  UPDATE public.persons
  SET group_id = v_group_id
  WHERE company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND group_id IS DISTINCT FROM v_group_id;

  -- Konfigurasi perusahaan (company_configs)
  INSERT INTO public.company_configs (
    company_id, employee_code_prefix, default_work_start, default_work_end,
    default_late_grace_minutes, allow_cross_dept_assignments,
    require_finance_overtime_approval, enable_enterprise_approval_engine
  )
  VALUES
    (v_co_hq,  'PI-',   '08:00', '17:00', 0, true, false, true),
    (v_co_jkt, 'PIJ-',  '08:00', '17:00', 0, true, false, true),
    (v_co_sg,  'PISG-', '09:00', '18:00', 0, true, false, true)
  ON CONFLICT (company_id) DO UPDATE
  SET
    employee_code_prefix              = EXCLUDED.employee_code_prefix,
    default_work_start                = EXCLUDED.default_work_start,
    default_work_end                  = EXCLUDED.default_work_end,
    enable_enterprise_approval_engine = true;

  -- ==========================================================================
  -- 2. HAK AKSES PENUH ADMIN KE 3 PERUSAHAAN (GROUP_ADMIN + SUPER_ADMIN GLOBAL)
  -- ==========================================================================
  IF v_admin_uid IS NOT NULL THEN
    INSERT INTO public.user_company_memberships (
      profile_id, company_id, membership_role, is_default, is_active, revoked_at, revoke_reason, created_by
    )
    VALUES
      (v_admin_uid, v_co_hq,  'group_admin', true,  true, NULL, NULL, v_admin_uid),
      (v_admin_uid, v_co_jkt, 'group_admin', false, true, NULL, NULL, v_admin_uid),
      (v_admin_uid, v_co_sg,  'group_admin', false, true, NULL, NULL, v_admin_uid)
    ON CONFLICT (profile_id, company_id) DO UPDATE
    SET
      membership_role = 'group_admin',
      is_active       = true,
      revoked_at      = NULL,
      revoke_reason   = NULL;

    -- Pastikan active_company_id admin mengarah ke entitas valid (default PI-HQ)
    UPDATE public.profiles
    SET active_company_id = v_co_hq
    WHERE id = v_admin_uid
      AND (active_company_id IS NULL OR active_company_id NOT IN (v_co_hq, v_co_jkt, v_co_sg));

    -- Pastikan peran global super_admin aktif untuk admin@peopleinsight.demo (idempoten, anti-overlap)
    INSERT INTO public.user_role_assignments (
      profile_id, role_id, scope_type, scope_id, company_id,
      effective_from, effective_to, assigned_by, note, is_active
    )
    SELECT
      v_admin_uid,
      r.id,
      'global',
      NULL,
      NULL,
      '2025-01-01'::date,
      NULL,
      v_admin_uid,
      'Akses penuh multi-perusahaan untuk showcase GRP-E2E',
      true
    FROM public.roles r
    WHERE r.code = 'super_admin'
      AND NOT EXISTS (
        SELECT 1
        FROM public.user_role_assignments ura
        WHERE ura.profile_id = v_admin_uid
          AND ura.role_id = r.id
          AND ura.scope_type = 'global'
          AND ura.is_active = true
      );
  END IF;

  -- ==========================================================================
  -- 3. LOKASI KANTOR, DEPARTEMEN, & KEBIJAKAN STANDAR PER PERUSAHAAN
  -- ==========================================================================
  INSERT INTO public.office_locations (
    company_id, name, latitude, longitude, radius_m,
    work_start, work_end, late_grace_minutes, is_active
  )
  VALUES
    (v_co_hq,  'Kantor Pusat Makassar',     -5.147665, 119.432731, 150, '08:00:00', '17:00:00', 0, true),
    (v_co_jkt, 'Kantor Cabang Jakarta',     -6.208763, 106.845599, 150, '08:00:00', '17:00:00', 0, true),
    (v_co_sg,  'Singapore Regional Office',  1.283333, 103.851667, 150, '09:00:00', '18:00:00', 0, true)
  ON CONFLICT (company_id) WHERE is_active = true DO UPDATE
  SET
    work_start         = EXCLUDED.work_start,
    work_end           = EXCLUDED.work_end,
    late_grace_minutes = EXCLUDED.late_grace_minutes;

  -- 9 Departemen: PI-HQ (4), PI-JKT (3), PI-SG (2)
  INSERT INTO public.departments (company_id, code, name, is_active)
  VALUES
    (v_co_hq,  'ENG',  'Engineering',         true),
    (v_co_hq,  'OPS',  'Operations',          true),
    (v_co_hq,  'FIN',  'Finance',             true),
    (v_co_hq,  'HR',   'Human Resources',     true),
    (v_co_jkt, 'ENG',  'Engineering',         true),
    (v_co_jkt, 'PRD',  'Product',             true),
    (v_co_jkt, 'OPS',  'Operations',          true),
    (v_co_sg,  'ENG',  'Engineering',         true),
    (v_co_sg,  'ROPS', 'Regional Operations', true)
  ON CONFLICT (company_id, upper(code)) DO UPDATE
  SET
    name      = EXCLUDED.name,
    is_active = true;

  -- Jenis cuti standar per perusahaan
  INSERT INTO public.leave_types (
    company_id, code, name, description,
    is_paid, deducts_balance, requires_evidence,
    max_days_per_request, is_system, is_active
  )
  SELECT
    c.id, v.code, v.name, v.description,
    v.is_paid, v.deducts_balance, v.requires_evidence,
    30, true, true
  FROM (VALUES (v_co_hq), (v_co_jkt), (v_co_sg)) AS c(id)
  CROSS JOIN (
    VALUES
      ('annual_leave', 'Cuti Tahunan', 'Cuti tahunan berkuota sesuai kebijakan perusahaan.', true, true,  false),
      ('sick',         'Sakit',        'Izin tidak masuk karena sakit.',                    true, false, true),
      ('permission',   'Izin Pribadi', 'Izin keperluan pribadi atau mendesak.',             true, false, false)
  ) AS v(code, name, description, is_paid, deducts_balance, requires_evidence)
  ON CONFLICT (company_id, code) DO NOTHING;

  -- Kebijakan cuti tahunan v1 per perusahaan (12 hari/tahun, carry-forward maks 5 hari)
  INSERT INTO public.leave_policies (
    company_id, policy_code, version, leave_type_id, name,
    effective_from, effective_to, annual_entitlement_days, accrual_method,
    proration_cutoff_day, require_full_month_end, rounding_mode,
    allow_carry_forward, max_carry_forward_days, carry_forward_expiry_months,
    allow_negative_balance, is_active, created_by
  )
  SELECT
    lt.company_id,
    'annual_std',
    1,
    lt.id,
    'Kebijakan Cuti Tahunan Standar',
    '2025-01-01'::date,
    NULL,
    12.00,
    'upfront_annual',
    15,
    true,
    'half_up_2dp',
    true,
    5.00,
    6,
    false,
    true,
    v_admin_uid
  FROM public.leave_types lt
  WHERE lt.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND lt.code = 'annual_leave'
    AND NOT EXISTS (
      SELECT 1
      FROM public.leave_policies lp
      WHERE lp.company_id = lt.company_id
        AND lower(lp.policy_code) = 'annual_std'
        AND lp.version = 1
    );

  -- Kebijakan lembur standar per perusahaan
  INSERT INTO public.overtime_policies (
    company_id, code, name, rounding_minutes, rounding_mode, min_overtime_minutes,
    salary_basis_divisor, weekday_first_hour_multiplier, weekday_subsequent_multiplier,
    holiday_first_hour_multiplier, holiday_subsequent_multiplier,
    max_daily_minutes, max_weekly_minutes, is_active, created_by
  )
  SELECT
    c.id,
    'ot_std_' || lower(replace(c.code, '-', '_')),
    'Kebijakan Lembur Standar ' || c.code,
    15, 'floor', 30, 173, 1.50, 2.00, 2.00, 3.00, 240, 1080, true, v_admin_uid
  FROM public.companies c
  WHERE c.id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND NOT EXISTS (
      SELECT 1 FROM public.overtime_policies op
      WHERE op.company_id = c.id AND op.is_active = true
    );

  -- ==========================================================================
  -- 4. 20 KARYAWAN AKTIF (PI-HQ: 10, PI-JKT: 6, PI-SG: 4) + HIERARKI MANAJER
  -- ==========================================================================
  WITH seed_employees(company_id, emp_code, full_name, dept_code, position, hire_date, employment_type, phone, address, birth_date, emergency_contact, nik_demo) AS (
    VALUES
      -- PI-HQ (10 karyawan; PI-001..PI-004 pertahankan profile_id eksisting)
      (v_co_hq,  'PI-001',   'Andi Pratama',       'ENG',  'Engineering Manager',         '2024-06-01'::date, 'permanent', '0812-4100-0001', 'Jl. Pettarani No. 12, Makassar',        '1991-04-14'::date, 'Rina Pratama (0812-4199-0001)',  '7371011404910001'),
      (v_co_hq,  'PI-002',   'Siti Rahmawati',     'OPS',  'Operations Manager',          '2024-05-01'::date, 'permanent', '0812-4100-0002', 'Jl. Boulevard No. 25, Makassar',        '1990-08-22'::date, 'Hadi Rahmat (0812-4199-0002)',   '7371016208900002'),
      (v_co_hq,  'PI-003',   'Budi Santoso',       'ENG',  'Senior Data Analyst',         '2024-08-01'::date, 'permanent', '0812-4100-0003', 'Jl. Alauddin No. 41, Makassar',         '1994-11-03'::date, 'Dewi Santoso (0812-4199-0003)',  '7371010311940003'),
      (v_co_hq,  'PI-004',   'Dewi Lestari',       'FIN',  'Finance Specialist',          '2024-09-01'::date, 'permanent', '0812-4100-0004', 'Jl. Perintis No. 88, Makassar',         '1996-02-19'::date, 'Arman Lestari (0812-4199-0004)', '7371015902960004'),
      (v_co_hq,  'PI-005',   'Rizky Hidayat',      'ENG',  'Backend Engineer',            '2024-07-15'::date, 'permanent', '0812-4100-0005', 'Jl. Hertasning No. 19, Makassar',       '1995-07-09'::date, 'Nisa Hidayat (0812-4199-0005)',  '7371010907950005'),
      (v_co_hq,  'PI-006',   'Nadia Kusuma',       'ENG',  'Frontend Engineer',           '2024-10-01'::date, 'contract',  '0812-4100-0006', 'Jl. Metro Tanjung No. 7, Makassar',     '1997-05-16'::date, 'Dian Kusuma (0812-4199-0006)',   '7371015605970006'),
      (v_co_hq,  'PI-007',   'Hendra Wijaya',      'FIN',  'Finance Manager',             '2024-03-01'::date, 'permanent', '0812-4100-0007', 'Jl. Ratulangi No. 33, Makassar',        '1988-12-05'::date, 'Sinta Wijaya (0812-4199-0007)',  '7371010512880007'),
      (v_co_hq,  'PI-008',   'Putri Wulandari',    'HR',   'HR Business Partner',         '2024-04-01'::date, 'permanent', '0812-4100-0008', 'Jl. Veteran Selatan No. 54, Makassar',  '1992-09-11'::date, 'Taufik Wulan (0812-4199-0008)',  '7371015109920008'),
      (v_co_hq,  'PI-009',   'Fajar Nugroho',      'OPS',  'Operations Specialist',       '2024-11-01'::date, 'permanent', '0812-4100-0009', 'Jl. Urip Sumoharjo No. 9, Makassar',    '1995-03-27'::date, 'Lina Nugroho (0812-4199-0009)',  '7371012703950009'),
      (v_co_hq,  'PI-010',   'Maya Sari',          'HR',   'People Operations Analyst',   '2024-12-01'::date, 'contract',  '0812-4100-0010', 'Jl. Cendrawasih No. 15, Makassar',      '1998-01-21'::date, 'Agus Sari (0812-4199-0010)',     '7371016101980010'),

      -- PI-JKT (6 karyawan)
      (v_co_jkt, 'PIJ-001',  'Dimas Prasetyo',     'ENG',  'Lead Software Engineer',      '2024-04-01'::date, 'permanent', '0813-2100-0001', 'Jl. Kemang Raya No. 14, Jakarta',       '1990-06-12'::date, 'Nia Prasetyo (0813-2199-0001)',  '3174011206900001'),
      (v_co_jkt, 'PIJ-002',  'Rina Kartika',       'ENG',  'QA Automation Engineer',      '2024-07-01'::date, 'permanent', '0813-2100-0002', 'Jl. Tebet Barat No. 29, Jakarta',       '1994-10-08'::date, 'Bima Kartika (0813-2199-0002)',  '3174014810940002'),
      (v_co_jkt, 'PIJ-003',  'Bagas Mahendra',     'PRD',  'Product Manager',             '2024-05-15'::date, 'permanent', '0813-2100-0003', 'Jl. Senopati No. 40, Jakarta',          '1991-01-25'::date, 'Citra Mahendra (0813-2199-0003)','3174012501910003'),
      (v_co_jkt, 'PIJ-004',  'Ayu Permata',        'PRD',  'Product Designer',            '2024-09-01'::date, 'permanent', '0813-2100-0004', 'Jl. Bintaro Utama No. 6, Jakarta',      '1996-08-17'::date, 'Yoga Permata (0813-2199-0004)',  '3174015708960004'),
      (v_co_jkt, 'PIJ-005',  'Arief Setiawan',     'OPS',  'Branch Operations Lead',      '2024-06-01'::date, 'permanent', '0813-2100-0005', 'Jl. Kelapa Gading No. 51, Jakarta',     '1989-11-30'::date, 'Wati Setiawan (0813-2199-0005)', '3174013011890005'),
      (v_co_jkt, 'PIJ-006',  'Laras Anggraini',    'OPS',  'Operations Coordinator',      '2024-10-15'::date, 'contract',  '0813-2100-0006', 'Jl. Kuningan Timur No. 11, Jakarta',    '1997-04-04'::date, 'Dedi Anggraini (0813-2199-0006)','3174014404970006'),

      -- PI-SG (4 karyawan)
      (v_co_sg,  'PISG-001', 'Daniel Tan',         'ENG',  'Principal Platform Engineer', '2024-04-01'::date, 'permanent', '+65-8100-0001',  '18 Tiong Bahru Rd, Singapore',          '1989-03-18'::date, 'Grace Tan (+65-8199-0001)',      NULL),
      (v_co_sg,  'PISG-002', 'Rachel Lim',         'ENG',  'Cloud Reliability Engineer',  '2024-08-01'::date, 'permanent', '+65-8100-0002',  '42 River Valley Rd, Singapore',         '1993-09-24'::date, 'Kevin Lim (+65-8199-0002)',      NULL),
      (v_co_sg,  'PISG-003', 'Marcus Ong',         'ROPS', 'Regional Operations Manager', '2024-05-01'::date, 'permanent', '+65-8100-0003',  '88 East Coast Rd, Singapore',           '1988-07-11'::date, 'Sharon Ong (+65-8199-0003)',     NULL),
      (v_co_sg,  'PISG-004', 'Chloe Ng',           'ROPS', 'Regional People Specialist',  '2024-10-01'::date, 'permanent', '+65-8100-0004',  '120 Bishan St 12, Singapore',           '1995-12-02'::date, 'Jason Ng (+65-8199-0004)',       NULL)
  )
  INSERT INTO public.employees (
    company_id, employee_code, full_name, department_id, position,
    hire_date, end_date, employment_type, status,
    phone, address, birth_date, emergency_contact, nik_demo
  )
  SELECT
    se.company_id,
    se.emp_code,
    se.full_name,
    d.id,
    se.position,
    se.hire_date,
    NULL,
    se.employment_type,
    'active',
    se.phone,
    se.address,
    se.birth_date,
    se.emergency_contact,
    se.nik_demo
  FROM seed_employees se
  JOIN public.departments d
    ON d.company_id = se.company_id AND upper(d.code) = upper(se.dept_code)
  ON CONFLICT (company_id, upper(employee_code)) DO UPDATE
  SET
    -- profile_id sengaja TIDAK disentuh agar tautan auth.users eksisting 100% aman
    full_name         = EXCLUDED.full_name,
    department_id     = EXCLUDED.department_id,
    position          = EXCLUDED.position,
    hire_date         = LEAST(public.employees.hire_date, EXCLUDED.hire_date),
    end_date          = NULL,
    employment_type   = EXCLUDED.employment_type,
    status            = 'active',
    phone             = COALESCE(public.employees.phone, EXCLUDED.phone),
    address           = COALESCE(public.employees.address, EXCLUDED.address),
    birth_date        = COALESCE(public.employees.birth_date, EXCLUDED.birth_date),
    emergency_contact = COALESCE(public.employees.emergency_contact, EXCLUDED.emergency_contact),
    nik_demo          = COALESCE(public.employees.nik_demo, EXCLUDED.nik_demo);

  -- Jika PI-001..PI-004 belum tertaut ke auth.users demo eksisting (fresh DB), tautkan secara aman
  WITH demo_auth_links(emp_code, email) AS (
    VALUES
      ('PI-001', 'andi@peopleinsight.demo'),
      ('PI-002', 'siti@peopleinsight.demo'),
      ('PI-003', 'budi@peopleinsight.demo'),
      ('PI-004', 'dewi@peopleinsight.demo')
  )
  UPDATE public.employees e
  SET profile_id = u.id
  FROM demo_auth_links dl
  JOIN auth.users u ON lower(u.email) = lower(dl.email)
  JOIN public.profiles p ON p.id = u.id
  WHERE e.company_id = v_co_hq
    AND upper(e.employee_code) = dl.emp_code
    AND e.profile_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.employees e2 WHERE e2.profile_id = u.id);

  -- Hierarki atasan langsung (strictly same-company, anti-siklus)
  WITH mgr_map(company_id, emp_code, mgr_code) AS (
    VALUES
      (v_co_hq,  'PI-003',   'PI-001'),
      (v_co_hq,  'PI-005',   'PI-001'),
      (v_co_hq,  'PI-006',   'PI-001'),
      (v_co_hq,  'PI-004',   'PI-007'),
      (v_co_hq,  'PI-009',   'PI-002'),
      (v_co_hq,  'PI-010',   'PI-008'),
      (v_co_jkt, 'PIJ-002',  'PIJ-001'),
      (v_co_jkt, 'PIJ-004',  'PIJ-003'),
      (v_co_jkt, 'PIJ-006',  'PIJ-005'),
      (v_co_sg,  'PISG-002', 'PISG-001'),
      (v_co_sg,  'PISG-004', 'PISG-003')
  )
  UPDATE public.employees e
  SET manager_id = m.id
  FROM mgr_map mm
  JOIN public.employees m
    ON m.company_id = mm.company_id AND upper(m.employee_code) = mm.mgr_code
  WHERE e.company_id = mm.company_id
    AND upper(e.employee_code) = mm.emp_code
    AND e.id <> m.id;

  -- Pastikan head_employee_id pada departemen terisi (manajer per departemen)
  WITH dept_heads(company_id, dept_code, head_code) AS (
    VALUES
      (v_co_hq,  'ENG',  'PI-001'),
      (v_co_hq,  'OPS',  'PI-002'),
      (v_co_hq,  'FIN',  'PI-007'),
      (v_co_hq,  'HR',   'PI-008'),
      (v_co_jkt, 'ENG',  'PIJ-001'),
      (v_co_jkt, 'PRD',  'PIJ-003'),
      (v_co_jkt, 'OPS',  'PIJ-005'),
      (v_co_sg,  'ENG',  'PISG-001'),
      (v_co_sg,  'ROPS', 'PISG-003')
  )
  UPDATE public.departments d
  SET head_employee_id = e.id
  FROM dept_heads dh
  JOIN public.employees e
    ON e.company_id = dh.company_id AND upper(e.employee_code) = dh.head_code
  WHERE d.company_id = dh.company_id
    AND upper(d.code) = dh.dept_code;

  -- Sinkronkan tanggal mulai kontrak aktif & membership agar mencakup penuh 2025-01-01..2026-12-27
  -- Hanya perluas valid_from mundur bila karyawan hanya memiliki 1 kontrak (anti-overlap ex_emp_contracts_no_overlap)
  UPDATE public.employee_contracts ec
  SET valid_from = LEAST(ec.valid_from, e.hire_date), valid_to = NULL, status = 'active'
  FROM public.employees e
  WHERE ec.employee_id = e.id
    AND e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND e.status = 'active'
    AND ec.status = 'active'
    AND ec.valid_from > e.hire_date
    AND NOT EXISTS (
      SELECT 1 FROM public.employee_contracts ec2
      WHERE ec2.employee_id = ec.employee_id AND ec2.id <> ec.id
    );

  INSERT INTO public.employee_company_memberships (
    employee_id, company_id, is_home_company, effective_from, effective_to, status
  )
  SELECT e.id, e.company_id, true, e.hire_date, NULL, 'active'
  FROM public.employees e
  WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND e.status = 'active'
    AND NOT EXISTS (
      SELECT 1 FROM public.employee_company_memberships m
      WHERE m.employee_id = e.id AND m.company_id = e.company_id
    );

  UPDATE public.employee_company_memberships m
  SET effective_from = LEAST(m.effective_from, e.hire_date), effective_to = NULL, status = 'active'
  FROM public.employees e
  WHERE m.employee_id = e.id
    AND m.company_id = e.company_id
    AND e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND m.effective_from > e.hire_date
    AND NOT EXISTS (
      SELECT 1 FROM public.employee_company_memberships m2
      WHERE m2.employee_id = m.employee_id AND m2.id <> m.id
    );

  -- Pastikan user_company_memberships untuk akun karyawan PI-001..PI-004 aktif di PI-HQ
  INSERT INTO public.user_company_memberships (
    profile_id, company_id, membership_role, is_default, is_active, created_by
  )
  SELECT e.profile_id, e.company_id, 'member', true, true, v_admin_uid
  FROM public.employees e
  WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND e.profile_id IS NOT NULL
  ON CONFLICT (profile_id, company_id) DO UPDATE
  SET is_active = true, revoked_at = NULL, revoke_reason = NULL;

  -- Profil Pajak & Jaminan Sosial Sintetis (ID: PPh 21 TER + BPJS; SG: CPF Sim)
  INSERT INTO public.employee_tax_profiles (
    company_id, employee_id, country_code, ptkp_status, tax_method, has_npwp,
    bpjs_kesehatan_active, bpjs_tk_active, jkk_risk_rate, sg_residency_status, effective_from
  )
  SELECT
    e.company_id,
    e.id,
    CASE WHEN c.currency = 'SGD' THEN 'SG' ELSE 'ID' END,
    CASE upper(e.employee_code)
      WHEN 'PI-001'  THEN 'K/1'
      WHEN 'PI-002'  THEN 'K/0'
      WHEN 'PI-005'  THEN 'K/1'
      WHEN 'PI-007'  THEN 'K/2'
      WHEN 'PI-008'  THEN 'K/0'
      WHEN 'PIJ-001' THEN 'K/1'
      WHEN 'PIJ-003' THEN 'K/2'
      WHEN 'PIJ-005' THEN 'K/1'
      ELSE 'TK/0'
    END,
    'gross',
    true,
    (c.currency <> 'SGD'),
    (c.currency <> 'SGD'),
    0.0024,
    CASE upper(e.employee_code)
      WHEN 'PISG-004' THEN 'pr'
      ELSE 'citizen'
    END,
    '2025-01-01'::date
  FROM public.employees e
  JOIN public.companies c ON c.id = e.company_id
  WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
  ON CONFLICT (employee_id) DO UPDATE
  SET
    country_code          = EXCLUDED.country_code,
    ptkp_status           = EXCLUDED.ptkp_status,
    bpjs_kesehatan_active = EXCLUDED.bpjs_kesehatan_active,
    bpjs_tk_active        = EXCLUDED.bpjs_tk_active,
    sg_residency_status   = EXCLUDED.sg_residency_status,
    effective_from        = LEAST(public.employee_tax_profiles.effective_from, '2025-01-01'::date);

  -- Komponen Gaji Lengkap 2025 (effective 2025-01-01) & 2026 (effective 2026-01-01, kenaikan ~5%)
  WITH salary_grid(company_id, emp_code, base_2025, allow_2025, meal_2025, base_2026, allow_2026, meal_2026) AS (
    VALUES
      -- PI-HQ (IDR)
      (v_co_hq,  'PI-001',   11000000::bigint, 1400000::bigint, 40000::bigint, 11800000::bigint, 1500000::bigint, 45000::bigint),
      (v_co_hq,  'PI-002',    9500000::bigint, 1100000::bigint, 40000::bigint, 10200000::bigint, 1200000::bigint, 45000::bigint),
      (v_co_hq,  'PI-003',    7800000::bigint,  850000::bigint, 35000::bigint,  8300000::bigint,  900000::bigint, 40000::bigint),
      (v_co_hq,  'PI-004',    6200000::bigint,  650000::bigint, 35000::bigint,  6600000::bigint,  700000::bigint, 35000::bigint),
      (v_co_hq,  'PI-005',    8200000::bigint,  900000::bigint, 35000::bigint,  8700000::bigint,  950000::bigint, 40000::bigint),
      (v_co_hq,  'PI-006',    7000000::bigint,  700000::bigint, 35000::bigint,  7400000::bigint,  750000::bigint, 35000::bigint),
      (v_co_hq,  'PI-007',   11500000::bigint, 1500000::bigint, 40000::bigint, 12200000::bigint, 1600000::bigint, 45000::bigint),
      (v_co_hq,  'PI-008',    8800000::bigint, 1000000::bigint, 35000::bigint,  9400000::bigint, 1100000::bigint, 40000::bigint),
      (v_co_hq,  'PI-009',    6000000::bigint,  600000::bigint, 30000::bigint,  6400000::bigint,  650000::bigint, 35000::bigint),
      (v_co_hq,  'PI-010',    5600000::bigint,  550000::bigint, 30000::bigint,  6000000::bigint,  600000::bigint, 35000::bigint),

      -- PI-JKT (IDR)
      (v_co_jkt, 'PIJ-001',  12500000::bigint, 1600000::bigint, 45000::bigint, 13400000::bigint, 1750000::bigint, 50000::bigint),
      (v_co_jkt, 'PIJ-002',   8500000::bigint,  950000::bigint, 40000::bigint,  9100000::bigint, 1000000::bigint, 45000::bigint),
      (v_co_jkt, 'PIJ-003',  11800000::bigint, 1500000::bigint, 45000::bigint, 12600000::bigint, 1600000::bigint, 50000::bigint),
      (v_co_jkt, 'PIJ-004',   8800000::bigint,  950000::bigint, 40000::bigint,  9400000::bigint, 1050000::bigint, 45000::bigint),
      (v_co_jkt, 'PIJ-005',   9800000::bigint, 1100000::bigint, 40000::bigint, 10500000::bigint, 1200000::bigint, 45000::bigint),
      (v_co_jkt, 'PIJ-006',   6800000::bigint,  750000::bigint, 35000::bigint,  7200000::bigint,  800000::bigint, 40000::bigint),

      -- PI-SG (SGD)
      (v_co_sg,  'PISG-001',     6800::bigint,     650::bigint,    20::bigint,     7200::bigint,     700::bigint,    22::bigint),
      (v_co_sg,  'PISG-002',     5600::bigint,     500::bigint,    18::bigint,     5950::bigint,     550::bigint,    20::bigint),
      (v_co_sg,  'PISG-003',     6200::bigint,     600::bigint,    20::bigint,     6600::bigint,     650::bigint,    22::bigint),
      (v_co_sg,  'PISG-004',     4800::bigint,     400::bigint,    16::bigint,     5100::bigint,     450::bigint,    18::bigint)
  ),
  salary_rows AS (
    SELECT e.company_id, e.id AS employee_id, '2025-01-01'::date AS effective_from,
           sg.base_2025 AS base_salary, sg.allow_2025 AS fixed_allowance, sg.meal_2025 AS meal_rate
    FROM salary_grid sg
    JOIN public.employees e ON e.company_id = sg.company_id AND upper(e.employee_code) = sg.emp_code
    UNION ALL
    SELECT e.company_id, e.id AS employee_id, '2026-01-01'::date AS effective_from,
           sg.base_2026 AS base_salary, sg.allow_2026 AS fixed_allowance, sg.meal_2026 AS meal_rate
    FROM salary_grid sg
    JOIN public.employees e ON e.company_id = sg.company_id AND upper(e.employee_code) = sg.emp_code
  )
  INSERT INTO public.salary_components (
    company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate
  )
  SELECT company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate
  FROM salary_rows
  ON CONFLICT (employee_id, effective_from) DO UPDATE
  SET
    base_salary     = EXCLUDED.base_salary,
    fixed_allowance = EXCLUDED.fixed_allowance,
    meal_rate       = EXCLUDED.meal_rate;

  -- ==========================================================================
  -- 5. PENUGASAN KEBIJAKAN CUTI, SALDO LEDGER (2025 & 2026), IZIN/CUTI,
  --    KOREKSI ABSENSI & LEMBUR (APPROVED 2025–NOV 2026 + PENDING DES 2026)
  -- ==========================================================================
  INSERT INTO public.employee_leave_policies (
    company_id, employee_id, leave_type_id, policy_id, effective_from, effective_to, assigned_by
  )
  SELECT
    e.company_id,
    e.id,
    lp.leave_type_id,
    lp.id,
    GREATEST('2025-01-01'::date, lp.effective_from),
    lp.effective_to,
    v_admin_uid
  FROM public.employees e
  JOIN public.leave_policies lp
    ON lp.company_id = e.company_id AND lower(lp.policy_code) = 'annual_std' AND lp.version = 1
  WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND e.status = 'active'
    AND NOT EXISTS (
      SELECT 1 FROM public.employee_leave_policies elp
      WHERE elp.employee_id = e.id AND elp.leave_type_id = lp.leave_type_id
    );

  -- Kredit Saldo Cuti 2025 (+12 hari), 2026 (+12 hari), dan Carry-Forward 2026 (+2 hari permanent)
  -- Guard ganda (idempotency_key + NOT EXISTS per uq_leave_ledger_annual_grant)
  INSERT INTO public.leave_balance_ledger (
    company_id, employee_id, leave_type_id, policy_id, entry_type,
    delta_days, effective_date, expires_at, period_key,
    idempotency_key, payload_hash, note, created_by
  )
  SELECT
    e.company_id,
    e.id,
    lp.leave_type_id,
    lp.id,
    grants.entry_type,
    grants.delta_days,
    grants.effective_date,
    grants.expires_at,
    grants.period_key,
    'showcase:leave_credit:' || e.id::text || ':' || grants.period_key,
    md5('showcase:leave_credit:' || e.id::text || ':' || grants.period_key || ':' || grants.delta_days::text),
    grants.note,
    v_admin_uid
  FROM public.employees e
  JOIN public.leave_policies lp
    ON lp.company_id = e.company_id AND lower(lp.policy_code) = 'annual_std' AND lp.version = 1
  CROSS JOIN (
    VALUES
      ('entitlement_grant', 12.00::numeric(6,2), '2025-01-01'::date, '2025-12-31'::date, '2025',    'Hak cuti tahunan 2025'),
      ('entitlement_grant', 12.00::numeric(6,2), '2026-01-01'::date, '2026-12-31'::date, '2026',    'Hak cuti tahunan 2026'),
      ('carry_forward',      2.00::numeric(6,2), '2026-01-01'::date, '2026-06-30'::date, '2026-CF', 'Sisa cuti dibawa dari 2025')
  ) AS grants(entry_type, delta_days, effective_date, expires_at, period_key, note)
  WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND e.status = 'active'
    AND (grants.entry_type <> 'carry_forward' OR e.employment_type = 'permanent')
    AND NOT EXISTS (
      SELECT 1 FROM public.leave_balance_ledger ex
      WHERE ex.employee_id = e.id
        AND ex.leave_type_id = lp.leave_type_id
        AND ex.entry_type = grants.entry_type
        AND ex.period_key = grants.period_key
    )
  ON CONFLICT (idempotency_key) DO NOTHING;

  -- 5a. Pengajuan Cuti/Izin Approved (tersebar sepanjang 2025 & Jan–Nov 2026, ~100 baris)
  WITH emp_ranked AS (
    SELECT
      e.id AS employee_id,
      e.company_id,
      e.employee_code,
      e.manager_id,
      ROW_NUMBER() OVER (ORDER BY e.company_id, e.employee_code) AS emp_idx
    FROM public.employees e
    WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND e.status = 'active'
  ),
  -- Setiap karyawan mendapat 5 slot cuti/izin deterministik di 2025–Nov 2026 (hari Senin–Kamis agar 1–2 hari kerja penuh)
  leave_slots(slot_no, base_date, dur_days, leave_code, reason_txt) AS (
    VALUES
      (1, '2025-03-03'::date, 1, 'annual_leave', 'Cuti tahunan keperluan keluarga'),
      (2, '2025-06-09'::date, 2, 'annual_leave', 'Cuti tahunan perjalanan luar kota'),
      (3, '2025-09-15'::date, 1, 'sick',         'Istirahat pemulihan kesehatan dengan surat dokter'),
      (4, '2026-02-09'::date, 1, 'permission',   'Izin keperluan administrasi keluarga'),
      (5, '2026-05-11'::date, 2, 'annual_leave', 'Cuti tahunan terencana semester pertama'),
      (6, '2026-08-10'::date, 1, 'annual_leave', 'Cuti tahunan keperluan pribadi'),
      (7, '2026-10-12'::date, 1, 'sick',         'Izin sakit flu ringan dan pemeriksaan medis')
  ),
  candidate_leaves AS (
    SELECT
      er.company_id,
      er.employee_id,
      er.manager_id,
      lt.id AS leave_type_id,
      lt.code AS leave_type,
      CASE WHEN lt.code = 'annual_leave' THEN lp.id ELSE NULL END AS policy_id,
      CASE WHEN lt.code = 'annual_leave' THEN elp.id ELSE NULL END AS employee_leave_policy_id,
      -- Geser tanggal secara deterministik per karyawan dalam bulan tersebut (hindari akhir pekan)
      (
        CASE EXTRACT(ISODOW FROM (ls.base_date + ((er.emp_idx * 3 + ls.slot_no) % 14)::integer))
          WHEN 6 THEN (ls.base_date + ((er.emp_idx * 3 + ls.slot_no) % 14)::integer + 2)
          WHEN 7 THEN (ls.base_date + ((er.emp_idx * 3 + ls.slot_no) % 14)::integer + 1)
          WHEN 5 THEN (ls.base_date + ((er.emp_idx * 3 + ls.slot_no) % 14)::integer - 1)
          ELSE (ls.base_date + ((er.emp_idx * 3 + ls.slot_no) % 14)::integer)
        END
      )::date AS start_date,
      ls.dur_days,
      ls.reason_txt
    FROM emp_ranked er
    JOIN leave_slots ls
      -- Beri variasi: tidak semua karyawan mengambil setiap slot (total ~100 pengajuan realistis)
      ON ((er.emp_idx + ls.slot_no) % 3 <> 0 OR ls.slot_no IN (2, 5))
    JOIN public.leave_types lt
      ON lt.company_id = er.company_id AND lt.code = ls.leave_code
    LEFT JOIN public.leave_policies lp
      ON lp.company_id = er.company_id AND lower(lp.policy_code) = 'annual_std' AND lp.version = 1
    LEFT JOIN public.employee_leave_policies elp
      ON elp.employee_id = er.employee_id AND elp.leave_type_id = lt.id
  )
  INSERT INTO public.leave_requests (
    company_id, employee_id, leave_type, leave_type_id,
    policy_id, employee_leave_policy_id,
    start_date, end_date, deducted_working_days,
    reason, status, approval_stage, assigned_manager_id,
    reviewed_by, reviewed_at, review_note
  )
  SELECT
    cl.company_id,
    cl.employee_id,
    cl.leave_type,
    cl.leave_type_id,
    cl.policy_id,
    cl.employee_leave_policy_id,
    cl.start_date,
    (cl.start_date + (cl.dur_days - 1))::date,
    cl.dur_days::numeric(6,2),
    cl.reason_txt,
    'approved',
    'completed',
    cl.manager_id,
    v_admin_uid,
    (cl.start_date - 2)::timestamptz + interval '10 hours',
    'Disetujui sesuai kebijakan perusahaan.'
  FROM candidate_leaves cl
  WHERE NOT EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = cl.employee_id
      AND lr.start_date <= (cl.start_date + (cl.dur_days - 1))::date
      AND lr.end_date >= cl.start_date
  );

  -- Sinkronkan potongan ledger + alokasi untuk cuti tahunan yang disetujui (idempoten)
  INSERT INTO public.leave_balance_ledger (
    company_id, employee_id, leave_type_id, policy_id, leave_request_id,
    entry_type, delta_days, effective_date, period_key,
    idempotency_key, payload_hash, note, created_by
  )
  SELECT
    lr.company_id,
    lr.employee_id,
    lr.leave_type_id,
    lr.policy_id,
    lr.id,
    'approved_deduction',
    -GREATEST(1, COALESCE(lr.deducted_working_days, (lr.end_date - lr.start_date + 1)::numeric(6,2))),
    lr.start_date,
    EXTRACT(YEAR FROM lr.start_date)::text,
    'showcase:leave_debit:' || lr.id::text,
    md5('showcase:leave_debit:' || lr.id::text),
    'Pemotongan saldo cuti tahunan disetujui (' || lr.start_date::text || ')',
    v_admin_uid
  FROM public.leave_requests lr
  WHERE lr.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND lr.leave_type = 'annual_leave'
    AND lr.status = 'approved'
    AND lr.start_date BETWEEN '2025-01-01'::date AND '2026-11-30'::date
    AND NOT EXISTS (
      SELECT 1 FROM public.leave_balance_ledger l
      WHERE l.leave_request_id = lr.id AND l.entry_type = 'approved_deduction'
    )
  ON CONFLICT (idempotency_key) DO NOTHING;

  WITH pending_debits AS (
    SELECT
      d.id,
      d.employee_id,
      d.leave_type_id,
      d.effective_date,
      ABS(d.delta_days) AS debit_days,
      SUM(ABS(d.delta_days)) OVER (
        PARTITION BY d.employee_id, d.leave_type_id, EXTRACT(YEAR FROM d.effective_date)
        ORDER BY d.effective_date, d.id
      ) AS cum_debit_days
    FROM public.leave_balance_ledger d
    WHERE d.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND d.entry_type = 'approved_deduction'
      AND d.idempotency_key LIKE 'showcase:leave_debit:%'
      AND NOT EXISTS (
        SELECT 1 FROM public.leave_balance_allocations a
        WHERE a.debit_ledger_id = d.id
      )
  )
  INSERT INTO public.leave_balance_allocations (
    employee_id, leave_type_id, debit_ledger_id, credit_ledger_id,
    allocation_effective_date, allocated_days
  )
  SELECT
    pd.employee_id,
    pd.leave_type_id,
    pd.id,
    cr.id,
    pd.effective_date,
    pd.debit_days
  FROM pending_debits pd
  JOIN LATERAL (
    SELECT c.id
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = pd.employee_id
      AND c.leave_type_id = pd.leave_type_id
      AND c.entry_type = 'entitlement_grant'
      AND c.effective_date <= pd.effective_date
      AND (c.expires_at IS NULL OR pd.effective_date <= c.expires_at)
      AND public.get_lot_remaining_days(c.id) >= pd.cum_debit_days
    ORDER BY (c.idempotency_key LIKE 'showcase:leave_credit:%') DESC, c.effective_date ASC
    LIMIT 1
  ) cr ON true;

  -- 5b. Pengajuan Lembur Approved (2025 & Jan–Nov 2026, ~120 baris)
  WITH emp_sal AS (
    SELECT
      e.id AS employee_id,
      e.company_id,
      e.employee_code,
      e.manager_id,
      c.timezone,
      c.currency,
      op.id AS policy_id,
      ROW_NUMBER() OVER (ORDER BY e.company_id, e.employee_code) AS emp_idx
    FROM public.employees e
    JOIN public.companies c ON c.id = e.company_id
    LEFT JOIN LATERAL (
      SELECT id FROM public.overtime_policies op2
      WHERE op2.company_id = e.company_id AND op2.is_active = true
      ORDER BY op2.created_at ASC LIMIT 1
    ) op ON true
    WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND e.status = 'active'
  ),
  ot_months AS (
    SELECT m::date AS month_start, ROW_NUMBER() OVER (ORDER BY m) AS m_idx
    FROM generate_series('2025-01-01'::date, '2026-11-01'::date, interval '1 month') AS m
  ),
  candidate_ot AS (
    SELECT
      es.company_id,
      es.employee_id,
      es.manager_id,
      es.policy_id,
      es.timezone,
      -- Pilih 1 hari kerja deterministik di pertengahan bulan untuk sebagian karyawan
      (
        CASE EXTRACT(ISODOW FROM (om.month_start + (7 + ((es.emp_idx * 5 + om.m_idx * 3) % 12))::integer))
          WHEN 6 THEN (om.month_start + (7 + ((es.emp_idx * 5 + om.m_idx * 3) % 12))::integer + 2)
          WHEN 7 THEN (om.month_start + (7 + ((es.emp_idx * 5 + om.m_idx * 3) % 12))::integer + 1)
          ELSE (om.month_start + (7 + ((es.emp_idx * 5 + om.m_idx * 3) % 12))::integer)
        END
      )::date AS work_date,
      CASE ((es.emp_idx + om.m_idx) % 3)
        WHEN 0 THEN 90
        WHEN 1 THEN 120
        ELSE 150
      END AS ot_minutes,
      CASE WHEN es.timezone = 'Asia/Singapore' THEN '18:30:00' ELSE '17:30:00' END AS start_clock,
      COALESCE((
        SELECT sc.base_salary
        FROM public.salary_components sc
        WHERE sc.employee_id = es.employee_id AND sc.effective_from <= om.month_start
        ORDER BY sc.effective_from DESC LIMIT 1
      ), 6000000) AS base_sal,
      CASE ((es.emp_idx + om.m_idx) % 4)
        WHEN 0 THEN 'Penyelesaian rilis fitur dan verifikasi akhir produksi'
        WHEN 1 THEN 'Rekonsiliasi laporan operasional akhir periode'
        WHEN 2 THEN 'Pemeliharaan sistem dan migrasi data terjadwal'
        ELSE 'Dukungan audit internal serta penyusunan dokumentasi tim'
      END AS reason_txt
    FROM emp_sal es
    CROSS JOIN ot_months om
    WHERE ((es.emp_idx + om.m_idx) % 4) = 0
  )
  INSERT INTO public.overtime_requests (
    company_id, employee_id, work_date,
    requested_start_at, requested_end_at, estimated_minutes,
    reason, status, assigned_manager_id, approval_stage,
    reviewed_by, reviewed_at, review_note, policy_id,
    is_holiday_rate, actual_verified_minutes, approved_minutes,
    hourly_rate_snapshot, calculated_amount, is_locked_in_payroll
  )
  SELECT
    co.company_id,
    co.employee_id,
    co.work_date,
    (co.work_date::text || ' ' || co.start_clock)::timestamp AT TIME ZONE co.timezone,
    ((co.work_date::text || ' ' || co.start_clock)::timestamp + make_interval(mins => co.ot_minutes)) AT TIME ZONE co.timezone,
    co.ot_minutes,
    co.reason_txt,
    'approved',
    co.manager_id,
    'completed',
    v_admin_uid,
    ((co.work_date + 1)::text || ' 10:00:00')::timestamp AT TIME ZONE co.timezone,
    'Diverifikasi dan disetujui HR.',
    co.policy_id,
    false,
    co.ot_minutes,
    co.ot_minutes,
    ROUND(co.base_sal::numeric / 173.0, 2),
    -- Formula lembur hari kerja: jam pertama 1.5x, jam berikutnya 2.0x
    ROUND(
      (co.base_sal::numeric / 173.0) * (
        LEAST(1.0, co.ot_minutes / 60.0) * 1.5
        + GREATEST(0.0, (co.ot_minutes / 60.0) - 1.0) * 2.0
      )
    )::bigint,
    false
  FROM candidate_ot co
  WHERE NOT EXISTS (
    SELECT 1 FROM public.overtime_requests o
    WHERE o.employee_id = co.employee_id
      AND (
        o.work_date = co.work_date
        OR (
          o.status IN ('pending', 'approved')
          AND tstzrange(o.requested_start_at, o.requested_end_at, '[)')
              && tstzrange(
                (co.work_date::text || ' ' || co.start_clock)::timestamp AT TIME ZONE co.timezone,
                ((co.work_date::text || ' ' || co.start_clock)::timestamp + make_interval(mins => co.ot_minutes)) AT TIME ZONE co.timezone,
                '[)'
              )
        )
      )
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = co.employee_id
      AND lr.status = 'approved'
      AND co.work_date BETWEEN lr.start_date AND lr.end_date
  );

  -- 5c. Koreksi Absensi Approved (2025 & Jan–Nov 2026, ~45 baris)
  WITH emp_list AS (
    SELECT
      e.id AS employee_id,
      e.company_id,
      e.manager_id,
      c.timezone,
      ROW_NUMBER() OVER (ORDER BY e.company_id, e.employee_code) AS emp_idx
    FROM public.employees e
    JOIN public.companies c ON c.id = e.company_id
    WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND e.status = 'active'
  ),
  corr_slots(slot_no, base_date, corr_type, reason_txt) AS (
    VALUES
      (1, '2025-04-07'::date, 'missing_checkout',  'Lupa melakukan check-out setelah rapat evaluasi proyek'),
      (2, '2025-10-06'::date, 'incorrect_checkin', 'Kendala jaringan lokasi kantor saat check-in pagi'),
      (3, '2026-03-09'::date, 'missing_checkout',  'Perangkat kehabisan daya menjelang jam pulang'),
      (4, '2026-07-06'::date, 'incorrect_checkin', 'Penyesuaian jam masuk pasca kunjungan lapangan pagi')
  ),
  candidate_corr AS (
    SELECT
      el.company_id,
      el.employee_id,
      el.manager_id,
      el.timezone,
      (
        CASE EXTRACT(ISODOW FROM (cs.base_date + ((el.emp_idx * 2 + cs.slot_no) % 10)::integer))
          WHEN 6 THEN (cs.base_date + ((el.emp_idx * 2 + cs.slot_no) % 10)::integer + 2)
          WHEN 7 THEN (cs.base_date + ((el.emp_idx * 2 + cs.slot_no) % 10)::integer + 1)
          ELSE (cs.base_date + ((el.emp_idx * 2 + cs.slot_no) % 10)::integer)
        END
      )::date AS work_date,
      cs.corr_type,
      cs.reason_txt,
      CASE WHEN el.timezone = 'Asia/Singapore' THEN '09:00:00' ELSE '08:00:00' END AS in_clock,
      CASE WHEN el.timezone = 'Asia/Singapore' THEN '18:05:00' ELSE '17:05:00' END AS out_clock
    FROM emp_list el
    JOIN corr_slots cs ON ((el.emp_idx + cs.slot_no) % 2 = 0)
  )
  INSERT INTO public.attendance_correction_requests (
    company_id, employee_id, work_date, correction_type,
    proposed_check_in_at, proposed_check_out_at,
    reason, status, assigned_manager_id, approval_stage,
    reviewed_by, reviewed_at, review_note, applied_at
  )
  SELECT
    cc.company_id,
    cc.employee_id,
    cc.work_date,
    cc.corr_type,
    CASE WHEN cc.corr_type IN ('missing_checkin', 'incorrect_checkin', 'both_times')
         THEN (cc.work_date::text || ' ' || cc.in_clock)::timestamp AT TIME ZONE cc.timezone
         ELSE NULL END,
    CASE WHEN cc.corr_type IN ('missing_checkout', 'incorrect_checkout', 'both_times')
         THEN (cc.work_date::text || ' ' || cc.out_clock)::timestamp AT TIME ZONE cc.timezone
         ELSE NULL END,
    cc.reason_txt,
    'approved',
    cc.manager_id,
    'completed',
    v_admin_uid,
    ((cc.work_date + 1)::text || ' 11:00:00')::timestamp AT TIME ZONE cc.timezone,
    'Koreksi absensi disetujui berdasarkan verifikasi kehadiran.',
    ((cc.work_date + 1)::text || ' 11:00:00')::timestamp AT TIME ZONE cc.timezone
  FROM candidate_corr cc
  WHERE NOT EXISTS (
    SELECT 1 FROM public.attendance_correction_requests acr
    WHERE acr.employee_id = cc.employee_id AND acr.work_date = cc.work_date
  );

  -- Bersihkan notifikasi otomatis yang dipicu oleh backfill historis approved (5a–5c)
  -- memakai entity_id deterministik (bukan clock_timestamp() vs now()) agar 0 notifikasi
  -- backfill historis menumpuk belum terbaca pada akun karyawan demo (DML murni).
  DELETE FROM public.notifications
  WHERE company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND event_type = 'request_created'
    AND (
      entity_id IN (
        SELECT id FROM public.leave_requests
        WHERE company_id IN (v_co_hq, v_co_jkt, v_co_sg)
          AND status = 'approved'
          AND start_date BETWEEN '2025-01-01'::date AND '2026-11-30'::date
      )
      OR entity_id IN (
        SELECT id FROM public.overtime_requests
        WHERE company_id IN (v_co_hq, v_co_jkt, v_co_sg)
          AND status = 'approved'
          AND work_date BETWEEN '2025-01-01'::date AND '2026-11-30'::date
      )
      OR entity_id IN (
        SELECT id FROM public.attendance_correction_requests
        WHERE company_id IN (v_co_hq, v_co_jkt, v_co_sg)
          AND status = 'approved'
          AND work_date BETWEEN '2025-01-01'::date AND '2026-11-30'::date
      )
    );

  -- 5d. Antrean PENDING Desember 2026 di PI-HQ (3 Cuti, 2 Koreksi, 2 Lembur)
  --     Lengkap dengan approval_instances agar counter badge sidebar & Monitoring aktif!

  -- 3 Pending Leave Requests (PI-002, PI-003, PI-005 — menghindari bentrok izin eksisting PI-001)
  WITH pending_lv(emp_code, leave_code, s_date, e_date, dur_days, reason_txt) AS (
    VALUES
      ('PI-002', 'permission',   '2026-12-29'::date, '2026-12-29'::date, 1, 'Izin pengurusan dokumen kependudukan'),
      ('PI-003', 'annual_leave', '2026-12-30'::date, '2026-12-31'::date, 2, 'Cuti tahunan penutup tahun 2026'),
      ('PI-005', 'annual_leave', '2026-12-28'::date, '2026-12-29'::date, 2, 'Cuti akhir tahun bersama keluarga')
  )
  INSERT INTO public.leave_requests (
    company_id, employee_id, leave_type, leave_type_id,
    policy_id, employee_leave_policy_id,
    start_date, end_date, deducted_working_days,
    reason, status, approval_stage, assigned_manager_id
  )
  SELECT
    v_co_hq,
    e.id,
    lt.code,
    lt.id,
    CASE WHEN lt.code = 'annual_leave' THEN lp.id ELSE NULL END,
    CASE WHEN lt.code = 'annual_leave' THEN elp.id ELSE NULL END,
    pl.s_date,
    pl.e_date,
    pl.dur_days::numeric(6,2),
    pl.reason_txt,
    'pending',
    'hr',
    e.manager_id
  FROM pending_lv pl
  JOIN public.employees e
    ON e.company_id = v_co_hq AND upper(e.employee_code) = pl.emp_code
  JOIN public.leave_types lt
    ON lt.company_id = v_co_hq AND lt.code = pl.leave_code
  LEFT JOIN public.leave_policies lp
    ON lp.company_id = v_co_hq AND lower(lp.policy_code) = 'annual_std' AND lp.version = 1
  LEFT JOIN public.employee_leave_policies elp
    ON elp.employee_id = e.id AND elp.leave_type_id = lt.id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = e.id
      AND lr.start_date = pl.s_date
      AND lr.end_date = pl.e_date
  );

  -- 2 Pending Attendance Corrections (PI-001, PI-004)
  WITH pending_corr(emp_code, w_date, corr_type, in_clock, out_clock, reason_txt) AS (
    VALUES
      ('PI-001', '2026-12-21'::date, 'missing_checkout',  NULL,       '17:15:00', 'Lupa melakukan check-out karena rapat darurat klien'),
      ('PI-004', '2026-12-22'::date, 'incorrect_checkin', '08:00:00', NULL,       'Gangguan koneksi GPS ponsel saat check-in di lobby kantor')
  )
  INSERT INTO public.attendance_correction_requests (
    company_id, employee_id, work_date, correction_type,
    proposed_check_in_at, proposed_check_out_at,
    reason, status, assigned_manager_id, approval_stage
  )
  SELECT
    v_co_hq,
    e.id,
    pc.w_date,
    pc.corr_type,
    CASE WHEN pc.in_clock IS NOT NULL THEN (pc.w_date::text || ' ' || pc.in_clock)::timestamp AT TIME ZONE 'Asia/Makassar' ELSE NULL END,
    CASE WHEN pc.out_clock IS NOT NULL THEN (pc.w_date::text || ' ' || pc.out_clock)::timestamp AT TIME ZONE 'Asia/Makassar' ELSE NULL END,
    pc.reason_txt,
    'pending',
    e.manager_id,
    'hr'
  FROM pending_corr pc
  JOIN public.employees e
    ON e.company_id = v_co_hq AND upper(e.employee_code) = pc.emp_code
  WHERE NOT EXISTS (
    SELECT 1 FROM public.attendance_correction_requests acr
    WHERE acr.employee_id = e.id AND acr.work_date = pc.w_date AND acr.status = 'pending'
  );

  -- 2 Pending Overtime Requests (PI-002, PI-003)
  WITH pending_ot(emp_code, w_date, mins, reason_txt) AS (
    VALUES
      ('PI-002', '2026-12-22'::date, 120, 'Rekapitulasi operasional gudang dan laporan akhir tahun'),
      ('PI-003', '2026-12-23'::date,  90, 'Validasi pipeline data analitik penutupan kuartal IV')
  )
  INSERT INTO public.overtime_requests (
    company_id, employee_id, work_date,
    requested_start_at, requested_end_at, estimated_minutes,
    reason, status, assigned_manager_id, approval_stage, policy_id
  )
  SELECT
    v_co_hq,
    e.id,
    po.w_date,
    (po.w_date::text || ' 17:30:00')::timestamp AT TIME ZONE 'Asia/Makassar',
    ((po.w_date::text || ' 17:30:00')::timestamp + make_interval(mins => po.mins)) AT TIME ZONE 'Asia/Makassar',
    po.mins,
    po.reason_txt,
    'pending',
    e.manager_id,
    'hr',
    (SELECT op.id FROM public.overtime_policies op WHERE op.company_id = v_co_hq AND op.is_active = true ORDER BY op.created_at ASC LIMIT 1)
  FROM pending_ot po
  JOIN public.employees e
    ON e.company_id = v_co_hq AND upper(e.employee_code) = po.emp_code
  WHERE NOT EXISTS (
    SELECT 1 FROM public.overtime_requests o
    WHERE o.employee_id = e.id
      AND o.status IN ('pending', 'approved')
      AND (
        o.work_date = po.w_date
        OR tstzrange(o.requested_start_at, o.requested_end_at, '[)')
           && tstzrange(
             (po.w_date::text || ' 17:30:00')::timestamp AT TIME ZONE 'Asia/Makassar',
             ((po.w_date::text || ' 17:30:00')::timestamp + make_interval(mins => po.mins)) AT TIME ZONE 'Asia/Makassar',
             '[)'
           )
      )
  );

  -- Sinkronkan approval_instances untuk 7 antrean pending Des 2026 PI-HQ (agar badge sidebar menyala)
  SELECT id INTO v_wf_leave_id FROM public.approval_workflows WHERE module_type = 'leave' AND is_active = true ORDER BY (company_id = v_co_hq) DESC, version DESC LIMIT 1;
  SELECT id INTO v_wf_ot_id    FROM public.approval_workflows WHERE module_type = 'overtime' AND is_active = true ORDER BY (company_id = v_co_hq) DESC, version DESC LIMIT 1;
  SELECT id INTO v_wf_corr_id  FROM public.approval_workflows WHERE module_type = 'attendance_correction' AND is_active = true ORDER BY (company_id = v_co_hq) DESC, version DESC LIMIT 1;

  IF v_admin_uid IS NOT NULL THEN
    -- Set JWT claim lokal transaksi untuk v_admin_uid agar trigger trg_approval_instances_sync_co
    -- (can_access_company) memverifikasi akses admin dengan benar di Supabase SQL Editor.
    PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
    PERFORM set_config(
      'request.jwt.claims',
      json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text,
      true
    );

    -- 5d-i. Approval Instances untuk Pending Leave
    IF v_wf_leave_id IS NOT NULL THEN
      SELECT
        COALESCE(jsonb_agg(jsonb_build_object(
          'id', s.id, 'step_order', s.step_order, 'parallel_group_key', s.parallel_group_key,
          'approval_mode', s.approval_mode, 'step_name', s.step_name, 'approver_type', s.approver_type,
          'target_role_code', s.target_role_code, 'target_employee_id', s.target_employee_id,
          'resolved_manager_employee_id', NULL,
          'allow_delegation', s.allow_delegation, 'skip_if_unassigned', s.skip_if_unassigned,
          'sla_hours', s.sla_hours, 'escalation_target', s.escalation_target
        ) ORDER BY s.step_order), '[]'::jsonb),
        COALESCE(MAX(CASE WHEN s.approver_type = 'hr' THEN s.step_order END), MIN(s.step_order), 1),
        COALESCE(MAX(CASE WHEN s.approver_type = 'hr' THEN s.sla_hours END), 48)
      INTO v_steps_json, v_first_step, v_first_sla
      FROM public.approval_workflow_steps s
      WHERE s.workflow_id = v_wf_leave_id;

      FOR v_rec IN
        SELECT lr.id AS entity_id, lr.employee_id, e.profile_id, e.department_id, wf.workflow_code, wf.name AS wf_name, wf.version AS wf_ver
        FROM public.leave_requests lr
        JOIN public.employees e ON e.id = lr.employee_id
        JOIN public.approval_workflows wf ON wf.id = v_wf_leave_id
        WHERE lr.company_id = v_co_hq
          AND lr.status = 'pending'
          AND lr.approval_instance_id IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM public.approval_instances ai
            WHERE ai.module_type = 'leave' AND ai.entity_id = lr.id
              AND ai.overall_status IN ('pending', 'returned')
          )
      LOOP
        v_req_profile_id := COALESCE(v_rec.profile_id, v_admin_uid);
        v_inst_id := NULL;
        INSERT INTO public.approval_instances (
          company_id, module_type, entity_id, requester_employee_id, requester_profile_id,
          department_id, workflow_id, workflow_version, workflow_snapshot,
          overall_status, current_step_order, current_step_started_at, current_step_due_at,
          idempotency_key
        )
        VALUES (
          v_co_hq, 'leave', v_rec.entity_id, v_rec.employee_id, v_req_profile_id,
          v_rec.department_id, v_wf_leave_id, v_rec.wf_ver,
          jsonb_build_object('workflow_code', v_rec.workflow_code, 'workflow_name', v_rec.wf_name, 'version', v_rec.wf_ver, 'steps', v_steps_json),
          'pending', v_first_step, now(), now() + make_interval(hours => v_first_sla),
          'showcase:inst:leave:' || v_rec.entity_id::text
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id INTO v_inst_id;

        IF v_inst_id IS NULL THEN
          SELECT id INTO v_inst_id FROM public.approval_instances WHERE idempotency_key = 'showcase:inst:leave:' || v_rec.entity_id::text;
        END IF;
        IF v_inst_id IS NOT NULL THEN
          UPDATE public.leave_requests SET approval_instance_id = v_inst_id WHERE id = v_rec.entity_id AND approval_instance_id IS NULL;
        END IF;
      END LOOP;
    END IF;

    -- 5d-ii. Approval Instances untuk Pending Attendance Corrections
    IF v_wf_corr_id IS NOT NULL THEN
      SELECT
        COALESCE(jsonb_agg(jsonb_build_object(
          'id', s.id, 'step_order', s.step_order, 'parallel_group_key', s.parallel_group_key,
          'approval_mode', s.approval_mode, 'step_name', s.step_name, 'approver_type', s.approver_type,
          'target_role_code', s.target_role_code, 'target_employee_id', s.target_employee_id,
          'resolved_manager_employee_id', NULL,
          'allow_delegation', s.allow_delegation, 'skip_if_unassigned', s.skip_if_unassigned,
          'sla_hours', s.sla_hours, 'escalation_target', s.escalation_target
        ) ORDER BY s.step_order), '[]'::jsonb),
        COALESCE(MAX(CASE WHEN s.approver_type = 'hr' THEN s.step_order END), MIN(s.step_order), 1),
        COALESCE(MAX(CASE WHEN s.approver_type = 'hr' THEN s.sla_hours END), 48)
      INTO v_steps_json, v_first_step, v_first_sla
      FROM public.approval_workflow_steps s
      WHERE s.workflow_id = v_wf_corr_id;

      FOR v_rec IN
        SELECT acr.id AS entity_id, acr.employee_id, e.profile_id, e.department_id, wf.workflow_code, wf.name AS wf_name, wf.version AS wf_ver
        FROM public.attendance_correction_requests acr
        JOIN public.employees e ON e.id = acr.employee_id
        JOIN public.approval_workflows wf ON wf.id = v_wf_corr_id
        WHERE acr.company_id = v_co_hq
          AND acr.status = 'pending'
          AND acr.approval_instance_id IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM public.approval_instances ai
            WHERE ai.module_type = 'attendance_correction' AND ai.entity_id = acr.id
              AND ai.overall_status IN ('pending', 'returned')
          )
      LOOP
        v_req_profile_id := COALESCE(v_rec.profile_id, v_admin_uid);
        v_inst_id := NULL;
        INSERT INTO public.approval_instances (
          company_id, module_type, entity_id, requester_employee_id, requester_profile_id,
          department_id, workflow_id, workflow_version, workflow_snapshot,
          overall_status, current_step_order, current_step_started_at, current_step_due_at,
          idempotency_key
        )
        VALUES (
          v_co_hq, 'attendance_correction', v_rec.entity_id, v_rec.employee_id, v_req_profile_id,
          v_rec.department_id, v_wf_corr_id, v_rec.wf_ver,
          jsonb_build_object('workflow_code', v_rec.workflow_code, 'workflow_name', v_rec.wf_name, 'version', v_rec.wf_ver, 'steps', v_steps_json),
          'pending', v_first_step, now(), now() + make_interval(hours => v_first_sla),
          'showcase:inst:corr:' || v_rec.entity_id::text
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id INTO v_inst_id;

        IF v_inst_id IS NULL THEN
          SELECT id INTO v_inst_id FROM public.approval_instances WHERE idempotency_key = 'showcase:inst:corr:' || v_rec.entity_id::text;
        END IF;
        IF v_inst_id IS NOT NULL THEN
          UPDATE public.attendance_correction_requests SET approval_instance_id = v_inst_id WHERE id = v_rec.entity_id AND approval_instance_id IS NULL;
        END IF;
      END LOOP;
    END IF;

    -- 5d-iii. Approval Instances untuk Pending Overtime
    IF v_wf_ot_id IS NOT NULL THEN
      SELECT
        COALESCE(jsonb_agg(jsonb_build_object(
          'id', s.id, 'step_order', s.step_order, 'parallel_group_key', s.parallel_group_key,
          'approval_mode', s.approval_mode, 'step_name', s.step_name, 'approver_type', s.approver_type,
          'target_role_code', s.target_role_code, 'target_employee_id', s.target_employee_id,
          'resolved_manager_employee_id', NULL,
          'allow_delegation', s.allow_delegation, 'skip_if_unassigned', s.skip_if_unassigned,
          'sla_hours', s.sla_hours, 'escalation_target', s.escalation_target
        ) ORDER BY s.step_order), '[]'::jsonb),
        COALESCE(MAX(CASE WHEN s.approver_type = 'hr' THEN s.step_order END), MIN(s.step_order), 1),
        COALESCE(MAX(CASE WHEN s.approver_type = 'hr' THEN s.sla_hours END), 48)
      INTO v_steps_json, v_first_step, v_first_sla
      FROM public.approval_workflow_steps s
      WHERE s.workflow_id = v_wf_ot_id;

      FOR v_rec IN
        SELECT o.id AS entity_id, o.employee_id, e.profile_id, e.department_id, wf.workflow_code, wf.name AS wf_name, wf.version AS wf_ver
        FROM public.overtime_requests o
        JOIN public.employees e ON e.id = o.employee_id
        JOIN public.approval_workflows wf ON wf.id = v_wf_ot_id
        WHERE o.company_id = v_co_hq
          AND o.status = 'pending'
          AND o.approval_instance_id IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM public.approval_instances ai
            WHERE ai.module_type = 'overtime' AND ai.entity_id = o.id
              AND ai.overall_status IN ('pending', 'returned')
          )
      LOOP
        v_req_profile_id := COALESCE(v_rec.profile_id, v_admin_uid);
        v_inst_id := NULL;
        INSERT INTO public.approval_instances (
          company_id, module_type, entity_id, requester_employee_id, requester_profile_id,
          department_id, workflow_id, workflow_version, workflow_snapshot,
          overall_status, current_step_order, current_step_started_at, current_step_due_at,
          idempotency_key
        )
        VALUES (
          v_co_hq, 'overtime', v_rec.entity_id, v_rec.employee_id, v_req_profile_id,
          v_rec.department_id, v_wf_ot_id, v_rec.wf_ver,
          jsonb_build_object('workflow_code', v_rec.workflow_code, 'workflow_name', v_rec.wf_name, 'version', v_rec.wf_ver, 'steps', v_steps_json),
          'pending', v_first_step, now(), now() + make_interval(hours => v_first_sla),
          'showcase:inst:ot:' || v_rec.entity_id::text
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id INTO v_inst_id;

        IF v_inst_id IS NULL THEN
          SELECT id INTO v_inst_id FROM public.approval_instances WHERE idempotency_key = 'showcase:inst:ot:' || v_rec.entity_id::text;
        END IF;
        IF v_inst_id IS NOT NULL THEN
          UPDATE public.overtime_requests SET approval_instance_id = v_inst_id WHERE id = v_rec.entity_id AND approval_instance_id IS NULL;
        END IF;
      END LOOP;
    END IF;

    -- Bersihkan JWT claim lokal transaksi kembali ke kosong
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '', true);
  END IF;

  -- ==========================================================================
  -- 6. ABSENSI SET-BASED 2 TAHUN PENUH (2025-01-01 s.d. 2026-12-27)
  --    - Hari kerja Senin–Jumat (~9.500–10.000 baris dalam 1 query INSERT..SELECT)
  --    - Tren bulanan bervariasi & realistis (2025 ~90–93%, 2026 naik ~92–96%
  --      melintasi garis Target 95%, Terlambat 4–8%, Cuti 2–4%, Alpa 1–2%)
  --    - Menghindari tanggal cuti yang sudah disetujui
  --    - Termasuk absensi hari ini (2026-12-27) untuk 8 dari 10 karyawan PI-HQ
  -- ==========================================================================
  WITH active_emps AS (
    SELECT
      e.id AS employee_id,
      e.company_id,
      e.employee_code,
      e.department_id,
      c.code AS company_code,
      c.timezone,
      o.id AS office_id,
      o.latitude AS office_lat,
      o.longitude AS office_lng,
      o.radius_m AS office_rad,
      o.work_start,
      o.work_end
    FROM public.employees e
    JOIN public.companies c ON c.id = e.company_id
    JOIN public.office_locations o ON o.company_id = e.company_id AND o.is_active = true
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND e.status = 'active'
      AND COALESCE(p.role, 'employee') = 'employee'
  ),
  workdays AS (
    SELECT d::date AS work_date
    FROM generate_series('2025-01-01'::date, '2026-12-25'::date, interval '1 day') AS d
    WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
  ),
  approved_leave_days AS (
    SELECT DISTINCT lr.employee_id, d::date AS leave_date
    FROM public.leave_requests lr
    CROSS JOIN LATERAL generate_series(lr.start_date, lr.end_date, interval '1 day') AS d
    WHERE lr.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND lr.status = 'approved'
      AND lr.end_date >= '2025-01-01'::date
      AND lr.start_date <= '2026-12-27'::date
  ),
  approved_ot_days AS (
    SELECT o.employee_id, o.work_date, COALESCE(SUM(o.approved_minutes), 0)::integer AS ot_mins
    FROM public.overtime_requests o
    WHERE o.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND o.status = 'approved'
      AND o.work_date BETWEEN '2025-01-01'::date AND '2026-12-27'::date
    GROUP BY o.employee_id, o.work_date
  ),
  grid_scored AS (
    SELECT
      ae.*,
      w.work_date,
      COALESCE(aot.ot_mins, 0) AS ot_mins,
      -- Skor deterministik 0..999 untuk status alpa, keterlambatan, dan variasi jam pulang
      abs(hashtext(ae.employee_code || ':abs:'  || w.work_date::text)) % 1000 AS h_abs,
      abs(hashtext(ae.employee_code || ':late:' || w.work_date::text)) % 1000 AS h_late,
      abs(hashtext(ae.employee_code || ':var:'  || w.work_date::text)) % 1000 AS h_var,
      -- Ambang alpa bulanan (permil): 2025 lebih tinggi (35–65‰), 2026 membaik drastis (10–35‰)
      CASE EXTRACT(YEAR FROM w.work_date)::integer
        WHEN 2025 THEN
          CASE EXTRACT(MONTH FROM w.work_date)::integer
            WHEN 1  THEN 52 WHEN 2  THEN 44 WHEN 3  THEN 58 WHEN 4  THEN 64
            WHEN 5  THEN 46 WHEN 6  THEN 40 WHEN 7  THEN 36 WHEN 8  THEN 42
            WHEN 9  THEN 48 WHEN 10 THEN 38 WHEN 11 THEN 34 ELSE 50
          END
        ELSE
          CASE EXTRACT(MONTH FROM w.work_date)::integer
            WHEN 1  THEN 34 WHEN 2  THEN 28 WHEN 3  THEN 30 WHEN 4  THEN 24
            WHEN 5  THEN 20 WHEN 6  THEN 18 WHEN 7  THEN 14 WHEN 8  THEN 12
            WHEN 9  THEN 16 WHEN 10 THEN 12 WHEN 11 THEN 14 ELSE 22
          END
      END AS absent_permil,
      -- Ambang keterlambatan bulanan (permil): 2025 (60–82‰), 2026 (40–62‰)
      CASE EXTRACT(YEAR FROM w.work_date)::integer
        WHEN 2025 THEN 62 + (EXTRACT(MONTH FROM w.work_date)::integer % 4) * 6
        ELSE           42 + (EXTRACT(MONTH FROM w.work_date)::integer % 4) * 5
      END AS late_permil
    FROM active_emps ae
    CROSS JOIN workdays w
    LEFT JOIN approved_leave_days ald
      ON ald.employee_id = ae.employee_id AND ald.leave_date = w.work_date
    LEFT JOIN approved_ot_days aot
      ON aot.employee_id = ae.employee_id AND aot.work_date = w.work_date
    WHERE ald.employee_id IS NULL
  ),
  present_rows AS (
    SELECT
      gs.*,
      CASE WHEN gs.h_late < gs.late_permil THEN (6 + (gs.h_var % 34)) ELSE 0 END AS late_mins,
      CASE WHEN gs.h_late >= gs.late_permil AND (gs.h_var % 95) = 0 THEN (12 + (gs.h_var % 25)) ELSE 0 END AS early_mins,
      -- 1% kasus lupa check-out di akhir Des 2026 (tanpa mengganggu periode payroll)
      (gs.work_date >= '2026-12-18'::date AND (gs.h_var % 67) = 0) AS is_incomplete_row
    FROM grid_scored gs
    WHERE gs.h_abs >= gs.absent_permil
  ),
  ts_built AS (
    SELECT
      pr.*,
      (pr.work_date::text || ' ' || pr.work_start::text)::timestamp AT TIME ZONE pr.timezone AS sched_start_at,
      (pr.work_date::text || ' ' || pr.work_end::text)::timestamp AT TIME ZONE pr.timezone   AS sched_end_at,
      CASE
        WHEN pr.late_mins > 0
          THEN ((pr.work_date::text || ' ' || pr.work_start::text)::timestamp + make_interval(mins => pr.late_mins)) AT TIME ZONE pr.timezone
        ELSE
          ((pr.work_date::text || ' ' || pr.work_start::text)::timestamp - make_interval(mins => (2 + (pr.h_var % 14)))) AT TIME ZONE pr.timezone
      END AS check_in_at,
      CASE
        WHEN pr.is_incomplete_row THEN NULL
        WHEN pr.ot_mins > 0
          THEN ((pr.work_date::text || ' ' || pr.work_end::text)::timestamp + make_interval(mins => (30 + pr.ot_mins))) AT TIME ZONE pr.timezone
        WHEN pr.early_mins > 0
          THEN ((pr.work_date::text || ' ' || pr.work_end::text)::timestamp - make_interval(mins => pr.early_mins)) AT TIME ZONE pr.timezone
        ELSE
          ((pr.work_date::text || ' ' || pr.work_end::text)::timestamp + make_interval(mins => (3 + (pr.h_var % 18)))) AT TIME ZONE pr.timezone
      END AS check_out_at
    FROM present_rows pr
  )
  INSERT INTO public.attendances (
    company_id, employee_id, work_date, office_id, department_id,
    check_in_at, check_out_at,
    in_photo_path, out_photo_path,
    in_lat, in_lng, in_accuracy_m, in_distance_m,
    out_lat, out_lng, out_accuracy_m, out_distance_m,
    in_office_lat, in_office_lng, in_radius_m,
    out_office_lat, out_office_lng, out_radius_m,
    scheduled_start, scheduled_end, grace_minutes,
    late_minutes, early_leave_minutes, overtime_minutes,
    scheduled_start_at, scheduled_end_at, worked_minutes
  )
  SELECT
    tb.company_id,
    tb.employee_id,
    tb.work_date,
    tb.office_id,
    tb.department_id,
    tb.check_in_at,
    tb.check_out_at,
    'showcase/' || lower(tb.company_code) || '/' || upper(tb.employee_code) || '/' || tb.work_date::text || '-in.jpg',
    CASE WHEN tb.check_out_at IS NOT NULL
         THEN 'showcase/' || lower(tb.company_code) || '/' || upper(tb.employee_code) || '/' || tb.work_date::text || '-out.jpg'
         ELSE NULL END,
    tb.office_lat, tb.office_lng, 10, (8 + (tb.h_var % 28)),
    CASE WHEN tb.check_out_at IS NOT NULL THEN tb.office_lat ELSE NULL END,
    CASE WHEN tb.check_out_at IS NOT NULL THEN tb.office_lng ELSE NULL END,
    CASE WHEN tb.check_out_at IS NOT NULL THEN 10 ELSE NULL END,
    CASE WHEN tb.check_out_at IS NOT NULL THEN (8 + (tb.h_var % 25)) ELSE NULL END,
    tb.office_lat, tb.office_lng, tb.office_rad,
    CASE WHEN tb.check_out_at IS NOT NULL THEN tb.office_lat ELSE NULL END,
    CASE WHEN tb.check_out_at IS NOT NULL THEN tb.office_lng ELSE NULL END,
    CASE WHEN tb.check_out_at IS NOT NULL THEN tb.office_rad ELSE NULL END,
    tb.work_start, tb.work_end, 0,
    tb.late_mins, tb.early_mins, tb.ot_mins,
    tb.sched_start_at, tb.sched_end_at,
    CASE WHEN tb.check_out_at IS NOT NULL
         THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (tb.check_out_at - tb.check_in_at)) / 60.0)::integer)
         ELSE NULL END
  FROM ts_built tb
  WHERE NOT EXISTS (
    SELECT 1 FROM public.attendances ax
    WHERE ax.employee_id = tb.employee_id AND ax.work_date = tb.work_date
  )
  ON CONFLICT (employee_id, work_date) DO NOTHING;

  -- Absensi HARI INI (2026-12-27) untuk 8 dari 10 karyawan aktif PI-HQ agar strip Ringkasan SDM aktif
  -- (PI-002..PI-009 hadir; PI-001 memiliki izin disetujui 2026-12-27..2026-12-31, PI-010 belum check-in)
  WITH hq_today AS (
    SELECT
      e.id AS employee_id,
      e.company_id,
      e.employee_code,
      e.department_id,
      o.id AS office_id,
      o.latitude AS office_lat,
      o.longitude AS office_lng,
      o.radius_m AS office_rad,
      o.work_start,
      o.work_end,
      CASE upper(e.employee_code)
        WHEN 'PI-008' THEN 14
        ELSE 0
      END AS late_mins,
      (upper(e.employee_code) NOT IN ('PI-006', 'PI-008')) AS has_checkout
    FROM public.employees e
    JOIN public.office_locations o ON o.company_id = e.company_id AND o.is_active = true
    WHERE e.company_id = v_co_hq
      AND e.status = 'active'
      AND upper(e.employee_code) IN ('PI-002','PI-003','PI-004','PI-005','PI-006','PI-007','PI-008','PI-009')
  ),
  hq_today_ts AS (
    SELECT
      ht.*,
      DATE '2026-12-27' AS work_date,
      ('2026-12-27 ' || ht.work_start::text)::timestamp AT TIME ZONE 'Asia/Makassar' AS sched_start_at,
      ('2026-12-27 ' || ht.work_end::text)::timestamp AT TIME ZONE 'Asia/Makassar'   AS sched_end_at,
      CASE WHEN ht.late_mins > 0
           THEN (('2026-12-27 ' || ht.work_start::text)::timestamp + make_interval(mins => ht.late_mins)) AT TIME ZONE 'Asia/Makassar'
           ELSE (('2026-12-27 ' || ht.work_start::text)::timestamp - interval '6 minutes') AT TIME ZONE 'Asia/Makassar'
      END AS check_in_at,
      CASE WHEN ht.has_checkout
           THEN (('2026-12-27 ' || ht.work_end::text)::timestamp + interval '8 minutes') AT TIME ZONE 'Asia/Makassar'
           ELSE NULL
      END AS check_out_at
    FROM hq_today ht
  )
  INSERT INTO public.attendances (
    company_id, employee_id, work_date, office_id, department_id,
    check_in_at, check_out_at,
    in_photo_path, out_photo_path,
    in_lat, in_lng, in_accuracy_m, in_distance_m,
    out_lat, out_lng, out_accuracy_m, out_distance_m,
    in_office_lat, in_office_lng, in_radius_m,
    out_office_lat, out_office_lng, out_radius_m,
    scheduled_start, scheduled_end, grace_minutes,
    late_minutes, early_leave_minutes, overtime_minutes,
    scheduled_start_at, scheduled_end_at, worked_minutes
  )
  SELECT
    t.company_id, t.employee_id, t.work_date, t.office_id, t.department_id,
    t.check_in_at, t.check_out_at,
    'showcase/pi-hq/' || upper(t.employee_code) || '/2026-12-27-in.jpg',
    CASE WHEN t.check_out_at IS NOT NULL THEN 'showcase/pi-hq/' || upper(t.employee_code) || '/2026-12-27-out.jpg' ELSE NULL END,
    t.office_lat, t.office_lng, 9, 14,
    CASE WHEN t.check_out_at IS NOT NULL THEN t.office_lat ELSE NULL END,
    CASE WHEN t.check_out_at IS NOT NULL THEN t.office_lng ELSE NULL END,
    CASE WHEN t.check_out_at IS NOT NULL THEN 9 ELSE NULL END,
    CASE WHEN t.check_out_at IS NOT NULL THEN 14 ELSE NULL END,
    t.office_lat, t.office_lng, t.office_rad,
    CASE WHEN t.check_out_at IS NOT NULL THEN t.office_lat ELSE NULL END,
    CASE WHEN t.check_out_at IS NOT NULL THEN t.office_lng ELSE NULL END,
    CASE WHEN t.check_out_at IS NOT NULL THEN t.office_rad ELSE NULL END,
    t.work_start, t.work_end, 0,
    t.late_mins, 0, 0,
    t.sched_start_at, t.sched_end_at,
    CASE WHEN t.check_out_at IS NOT NULL
         THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (t.check_out_at - t.check_in_at)) / 60.0)::integer)
         ELSE NULL END
  FROM hq_today_ts t
  WHERE NOT EXISTS (
    SELECT 1 FROM public.attendances ax
    WHERE ax.employee_id = t.employee_id AND ax.work_date = t.work_date
  )
  ON CONFLICT (employee_id, work_date) DO NOTHING;
END $$;

-- ==========================================================================
-- 7. BERSIHKAN PAYROLL SEP–DES 2026 (100% KOSONG UNTUK UJI MANUAL UI) &
--    GENERATE 20 PERIODE PAYROLL FINAL (2025-01..2025-12 & 2026-01..2026-08)
-- ==========================================================================
-- 7a. Bersihkan periode 2026-09 s.d. 2026-12 pada ketiga entitas secara DML murni (0 ALTER TABLE).
--     Menggunakan SET LOCAL session_replication_role = 'replica' di level SQL transaksi
--     (didukung oleh Supabase Postgres / supautils) lalu segera dikembalikan ke 'origin'.
SET LOCAL session_replication_role = 'replica';

UPDATE public.post_lock_adjustment_queue
SET applied_payroll_period_id = NULL, applied_at = NULL
WHERE applied_payroll_period_id IN (
  SELECT pp.id FROM public.payroll_periods pp
  JOIN public.companies c ON c.id = pp.company_id
  WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
    AND pp.period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date
);

UPDATE public.overtime_requests
SET payroll_period_id = NULL, is_locked_in_payroll = false
WHERE payroll_period_id IN (
  SELECT pp.id FROM public.payroll_periods pp
  JOIN public.companies c ON c.id = pp.company_id
  WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
    AND pp.period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date
);

UPDATE public.approval_instances
SET overall_status = 'cancelled', completed_at = now()
WHERE module_type = 'payroll'
  AND overall_status IN ('pending', 'returned')
  AND entity_id IN (
    SELECT pp.id FROM public.payroll_periods pp
    JOIN public.companies c ON c.id = pp.company_id
    WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
      AND pp.period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date
  );

DELETE FROM public.payroll_bank_batches
WHERE source_type = 'regular'
  AND source_id IN (
    SELECT pp.id FROM public.payroll_periods pp
    JOIN public.companies c ON c.id = pp.company_id
    WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
      AND pp.period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date
  );

DELETE FROM public.payroll_revision_items
WHERE revision_run_id IN (
  SELECT rr.id FROM public.payroll_revision_runs rr
  JOIN public.payroll_periods pp ON pp.id = rr.source_period_id
  JOIN public.companies c ON c.id = pp.company_id
  WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
    AND pp.period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date
);

DELETE FROM public.payroll_revision_runs
WHERE source_period_id IN (
  SELECT pp.id FROM public.payroll_periods pp
  JOIN public.companies c ON c.id = pp.company_id
  WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
    AND pp.period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date
);

DELETE FROM public.payroll_statutory_breakdowns
WHERE period_id IN (
  SELECT pp.id FROM public.payroll_periods pp
  JOIN public.companies c ON c.id = pp.company_id
  WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
    AND pp.period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date
);

DELETE FROM public.payroll_records
WHERE period_id IN (
  SELECT pp.id FROM public.payroll_periods pp
  JOIN public.companies c ON c.id = pp.company_id
  WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
    AND pp.period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date
);

DELETE FROM public.payroll_periods
WHERE company_id IN (SELECT id FROM public.companies WHERE code IN ('PI-HQ', 'PI-JKT', 'PI-SG'))
  AND period_start BETWEEN '2026-09-01'::date AND '2026-12-01'::date;

SET LOCAL session_replication_role = 'origin';

DO $$
DECLARE
  v_co_hq      uuid;
  v_co_jkt     uuid;
  v_co_sg      uuid;
  v_admin_uid  uuid;
  v_etl_start  timestamptz := clock_timestamp();
  v_fact_rows  integer;
  v_etl_dur_ms integer;
BEGIN
  SELECT id INTO v_co_hq  FROM public.companies WHERE code = 'PI-HQ';
  SELECT id INTO v_co_jkt FROM public.companies WHERE code = 'PI-JKT';
  SELECT id INTO v_co_sg  FROM public.companies WHERE code = 'PI-SG';

  SELECT u.id INTO v_admin_uid FROM auth.users u WHERE lower(u.email) = 'admin@peopleinsight.demo' LIMIT 1;
  IF v_admin_uid IS NULL THEN
    SELECT p.id INTO v_admin_uid FROM public.profiles p WHERE p.role = 'admin' ORDER BY p.created_at ASC LIMIT 1;
  END IF;

  -- 7b. Buat 20 periode payroll (2025-01..2025-12 & 2026-01..2026-08) sebagai draft terlebih dahulu
  --     (periode yang sudah finalized pada eksekusi sebelumnya dilewati otomatis -> idempoten!)
  INSERT INTO public.payroll_periods (company_id, period_start, period_end, status)
  SELECT
    c.id,
    m::date AS period_start,
    (date_trunc('month', m)::date + interval '1 month - 1 day')::date AS period_end,
    'draft'
  FROM (VALUES (v_co_hq), (v_co_jkt), (v_co_sg)) AS c(id)
  CROSS JOIN generate_series('2025-01-01'::date, '2026-08-01'::date, interval '1 month') AS m
  ON CONFLICT (company_id, period_start) DO NOTHING;

  -- 7c. Hitung & simpan payroll_records + payroll_statutory_breakdowns dalam 1 DML CTE (0 CREATE/DROP TABLE)
  WITH draft_periods AS (
    SELECT pp.id AS period_id, pp.company_id, pp.period_start, pp.period_end, c.currency, c.code AS company_code
    FROM public.payroll_periods pp
    JOIN public.companies c ON c.id = pp.company_id
    WHERE pp.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND pp.period_start BETWEEN '2025-01-01'::date AND '2026-08-01'::date
      AND pp.status = 'draft'
  ),
  att_monthly AS (
    SELECT
      a.company_id,
      a.employee_id,
      date_trunc('month', a.work_date)::date AS period_start,
      count(*)::integer AS present_days
    FROM public.attendances a
    WHERE a.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND a.work_date BETWEEN '2025-01-01'::date AND '2026-08-31'::date
    GROUP BY a.company_id, a.employee_id, date_trunc('month', a.work_date)::date
  ),
  ot_monthly AS (
    SELECT
      o.company_id,
      o.employee_id,
      date_trunc('month', o.work_date)::date AS period_start,
      COALESCE(SUM(o.calculated_amount), 0)::bigint AS ot_amount
    FROM public.overtime_requests o
    WHERE o.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND o.status = 'approved'
      AND o.work_date BETWEEN '2025-01-01'::date AND '2026-08-31'::date
    GROUP BY o.company_id, o.employee_id, date_trunc('month', o.work_date)::date
  ),
  calc_base AS (
    SELECT
      dp.period_id,
      dp.company_id,
      dp.period_start,
      dp.period_end,
      dp.currency,
      (dp.period_end - dp.period_start + 1)::integer AS period_days,
      e.id AS employee_id,
      e.employee_code,
      e.full_name,
      e.department_id,
      d.name AS department_name,
      sc.base_salary,
      sc.fixed_allowance,
      sc.meal_rate,
      COALESCE(am.present_days, 20)::integer AS present_days,
      (COALESCE(am.present_days, 20)::bigint * sc.meal_rate) AS meal_total,
      COALESCE(om.ot_amount, 0)::bigint AS overtime_auto,
      -- Bonus kuartalan ringan (Jun & Des 2025, Jun 2026) untuk variasi tren biaya payroll
      CASE
        WHEN EXTRACT(MONTH FROM dp.period_start) IN (6, 12) THEN ROUND(sc.base_salary * 0.10)::bigint
        ELSE 0::bigint
      END AS bonus,
      COALESCE(etp.country_code, CASE WHEN dp.currency = 'SGD' THEN 'SG' ELSE 'ID' END) AS country_code,
      COALESCE(etp.ptkp_status, 'TK/0') AS ptkp_status,
      COALESCE(etp.bpjs_kesehatan_active, dp.currency <> 'SGD') AS bpjs_kes_active,
      COALESCE(etp.bpjs_tk_active, dp.currency <> 'SGD') AS bpjs_tk_active,
      COALESCE(etp.jkk_risk_rate, 0.0024) AS jkk_risk_rate,
      COALESCE(etp.sg_residency_status, 'citizen') AS sg_residency_status
    FROM draft_periods dp
    JOIN public.employees e
      ON e.company_id = dp.company_id AND e.status = 'active' AND e.hire_date <= dp.period_end
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    JOIN public.departments d ON d.id = e.department_id
    JOIN LATERAL (
      SELECT sc2.base_salary, sc2.fixed_allowance, sc2.meal_rate
      FROM public.salary_components sc2
      WHERE sc2.employee_id = e.id AND sc2.effective_from <= dp.period_start
      ORDER BY sc2.effective_from DESC
      LIMIT 1
    ) sc ON true
    LEFT JOIN public.employee_tax_profiles etp ON etp.employee_id = e.id
    LEFT JOIN att_monthly am
      ON am.company_id = dp.company_id AND am.employee_id = e.id AND am.period_start = dp.period_start
    LEFT JOIN ot_monthly om
      ON om.company_id = dp.company_id AND om.employee_id = e.id AND om.period_start = dp.period_start
    WHERE COALESCE(p.role, 'employee') = 'employee'
  ),
  calc_gross AS (
    SELECT
      cb.*,
      (cb.base_salary + cb.fixed_allowance + cb.meal_total + cb.overtime_auto + cb.bonus)::bigint AS gross,
      CASE cb.ptkp_status
        WHEN 'TK/0' THEN 'A' WHEN 'TK/1' THEN 'A' WHEN 'K/0' THEN 'A'
        WHEN 'TK/2' THEN 'B' WHEN 'TK/3' THEN 'B' WHEN 'K/1' THEN 'B' WHEN 'K/2' THEN 'B'
        WHEN 'K/3'  THEN 'C'
        ELSE 'A'
      END AS ter_category,
      CASE WHEN cb.country_code = 'ID' AND cb.bpjs_kes_active THEN ROUND(LEAST(cb.base_salary + cb.fixed_allowance, 12000000::bigint) * 0.01)::bigint ELSE 0::bigint END AS bpjs_kes_emp,
      CASE WHEN cb.country_code = 'ID' AND cb.bpjs_kes_active THEN ROUND(LEAST(cb.base_salary + cb.fixed_allowance, 12000000::bigint) * 0.04)::bigint ELSE 0::bigint END AS bpjs_kes_comp,
      CASE WHEN cb.country_code = 'ID' AND cb.bpjs_tk_active  THEN ROUND((cb.base_salary + cb.fixed_allowance) * 0.02)::bigint ELSE 0::bigint END AS jht_emp,
      CASE WHEN cb.country_code = 'ID' AND cb.bpjs_tk_active  THEN ROUND((cb.base_salary + cb.fixed_allowance) * 0.037)::bigint ELSE 0::bigint END AS jht_comp,
      CASE WHEN cb.country_code = 'ID' AND cb.bpjs_tk_active  THEN ROUND(LEAST(cb.base_salary + cb.fixed_allowance, 10042300::bigint) * 0.01)::bigint ELSE 0::bigint END AS jp_emp,
      CASE WHEN cb.country_code = 'ID' AND cb.bpjs_tk_active  THEN ROUND(LEAST(cb.base_salary + cb.fixed_allowance, 10042300::bigint) * 0.02)::bigint ELSE 0::bigint END AS jp_comp,
      CASE WHEN cb.country_code = 'ID' AND cb.bpjs_tk_active  THEN ROUND((cb.base_salary + cb.fixed_allowance) * cb.jkk_risk_rate)::bigint ELSE 0::bigint END AS jkk_comp,
      CASE WHEN cb.country_code = 'ID' AND cb.bpjs_tk_active  THEN ROUND((cb.base_salary + cb.fixed_allowance) * 0.003)::bigint ELSE 0::bigint END AS jkm_comp,
      CASE WHEN cb.country_code = 'SG' AND cb.sg_residency_status IN ('citizen', 'pr') THEN ROUND(LEAST(cb.base_salary + cb.fixed_allowance, 7400::bigint) * 0.20)::bigint ELSE 0::bigint END AS sg_cpf_emp,
      CASE WHEN cb.country_code = 'SG' AND cb.sg_residency_status IN ('citizen', 'pr') THEN ROUND(LEAST(cb.base_salary + cb.fixed_allowance, 7400::bigint) * 0.17)::bigint ELSE 0::bigint END AS sg_cpf_comp
    FROM calc_base cb
  ),
  calc_tax AS (
    SELECT
      cg.*,
      CASE
        WHEN cg.country_code = 'ID' THEN COALESCE(tb.rate_pct, 0::numeric(6,4))
        ELSE 0::numeric(6,4)
      END AS tax_rate_pct,
      CASE
        WHEN cg.country_code = 'ID' THEN ROUND(((cg.gross + cg.bpjs_kes_comp + cg.jkk_comp + cg.jkm_comp)::numeric * COALESCE(tb.rate_pct, 0)) / 100.0)::bigint
        ELSE 0::bigint
      END AS pph21_amount
    FROM calc_gross cg
    LEFT JOIN LATERAL (
      SELECT b.rate_pct
      FROM public.pph21_ter_brackets b
      WHERE cg.country_code = 'ID'
        AND b.ter_category = cg.ter_category
        AND (b.company_id = cg.company_id OR b.company_id IS NULL)
        AND b.effective_from <= cg.period_start
        AND (b.effective_to IS NULL OR cg.period_start < b.effective_to)
        AND (cg.gross + cg.bpjs_kes_comp + cg.jkk_comp + cg.jkm_comp) >= b.min_gross
        AND (b.max_gross IS NULL OR (cg.gross + cg.bpjs_kes_comp + cg.jkk_comp + cg.jkm_comp) <= b.max_gross)
      ORDER BY (b.company_id IS NOT NULL) DESC, b.effective_from DESC
      LIMIT 1
    ) tb ON true
  ),
  calc_final AS (
    SELECT
      ct.*,
      CASE
        WHEN ct.country_code = 'ID' THEN (ct.pph21_amount + ct.bpjs_kes_emp + ct.jht_emp + ct.jp_emp)::bigint
        ELSE ct.sg_cpf_emp
      END AS total_emp_statutory,
      CASE
        WHEN ct.country_code = 'ID' THEN (ct.bpjs_kes_comp + ct.jht_comp + ct.jp_comp + ct.jkk_comp + ct.jkm_comp)::bigint
        ELSE ct.sg_cpf_comp
      END AS total_comp_statutory
    FROM calc_tax ct
  ),
  inserted_records AS (
    INSERT INTO public.payroll_records (
      company_id, period_id, employee_id,
      employee_code_snapshot, name_snapshot, department_id, department_name_snapshot,
      base_salary, fixed_allowance, meal_rate, present_days, meal_total,
      overtime_auto, overtime_manual_adjustment, overtime,
      bonus, deduction, gross, net,
      payment_status, paid_at
    )
    SELECT
      cf.company_id,
      cf.period_id,
      cf.employee_id,
      cf.employee_code,
      cf.full_name,
      cf.department_id,
      cf.department_name,
      cf.base_salary,
      cf.fixed_allowance,
      cf.meal_rate,
      cf.present_days,
      cf.meal_total,
      cf.overtime_auto,
      0::bigint,
      cf.overtime_auto,
      cf.bonus,
      LEAST(cf.gross, cf.total_emp_statutory),
      cf.gross,
      GREATEST(0::bigint, cf.gross - LEAST(cf.gross, cf.total_emp_statutory)),
      'paid',
      (cf.period_end + 2)::timestamptz + interval '10 hours'
    FROM calc_final cf
    ON CONFLICT (period_id, employee_id) DO NOTHING
    RETURNING id, company_id, period_id, employee_id
  )
  INSERT INTO public.payroll_statutory_breakdowns (
    company_id, period_id, payroll_record_id, employee_id,
    prorata_factor, active_contract_days, total_period_days,
    prorated_base_salary, prorated_fixed_allowance,
    country_code, ter_category, tax_rate_pct,
    pph21_amount, bpjs_kes_employee, bpjs_kes_employer,
    bpjs_tk_jht_employee, bpjs_tk_jht_employer,
    bpjs_tk_jp_employee, bpjs_tk_jp_employer,
    bpjs_tk_jkk_employer, bpjs_tk_jkm_employer,
    sg_cpf_employee, sg_cpf_employer,
    total_employee_statutory, total_employer_statutory,
    calculation_snapshot
  )
  SELECT
    pr.company_id,
    pr.period_id,
    pr.id,
    pr.employee_id,
    1.000000::numeric(8,6),
    cf.period_days,
    cf.period_days,
    cf.base_salary,
    cf.fixed_allowance,
    cf.country_code,
    CASE WHEN cf.country_code = 'ID' THEN cf.ter_category ELSE NULL END,
    cf.tax_rate_pct,
    cf.pph21_amount,
    cf.bpjs_kes_emp,
    cf.bpjs_kes_comp,
    cf.jht_emp,
    cf.jht_comp,
    cf.jp_emp,
    cf.jp_comp,
    cf.jkk_comp,
    cf.jkm_comp,
    cf.sg_cpf_emp,
    cf.sg_cpf_comp,
    LEAST(cf.gross, cf.total_emp_statutory),
    cf.total_comp_statutory,
    jsonb_build_object(
      'currency', cf.currency,
      'ptkp_status', cf.ptkp_status,
      'country_code', cf.country_code,
      'source', 'seed_showcase_2025_2026'
    )
  FROM inserted_records pr
  JOIN calc_final cf
    ON cf.period_id = pr.period_id AND cf.employee_id = pr.employee_id
  ON CONFLICT (payroll_record_id) DO NOTHING;

  -- Tautkan lembur approved Jan 2025 – Agu 2026 ke payroll_period terkait (terkunci di payroll final)
  UPDATE public.overtime_requests o
  SET payroll_period_id = pp.id, is_locked_in_payroll = true
  FROM public.payroll_periods pp
  WHERE o.company_id = pp.company_id
    AND o.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND o.status = 'approved'
    AND o.payroll_period_id IS NULL
    AND pp.period_start BETWEEN '2025-01-01'::date AND '2026-08-01'::date
    AND o.work_date BETWEEN pp.period_start AND pp.period_end;

  -- 7d. Finalisasi seluruh 20 periode payroll (2025-01..2025-12 & 2026-01..2026-08)
  UPDATE public.payroll_periods
  SET
    status       = 'finalized',
    finalized_by = v_admin_uid,
    finalized_at = (period_end + 1)::timestamptz + interval '16 hours'
  WHERE company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND period_start BETWEEN '2025-01-01'::date AND '2026-08-01'::date
    AND status = 'draft';

  -- ==========================================================================
  -- 8. SINKRONISASI ANALITIK (attendance_daily_facts + etl_runs)
  --    Rentang penuh 2025-01-01 s.d. 2026-12-27 lintas 3 perusahaan
  -- ==========================================================================
  v_etl_start := clock_timestamp();

  DELETE FROM public.attendance_daily_facts
  WHERE company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    AND work_date BETWEEN '2025-01-01'::date AND '2026-12-27'::date;

  WITH all_dates AS (
    SELECT d::date AS work_date
    FROM generate_series('2025-01-01'::date, '2026-12-27'::date, interval '1 day') AS d
  ),
  eligible_emp_days AS (
    SELECT
      e.company_id,
      e.id AS employee_id,
      e.department_id AS current_dept_id,
      ad.work_date,
      c.timezone,
      COALESCE(o.work_end, '17:00:00'::time) AS office_end,
      es.shift_id,
      (es.id IS NOT NULL) AS has_schedule,
      sh.expected_work_minutes AS shift_expected_minutes,
      es.scheduled_end_at AS sched_end_at
    FROM public.employees e
    JOIN public.companies c ON c.id = e.company_id
    LEFT JOIN public.office_locations o ON o.company_id = e.company_id AND o.is_active = true
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN all_dates ad
    LEFT JOIN public.employee_schedules es
      ON es.employee_id = e.id AND es.work_date = ad.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    WHERE e.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= ad.work_date
      AND (e.end_date IS NULL OR e.end_date >= ad.work_date)
      AND (
        (es.id IS NOT NULL AND es.is_day_off = false)
        OR (es.id IS NULL AND EXTRACT(ISODOW FROM ad.work_date) BETWEEN 1 AND 5)
        OR (ad.work_date = DATE '2026-12-27' AND (
              EXISTS (
                SELECT 1 FROM public.attendances ax
                WHERE ax.employee_id = e.id AND ax.work_date = DATE '2026-12-27'
              )
              OR EXISTS (
                SELECT 1 FROM public.leave_requests lx
                WHERE lx.employee_id = e.id AND lx.status = 'approved'
                  AND DATE '2026-12-27' BETWEEN lx.start_date AND lx.end_date
              )
           ))
      )
  ),
  ot_daily AS (
    SELECT o.employee_id, o.work_date, COALESCE(SUM(o.approved_minutes), 0)::integer AS approved_mins
    FROM public.overtime_requests o
    WHERE o.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND o.status = 'approved'
      AND o.work_date BETWEEN '2025-01-01'::date AND '2026-12-27'::date
    GROUP BY o.employee_id, o.work_date
  ),
  lv_approved AS (
    SELECT DISTINCT ON (l.employee_id, d.work_date)
      l.employee_id,
      d.work_date,
      l.id AS leave_id,
      l.leave_type
    FROM public.leave_requests l
    JOIN all_dates d ON d.work_date BETWEEN l.start_date AND l.end_date
    WHERE l.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
      AND l.status = 'approved'
      AND l.end_date >= '2025-01-01'::date
      AND l.start_date <= '2026-12-27'::date
    ORDER BY l.employee_id, d.work_date, l.created_at DESC
  )
  INSERT INTO public.attendance_daily_facts (
    company_id, employee_id, work_date, department_id, status, leave_type,
    is_late, late_minutes, is_incomplete, shift_id, is_scheduled_day,
    scheduled_minutes, actual_minutes, overtime_minutes, refreshed_at
  )
  SELECT
    eed.company_id,
    eed.employee_id,
    eed.work_date,
    COALESCE(a.department_id, eed.current_dept_id),
    CASE
      WHEN a.id IS NOT NULL THEN 'present'
      WHEN lv.leave_id IS NOT NULL THEN 'leave'
      ELSE 'absent'
    END,
    CASE WHEN a.id IS NULL AND lv.leave_id IS NOT NULL THEN lv.leave_type ELSE NULL END,
    (a.id IS NOT NULL AND a.late_minutes > 0),
    COALESCE(a.late_minutes, 0),
    (
      a.id IS NOT NULL
      AND a.check_out_at IS NULL
      AND eed.work_date < DATE '2026-12-27'
    ),
    eed.shift_id,
    eed.has_schedule,
    CASE WHEN eed.has_schedule THEN eed.shift_expected_minutes ELSE NULL END,
    CASE
      WHEN a.id IS NULL THEN NULL
      WHEN a.worked_minutes IS NOT NULL THEN a.worked_minutes
      WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer)
      ELSE NULL
    END,
    COALESCE(ot.approved_mins, 0),
    clock_timestamp() + interval '1 second'
  FROM eligible_emp_days eed
  LEFT JOIN public.attendances a
    ON a.employee_id = eed.employee_id AND a.work_date = eed.work_date
  LEFT JOIN lv_approved lv
    ON lv.employee_id = eed.employee_id AND lv.work_date = eed.work_date
  LEFT JOIN ot_daily ot
    ON ot.employee_id = eed.employee_id AND ot.work_date = eed.work_date;

  GET DIAGNOSTICS v_fact_rows = ROW_COUNT;
  v_etl_dur_ms := GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - v_etl_start)) * 1000)::integer);

  -- Catat log ETL sukses per perusahaan untuk rentang 2025 & 2026
  IF v_admin_uid IS NOT NULL THEN
    INSERT INTO public.etl_runs (
      company_id, run_type, execution_mode, range_start, range_end,
      started_by, started_at, finished_at, duration_ms,
      status, rows_read, rows_written, rows_rejected
    )
    SELECT
      f.company_id,
      'attendance_facts',
      'full',
      yr.r_start,
      yr.r_end,
      v_admin_uid,
      v_etl_start,
      clock_timestamp(),
      v_etl_dur_ms,
      'success',
      count(*)::integer,
      count(*)::integer,
      0
    FROM public.attendance_daily_facts f
    JOIN (
      VALUES
        ('2025-01-01'::date, '2025-12-31'::date),
        ('2026-01-01'::date, '2026-12-27'::date)
    ) AS yr(r_start, r_end)
      ON f.work_date BETWEEN yr.r_start AND yr.r_end
    WHERE f.company_id IN (v_co_hq, v_co_jkt, v_co_sg)
    GROUP BY f.company_id, yr.r_start, yr.r_end;
  END IF;

  RAISE NOTICE 'Showcase seed 2025–2026 selesai: % baris attendance_daily_facts disinkronkan dalam % ms.', v_fact_rows, v_etl_dur_ms;
END $$;

COMMIT;

-- ============================================================================
-- 9. RINGKASAN VERIFIKASI AKHIR (LANGSUNG TAMPIL DI SUPABASE SQL EDITOR)
-- ============================================================================

-- 9.1 Ringkasan Perusahaan, Departemen, Karyawan Aktif & Komponen Gaji
SELECT
  cg.code AS group_code,
  c.code AS company_code,
  c.display_name,
  c.currency,
  c.timezone,
  (SELECT count(*) FROM public.departments d WHERE d.company_id = c.id AND d.is_active) AS departments,
  (SELECT count(*) FROM public.employees e WHERE e.company_id = c.id AND e.status = 'active') AS active_employees,
  (SELECT count(DISTINCT sc.employee_id) FROM public.salary_components sc WHERE sc.company_id = c.id) AS employees_with_salary,
  (SELECT count(*) FROM public.employee_tax_profiles etp WHERE etp.company_id = c.id) AS tax_profiles
FROM public.companies c
JOIN public.company_groups cg ON cg.id = c.group_id
WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
ORDER BY c.is_default DESC, c.code ASC;

-- 9.2 Ringkasan Absensi & Fakta Analitik per Perusahaan & Tahun (2025 vs 2026)
SELECT
  c.code AS company_code,
  EXTRACT(YEAR FROM f.work_date)::integer AS tahun,
  MIN(f.work_date) AS tgl_awal,
  MAX(f.work_date) AS tgl_akhir,
  count(*) AS total_hari_kerja,
  count(*) FILTER (WHERE f.status = 'present') AS hadir,
  count(*) FILTER (WHERE f.status = 'present' AND f.is_late) AS terlambat,
  count(*) FILTER (WHERE f.status = 'leave') AS cuti_izin,
  count(*) FILTER (WHERE f.status = 'absent') AS alpa,
  ROUND(100.0 * count(*) FILTER (WHERE f.status = 'present') / NULLIF(count(*), 0), 1) AS kehadiran_pct,
  count(*) FILTER (WHERE f.work_date = DATE '2026-12-27' AND f.status = 'present') AS hadir_2026_12_27
FROM public.attendance_daily_facts f
JOIN public.companies c ON c.id = f.company_id
WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
GROUP BY c.code, EXTRACT(YEAR FROM f.work_date)
ORDER BY c.code, tahun;

-- 9.3 Verifikasi Periode Payroll (2025: 12 Final, 2026 Jan–Agu: 8 Final, 2026 Sep–Des: 0)
SELECT
  c.code AS company_code,
  c.currency,
  count(*) FILTER (WHERE pp.period_start BETWEEN '2025-01-01' AND '2025-12-01' AND pp.status = 'finalized') AS final_2025,
  count(*) FILTER (WHERE pp.period_start BETWEEN '2026-01-01' AND '2026-08-01' AND pp.status = 'finalized') AS final_2026_jan_aug,
  count(*) FILTER (WHERE pp.period_start BETWEEN '2026-09-01' AND '2026-12-01') AS payroll_2026_sep_dec_must_be_0,
  (SELECT count(*) FROM public.payroll_records pr WHERE pr.company_id = c.id) AS total_payroll_records,
  (SELECT count(*) FROM public.payroll_statutory_breakdowns psb WHERE psb.company_id = c.id) AS total_statutory_breakdowns,
  (SELECT COALESCE(SUM(pr.net), 0) FROM public.payroll_records pr JOIN public.payroll_periods p2 ON p2.id = pr.period_id WHERE pr.company_id = c.id AND p2.status = 'finalized') AS total_final_net
FROM public.companies c
LEFT JOIN public.payroll_periods pp ON pp.company_id = c.id
WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
GROUP BY c.id, c.code, c.currency
ORDER BY c.code;

-- 9.4 Verifikasi Antrean Pending Des 2026 (PI-HQ) & Total Transaksi Approved 2025–2026
SELECT
  c.code AS company_code,
  (SELECT count(*) FROM public.leave_requests lr WHERE lr.company_id = c.id AND lr.status = 'approved') AS leave_approved,
  (SELECT count(*) FROM public.leave_requests lr WHERE lr.company_id = c.id AND lr.status = 'pending')  AS leave_pending,
  (SELECT count(*) FROM public.attendance_correction_requests acr WHERE acr.company_id = c.id AND acr.status = 'approved') AS corr_approved,
  (SELECT count(*) FROM public.attendance_correction_requests acr WHERE acr.company_id = c.id AND acr.status = 'pending')  AS corr_pending,
  (SELECT count(*) FROM public.overtime_requests o WHERE o.company_id = c.id AND o.status = 'approved') AS ot_approved,
  (SELECT count(*) FROM public.overtime_requests o WHERE o.company_id = c.id AND o.status = 'pending')  AS ot_pending,
  (SELECT count(*) FROM public.approval_instances ai WHERE ai.company_id = c.id AND ai.overall_status = 'pending') AS approval_instances_pending
FROM public.companies c
WHERE c.code IN ('PI-HQ', 'PI-JKT', 'PI-SG')
ORDER BY c.code;
