-- =============================================================================
-- PeopleInsight Enterprise HRIS — Migration 0024
-- G9.3H Phase 2 (Package B): Multi-Company Master-Data Hardening
-- =============================================================================
-- Remediates verified multi-tenant master-data & FK defects from G9.3G:
--   1. DEF-G9.3-21: Replace 9 global master-data UNIQUE constraints (+ leave_types)
--                   with company-scoped unique indexes/constraints, upgrade legacy
--                   global leave_type code FKs to composite (company_id, code) FKs,
--                   and fix admin_upsert_leave_policy() version numbering to be
--                   strictly company-scoped.
--   2. DEF-G9.3-20: Scope leave_types lookup by employee/company_id in
--                   create_leave_request(), resubmit_leave_request(), and
--                   sync_leave_request_type(); stamp company_id explicitly on
--                   leave_requests INSERT; seed standard system leave types
--                   (annual_leave, sick, permission) idempotently for existing
--                   and newly created companies in admin_upsert_company().
--   3. DEF-G9.3-22: Enforce dual-layer database-level cross-company FK protection
--                   on public.attendances (composite FK on (company_id, office_id)
--                   + trigger validating office_id, department_id, shift_id,
--                   schedule_id) and public.leave_requests (composite FKs on
--                   (company_id, leave_type_id) and (company_id, leave_type)
--                   + trigger validating leave_type_id, policy_id,
--                   employee_leave_policy_id, assigned_manager_id) plus
--                   attendance_daily_facts (composite FK on (company_id, leave_type)),
--                   with deterministic trg_01/trg_02/trg_03 firing order.
--
-- Rules:
--   - Additive migration only; preserves migrations 0001-0023 untouched.
--   - Zero data loss; fails loudly if pre-migration duplicate/FK audit fails.
--   - Preserves all RLS, RBAC, SECURITY DEFINER (SET search_path = ''), and
--     G1-G14 backward compatibility.
-- =============================================================================

-- =============================================================================
-- SECTION 0: PRE-MIGRATION INTEGRITY & DUPLICATE AUDIT GATE
-- =============================================================================
DO $$
DECLARE
  v_dup_count integer;
  v_fk_violations integer;
BEGIN
  -- 0.1 Audit case-insensitive duplicate codes per company across all 10 master tables
  SELECT
    (SELECT count(*) FROM (SELECT company_id, lower(code) FROM public.leave_types GROUP BY 1, 2 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, lower(policy_code), version FROM public.leave_policies GROUP BY 1, 2, 3 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, lower(code) FROM public.workforce_policies GROUP BY 1, 2 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, upper(code) FROM public.shifts GROUP BY 1, 2 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, upper(code) FROM public.shift_templates GROUP BY 1, 2 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, lower(code) FROM public.overtime_policies GROUP BY 1, 2 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, upper(code) FROM public.business_units GROUP BY 1, 2 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, upper(code) FROM public.branches GROUP BY 1, 2 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, upper(code) FROM public.job_grades GROUP BY 1, 2 HAVING count(*) > 1) s)
    + (SELECT count(*) FROM (SELECT company_id, upper(code) FROM public.job_positions GROUP BY 1, 2 HAVING count(*) > 1) s)
  INTO v_dup_count;

  IF v_dup_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0024_ABORTED: Ditemukan % kelompok kode master-data duplikat dalam perusahaan yang sama. Bersihkan terlebih dahulu tanpa kehilangan data.', v_dup_count;
  END IF;

  -- 0.2 Audit existing cross-company FK references on attendances, leave_requests, and attendance_daily_facts
  SELECT
    (SELECT count(*) FROM public.attendances a JOIN public.office_locations o ON o.id = a.office_id WHERE a.company_id IS DISTINCT FROM o.company_id)
    + (SELECT count(*) FROM public.attendances a JOIN public.departments d ON d.id = a.department_id WHERE a.company_id IS DISTINCT FROM d.company_id)
    + (SELECT count(*) FROM public.attendances a JOIN public.shifts sh ON sh.id = a.shift_id WHERE a.company_id IS DISTINCT FROM sh.company_id)
    + (SELECT count(*) FROM public.attendances a JOIN public.employee_schedules es ON es.id = a.schedule_id WHERE a.company_id IS DISTINCT FROM es.company_id)
    + (SELECT count(*) FROM public.leave_requests lr JOIN public.leave_types lt ON lt.id = lr.leave_type_id WHERE lr.company_id IS DISTINCT FROM lt.company_id)
    + (SELECT count(*) FROM public.leave_requests lr JOIN public.leave_policies lp ON lp.id = lr.policy_id WHERE lr.company_id IS DISTINCT FROM lp.company_id)
    + (SELECT count(*) FROM public.leave_requests lr JOIN public.employee_leave_policies elp ON elp.id = lr.employee_leave_policy_id WHERE lr.company_id IS DISTINCT FROM elp.company_id)
    + (SELECT count(*) FROM public.leave_requests lr JOIN public.employees mgr ON mgr.id = lr.assigned_manager_id WHERE lr.company_id IS DISTINCT FROM mgr.company_id)
    + (
      SELECT count(*)
      FROM public.attendance_daily_facts adf
      WHERE adf.leave_type IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.leave_types lt
          WHERE lt.company_id = adf.company_id AND lt.code = adf.leave_type
        )
    )
  INTO v_fk_violations;

  IF v_fk_violations > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0024_ABORTED: Ditemukan % referensi FK lintas perusahaan pada attendances/leave_requests/attendance_daily_facts.', v_fk_violations;
  END IF;
