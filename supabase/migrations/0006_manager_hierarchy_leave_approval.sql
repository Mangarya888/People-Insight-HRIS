-- PeopleInsight HRIS 2.0 — Migration 0006: Manager Hierarchy & Multi-Level Leave Approval
-- Scope:
--   1. employees.manager_id + anti-self-manager + serialized cycle prevention
--   2. leave_requests multi-stage metadata + state consistency constraint + safe backfill
--   3. leave_approval_logs append-only table (ON DELETE RESTRICT, immutable trigger)
--   4. Updated & new SECURITY DEFINER RPCs with strict search_path = '' and compatible locks
--   5. Updated RLS & leave-evidence storage policies (no subordinate PII exposure)

-- ============================================================================
-- 1. SCHEMA CHANGES
-- ============================================================================

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS manager_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT;

ALTER TABLE public.employees
  DROP CONSTRAINT IF EXISTS employees_no_self_manager;
ALTER TABLE public.employees
  ADD CONSTRAINT employees_no_self_manager CHECK (manager_id IS NULL OR manager_id <> id);

CREATE INDEX IF NOT EXISTS idx_employees_manager_id
  ON public.employees(manager_id);

ALTER TABLE public.leave_requests
  ADD COLUMN IF NOT EXISTS assigned_manager_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approval_stage text NOT NULL DEFAULT 'hr',
  ADD COLUMN IF NOT EXISTS manager_reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS manager_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS manager_note text;

-- Safe backward-compatible backfill for existing rows
UPDATE public.leave_requests
SET approval_stage = CASE
  WHEN status = 'pending' THEN 'hr'
  ELSE 'completed'
END;

ALTER TABLE public.leave_requests
  DROP CONSTRAINT IF EXISTS leave_requests_approval_stage_check;
ALTER TABLE public.leave_requests
  ADD CONSTRAINT leave_requests_approval_stage_check
  CHECK (approval_stage IN ('manager', 'hr', 'returned', 'completed'));

ALTER TABLE public.leave_requests
  DROP CONSTRAINT IF EXISTS leave_requests_stage_status_consistent;
ALTER TABLE public.leave_requests
  ADD CONSTRAINT leave_requests_stage_status_consistent CHECK (
    (status = 'pending' AND approval_stage IN ('manager', 'hr', 'returned'))
    OR (status IN ('approved', 'rejected', 'cancelled') AND approval_stage = 'completed')
  );

CREATE INDEX IF NOT EXISTS idx_leave_requests_assigned_mgr
  ON public.leave_requests(assigned_manager_id, approval_stage, status);

-- Append-only approval history table
CREATE TABLE IF NOT EXISTS public.leave_approval_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leave_request_id uuid NOT NULL REFERENCES public.leave_requests(id) ON DELETE RESTRICT,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role_label text NOT NULL CHECK (actor_role_label IN ('employee', 'manager', 'hr')),
  action text NOT NULL CHECK (action IN ('submitted', 'resubmitted', 'approved', 'rejected', 'returned', 'cancelled', 'escalated')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_leave_approval_logs_req_created
  ON public.leave_approval_logs(leave_request_id, created_at ASC);

CREATE OR REPLACE FUNCTION public.prevent_leave_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'FORBIDDEN: leave_approval_logs bersifat append-only dan tidak dapat diubah atau dihapus.';
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_approval_logs_immutable ON public.leave_approval_logs;
CREATE TRIGGER trg_leave_approval_logs_immutable
  BEFORE UPDATE OR DELETE ON public.leave_approval_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_leave_log_mutation();

-- ============================================================================
-- 2. PRIVILEGES, RLS & STORAGE POLICIES
-- ============================================================================

REVOKE ALL ON TABLE public.leave_approval_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.leave_approval_logs TO authenticated;

ALTER TABLE public.leave_approval_logs ENABLE ROW LEVEL SECURITY;

-- Expand leave_requests SELECT to assigned active manager
DROP POLICY IF EXISTS leave_requests_select_own_or_admin ON public.leave_requests;
DROP POLICY IF EXISTS leave_requests_select_own_mgr_or_admin ON public.leave_requests;
CREATE POLICY leave_requests_select_own_mgr_or_admin ON public.leave_requests
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_employee() AND employee_id = public.current_employee_id())
    OR (public.is_active_employee() AND assigned_manager_id = public.current_employee_id())
  );

