-- PeopleInsight — Migration 0001: Gate G1 Foundation (Auth, Master Data, RLS, RPC)
-- Timezone contract: Asia/Makassar (WITA)
-- Security contract: RLS on all tables, no direct client writes, SECURITY DEFINER RPCs with SET search_path = ''.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tables
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'employee' CHECK (role IN ('admin', 'employee')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) BETWEEN 1 AND 20),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  employee_code text NOT NULL UNIQUE CHECK (char_length(trim(employee_code)) BETWEEN 2 AND 30),
  full_name text NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 2 AND 100),
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  position text NOT NULL CHECK (char_length(trim(position)) BETWEEN 2 AND 100),
  hire_date date NOT NULL,
  end_date date,
  employment_type text NOT NULL CHECK (employment_type IN ('permanent', 'contract', 'intern')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  phone text,
  address text,
  birth_date date,
  emergency_contact text,
  nik_demo text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employees_end_after_hire CHECK (end_date IS NULL OR end_date >= hire_date),
  CONSTRAINT employees_nik_demo_format CHECK (nik_demo IS NULL OR nik_demo ~ '^[0-9]{16}$')
);

CREATE TABLE public.office_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_m integer NOT NULL DEFAULT 100 CHECK (radius_m BETWEEN 50 AND 500),
  work_start time NOT NULL DEFAULT '08:00:00',
  work_end time NOT NULL DEFAULT '17:00:00',
  late_grace_minutes integer NOT NULL DEFAULT 0 CHECK (late_grace_minutes BETWEEN 0 AND 60),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT office_work_hours_valid CHECK (work_start < work_end)
);

-- Indexes
CREATE INDEX idx_employees_department_id ON public.employees(department_id);
CREATE INDEX idx_employees_status ON public.employees(status);
CREATE UNIQUE INDEX idx_office_locations_singleton_active
  ON public.office_locations(is_active)
  WHERE is_active = true;

-- 2. Updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_departments_updated_at
  BEFORE UPDATE ON public.departments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_employees_updated_at
  BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_office_locations_updated_at
  BEFORE UPDATE ON public.office_locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Auto-create profile row on auth.users insert (always defaults to 'employee')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, role)
  VALUES (NEW.id, 'employee')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. Security & Timezone Helpers
CREATE OR REPLACE FUNCTION public.today_wita()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (now() AT TIME ZONE 'Asia/Makassar')::date;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_employee_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT e.id
  FROM public.employees e
  WHERE e.profile_id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_employee()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.employees e
    JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.profile_id = auth.uid()
      AND p.role = 'employee'
      AND e.status = 'active'
  );
$$;

-- 5. Privileges & RLS
REVOKE ALL ON TABLE public.profiles, public.departments, public.employees, public.office_locations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles, public.departments, public.employees, public.office_locations TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_locations ENABLE ROW LEVEL SECURITY;

-- profiles policies
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

-- departments policies
CREATE POLICY departments_select_admin_or_active_emp ON public.departments
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_employee() AND is_active = true)
    OR id = (
      SELECT e.department_id
      FROM public.employees e
      WHERE e.profile_id = auth.uid()
      LIMIT 1
    )
  );

-- employees policies (employee can read own row to detect inactive status; never other employees)
CREATE POLICY employees_select_own_or_admin ON public.employees
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin());

-- office_locations policies
CREATE POLICY office_locations_select_admin_or_active_emp ON public.office_locations
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND is_active = true));

-- 6. RPCs (SECURITY DEFINER, strict search_path, explicit grants)
CREATE OR REPLACE FUNCTION public.get_my_session_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_emp record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  SELECT p.role INTO v_role
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  SELECT e.id, e.employee_code, e.full_name, e.status, d.name AS department_name
  INTO v_emp
  FROM public.employees e
  LEFT JOIN public.departments d ON d.id = e.department_id
  WHERE e.profile_id = v_uid
  LIMIT 1;

  RETURN jsonb_build_object(
    'user_id', v_uid,
    'role', v_role,
    'employee_id', v_emp.id,
    'employee_code', v_emp.employee_code,
    'full_name', v_emp.full_name,
    'employee_status', v_emp.status,
    'department_name', v_emp.department_name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_provisioned_profiles()
RETURNS TABLE (
  id uuid,
  role text,
  created_at timestamptz,
  linked_employee_id uuid,
  linked_employee_code text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.role,
    p.created_at,
    e.id AS linked_employee_id,
    e.employee_code AS linked_employee_code
  FROM public.profiles p
  LEFT JOIN public.employees e ON e.profile_id = p.id
  ORDER BY p.created_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_department(
  p_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.departments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.departments;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF char_length(v_code) < 1 OR char_length(v_code) > 20 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode departemen harus 1-20 karakter.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama departemen harus 2-100 karakter.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.departments (code, name, is_active)
    VALUES (v_code, v_name, COALESCE(p_is_active, true))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.departments
    SET
      code = v_code,
      name = v_name,
      is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode departemen sudah digunakan.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_employee(
  p_id uuid DEFAULT NULL,
  p_profile_id uuid DEFAULT NULL,
  p_employee_code text DEFAULT NULL,
  p_full_name text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_position text DEFAULT NULL,
  p_hire_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_employment_type text DEFAULT 'permanent'
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_employee_code, '')));
  v_name text := trim(COALESCE(p_full_name, ''));
  v_pos text := trim(COALESCE(p_position, ''));
  v_type text := lower(trim(COALESCE(p_employment_type, '')));
  v_dept_active boolean;
  v_existing public.employees;
  v_row public.employees;
  v_has_tx boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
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
  IF p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Departemen wajib dipilih.';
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

  SELECT d.is_active INTO v_dept_active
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

  IF p_id IS NULL THEN
    IF NOT v_dept_active THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Tidak dapat menambahkan karyawan ke departemen nonaktif.';
    END IF;

    INSERT INTO public.employees (
      profile_id,
      employee_code,
      full_name,
      department_id,
      position,
      hire_date,
      end_date,
      employment_type,
      status
    )
    VALUES (
      p_profile_id,
      v_code,
      v_name,
      p_department_id,
      v_pos,
      p_hire_date,
      p_end_date,
      v_type,
      'active'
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

    IF v_existing.department_id <> p_department_id THEN
      IF NOT v_dept_active THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Departemen tujuan sedang nonaktif.';
      END IF;

      -- Prevent department transfer after transactions exist (PRD M02)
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
      employment_type = v_type
    WHERE id = p_id
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode karyawan atau akun profil sudah tertaut ke karyawan lain.';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_employee_status(
  p_employee_id uuid,
  p_status text
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text := lower(trim(COALESCE(p_status, '')));
  v_existing public.employees;
  v_row public.employees;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF NOT public.is_admin() THEN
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

  RETURN v_row;
END;
$$;

-- Restrict RPC execute grants
REVOKE ALL ON FUNCTION public.today_wita() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_employee_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_employee() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_session_context() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_provisioned_profiles() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_upsert_department(uuid, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_employee_status(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.today_wita() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_employee_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_employee() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_session_context() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_provisioned_profiles() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_department(uuid, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_employee_status(uuid, text) TO authenticated;