END;
$$;

-- =============================================================================
-- SECTION 1: COMPANY-SCOPED MASTER-DATA UNIQUENESS (DEF-G9.3-21 + leave_types)
-- =============================================================================

-- 1.1 leave_types: add composite unique constraints first, upgrade dependent FKs, then drop legacy global UNIQUE
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_types_company_code_unique' AND conrelid = 'public.leave_types'::regclass) THEN
    ALTER TABLE public.leave_types
      ADD CONSTRAINT leave_types_company_code_unique UNIQUE (company_id, code);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_types_company_id_id_unique' AND conrelid = 'public.leave_types'::regclass) THEN
    ALTER TABLE public.leave_types
      ADD CONSTRAINT leave_types_company_id_id_unique UNIQUE (company_id, id);
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_leave_types_company_code
  ON public.leave_types (company_id, lower(code));

-- Upgrade legacy global FKs referencing leave_types(code) to company-scoped composite FKs (no DROP CASCADE)
ALTER TABLE public.leave_requests
  DROP CONSTRAINT IF EXISTS leave_requests_leave_type_code_fkey;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_company_leave_type_code_fkey' AND conrelid = 'public.leave_requests'::regclass) THEN
    ALTER TABLE public.leave_requests
      ADD CONSTRAINT leave_requests_company_leave_type_code_fkey
      FOREIGN KEY (company_id, leave_type)
      REFERENCES public.leave_types (company_id, code)
      ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;
END;
$$;

ALTER TABLE public.attendance_daily_facts
  DROP CONSTRAINT IF EXISTS attendance_daily_facts_leave_type_fkey;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_daily_facts_company_leave_type_fkey' AND conrelid = 'public.attendance_daily_facts'::regclass) THEN
    ALTER TABLE public.attendance_daily_facts
      ADD CONSTRAINT attendance_daily_facts_company_leave_type_fkey
      FOREIGN KEY (company_id, leave_type)
      REFERENCES public.leave_types (company_id, code)
      ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;
END;
$$;

-- Now safe to drop legacy global UNIQUE (code) on leave_types with zero CASCADE
ALTER TABLE public.leave_types
  DROP CONSTRAINT IF EXISTS leave_types_code_key;

-- 1.2 leave_policies
ALTER TABLE public.leave_policies
  DROP CONSTRAINT IF EXISTS leave_policies_code_version_unique;
CREATE UNIQUE INDEX IF NOT EXISTS uq_leave_policies_company_code_ver
  ON public.leave_policies (company_id, lower(policy_code), version);

-- 1.3 workforce_policies
ALTER TABLE public.workforce_policies
  DROP CONSTRAINT IF EXISTS workforce_policies_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_workforce_policies_company_code
  ON public.workforce_policies (company_id, lower(code));

-- 1.4 shifts
ALTER TABLE public.shifts
  DROP CONSTRAINT IF EXISTS shifts_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_shifts_company_code
  ON public.shifts (company_id, upper(code));

-- 1.5 shift_templates
ALTER TABLE public.shift_templates
  DROP CONSTRAINT IF EXISTS shift_templates_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_shift_templates_company_code
  ON public.shift_templates (company_id, upper(code));

-- 1.6 overtime_policies
ALTER TABLE public.overtime_policies
  DROP CONSTRAINT IF EXISTS overtime_policies_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_overtime_policies_company_code
  ON public.overtime_policies (company_id, lower(code));

-- 1.7 business_units
ALTER TABLE public.business_units
  DROP CONSTRAINT IF EXISTS business_units_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_business_units_company_code
  ON public.business_units (company_id, upper(code));

-- 1.8 branches
ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS branches_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_branches_company_code
  ON public.branches (company_id, upper(code));