-- leave_approval_logs SELECT: owner, assigned manager of the request, or admin
DROP POLICY IF EXISTS leave_approval_logs_select ON public.leave_approval_logs;
CREATE POLICY leave_approval_logs_select ON public.leave_approval_logs
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_employee()
      AND EXISTS (
        SELECT 1
        FROM public.leave_requests lr
        WHERE lr.id = leave_approval_logs.leave_request_id
          AND (
            lr.employee_id = public.current_employee_id()
            OR lr.assigned_manager_id = public.current_employee_id()
          )
      )
    )
  );

-- Expand leave-evidence storage SELECT to assigned manager of the specific leave request
DROP POLICY IF EXISTS leave_evidence_storage_select ON storage.objects;
CREATE POLICY leave_evidence_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'leave-evidence'
    AND (
      public.is_admin()
      OR (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
      OR (
        public.is_active_employee()
        AND EXISTS (
          SELECT 1
          FROM public.leave_requests lr
          WHERE lr.evidence_path = name
            AND lr.assigned_manager_id = public.current_employee_id()
        )
      )
    )
  );

-- ============================================================================
-- 3. UPDATED & NEW POSTGRESQL RPCs
-- ============================================================================

-- 3.1 admin_upsert_employee (drop exact 9-arg signature without CASCADE, recreate with p_manager_id DEFAULT NULL)
DROP FUNCTION IF EXISTS public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text);

CREATE FUNCTION public.admin_upsert_employee(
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
  v_mgr_status text;
  v_mgr_profile_id uuid;
  v_cycle_found boolean := false;
  v_depth_exceeded boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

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

  -- Serialize all hierarchy mutations to prevent concurrent cycle creation
  PERFORM pg_advisory_xact_lock(hashtext('employee_hierarchy'));

  IF p_manager_id IS NOT NULL THEN
    IF p_id IS NOT NULL AND p_manager_id = p_id THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak dapat menjadi atasan bagi dirinya sendiri.';
    END IF;

    SELECT e.status, e.profile_id
    INTO v_mgr_status, v_mgr_profile_id
    FROM public.employees e
    WHERE e.id = p_manager_id;

    IF v_mgr_status IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Atasan langsung tidak ditemukan.';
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
      profile_id, employee_code, full_name, department_id, position,
      hire_date, end_date, employment_type, status, manager_id
    )
    VALUES (
      p_profile_id, v_code, v_name, p_department_id, v_pos,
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

    IF v_existing.department_id <> p_department_id THEN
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
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode karyawan atau akun profil sudah tertaut ke karyawan lain.';
END;
$$;

-- 3.2 create_leave_request (snapshot assigned_manager_id, set stage, insert log)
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
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_has_weekday boolean;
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

  IF v_type NOT IN ('permission', 'sick', 'annual_leave') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid.';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date < v_today OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid (mulai minimal hari ini WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin maksimal 30 hari kalender.';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d(dt)
    WHERE EXTRACT(ISODOW FROM d.dt) BETWEEN 1 AND 5
  ) INTO v_has_weekday;

  IF NOT v_has_weekday THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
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
      AND a.work_date BETWEEN p_start_date AND p_end_date
      AND EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  v_stage := CASE WHEN v_emp.manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  INSERT INTO public.leave_requests (
    employee_id, leave_type, start_date, end_date, reason, evidence_path,
    status, assigned_manager_id, approval_stage
  )
  VALUES (
    v_emp.id, v_type, p_start_date, p_end_date, v_reason, v_path,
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

-- 3.3 manager_review_leave_request (Stage 1: approve -> hr, return -> returned, reject -> rejected)
CREATE OR REPLACE FUNCTION public.manager_review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mgr_emp_id uuid;
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.leave_requests;
  v_next_status text;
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

  v_mgr_emp_id := public.current_employee_id();
  IF v_mgr_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_decision NOT IN ('approved', 'rejected', 'returned') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan atasan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('rejected', 'returned') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter saat menolak atau mengembalikan.';
  END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  -- Prevent self-approval & unauthorized manager access
  IF v_existing.employee_id = v_mgr_emp_id OR v_existing.assigned_manager_id IS DISTINCT FROM v_mgr_emp_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  IF v_decision = 'approved' THEN
    v_next_status := 'pending';
    v_next_stage := 'hr';
  ELSIF v_decision = 'returned' THEN
    v_next_status := 'pending';
    v_next_stage := 'returned';
  ELSE
    v_next_status := 'rejected';
    v_next_stage := 'completed';
  END IF;

  UPDATE public.leave_requests
  SET
    status = v_next_status,
    approval_stage = v_next_stage,
    manager_reviewed_by = v_uid,
    manager_reviewed_at = now(),
    manager_note = v_note
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'manager', v_decision, v_note
  );

  RETURN v_row;
