-- =============================================================================
-- Migration 0038: v2.5.1 Contract Sync, Headcount Reconciliation & Leave Policy
--                 Default Eligibility (Audit Closure Wave 1)
-- =============================================================================
-- Resolves:
--   - BUG-P1-02: Sync employee_contracts.status/valid_to on employee deactivation
--                (admin_set_employee_status) and end_date updates
--                (admin_upsert_employee), respecting chk_emp_contracts_half_open_range
--                (valid_to IS NULL OR valid_to > valid_from).
--   - BUG-P1-06: Join public.employees with e.status = 'active' inside
--                get_group_workforce_headcount so Dashboard KPI #1, banner, and
--                GroupHeadcountTable match TodayAttendanceExceptionPanel and
--                Analytics 100%.
--   - BUG-P2-04: Guarantee leave policy eligibility passes cleanly on policies
--                with no custom restrictions and seed 1 default eligibility rule
--                for PI-HQ's annual_std (Kebijakan Cuti Tahunan Standar) if empty.
--
-- Rollback notes:
--   Restore prior function definitions of admin_set_employee_status,
--   admin_upsert_employee, get_group_workforce_headcount, and
--   is_employee_eligible_for_policy from migrations 0014/0019/0030, and
--   optionally remove the seeded default leave_policy_eligibilities row.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. admin_set_employee_status: close active contracts upon deactivation
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_employee_status(
  p_employee_id uuid,
  p_status text
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status text := lower(trim(COALESCE(p_status, '')));
  v_existing public.employees;
  v_row public.employees;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_employee_id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.'; END IF;
  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menonaktifkan akun karyawan milik sendiri.';
  END IF;
  IF NOT public.has_employee_permission('employee.manage', p_employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_status NOT IN ('active', 'inactive') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Status karyawan tidak valid.';
  END IF;

  SELECT * INTO v_existing
  FROM public.employees e
  WHERE e.id = p_employee_id
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;

  IF v_existing.status = 'inactive' AND v_status = 'active' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Reaktivasi karyawan nonaktif berada di luar ruang lingkup MVP.';
  END IF;

  IF v_existing.status = v_status THEN
    RETURN v_existing;
  END IF;

  UPDATE public.employees
  SET
    status = 'inactive',
    end_date = COALESCE(end_date, GREATEST(hire_date, public.today_wita()))
  WHERE id = p_employee_id
  RETURNING * INTO v_row;

  -- Close all remaining active contracts (respecting valid_to > valid_from check)
  UPDATE public.employee_contracts ec
  SET
    status = 'terminated',
    valid_to = GREATEST(ec.valid_from + 1, COALESCE(v_row.end_date, public.today_wita())),
    updated_at = now()
  WHERE ec.employee_id = v_row.id
    AND ec.company_id = v_row.company_id
    AND ec.status = 'active';

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_employee_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_employee_status(uuid, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. admin_upsert_employee: sync end_date changes to latest active contract
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_upsert_employee(
  p_id uuid DEFAULT NULL,
  p_profile_id uuid DEFAULT NULL,
  p_employee_code text DEFAULT NULL,
  p_full_name text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_position text DEFAULT NULL,
  p_hire_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_employment_type text DEFAULT 'permanent',
  p_manager_id uuid DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_employee_code, '')));
  v_name text := trim(COALESCE(p_full_name, ''));
  v_pos text := trim(COALESCE(p_position, ''));
  v_type text := lower(trim(COALESCE(p_employment_type, '')));
  v_dept_active boolean;
  v_dept_company_id uuid;
  v_existing public.employees;
  v_row public.employees;
  v_has_tx boolean := false;
  v_mgr_status text;
  v_mgr_profile_id uuid;
  v_mgr_company_id uuid;
  v_cycle_found boolean := false;
  v_depth_exceeded boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen wajib dipilih.';
  END IF;

  IF p_id IS NULL THEN
    IF NOT (
      public.has_operational_permission('employee.create', 'department', p_department_id)
      OR public.has_operational_permission('employee.manage', 'department', p_department_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF p_profile_id IS NOT NULL AND NOT public.has_operational_permission('employee.manage', 'department', p_department_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  ELSE
    IF public.current_employee_id() IS NOT NULL AND p_id = public.current_employee_id() THEN
      RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengubah master kepegawaian milik sendiri melalui jalur admin.';
    END IF;
    IF NOT (
      public.has_employee_permission('employee.update', p_id)
      OR public.has_employee_permission('employee.manage', p_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF char_length(v_code) < 2 OR char_length(v_code) > 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode karyawan harus 2-30 karakter.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama lengkap harus 2-100 karakter.';
  END IF;
  IF char_length(v_pos) < 2 OR char_length(v_pos) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jabatan harus 2-100 karakter.';
  END IF;
  IF p_hire_date IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal bergabung wajib diisi.';
  END IF;
  IF p_end_date IS NOT NULL AND p_end_date < p_hire_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal selesai tidak boleh sebelum tanggal bergabung.';
  END IF;
  IF v_type NOT IN ('permanent', 'contract', 'intern') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis kepegawaian tidak valid.';
  END IF;

  SELECT d.is_active, d.company_id INTO v_dept_active, v_dept_company_id
  FROM public.departments d
  WHERE d.id = p_department_id;

  IF v_dept_active IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak ditemukan.';
  END IF;

  IF p_profile_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = p_profile_id AND pr.role = 'employee') THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Akun profil tidak ditemukan atau bukan role employee.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('employee_hierarchy'));

  IF p_manager_id IS NOT NULL THEN
    IF p_id IS NOT NULL AND p_manager_id = p_id THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak dapat menjadi atasan bagi dirinya sendiri.';
    END IF;

    SELECT e.status, e.profile_id, e.company_id
    INTO v_mgr_status, v_mgr_profile_id, v_mgr_company_id
    FROM public.employees e
    WHERE e.id = p_manager_id;

    IF v_mgr_status IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Atasan langsung tidak ditemukan.';
    END IF;
    IF v_mgr_company_id <> v_dept_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Atasan langsung harus berada pada perusahaan yang sama.';
    END IF;
    IF v_mgr_status <> 'active' THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Atasan langsung harus berstatus aktif.';
    END IF;
    IF v_mgr_profile_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Atasan langsung harus sudah tertaut ke akun login.';
    END IF;

    IF p_id IS NOT NULL THEN
      WITH RECURSIVE ancestors(id, manager_id, depth) AS (
        SELECT e.id, e.manager_id, 1
        FROM public.employees e
        WHERE e.id = p_manager_id
        UNION ALL
        SELECT parent.id, parent.manager_id, a.depth + 1
        FROM public.employees parent
        JOIN ancestors a ON a.manager_id = parent.id
        WHERE a.depth < 50
      )
      SELECT
        EXISTS (SELECT 1 FROM ancestors WHERE id = p_id),
        EXISTS (SELECT 1 FROM ancestors WHERE depth >= 50)
      INTO v_cycle_found, v_depth_exceeded;

      IF v_cycle_found IS DISTINCT FROM false OR v_depth_exceeded IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Penunjukan atasan menyebabkan siklus hierarki atau melebihi batas kedalaman.';
      END IF;
    END IF;
  END IF;

  IF p_id IS NULL THEN
    IF NOT v_dept_active THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Tidak dapat menambahkan karyawan ke departemen nonaktif.';
    END IF;

    INSERT INTO public.employees (
      company_id, profile_id, employee_code, full_name, department_id, position,
      hire_date, end_date, employment_type, status, manager_id
    )
    VALUES (
      v_dept_company_id, p_profile_id, v_code, v_name, p_department_id, v_pos,
      p_hire_date, p_end_date, v_type, 'active', p_manager_id
    )
    RETURNING * INTO v_row;
  ELSE
    SELECT * INTO v_existing
    FROM public.employees e
    WHERE e.id = p_id
    FOR UPDATE;

    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
    END IF;

    IF v_existing.company_id <> v_dept_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen tujuan berada di luar perusahaan karyawan.';
    END IF;

    IF v_existing.profile_id IS DISTINCT FROM p_profile_id
       AND NOT public.has_employee_permission('employee.manage', p_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;

    IF v_existing.department_id <> p_department_id THEN
      IF NOT (
        public.has_operational_permission('employee.update', 'department', p_department_id)
        OR public.has_operational_permission('employee.manage', 'department', p_department_id)
      ) THEN
        RAISE EXCEPTION 'FORBIDDEN';
      END IF;

      IF NOT v_dept_active THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tujuan sedang nonaktif.';
      END IF;

      IF to_regclass('public.attendances') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.attendances WHERE employee_id = $1)' INTO v_has_tx USING p_id;
        IF v_has_tx THEN
          RAISE EXCEPTION 'VALIDATION_FAILED: Perpindahan departemen ditolak karena karyawan sudah memiliki catatan absensi.';
        END IF;
      END IF;
      IF to_regclass('public.leave_requests') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.leave_requests WHERE employee_id = $1)' INTO v_has_tx USING p_id;
        IF v_has_tx THEN
          RAISE EXCEPTION 'VALIDATION_FAILED: Perpindahan departemen ditolak karena karyawan sudah memiliki pengajuan izin.';
        END IF;
      END IF;
      IF to_regclass('public.payroll_records') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_records WHERE employee_id = $1)' INTO v_has_tx USING p_id;
        IF v_has_tx THEN
          RAISE EXCEPTION 'VALIDATION_FAILED: Perpindahan departemen ditolak karena karyawan sudah memiliki catatan payroll.';
        END IF;
      END IF;
    END IF;

    UPDATE public.employees
    SET
      profile_id = p_profile_id,
      employee_code = v_code,
      full_name = v_name,
      department_id = p_department_id,
      position = v_pos,
      hire_date = p_hire_date,
      end_date = p_end_date,
      employment_type = v_type,
      manager_id = p_manager_id
    WHERE id = p_id
    RETURNING * INTO v_row;

    -- Sync end_date -> valid_to on the latest active contract (respecting valid_to > valid_from)
    IF v_existing.end_date IS DISTINCT FROM p_end_date
       OR (
         p_end_date IS NOT NULL
         AND EXISTS (
           SELECT 1
           FROM public.employee_contracts ec
           WHERE ec.employee_id = v_row.id
             AND ec.company_id = v_row.company_id
             AND ec.status = 'active'
             AND ec.valid_to IS DISTINCT FROM GREATEST(ec.valid_from + 1, p_end_date)
         )
       ) THEN
      UPDATE public.employee_contracts ec
      SET
        valid_to = CASE
          WHEN p_end_date IS NULL THEN NULL
          ELSE GREATEST(ec.valid_from + 1, p_end_date)
        END,
        updated_at = now()
      WHERE ec.id = (
        SELECT ec2.id
        FROM public.employee_contracts ec2
        WHERE ec2.employee_id = v_row.id
          AND ec2.company_id = v_row.company_id
          AND ec2.status = 'active'
        ORDER BY ec2.valid_from DESC, ec2.created_at DESC
        LIMIT 1
      );
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode karyawan atau tautan akun sudah digunakan.';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text, uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. get_group_workforce_headcount: strictly filter employees.status = 'active'
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_group_workforce_headcount(
  p_as_of_date date DEFAULT NULL
)
RETURNS TABLE(
  company_id uuid,
  company_code text,
  company_name text,
  unique_active_individuals bigint,
  total_active_contracts bigint,
  active_employee_records bigint,
  rehire_contract_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_as_of date := COALESCE(p_as_of_date, (now() AT TIME ZONE 'Asia/Makassar')::date);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  RETURN QUERY
  SELECT
    c.id AS company_id,
    c.code AS company_code,
    c.display_name AS company_name,
    COUNT(DISTINCT ec.person_id) FILTER (
      WHERE e.status = 'active'
        AND ec.status = 'active'
        AND ec.valid_from <= v_as_of
        AND (ec.valid_to IS NULL OR v_as_of < ec.valid_to)
    ) AS unique_active_individuals,
    COUNT(ec.id) FILTER (
      WHERE e.status = 'active'
        AND ec.status = 'active'
        AND ec.valid_from <= v_as_of
        AND (ec.valid_to IS NULL OR v_as_of < ec.valid_to)
    ) AS total_active_contracts,
    COUNT(DISTINCT ec.employee_id) FILTER (
      WHERE e.status = 'active'
        AND ec.status = 'active'
        AND ec.valid_from <= v_as_of
        AND (ec.valid_to IS NULL OR v_as_of < ec.valid_to)
    ) AS active_employee_records,
    COUNT(ec.id) FILTER (
      WHERE e.status = 'active'
        AND ec.status = 'active'
        AND ec.is_rehire = true
        AND ec.valid_from <= v_as_of
        AND (ec.valid_to IS NULL OR v_as_of < ec.valid_to)
    ) AS rehire_contract_count
  FROM public.companies c
  LEFT JOIN public.employee_contracts ec ON ec.company_id = c.id
  LEFT JOIN public.employees e ON e.id = ec.employee_id AND e.company_id = ec.company_id
  WHERE c.is_active = true
    AND public.can_access_company(c.id)
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('employee.manage', 'company', c.id)
      OR public.has_operational_permission('organization.view', 'company', c.id)
    )
  GROUP BY c.id, c.code, c.display_name
  ORDER BY c.code;
END;
$$;

REVOKE ALL ON FUNCTION public.get_group_workforce_headcount(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_workforce_headcount(date) TO authenticated;

-- Backfill safety: close any orphaned active contracts belonging to inactive employees
UPDATE public.employee_contracts ec
SET
  status = 'terminated',
  valid_to = GREATEST(ec.valid_from + 1, COALESCE(e.end_date, public.today_wita())),
  updated_at = now()
FROM public.employees e
WHERE ec.employee_id = e.id
  AND ec.company_id = e.company_id
  AND e.status = 'inactive'
  AND ec.status = 'active';

-- -----------------------------------------------------------------------------
-- 4. Leave Policy Eligibility: guarantee open eligibility when no rules exist
--    and seed default eligibility row for PI-HQ annual_std if empty (BUG-P2-04)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_employee_eligible_for_policy(
  p_emp public.employees,
  p_policy_id uuid,
  p_as_of_date date
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_has_rules boolean;
  v_matched boolean;
BEGIN
  IF p_emp.hire_date > p_as_of_date THEN
    RETURN false;
  END IF;
  IF p_emp.end_date IS NOT NULL THEN
    IF p_emp.end_date < p_as_of_date THEN
      RETURN false;
    END IF;
  ELSIF p_emp.status = 'inactive' THEN
    RETURN false;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.leave_policy_eligibilities WHERE policy_id = p_policy_id)
  INTO v_has_rules;

  -- Policy without explicit restriction rows is eligible for all active employees
  IF NOT v_has_rules THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.leave_policy_eligibilities el
    WHERE el.policy_id = p_policy_id
      AND p_emp.employment_type = ANY(el.employment_types)
      AND (p_emp.hire_date + make_interval(months => el.min_tenure_months))::date <= p_as_of_date
      AND (el.department_id IS NULL OR el.department_id = p_emp.department_id)
  ) INTO v_matched;

  RETURN v_matched;
END;
$$;

INSERT INTO public.leave_policy_eligibilities (
  policy_id,
  employment_types,
  min_tenure_months,
  department_id
)
SELECT
  lp.id,
  ARRAY['permanent', 'contract', 'intern']::text[],
  0,
  NULL
FROM public.leave_policies lp
WHERE lp.company_id = '00000000-0000-4000-8000-000000000010'::uuid
  AND lp.policy_code = 'annual_std'
  AND lp.is_active = true
  AND NOT EXISTS (
    SELECT 1
    FROM public.leave_policy_eligibilities lpe
    WHERE lpe.policy_id = lp.id
  );
