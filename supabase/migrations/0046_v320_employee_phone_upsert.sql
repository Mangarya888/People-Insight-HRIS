-- =============================================================================
-- Migration 0046: v3.2.0-B Employee Phone Upsert (QA-HIGH-03)
-- Extends public.admin_upsert_employee to accept optional p_phone text so HR
-- can store/update WhatsApp-ready phone numbers directly from Add/Edit Employee
-- forms while maintaining strict SECURITY DEFINER + SET search_path = '' locks.
-- =============================================================================

DROP FUNCTION IF EXISTS public.admin_upsert_employee(
  uuid, uuid, text, text, uuid, text, date, date, text, uuid
);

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
  p_manager_id uuid DEFAULT NULL,
  p_phone text DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_employee_code, '')));
  v_name text := pg_catalog.btrim(COALESCE(p_full_name, ''));
  v_pos text := pg_catalog.btrim(COALESCE(p_position, ''));
  v_type text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_employment_type, '')));
  v_phone text := NULLIF(pg_catalog.btrim(COALESCE(p_phone, '')), '');
  v_phone_digits text;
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

  IF pg_catalog.char_length(v_code) < 2 OR pg_catalog.char_length(v_code) > 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode karyawan harus 2-30 karakter.';
  END IF;
  IF pg_catalog.char_length(v_name) < 2 OR pg_catalog.char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama lengkap harus 2-100 karakter.';
  END IF;
  IF pg_catalog.char_length(v_pos) < 2 OR pg_catalog.char_length(v_pos) > 100 THEN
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

  IF v_phone IS NOT NULL THEN
    v_phone_digits := pg_catalog.regexp_replace(v_phone, '[^0-9]', '', 'g');
    IF pg_catalog.char_length(v_phone) > 20
       OR pg_catalog.char_length(v_phone_digits) < 8
       OR pg_catalog.char_length(v_phone_digits) > 15
       OR v_phone !~ '^\+?[0-9][0-9\s\-()]{6,19}$' THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Format nomor HP tidak valid (8-15 digit, contoh 0812xxxxxxxx atau +62812xxxxxxxx).';
    END IF;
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

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('employee_hierarchy'));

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
      hire_date, end_date, employment_type, status, manager_id, phone
    )
    VALUES (
      v_dept_company_id, p_profile_id, v_code, v_name, p_department_id, v_pos,
      p_hire_date, p_end_date, v_type, 'active', p_manager_id, v_phone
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

      IF pg_catalog.to_regclass('public.attendances') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.attendances WHERE employee_id = $1)' INTO v_has_tx USING p_id;
        IF v_has_tx THEN
          RAISE EXCEPTION 'VALIDATION_FAILED: Perpindahan departemen ditolak karena karyawan sudah memiliki catatan absensi.';
        END IF;
      END IF;
      IF pg_catalog.to_regclass('public.leave_requests') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.leave_requests WHERE employee_id = $1)' INTO v_has_tx USING p_id;
        IF v_has_tx THEN
          RAISE EXCEPTION 'VALIDATION_FAILED: Perpindahan departemen ditolak karena karyawan sudah memiliki pengajuan izin.';
        END IF;
      END IF;
      IF pg_catalog.to_regclass('public.payroll_records') IS NOT NULL THEN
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
      manager_id = p_manager_id,
      phone = v_phone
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
        updated_at = pg_catalog.now()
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

REVOKE ALL ON FUNCTION public.admin_upsert_employee(
  uuid, uuid, text, text, uuid, text, date, date, text, uuid, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_upsert_employee(
  uuid, uuid, text, text, uuid, text, date, date, text, uuid, text
) TO authenticated;

NOTIFY pgrst, 'reload schema';