END;
$$;

-- 3.4 resubmit_leave_request (Employee revises returned request; preserves assigned_manager_id & logs)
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
  v_emp_id uuid;
  v_existing public.leave_requests;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_has_weekday boolean;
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

  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  IF v_type NOT IN ('permission', 'sick', 'annual_leave') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid.';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date < v_today OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid (mulai minimal hari ini WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin maksimal 30 hari kalender.';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d(dt)
    WHERE EXTRACT(ISODOW FROM d.dt) BETWEEN 1 AND 5
  ) INTO v_has_weekday;

  IF NOT v_has_weekday THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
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

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp_id
      AND lr.id <> v_existing.id
      AND lr.status IN ('pending', 'approved')
      AND lr.start_date <= p_end_date
      AND lr.end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp_id
      AND a.work_date BETWEEN p_start_date AND p_end_date
      AND EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  -- Preserve assigned_manager_id snapshot
  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  UPDATE public.leave_requests
  SET
    leave_type = v_type,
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

-- 3.5 cancel_leave_request (non-terminal pending requests only; logs cancellation)
CREATE OR REPLACE FUNCTION public.cancel_leave_request(p_leave_id uuid)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.leave_requests;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_existing.status <> 'pending' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));

  UPDATE public.leave_requests
  SET
    status = 'cancelled',
    approval_stage = 'completed'
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'employee', 'cancelled', NULL
  );

  RETURN v_row;
END;
$$;

-- 3.6 review_leave_request (Stage 2 HR final decision; deterministic payroll locks)
CREATE OR REPLACE FUNCTION public.review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.leave_requests;
  v_row public.leave_requests;
  v_period_finalized boolean := false;
  v_month_start date;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  IF v_decision = 'approved' THEN
    -- Deterministic ascending payroll period locks to synchronize with finalize_payroll (0004)
    FOR v_month_start IN
      SELECT DISTINCT date_trunc('month', d)::date AS m_start
      FROM generate_series(v_existing.start_date, v_existing.end_date, interval '1 day') AS d
      ORDER BY m_start ASC
    LOOP
      PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_month_start::text));
    END LOOP;

    IF EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.employee_id = v_existing.employee_id
        AND lr.id <> v_existing.id
        AND lr.status = 'approved'
        AND lr.start_date <= v_existing.end_date
        AND lr.end_date >= v_existing.start_date
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.attendances a
      WHERE a.employee_id = v_existing.employee_id
        AND a.work_date BETWEEN v_existing.start_date AND v_existing.end_date
        AND EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    IF to_regclass('public.payroll_periods') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE status = ''finalized'' AND period_start <= $1 AND period_end >= $2)'
      INTO v_period_finalized
      USING v_existing.end_date, v_existing.start_date;

      IF v_period_finalized THEN
        RAISE EXCEPTION 'PERIOD_FINALIZED';
      END IF;
    END IF;
  END IF;

  UPDATE public.leave_requests
  SET
    status = v_decision,
    approval_stage = 'completed',
    reviewed_by = v_uid,
    reviewed_at = now(),
    review_note = v_note
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'hr', v_decision, v_note
  );

  RETURN v_row;