-- 1.9 job_grades
ALTER TABLE public.job_grades
  DROP CONSTRAINT IF EXISTS job_grades_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_job_grades_company_code
  ON public.job_grades (company_id, upper(code));

-- 1.10 job_positions
ALTER TABLE public.job_positions
  DROP CONSTRAINT IF EXISTS job_positions_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_job_positions_company_code
  ON public.job_positions (company_id, upper(code));

-- 1.11 Fix admin_upsert_leave_policy() version numbering to be strictly company-scoped
CREATE OR REPLACE FUNCTION public.admin_upsert_leave_policy(
  p_id uuid,
  p_policy_code text,
  p_leave_type_id uuid,
  p_name text,
  p_effective_from date,
  p_effective_to date,
  p_annual_entitlement_days numeric,
  p_accrual_method text,
  p_proration_cutoff_day integer,
  p_require_full_month_end boolean,
  p_rounding_mode text,
  p_allow_carry_forward boolean,
  p_max_carry_forward_days numeric,
  p_carry_forward_expiry_months integer,
  p_allow_negative_balance boolean,
  p_is_active boolean,
  p_eligibilities jsonb DEFAULT '[]'::jsonb
)
RETURNS public.leave_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_code text := lower(trim(COALESCE(p_policy_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing public.leave_policies;
  v_next_ver integer;
  v_row public.leave_policies;
  v_item jsonb;
  v_emp_types text[];
  v_min_tenure integer;
  v_dept_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('leave.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF COALESCE(p_allow_negative_balance, false) = true THEN RAISE EXCEPTION 'VALIDATION_FAILED: Saldo negatif belum didukung pada rilis ini.'; END IF;
  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan tidak valid.'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan harus 2-100 karakter.'; END IF;
  IF p_effective_from IS NULL OR (p_effective_to IS NOT NULL AND p_effective_to < p_effective_from) THEN RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif kebijakan tidak valid.'; END IF;
  IF p_annual_entitlement_days IS NULL OR p_annual_entitlement_days < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kuota tahunan tidak valid.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.leave_types lt WHERE lt.id = p_leave_type_id AND lt.company_id = v_company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jenis izin tidak ditemukan pada perusahaan aktif.';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.leave_policies WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan.'; END IF;
    IF v_existing.company_id IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF p_id IS NOT NULL AND NOT public.policy_is_used(p_id) THEN
    UPDATE public.leave_policies
    SET
      policy_code = v_code, leave_type_id = p_leave_type_id, name = v_name,
      effective_from = p_effective_from, effective_to = p_effective_to,
      annual_entitlement_days = p_annual_entitlement_days, accrual_method = p_accrual_method,
      proration_cutoff_day = COALESCE(p_proration_cutoff_day, 15),
      require_full_month_end = COALESCE(p_require_full_month_end, true),
      rounding_mode = COALESCE(p_rounding_mode, 'half_up_2dp'),
      allow_carry_forward = COALESCE(p_allow_carry_forward, false),
      max_carry_forward_days = CASE WHEN COALESCE(p_allow_carry_forward, false) THEN COALESCE(p_max_carry_forward_days, 0) ELSE 0 END,
      carry_forward_expiry_months = CASE WHEN COALESCE(p_allow_carry_forward, false) THEN p_carry_forward_expiry_months ELSE NULL END,
      allow_negative_balance = false, is_active = COALESCE(p_is_active, true)
    WHERE id = p_id AND company_id = v_company_id
    RETURNING * INTO v_row;

    DELETE FROM public.leave_policy_eligibilities WHERE policy_id = v_row.id;
  ELSE
    -- Company-scoped version numbering so every company starts independently at version 1
    SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_ver
    FROM public.leave_policies
    WHERE company_id = v_company_id
      AND lower(policy_code) = v_code;

    INSERT INTO public.leave_policies (
      company_id, policy_code, version, leave_type_id, name, effective_from, effective_to,
      annual_entitlement_days, accrual_method, proration_cutoff_day, require_full_month_end,
      rounding_mode, allow_carry_forward, max_carry_forward_days, carry_forward_expiry_months,
      allow_negative_balance, is_active, created_by
    )
    VALUES (
      v_company_id, v_code, v_next_ver, p_leave_type_id, v_name, p_effective_from, p_effective_to,
      p_annual_entitlement_days, p_accrual_method, COALESCE(p_proration_cutoff_day, 15),
      COALESCE(p_require_full_month_end, true), COALESCE(p_rounding_mode, 'half_up_2dp'),
      COALESCE(p_allow_carry_forward, false),
      CASE WHEN COALESCE(p_allow_carry_forward, false) THEN COALESCE(p_max_carry_forward_days, 0) ELSE 0 END,
      CASE WHEN COALESCE(p_allow_carry_forward, false) THEN p_carry_forward_expiry_months ELSE NULL END,
      false, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  END IF;

  IF p_eligibilities IS NOT NULL AND jsonb_typeof(p_eligibilities) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_eligibilities) LOOP
      SELECT array_agg(val) INTO v_emp_types
      FROM jsonb_array_elements_text(COALESCE(v_item->'employment_types', '["permanent"]'::jsonb)) AS val;

      v_min_tenure := COALESCE((v_item->>'min_tenure_months')::integer, 0);
      v_dept_id := NULLIF(trim(COALESCE(v_item->>'department_id', '')), '')::uuid;

      IF v_dept_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.departments d WHERE d.id = v_dept_id AND d.company_id = v_company_id) THEN
        RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen elibilitas berada di luar perusahaan aktif Anda.';
      END IF;

      INSERT INTO public.leave_policy_eligibilities (policy_id, employment_types, min_tenure_months, department_id)
      VALUES (v_row.id, v_emp_types, v_min_tenure, v_dept_id);
    END LOOP;
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_leave_policy(
  uuid, text, uuid, text, date, date, numeric, text, integer, boolean, text, boolean, numeric, integer, boolean, boolean, jsonb
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_leave_policy(
  uuid, text, uuid, text, date, date, numeric, text, integer, boolean, text, boolean, numeric, integer, boolean, boolean, jsonb
) TO authenticated;

-- =============================================================================
-- SECTION 2: MULTI-COMPANY LEAVE TYPES & STANDARD SEEDING (DEF-G9.3-20)
-- =============================================================================

-- 2.1 Idempotent backfill of standard system leave types for all existing companies
INSERT INTO public.leave_types (
  company_id, code, name, description,
  is_paid, deducts_balance, requires_evidence,
  max_days_per_request, is_system, is_active
)
SELECT
  c.id,
  v.code,
  v.name,
  v.description,
  v.is_paid,
  v.deducts_balance,
  v.requires_evidence,
  v.max_days_per_request,
  true,
  true
FROM public.companies c
CROSS JOIN (
  VALUES
    ('annual_leave', 'Cuti Tahunan', 'Cuti tahunan berkuota sesuai kebijakan perusahaan.', true, true, false, 30),
    ('sick', 'Sakit', 'Izin tidak masuk karena sakit.', true, false, true, 30),
    ('permission', 'Izin Pribadi', 'Izin keperluan pribadi atau mendesak.', true, false, false, 30)
) AS v(code, name, description, is_paid, deducts_balance, requires_evidence, max_days_per_request)
ON CONFLICT (company_id, code) DO NOTHING;

-- 2.2 Update admin_upsert_company() to idempotently seed standard leave types for newly created companies
CREATE OR REPLACE FUNCTION public.admin_upsert_company(
  p_id uuid DEFAULT NULL,
  p_group_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_display_name text DEFAULT NULL,
  p_registration_number_demo text DEFAULT NULL,
  p_tax_id_demo text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_logo_url text DEFAULT NULL,
  p_timezone text DEFAULT 'Asia/Makassar',
  p_currency text DEFAULT 'IDR',
  p_is_active boolean DEFAULT true
)
RETURNS public.companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_curr text := upper(trim(COALESCE(p_currency, 'IDR')));
  v_tz text := trim(COALESCE(p_timezone, 'Asia/Makassar'));
  v_group_id uuid := COALESCE(p_group_id, '00000000-0000-4000-8000-000000000001'::uuid);
  v_existing public.companies;
  v_is_group_admin boolean := false;
  v_row public.companies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_id IS NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_company_memberships ucm
      JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
      WHERE ucm.profile_id = v_uid AND ucm.membership_role = 'group_admin'
        AND ucm.is_active = true AND ucm.revoked_at IS NULL AND c.group_id = v_group_id
    ) INTO v_is_group_admin;

    IF NOT (public.is_explicit_global_super_admin(v_uid) OR v_is_group_admin) THEN
      RAISE EXCEPTION 'FORBIDDEN: Pembuatan perusahaan baru memerlukan hak Group Admin grup terkait atau Super Admin global.';
    END IF;
  ELSE
    SELECT * INTO v_existing FROM public.companies WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan tidak ditemukan.'; END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.user_company_memberships ucm
      JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
      WHERE ucm.profile_id = v_uid AND ucm.membership_role = 'group_admin'
        AND ucm.is_active = true AND ucm.revoked_at IS NULL AND c.group_id = v_existing.group_id
    ) INTO v_is_group_admin;

    -- Allow reactivation of inactive company by explicit global super_admin or group_admin of that group
    IF NOT (
      public.is_explicit_global_super_admin(v_uid)
      OR v_is_group_admin
      OR (
        public.can_access_company(p_id)
        AND (
          public.has_operational_permission('organization.manage', 'company', p_id)
          OR public.has_operational_permission('access_control.manage', 'company', p_id)
        )
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Anda tidak berwenang mengubah profil perusahaan ini.';
    END IF;

    IF v_existing.is_default AND COALESCE(p_is_active, true) = false THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Perusahaan bawaan (default) tidak dapat dinonaktifkan.';
    END IF;
  END IF;

  IF v_code !~ '^[A-Z0-9_-]{2,40}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode perusahaan tidak valid.'; END IF;
  IF v_curr !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode mata uang harus 3 huruf ISO.'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.companies (
      group_id, code, legal_name, display_name, registration_number_demo, tax_id_demo,
      address, city, logo_url, timezone, currency, is_active, is_default, created_by
    )
    VALUES (
      v_group_id, v_code, trim(p_legal_name), trim(p_display_name),
      NULLIF(trim(COALESCE(p_registration_number_demo, '')), ''),
      NULLIF(trim(COALESCE(p_tax_id_demo, '')), ''),
      NULLIF(trim(COALESCE(p_address, '')), ''),
      NULLIF(trim(COALESCE(p_city, '')), ''),
      NULLIF(trim(COALESCE(p_logo_url, '')), ''),
      v_tz, v_curr, COALESCE(p_is_active, true), false, v_uid
    )
    RETURNING * INTO v_row;

    INSERT INTO public.company_configs (company_id, employee_code_prefix)
    VALUES (v_row.id, left(v_code, 8) || '-') ON CONFLICT (company_id) DO NOTHING;

    INSERT INTO public.user_company_memberships (profile_id, company_id, membership_role, is_default, is_active, created_by)
    VALUES (v_uid, v_row.id, 'company_admin', false, true, v_uid) ON CONFLICT (profile_id, company_id) DO NOTHING;

    -- Idempotently seed the 3 standard system leave types scoped to the newly created company
    INSERT INTO public.leave_types (
      company_id, code, name, description,
      is_paid, deducts_balance, requires_evidence,
      max_days_per_request, is_system, is_active
    )
    VALUES
      (v_row.id, 'annual_leave', 'Cuti Tahunan', 'Cuti tahunan berkuota sesuai kebijakan perusahaan.', true, true, false, 30, true, true),
      (v_row.id, 'sick', 'Sakit', 'Izin tidak masuk karena sakit.', true, false, true, 30, true, true),
      (v_row.id, 'permission', 'Izin Pribadi', 'Izin keperluan pribadi atau mendesak.', true, false, false, 30, true, true)
    ON CONFLICT (company_id, code) DO NOTHING;
  ELSE
    UPDATE public.companies
    SET
      legal_name = trim(p_legal_name), display_name = trim(p_display_name),
      registration_number_demo = NULLIF(trim(COALESCE(p_registration_number_demo, '')), ''),
      tax_id_demo = NULLIF(trim(COALESCE(p_tax_id_demo, '')), ''),
      address = NULLIF(trim(COALESCE(p_address, '')), ''),
      city = NULLIF(trim(COALESCE(p_city, '')), ''),
      logo_url = NULLIF(trim(COALESCE(p_logo_url, '')), ''),
      timezone = v_tz, currency = v_curr, is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    -- Immediately clear active_company_id for all profiles pointing to a deactivated company
    IF NOT v_row.is_active THEN
      UPDATE public.profiles SET active_company_id = NULL WHERE active_company_id = p_id;
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_company(
  uuid, uuid, text, text, text, text, text, text, text, text, text, text, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_company(
  uuid, uuid, text, text, text, text, text, text, text, text, text, text, boolean
) TO authenticated;

-- 2.3 Update create_leave_request() to strictly scope leave_types by v_emp.company_id and stamp company_id
CREATE OR REPLACE FUNCTION public.create_leave_request(
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_evidence_path text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_lt public.leave_types;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_working_days integer;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_avail numeric(6,2);
  v_stage text;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF NOT public.can_access_company(v_emp.company_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  -- Strictly resolve leave type within the authenticated employee's own company
  SELECT * INTO v_lt
  FROM public.leave_types
  WHERE company_id = v_emp.company_id
    AND lower(code) = v_type
    AND is_active = true;

  IF v_lt.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid atau tidak aktif pada perusahaan Anda.';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date < v_today OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid (mulai minimal hari ini WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > v_lt.max_days_per_request THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin melebihi batas maksimal (%) hari.', v_lt.max_days_per_request;
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  v_working_days := public.count_leave_working_days(p_start_date, p_end_date);
  IF v_working_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
  END IF;

  IF (v_lt.requires_evidence OR (v_lt.evidence_required_after_days IS NOT NULL AND v_working_days >= v_lt.evidence_required_after_days))
     AND v_path IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin ini mewajibkan lampiran bukti.';
  END IF;

  IF v_path IS NOT NULL THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN
      RAISE EXCEPTION 'FORBIDDEN: Path bukti bukan milik Anda.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'leave-evidence' AND o.name = v_path
    ) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID: File bukti izin tidak ditemukan.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  IF v_lt.deducts_balance THEN
    SELECT a.* INTO v_assign
    FROM public.employee_leave_policies a
    WHERE a.employee_id = v_emp.id
      AND a.company_id = v_emp.company_id
      AND a.leave_type_id = v_lt.id
      AND a.effective_from <= p_end_date
      AND (a.effective_to IS NULL OR a.effective_to >= p_start_date)
    ORDER BY a.effective_from ASC
    LIMIT 1;

    IF v_assign.id IS NULL THEN
      RAISE EXCEPTION 'POLICY_NOT_ASSIGNED: Anda belum memiliki kebijakan cuti aktif untuk jenis cuti ini.';
    END IF;

    SELECT * INTO v_pol
    FROM public.leave_policies
    WHERE id = v_assign.policy_id
      AND company_id = v_emp.company_id;

    IF v_pol.id IS NULL THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti tidak sesuai dengan perusahaan karyawan.';
    END IF;

    IF p_start_date < v_assign.effective_from
       OR (v_assign.effective_to IS NOT NULL AND p_end_date > v_assign.effective_to)
       OR p_start_date < v_pol.effective_from
       OR (v_pol.effective_to IS NOT NULL AND p_end_date > v_pol.effective_to) THEN
      RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
    END IF;

    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0)
    INTO v_avail
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = v_emp.id
      AND c.company_id = v_emp.company_id
      AND c.leave_type_id = v_lt.id
      AND c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_end_date
      AND (c.expires_at IS NULL OR c.expires_at >= p_start_date);

    IF v_avail < v_working_days THEN
      RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id
      AND lr.status IN ('pending', 'approved')
      AND lr.start_date <= p_end_date
      AND lr.end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp.id
      AND a.work_date IN (SELECT public.leave_working_dates(p_start_date, p_end_date))
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  v_stage := CASE WHEN v_emp.manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  INSERT INTO public.leave_requests (
    company_id, employee_id, leave_type, leave_type_id, policy_id, employee_leave_policy_id,
    start_date, end_date, reason, evidence_path,
    status, assigned_manager_id, approval_stage
  )
  VALUES (
    v_emp.company_id, v_emp.id, v_lt.code, v_lt.id, v_assign.policy_id, v_assign.id,
    p_start_date, p_end_date, v_reason, v_path,
    'pending', v_emp.manager_id, v_stage
  )
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'employee', 'submitted', NULL
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.create_leave_request(text, date, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_leave_request(text, date, date, text, text) TO authenticated;

-- 2.4 Update resubmit_leave_request() to strictly scope leave_types by v_emp.company_id
CREATE OR REPLACE FUNCTION public.resubmit_leave_request(
  p_leave_id uuid,
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_evidence_path text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_existing public.leave_requests;
  v_lt public.leave_types;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_working_days integer;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_policy_id uuid;
  v_assign_id uuid;
  v_avail numeric(6,2);
  v_next_stage text;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF NOT public.can_access_company(v_emp.company_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp.id OR v_existing.company_id IS DISTINCT FROM v_emp.company_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  -- Strictly resolve leave type within the authenticated employee's own company
  SELECT * INTO v_lt
  FROM public.leave_types
  WHERE company_id = v_emp.company_id
    AND lower(code) = v_type
    AND is_active = true;

  IF v_lt.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid atau tidak aktif pada perusahaan Anda.';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date < v_today OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid (mulai minimal hari ini WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > v_lt.max_days_per_request THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin melebihi batas maksimal (%) hari.', v_lt.max_days_per_request;
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  v_working_days := public.count_leave_working_days(p_start_date, p_end_date);
  IF v_working_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
  END IF;

  IF (v_lt.requires_evidence OR (v_lt.evidence_required_after_days IS NOT NULL AND v_working_days >= v_lt.evidence_required_after_days))
     AND v_path IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin ini mewajibkan lampiran bukti.';
  END IF;

  IF v_path IS NOT NULL AND v_path IS DISTINCT FROM v_existing.evidence_path THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN
      RAISE EXCEPTION 'FORBIDDEN: Path bukti bukan milik Anda.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'leave-evidence' AND o.name = v_path
    ) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID: File bukti izin tidak ditemukan.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  IF v_lt.deducts_balance THEN
    IF v_existing.leave_type_id = v_lt.id
       AND v_existing.start_date = p_start_date
       AND v_existing.end_date = p_end_date
       AND v_existing.policy_id IS NOT NULL THEN
      v_policy_id := v_existing.policy_id;
      v_assign_id := v_existing.employee_leave_policy_id;
    ELSE
      SELECT a.* INTO v_assign
      FROM public.employee_leave_policies a
      WHERE a.employee_id = v_emp.id
        AND a.company_id = v_emp.company_id
        AND a.leave_type_id = v_lt.id
        AND a.effective_from <= p_end_date
        AND (a.effective_to IS NULL OR a.effective_to >= p_start_date)
      ORDER BY a.effective_from ASC
      LIMIT 1;

      IF v_assign.id IS NULL THEN
        RAISE EXCEPTION 'POLICY_NOT_ASSIGNED: Anda belum memiliki kebijakan cuti aktif untuk tanggal/jenis cuti baru.';
      END IF;

      SELECT * INTO v_pol
      FROM public.leave_policies
      WHERE id = v_assign.policy_id
        AND company_id = v_emp.company_id;

      IF v_pol.id IS NULL THEN
        RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti tidak sesuai dengan perusahaan karyawan.';
      END IF;

      IF p_start_date < v_assign.effective_from
         OR (v_assign.effective_to IS NOT NULL AND p_end_date > v_assign.effective_to)
         OR p_start_date < v_pol.effective_from
         OR (v_pol.effective_to IS NOT NULL AND p_end_date > v_pol.effective_to) THEN
        RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
      END IF;

      v_policy_id := v_assign.policy_id;
      v_assign_id := v_assign.id;
    END IF;

    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0)
    INTO v_avail
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = v_emp.id
      AND c.company_id = v_emp.company_id
      AND c.leave_type_id = v_lt.id
      AND c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_end_date
      AND (c.expires_at IS NULL OR c.expires_at >= p_start_date);

    IF v_avail < v_working_days THEN
      RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
    END IF;
  ELSE
    v_policy_id := NULL;
    v_assign_id := NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id
      AND lr.id <> v_existing.id
      AND lr.status IN ('pending', 'approved')
      AND lr.start_date <= p_end_date
      AND lr.end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp.id
      AND a.work_date IN (SELECT public.leave_working_dates(p_start_date, p_end_date))
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  UPDATE public.leave_requests
  SET
    leave_type = v_lt.code,
    leave_type_id = v_lt.id,
    policy_id = v_policy_id,
    employee_leave_policy_id = v_assign_id,
    start_date = p_start_date,
    end_date = p_end_date,
    reason = v_reason,
    evidence_path = v_path,
    approval_stage = v_next_stage
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'employee', 'resubmitted', NULL
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.resubmit_leave_request(uuid, text, date, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resubmit_leave_request(uuid, text, date, date, text, text) TO authenticated;

-- 2.5 Harden sync_leave_request_type() to strictly filter & validate by NEW.company_id
CREATE OR REPLACE FUNCTION public.sync_leave_request_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lt public.leave_types;
BEGIN
  IF NEW.leave_type_id IS NOT NULL THEN
    SELECT * INTO v_lt FROM public.leave_types WHERE id = NEW.leave_type_id;
    IF v_lt.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid.';
    END IF;
    IF v_lt.company_id IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jenis izin (%) berada di luar perusahaan karyawan (%).', v_lt.company_id, NEW.company_id;
    END IF;
    NEW.leave_type := v_lt.code;
  ELSE
    SELECT * INTO v_lt
    FROM public.leave_types
    WHERE company_id = NEW.company_id
      AND lower(code) = lower(trim(COALESCE(NEW.leave_type, '')));
    IF v_lt.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid untuk perusahaan ini.';
    END IF;
    NEW.leave_type := v_lt.code;
    NEW.leave_type_id := v_lt.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_leave_request_type() FROM PUBLIC, authenticated, anon;

-- =============================================================================
-- SECTION 3: DUAL-LAYER DATABASE-LEVEL CROSS-COMPANY FK PROTECTION (DEF-G9.3-22)
-- =============================================================================

-- 3.1 Native PostgreSQL composite FKs on attendances.office_id and leave_requests.leave_type_id
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_locations_company_id_id_unique' AND conrelid = 'public.office_locations'::regclass) THEN
    ALTER TABLE public.office_locations
      ADD CONSTRAINT office_locations_company_id_id_unique UNIQUE (company_id, id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendances_company_office_fkey' AND conrelid = 'public.attendances'::regclass) THEN
    ALTER TABLE public.attendances
      ADD CONSTRAINT attendances_company_office_fkey
      FOREIGN KEY (company_id, office_id)
      REFERENCES public.office_locations (company_id, id)
      ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_company_leave_type_fkey' AND conrelid = 'public.leave_requests'::regclass) THEN
    ALTER TABLE public.leave_requests
      ADD CONSTRAINT leave_requests_company_leave_type_fkey
      FOREIGN KEY (company_id, leave_type_id)
      REFERENCES public.leave_types (company_id, id)
      ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;
END;
$$;

-- 3.2 attendances: deterministic trigger order (trg_01 sync -> trg_02 same-company FK check)
CREATE OR REPLACE FUNCTION public.enforce_same_company_attendances()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_co uuid;
BEGIN
  IF NEW.office_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.office_locations WHERE id = NEW.office_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Lokasi kantor (%) berada di luar perusahaan karyawan (%).', v_co, NEW.company_id;
    END IF;
  END IF;

  IF NEW.department_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.departments WHERE id = NEW.department_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen (%) berada di luar perusahaan karyawan (%).', v_co, NEW.company_id;
    END IF;
  END IF;

  IF NEW.shift_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.shifts WHERE id = NEW.shift_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Shift (%) berada di luar perusahaan karyawan (%).', v_co, NEW.company_id;
    END IF;
  END IF;

  IF NEW.schedule_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.employee_schedules WHERE id = NEW.schedule_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jadwal kerja (%) berada di luar perusahaan karyawan (%).', v_co, NEW.company_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_same_company_attendances() FROM PUBLIC, authenticated, anon;

DROP TRIGGER IF EXISTS trg_attendances_sync_emp_company ON public.attendances;
DROP TRIGGER IF EXISTS trg_01_attendances_sync_company ON public.attendances;
CREATE TRIGGER trg_01_attendances_sync_company
  BEFORE INSERT OR UPDATE OF company_id, employee_id ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.sync_company_id_from_employee();

DROP TRIGGER IF EXISTS trg_02_attendances_same_company ON public.attendances;
CREATE TRIGGER trg_02_attendances_same_company
  BEFORE INSERT OR UPDATE OF company_id, employee_id, office_id, department_id, shift_id, schedule_id ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_attendances();

-- 3.3 leave_requests: deterministic trigger order (trg_01 sync -> trg_02 leave_type sync -> trg_03 same-company FK check)
CREATE OR REPLACE FUNCTION public.enforce_same_company_leave_requests()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_co uuid;
BEGIN
  IF NEW.leave_type_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.leave_types WHERE id = NEW.leave_type_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jenis izin (%) berada di luar perusahaan karyawan (%).', v_co, NEW.company_id;
    END IF;
  END IF;

  IF NEW.policy_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.leave_policies WHERE id = NEW.policy_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti (%) berada di luar perusahaan karyawan (%).', v_co, NEW.company_id;
    END IF;
  END IF;

  IF NEW.employee_leave_policy_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.employee_leave_policies WHERE id = NEW.employee_leave_policy_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan kebijakan cuti (%) berada di luar perusahaan karyawan (%).', v_co, NEW.company_id;
    END IF;
  END IF;

  IF NEW.assigned_manager_id IS NOT NULL THEN
    SELECT company_id INTO v_co FROM public.employees WHERE id = NEW.assigned_manager_id;
    IF v_co IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Manajer persetujuan (%) berada di luar perusahaan karyawan (%).', v_co, NEW.company_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_same_company_leave_requests() FROM PUBLIC, authenticated, anon;

DROP TRIGGER IF EXISTS trg_leave_requests_sync_emp_company ON public.leave_requests;
DROP TRIGGER IF EXISTS trg_01_leave_requests_sync_company ON public.leave_requests;
CREATE TRIGGER trg_01_leave_requests_sync_company
  BEFORE INSERT OR UPDATE OF company_id, employee_id ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.sync_company_id_from_employee();

DROP TRIGGER IF EXISTS trg_sync_leave_request_type ON public.leave_requests;
DROP TRIGGER IF EXISTS trg_02_leave_requests_sync_type ON public.leave_requests;
CREATE TRIGGER trg_02_leave_requests_sync_type
  BEFORE INSERT OR UPDATE OF company_id, employee_id, leave_type, leave_type_id ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.sync_leave_request_type();

DROP TRIGGER IF EXISTS trg_03_leave_requests_same_company ON public.leave_requests;
CREATE TRIGGER trg_03_leave_requests_same_company
  BEFORE INSERT OR UPDATE OF company_id, employee_id, leave_type_id, policy_id, employee_leave_policy_id, assigned_manager_id ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_company_leave_requests();