END;
$$;

-- 3.7 admin_escalate_leave_to_hr (HR recovery when assigned manager is inactive or unlinked)
CREATE OR REPLACE FUNCTION public.admin_escalate_leave_to_hr(
  p_leave_id uuid,
  p_note text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.leave_requests;
  v_mgr_status text;
  v_mgr_profile uuid;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  IF v_existing.assigned_manager_id IS NOT NULL THEN
    SELECT e.status, e.profile_id
    INTO v_mgr_status, v_mgr_profile
    FROM public.employees e
    WHERE e.id = v_existing.assigned_manager_id;

    IF v_mgr_status = 'active' AND v_mgr_profile IS NOT NULL THEN
      RAISE EXCEPTION 'INVALID_STATUS: Atasan langsung masih aktif; eskalasi hanya untuk atasan nonaktif.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  UPDATE public.leave_requests
  SET approval_stage = 'hr'
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'hr', 'escalated', COALESCE(v_note, 'Dieskalasi ke HR karena atasan tidak aktif.')
  );

  RETURN v_row;
END;
$$;

-- 3.8 get_manager_leave_requests (safe subordinate leave queue without exposing PII)
CREATE OR REPLACE FUNCTION public.get_manager_leave_requests()
RETURNS TABLE (
  id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  leave_type text,
  start_date date,
  end_date date,
  reason text,
  evidence_path text,
  status text,
  approval_stage text,
  manager_note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mgr_emp_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_mgr_emp_id := public.current_employee_id();
  IF v_mgr_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  RETURN QUERY
  SELECT
    lr.id,
    lr.employee_id,
    e.employee_code,
    e.full_name,
    lr.leave_type,
    lr.start_date,
    lr.end_date,
    lr.reason,
    lr.evidence_path,
    lr.status,
    lr.approval_stage,
    lr.manager_note,
    lr.created_at
  FROM public.leave_requests lr
  JOIN public.employees e ON e.id = lr.employee_id
  WHERE lr.assigned_manager_id = v_mgr_emp_id
    AND lr.employee_id <> v_mgr_emp_id
  ORDER BY
    CASE WHEN lr.status = 'pending' AND lr.approval_stage = 'manager' THEN 0 ELSE 1 END,
    lr.created_at DESC;
END;
$$;

-- 3.9 get_leave_approval_logs (authorized chronological history)
CREATE OR REPLACE FUNCTION public.get_leave_approval_logs(p_leave_id uuid)
RETURNS TABLE (
  id uuid,
  leave_request_id uuid,
  actor_role_label text,
  action text,
  note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_req public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_req FROM public.leave_requests lr WHERE lr.id = p_leave_id;
  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  IF NOT public.is_admin() THEN
    IF NOT public.is_active_employee() THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    v_emp_id := public.current_employee_id();
    IF v_emp_id IS NULL OR (v_req.employee_id <> v_emp_id AND v_req.assigned_manager_id IS DISTINCT FROM v_emp_id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    l.id,
    l.leave_request_id,
    l.actor_role_label,
    l.action,
    l.note,
    l.created_at
  FROM public.leave_approval_logs l
  WHERE l.leave_request_id = p_leave_id
  ORDER BY l.created_at ASC;
END;
$$;

-- ============================================================================
-- 4. FUNCTION GRANTS
-- ============================================================================

REVOKE ALL ON FUNCTION public.prevent_leave_log_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_leave_request(text, date, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.manager_review_leave_request(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resubmit_leave_request(uuid, text, date, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_leave_request(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_leave_request(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_escalate_leave_to_hr(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_manager_leave_requests() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_leave_approval_logs(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_upsert_employee(uuid, uuid, text, text, uuid, text, date, date, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_leave_request(text, date, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manager_review_leave_request(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resubmit_leave_request(uuid, text, date, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_leave_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_leave_request(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_escalate_leave_to_hr(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_manager_leave_requests() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_leave_approval_logs(uuid) TO authenticated;
