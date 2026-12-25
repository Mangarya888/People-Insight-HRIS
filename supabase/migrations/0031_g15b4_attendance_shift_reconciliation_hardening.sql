-- =============================================================================
-- Migration 0031: G15-B.4 Attendance, GPS, Shift & Reconciliation Hardening
--                 (M05-M08 + DEF-G15B4-01 + EXP-4)
-- =============================================================================
-- Scope:
--   - DEF-G15B4-01 & M05: Company-scoped timezone resolution from
--     public.companies.timezone (PI-HQ: Asia/Makassar, PI-SG: Asia/Singapore,
--     safe fallback 'Asia/Makassar') in record_check_in & record_check_out.
--     Additive columns early_leave_minutes & overtime_minutes on attendances.
--     Accurate overnight shift (22:00-06:00) calculation.
--   - M06: Server-side GPS & office validation helper (range, accuracy <= 50m,
--     Haversine radius, active office, same-company office check).
--   - M07 & EXP-4 (Part 1): Versioned schedule revision table (anti-duplicate
--     active draft) + optimistic lock RPC returning OPTIMISTIC_LOCK_CONFLICT_409.
--     Cross-company & overlap guard on schedule revisions.
--   - M08 & EXP-4 (Part 2): Reconciliation batch table with invariant CHECK
--     (total_rows = accepted_rows + duplicate_rows + rejected_rows),
--     idempotent reconcile_attendance_batch RPC (handles overnight 22:00-06:00),
--     locked period snapshot table/RPC, and separate post-lock adjustment queue.
--
-- Backward compatibility:
--   - Strictly additive; preserves existing 4-arg signatures of record_check_in
--     and record_check_out and keeps compute_shift_window_wita intact.
--   - All new SECURITY DEFINER functions use SET search_path = ''.
--   - All new tables enable RLS and include company_id + composite FKs.
--
-- Rollback notes (manual, non-destructive order if ever needed):
--   1. DROP FUNCTION: queue_post_lock_adjustment, lock_attendance_period,
--      reconcile_attendance_batch, revise_employee_schedule_versioned,
--      validate_attendance_gps, compute_shift_window_tz,
--      get_company_timezone.
--   2. DROP TABLE: post_lock_adjustment_queue, attendance_locked_periods,
--      attendance_reconciliation_batches, employee_schedule_revisions.
--   3. Restore prior bodies of record_check_in & record_check_out from 0024/0019.
--   4. DROP COLUMN early_leave_minutes, overtime_minutes FROM public.attendances.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. DEF-G15B4-01: Company timezone helper & TZ-aware shift window function
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_company_timezone(p_company_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tz text;
BEGIN
  IF p_company_id IS NULL THEN
    RETURN 'Asia/Makassar';
  END IF;

  SELECT NULLIF(btrim(c.timezone), '') INTO v_tz
  FROM public.companies c
  WHERE c.id = p_company_id;

  IF v_tz IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_timezone_names WHERE name = v_tz
  ) THEN
    RETURN 'Asia/Makassar';
  END IF;

  RETURN v_tz;
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_shift_window_tz(
  p_work_date date,
  p_start_time time without time zone,
  p_end_time time without time zone,
  p_is_overnight boolean,
  p_timezone text DEFAULT 'Asia/Makassar'
)
RETURNS TABLE(start_at timestamp with time zone, end_at timestamp with time zone)
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT
    ((p_work_date::text || ' ' || p_start_time::text)::timestamp AT TIME ZONE COALESCE(NULLIF(btrim(p_timezone), ''), 'Asia/Makassar')) AS start_at,
    ((
      (CASE WHEN p_is_overnight OR p_end_time <= p_start_time THEN (p_work_date + 1) ELSE p_work_date END)::text
      || ' ' || p_end_time::text
    )::timestamp AT TIME ZONE COALESCE(NULLIF(btrim(p_timezone), ''), 'Asia/Makassar')) AS end_at;
$$;

-- Additive attendance metrics columns for check-out & overnight calculations
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'attendances' AND column_name = 'early_leave_minutes'
  ) THEN
    ALTER TABLE public.attendances ADD COLUMN early_leave_minutes integer NOT NULL DEFAULT 0 CHECK (early_leave_minutes >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'attendances' AND column_name = 'overtime_minutes'
  ) THEN
    ALTER TABLE public.attendances ADD COLUMN overtime_minutes integer NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_employee_schedules_id_company'
      AND connamespace = 'public'::regnamespace
  ) THEN
    ALTER TABLE public.employee_schedules
      ADD CONSTRAINT uq_employee_schedules_id_company UNIQUE (id, company_id);
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. M06: Server-side GPS & office location validation helper
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_attendance_gps(
  p_company_id uuid,
  p_office_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_office public.office_locations;
  v_distance double precision;
BEGIN
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Koordinat lokasi tidak valid.';
  END IF;

  IF p_accuracy_m IS NULL OR p_accuracy_m < 0 OR p_accuracy_m > 50 THEN
    RAISE EXCEPTION 'GPS_INACCURATE: Akurasi GPS melebihi batas maksimum 50m.';
  END IF;

  IF p_office_id IS NULL THEN
    SELECT * INTO v_office
    FROM public.office_locations
    WHERE company_id = p_company_id AND is_active = true
    LIMIT 1;
  ELSE
    SELECT * INTO v_office
    FROM public.office_locations
    WHERE id = p_office_id;

    IF v_office.id IS NULL THEN
      RAISE EXCEPTION 'OFFICE_NOT_FOUND: Lokasi kantor tidak ditemukan.';
    END IF;

    IF v_office.company_id IS DISTINCT FROM p_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Lokasi kantor berada di perusahaan berbeda.';
    END IF;

    IF NOT v_office.is_active THEN
      RAISE EXCEPTION 'OFFICE_INACTIVE: Lokasi kantor sudah tidak aktif.';
    END IF;
  END IF;

  IF v_office.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor perusahaan belum dikonfigurasi oleh HR.';
  END IF;

  v_distance := public.haversine_distance_m(p_lat, p_lng, v_office.latitude, v_office.longitude);
  IF v_distance > v_office.radius_m THEN
    RAISE EXCEPTION 'OUTSIDE_RADIUS: Jarak %m melebihi radius kantor %m.', round(v_distance::numeric, 1), v_office.radius_m;
  END IF;

  RETURN jsonb_build_object(
    'office_id', v_office.id,
    'office_name', v_office.name,
    'distance_m', round(v_distance::numeric, 2),
    'radius_m', v_office.radius_m,
    'valid', true
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. M05 + DEF-G15B4-01: Update record_check_in & record_check_out
--    to use company actual timezone (not hardcoded 'Asia/Makassar')
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_check_in(
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision,
  p_photo_path text
)
RETURNS public.attendances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_office public.office_locations;
  v_sched public.employee_schedules;
  v_shift public.shifts;
  v_tz text;
  v_now timestamptz := now();
  v_today date;
  v_distance double precision;
  v_sched_start time;
  v_sched_end time;
  v_sched_start_at timestamptz;
  v_sched_end_at timestamptz;
  v_grace integer;
  v_late_threshold timestamptz;
  v_late_seconds double precision;
  v_late_minutes integer := 0;
  v_path text := trim(COALESCE(p_photo_path, ''));
  v_row public.attendances;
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

  v_tz := public.get_company_timezone(v_emp.company_id);
  v_today := (v_now AT TIME ZONE v_tz)::date;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Koordinat lokasi tidak valid.';
  END IF;
  IF p_accuracy_m IS NULL OR p_accuracy_m < 0 OR p_accuracy_m > 50 THEN
    RAISE EXCEPTION 'GPS_INACCURATE';
  END IF;

  IF v_path NOT LIKE (v_uid::text || '/%') THEN
    RAISE EXCEPTION 'FORBIDDEN: Path foto bukan milik Anda.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'attendance-photos' AND o.name = v_path
  ) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto absensi tidak ditemukan.';
  END IF;

  SELECT * INTO v_office
  FROM public.office_locations
  WHERE company_id = v_emp.company_id AND is_active = true
  LIMIT 1;
  IF v_office.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor perusahaan belum dikonfigurasi oleh HR.';
  END IF;

  v_distance := public.haversine_distance_m(p_lat, p_lng, v_office.latitude, v_office.longitude);
  IF v_distance > v_office.radius_m THEN RAISE EXCEPTION 'OUTSIDE_RADIUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  -- Check if period is already locked for this company
  IF EXISTS (
    SELECT 1 FROM public.attendance_locked_periods lp
    WHERE lp.company_id = v_emp.company_id
      AND v_today BETWEEN lp.period_start AND lp.period_end
  ) THEN
    RAISE EXCEPTION 'PERIOD_LOCKED: Periode absensi sudah dikunci.';
  END IF;

  SELECT * INTO v_sched FROM public.employee_schedules es
  WHERE es.employee_id = v_emp.id AND es.company_id = v_emp.company_id AND es.work_date = v_today LIMIT 1;

  IF v_sched.id IS NOT NULL THEN
    IF v_sched.is_day_off THEN RAISE EXCEPTION 'DAY_OFF_SCHEDULED: Hari ini merupakan jadwal libur Anda.'; END IF;
    SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_sched.shift_id AND s.company_id = v_emp.company_id;
    v_sched_start := v_shift.start_time;
    v_sched_end := v_shift.end_time;
    SELECT w.start_at, w.end_at INTO v_sched_start_at, v_sched_end_at
    FROM public.compute_shift_window_tz(v_today, v_shift.start_time, v_shift.end_time, v_shift.is_overnight, v_tz) w;
    v_grace := v_shift.grace_minutes;
    v_late_threshold := v_sched_start_at + make_interval(mins => (v_shift.flex_window_minutes + v_grace));
  ELSE
    IF EXTRACT(ISODOW FROM v_today) NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'NOT_WORKDAY'; END IF;
    v_sched_start := v_office.work_start;
    v_sched_end := v_office.work_end;
    SELECT w.start_at, w.end_at INTO v_sched_start_at, v_sched_end_at
    FROM public.compute_shift_window_tz(v_today, v_office.work_start, v_office.work_end, v_office.work_end <= v_office.work_start, v_tz) w;
    v_grace := v_office.late_grace_minutes;
    v_late_threshold := v_sched_start_at + make_interval(mins => v_grace);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id AND lr.status = 'approved' AND v_today BETWEEN lr.start_date AND lr.end_date
  ) THEN RAISE EXCEPTION 'LEAVE_CONFLICT'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a WHERE a.employee_id = v_emp.id AND a.work_date = v_today
  ) THEN RAISE EXCEPTION 'ALREADY_CHECKED_IN'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a WHERE a.in_photo_path = v_path OR a.out_photo_path = v_path
  ) THEN RAISE EXCEPTION 'UPLOAD_INVALID: Foto sudah digunakan pada transaksi lain.'; END IF;

  v_late_seconds := EXTRACT(EPOCH FROM (v_now - v_late_threshold));
  IF v_late_seconds > 0 THEN v_late_minutes := CEIL(v_late_seconds / 60.0)::integer; END IF;

  INSERT INTO public.attendances (
    company_id, employee_id, work_date, office_id, department_id,
    check_in_at, in_photo_path,
    in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m,
    scheduled_start, scheduled_end, grace_minutes, late_minutes,
    schedule_id, shift_id, scheduled_start_at, scheduled_end_at
  )
  VALUES (
    v_emp.company_id, v_emp.id, v_today, v_office.id, v_emp.department_id,
    v_now, v_path,
    p_lat, p_lng, p_accuracy_m, v_distance,
    v_office.latitude, v_office.longitude, v_office.radius_m,
    v_sched_start, v_sched_end, v_grace, v_late_minutes,
    v_sched.id, v_shift.id, v_sched_start_at, v_sched_end_at
  )
  RETURNING * INTO v_row;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN RAISE EXCEPTION 'ALREADY_CHECKED_IN';
END;
$$;

CREATE OR REPLACE FUNCTION public.record_check_out(
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision,
  p_photo_path text
)
RETURNS public.attendances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_office public.office_locations;
  v_tz text;
  v_now timestamptz := now();
  v_today date;
  v_distance double precision;
  v_path text := trim(COALESCE(p_photo_path, ''));
  v_existing public.attendances;
  v_shift public.shifts;
  v_raw_minutes integer;
  v_break_deduction integer := 0;
  v_worked_minutes integer;
  v_early_leave_minutes integer := 0;
  v_overtime_minutes integer := 0;
  v_row public.attendances;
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

  v_tz := public.get_company_timezone(v_emp.company_id);
  v_today := (v_now AT TIME ZONE v_tz)::date;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Koordinat lokasi tidak valid.';
  END IF;
  IF p_accuracy_m IS NULL OR p_accuracy_m < 0 OR p_accuracy_m > 50 THEN RAISE EXCEPTION 'GPS_INACCURATE'; END IF;
  IF v_path NOT LIKE (v_uid::text || '/%') THEN RAISE EXCEPTION 'FORBIDDEN: Path foto bukan milik Anda.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'attendance-photos' AND o.name = v_path) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto absensi tidak ditemukan.';
  END IF;

  SELECT * INTO v_office FROM public.office_locations WHERE company_id = v_emp.company_id AND is_active = true LIMIT 1;
  IF v_office.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor perusahaan belum dikonfigurasi oleh HR.'; END IF;

  v_distance := public.haversine_distance_m(p_lat, p_lng, v_office.latitude, v_office.longitude);
  IF v_distance > v_office.radius_m THEN RAISE EXCEPTION 'OUTSIDE_RADIUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  SELECT * INTO v_existing
  FROM public.attendances a
  WHERE a.employee_id = v_emp.id
    AND a.company_id = v_emp.company_id
    AND a.check_out_at IS NULL
    AND (
      a.work_date = v_today
      OR (a.work_date = (v_today - 1) AND a.scheduled_end_at IS NOT NULL AND v_now <= (a.scheduled_end_at + interval '12 hours'))
    )
  ORDER BY a.work_date DESC LIMIT 1 FOR UPDATE;

  IF v_existing.id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.attendances a WHERE a.employee_id = v_emp.id AND a.work_date = v_today AND a.check_out_at IS NOT NULL) THEN
      RAISE EXCEPTION 'ALREADY_CHECKED_OUT';
    END IF;
    RAISE EXCEPTION 'NO_CHECK_IN';
  END IF;

  IF EXISTS (SELECT 1 FROM public.attendances a WHERE a.in_photo_path = v_path OR a.out_photo_path = v_path) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto sudah digunakan pada transaksi lain.';
  END IF;

  v_raw_minutes := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_existing.check_in_at)) / 60.0)::integer);
  IF v_existing.shift_id IS NOT NULL THEN
    SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_existing.shift_id AND s.company_id = v_emp.company_id;
    IF v_shift.id IS NOT NULL AND NOT v_shift.break_is_paid AND v_raw_minutes > v_shift.break_minutes THEN
      v_break_deduction := v_shift.break_minutes;
    END IF;
  END IF;
  v_worked_minutes := GREATEST(0, v_raw_minutes - v_break_deduction);

  IF v_existing.scheduled_end_at IS NOT NULL THEN
    IF v_now < v_existing.scheduled_end_at THEN
      v_early_leave_minutes := CEIL(EXTRACT(EPOCH FROM (v_existing.scheduled_end_at - v_now)) / 60.0)::integer;
    ELSIF v_now > v_existing.scheduled_end_at THEN
      v_overtime_minutes := FLOOR(EXTRACT(EPOCH FROM (v_now - v_existing.scheduled_end_at)) / 60.0)::integer;
    END IF;
  END IF;

  UPDATE public.attendances
  SET
    check_out_at = v_now,
    out_photo_path = v_path,
    out_lat = p_lat, out_lng = p_lng, out_accuracy_m = p_accuracy_m, out_distance_m = v_distance,
    out_office_lat = v_office.latitude, out_office_lng = v_office.longitude, out_radius_m = v_office.radius_m,
    worked_minutes = v_worked_minutes,
    early_leave_minutes = v_early_leave_minutes,
    overtime_minutes = v_overtime_minutes
  WHERE id = v_existing.id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. M07 & EXP-4 (Part 1): Versioned Schedule Revisions + Optimistic Lock 409
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_schedule_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  schedule_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  work_date date NOT NULL,
  revision_no integer NOT NULL CHECK (revision_no >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'superseded')),
  proposed_shift_id uuid REFERENCES public.shifts(id) ON DELETE RESTRICT,
  proposed_is_day_off boolean NOT NULL DEFAULT false,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_sched_rev_sched_company
    FOREIGN KEY (schedule_id, company_id) REFERENCES public.employee_schedules(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_sched_rev_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT
);

-- Anti-duplicate active draft per (company_id, employee_id, work_date)
CREATE UNIQUE INDEX IF NOT EXISTS uq_sched_rev_one_draft
  ON public.employee_schedule_revisions (company_id, employee_id, work_date)
  WHERE status = 'draft';

CREATE INDEX IF NOT EXISTS idx_sched_rev_company_sched
  ON public.employee_schedule_revisions (company_id, schedule_id, revision_no DESC);

DROP TRIGGER IF EXISTS trg_sched_rev_updated_at ON public.employee_schedule_revisions;
CREATE TRIGGER trg_sched_rev_updated_at
  BEFORE UPDATE ON public.employee_schedule_revisions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.employee_schedule_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sched_rev_select_scoped ON public.employee_schedule_revisions;
CREATE POLICY sched_rev_select_scoped ON public.employee_schedule_revisions
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (public.is_active_employee() AND employee_id = public.current_employee_id())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.is_current_user_super_admin()
          OR public.has_operational_permission('attendance.manage', 'company', company_id)
          OR public.has_operational_permission('schedule.manage', 'company', company_id)
        )
      )
    )
  );

CREATE OR REPLACE FUNCTION public.revise_employee_schedule_versioned(
  p_company_id uuid,
  p_schedule_id uuid,
  p_expected_version integer,
  p_new_shift_id uuid DEFAULT NULL,
  p_is_day_off boolean DEFAULT false,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sched public.employee_schedules;
  v_shift public.shifts;
  v_tz text;
  v_start_at timestamptz;
  v_end_at timestamptz;
  v_next_rev integer;
  v_rev_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('attendance.manage', 'company', p_company_id)
       OR public.has_operational_permission('schedule.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin revisi jadwal pada perusahaan ini.';
  END IF;

  SELECT * INTO v_sched
  FROM public.employee_schedules
  WHERE id = p_schedule_id AND company_id = p_company_id
  FOR UPDATE;

  IF v_sched.id IS NULL THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Jadwal tidak ditemukan pada perusahaan ini.';
  END IF;

  IF v_sched.version <> p_expected_version THEN
    RAISE EXCEPTION 'OPTIMISTIC_LOCK_CONFLICT_409: Versi jadwal berubah (diharapkan %, aktual %). Muat ulang data.', p_expected_version, v_sched.version;
  END IF;

  IF NOT p_is_day_off THEN
    IF p_new_shift_id IS NULL THEN
      RAISE EXCEPTION 'SHIFT_REQUIRED: Shift wajib dipilih bila bukan hari libur.';
    END IF;
    SELECT * INTO v_shift FROM public.shifts WHERE id = p_new_shift_id AND is_active = true;
    IF v_shift.id IS NULL OR v_shift.company_id IS DISTINCT FROM p_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Shift tidak valid atau lintas perusahaan.';
    END IF;
    v_tz := public.get_company_timezone(p_company_id);
    SELECT w.start_at, w.end_at INTO v_start_at, v_end_at
    FROM public.compute_shift_window_tz(v_sched.work_date, v_shift.start_time, v_shift.end_time, v_shift.is_overnight, v_tz) w;
  ELSE
    v_start_at := NULL;
    v_end_at := NULL;
  END IF;

  SELECT COALESCE(MAX(revision_no), 0) + 1 INTO v_next_rev
  FROM public.employee_schedule_revisions
  WHERE company_id = p_company_id AND schedule_id = p_schedule_id;

  -- Mark previous published revision as superseded
  UPDATE public.employee_schedule_revisions
  SET status = 'superseded'
  WHERE company_id = p_company_id AND schedule_id = p_schedule_id AND status = 'published';

  -- Insert new published revision (preserves history)
  INSERT INTO public.employee_schedule_revisions (
    company_id, schedule_id, employee_id, work_date, revision_no, status,
    proposed_shift_id, proposed_is_day_off, note, created_by, published_at
  ) VALUES (
    p_company_id, p_schedule_id, v_sched.employee_id, v_sched.work_date, v_next_rev, 'published',
    CASE WHEN p_is_day_off THEN NULL ELSE p_new_shift_id END,
    p_is_day_off, p_note, auth.uid(), now()
  )
  RETURNING id INTO v_rev_id;

  -- Bump version atomically on employee_schedules (does NOT mutate past attendances rows)
  UPDATE public.employee_schedules
  SET shift_id = CASE WHEN p_is_day_off THEN NULL ELSE p_new_shift_id END,
      is_day_off = p_is_day_off,
      scheduled_start_at = v_start_at,
      scheduled_end_at = v_end_at,
      note = COALESCE(p_note, note),
      version = version + 1
  WHERE id = p_schedule_id AND company_id = p_company_id;

  RETURN jsonb_build_object(
    'revision_id', v_rev_id,
    'schedule_id', p_schedule_id,
    'revision_no', v_next_rev,
    'new_version', p_expected_version + 1,
    'status', 'published'
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. M08 & EXP-4 (Part 2): Reconciliation Batches, Locked Periods, Post-Lock Queue
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_reconciliation_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (char_length(btrim(idempotency_key)) BETWEEN 4 AND 120),
  total_rows integer NOT NULL CHECK (total_rows >= 0),
  accepted_rows integer NOT NULL CHECK (accepted_rows >= 0),
  duplicate_rows integer NOT NULL CHECK (duplicate_rows >= 0),
  rejected_rows integer NOT NULL CHECK (rejected_rows >= 0),
  details jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_recon_batch_company_idem UNIQUE (company_id, idempotency_key),
  CONSTRAINT chk_recon_batch_invariant CHECK (total_rows = accepted_rows + duplicate_rows + rejected_rows)
);

CREATE INDEX IF NOT EXISTS idx_recon_batches_company ON public.attendance_reconciliation_batches (company_id, created_at DESC);

ALTER TABLE public.attendance_reconciliation_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recon_batches_select_hr ON public.attendance_reconciliation_batches;
CREATE POLICY recon_batches_select_hr ON public.attendance_reconciliation_batches
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('attendance.manage', 'company', company_id)
    )
  );

CREATE TABLE IF NOT EXISTS public.attendance_locked_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  period_start date NOT NULL,
  period_end date NOT NULL,
  snapshot_hash text NOT NULL,
  attendance_count integer NOT NULL DEFAULT 0,
  total_worked_minutes bigint NOT NULL DEFAULT 0,
  total_late_minutes bigint NOT NULL DEFAULT 0,
  total_overtime_minutes bigint NOT NULL DEFAULT 0,
  locked_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  locked_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_locked_periods_id_company UNIQUE (id, company_id),
  CONSTRAINT chk_locked_period_dates CHECK (period_end >= period_start),
  CONSTRAINT ex_locked_periods_no_overlap
    EXCLUDE USING gist (
      company_id WITH =,
      daterange(period_start, period_end, '[]') WITH &&
    )
);

CREATE INDEX IF NOT EXISTS idx_locked_periods_company ON public.attendance_locked_periods (company_id, period_start DESC);

ALTER TABLE public.attendance_locked_periods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS locked_periods_select_hr ON public.attendance_locked_periods;
CREATE POLICY locked_periods_select_hr ON public.attendance_locked_periods
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('payroll.manage', 'company', company_id)
    )
  );

CREATE TABLE IF NOT EXISTS public.post_lock_adjustment_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  locked_period_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  work_date date NOT NULL,
  adjustment_type text NOT NULL CHECK (adjustment_type IN ('late_override', 'worked_minutes_delta', 'overtime_delta', 'manual_note')),
  delta_minutes integer NOT NULL DEFAULT 0,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'approved', 'rejected', 'applied_next_period')),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_post_lock_period_company
    FOREIGN KEY (locked_period_id, company_id) REFERENCES public.attendance_locked_periods(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT fk_post_lock_emp_company
    FOREIGN KEY (employee_id, company_id) REFERENCES public.employees(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_post_lock_queue_company ON public.post_lock_adjustment_queue (company_id, status, created_at DESC);

ALTER TABLE public.post_lock_adjustment_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS post_lock_queue_select_hr ON public.post_lock_adjustment_queue;
CREATE POLICY post_lock_queue_select_hr ON public.post_lock_adjustment_queue
  FOR SELECT TO authenticated
  USING (
    public.can_access_company(company_id)
    AND company_id = public.current_active_company_id()
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('payroll.manage', 'company', company_id)
    )
  );

CREATE OR REPLACE FUNCTION public.reconcile_attendance_batch(
  p_company_id uuid,
  p_idempotency_key text,
  p_rows jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.attendance_reconciliation_batches;
  v_row jsonb;
  v_emp public.employees;
  v_office public.office_locations;
  v_work_date date;
  v_check_in timestamptz;
  v_check_out timestamptz;
  v_total integer := 0;
  v_accepted integer := 0;
  v_duplicate integer := 0;
  v_rejected integer := 0;
  v_details jsonb := '[]'::jsonb;
  v_batch_id uuid;
  v_raw_min integer;
  v_outcome text;
  v_reason text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('attendance.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin rekonsiliasi absensi.';
  END IF;

  SELECT * INTO v_existing
  FROM public.attendance_reconciliation_batches
  WHERE company_id = p_company_id AND idempotency_key = btrim(p_idempotency_key);

  IF FOUND THEN
    RETURN jsonb_build_object(
      'replayed', true,
      'batch_id', v_existing.id,
      'total_rows', v_existing.total_rows,
      'accepted_rows', v_existing.accepted_rows,
      'duplicate_rows', v_existing.duplicate_rows,
      'rejected_rows', v_existing.rejected_rows,
      'details', v_existing.details
    );
  END IF;

  SELECT * INTO v_office
  FROM public.office_locations
  WHERE company_id = p_company_id AND is_active = true
  LIMIT 1;

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb))
  LOOP
    v_total := v_total + 1;
    v_outcome := NULL;
    v_reason := NULL;

    BEGIN
      v_work_date := (v_row->>'work_date')::date;
      v_check_in := (v_row->>'check_in_at')::timestamptz;
      v_check_out := NULLIF(v_row->>'check_out_at', '')::timestamptz;

      SELECT * INTO v_emp
      FROM public.employees
      WHERE id = (v_row->>'employee_id')::uuid;

      IF v_emp.id IS NULL THEN
        v_outcome := 'rejected'; v_reason := 'EMPLOYEE_NOT_FOUND';
      ELSIF v_emp.company_id IS DISTINCT FROM p_company_id THEN
        v_outcome := 'rejected'; v_reason := 'CROSS_COMPANY_FORBIDDEN';
      ELSIF v_emp.status <> 'active' THEN
        v_outcome := 'rejected'; v_reason := 'EMPLOYEE_INACTIVE';
      ELSIF v_check_out IS NOT NULL AND v_check_out <= v_check_in THEN
        v_outcome := 'rejected'; v_reason := 'INVALID_TIME_ORDER';
      ELSIF EXISTS (
        SELECT 1 FROM public.attendance_locked_periods lp
        WHERE lp.company_id = p_company_id AND v_work_date BETWEEN lp.period_start AND lp.period_end
      ) THEN
        v_outcome := 'rejected'; v_reason := 'PERIOD_LOCKED';
      ELSIF EXISTS (
        SELECT 1 FROM public.leave_requests lr
        WHERE lr.employee_id = v_emp.id AND lr.status = 'approved' AND v_work_date BETWEEN lr.start_date AND lr.end_date
      ) THEN
        v_outcome := 'rejected'; v_reason := 'LEAVE_CONFLICT';
      ELSIF EXISTS (
        SELECT 1 FROM public.attendances a
        WHERE a.employee_id = v_emp.id AND a.work_date = v_work_date
      ) THEN
        v_outcome := 'duplicate'; v_reason := 'ALREADY_EXISTS';
      ELSIF v_office.id IS NULL THEN
        v_outcome := 'rejected'; v_reason := 'OFFICE_NOT_CONFIGURED';
      ELSE
        PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));
        v_raw_min := CASE WHEN v_check_out IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_check_out - v_check_in)) / 60.0)::integer) ELSE NULL END;

        INSERT INTO public.attendances (
          company_id, employee_id, work_date, office_id, department_id,
          check_in_at, check_out_at, worked_minutes,
          scheduled_start, scheduled_end, grace_minutes, late_minutes,
          is_corrected
        ) VALUES (
          p_company_id, v_emp.id, v_work_date, v_office.id, v_emp.department_id,
          v_check_in, v_check_out, v_raw_min,
          v_office.work_start, v_office.work_end, v_office.late_grace_minutes, 0,
          true
        );
        v_outcome := 'accepted'; v_reason := 'INSERTED';
      END IF;
    EXCEPTION WHEN unique_violation THEN
      v_outcome := 'duplicate'; v_reason := 'ALREADY_EXISTS';
    WHEN OTHERS THEN
      v_outcome := 'rejected'; v_reason := SQLERRM;
    END;

    IF v_outcome = 'accepted' THEN v_accepted := v_accepted + 1;
    ELSIF v_outcome = 'duplicate' THEN v_duplicate := v_duplicate + 1;
    ELSE v_rejected := v_rejected + 1;
    END IF;

    v_details := v_details || jsonb_build_object(
      'row_index', v_total,
      'employee_id', v_row->>'employee_id',
      'work_date', v_row->>'work_date',
      'outcome', v_outcome,
      'reason', v_reason
    );
  END LOOP;

  INSERT INTO public.attendance_reconciliation_batches (
    company_id, idempotency_key, total_rows, accepted_rows, duplicate_rows, rejected_rows, details, created_by
  ) VALUES (
    p_company_id, btrim(p_idempotency_key), v_total, v_accepted, v_duplicate, v_rejected, v_details, auth.uid()
  )
  RETURNING id INTO v_batch_id;

  RETURN jsonb_build_object(
    'replayed', false,
    'batch_id', v_batch_id,
    'total_rows', v_total,
    'accepted_rows', v_accepted,
    'duplicate_rows', v_duplicate,
    'rejected_rows', v_rejected,
    'invariant_ok', (v_total = v_accepted + v_duplicate + v_rejected),
    'details', v_details
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.lock_attendance_period(
  p_company_id uuid,
  p_period_start date,
  p_period_end date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
  v_worked bigint;
  v_late bigint;
  v_ot bigint;
  v_hash text;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('attendance.manage', 'company', p_company_id)
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin mengunci periode absensi.';
  END IF;

  SELECT
    COUNT(*)::integer,
    COALESCE(SUM(COALESCE(worked_minutes, 0)), 0),
    COALESCE(SUM(COALESCE(late_minutes, 0)), 0),
    COALESCE(SUM(COALESCE(overtime_minutes, 0)), 0),
    encode(extensions.digest(
      COALESCE(string_agg(id::text || ':' || COALESCE(worked_minutes, 0)::text || ':' || COALESCE(late_minutes, 0)::text, '|' ORDER BY id), 'empty'),
      'sha256'
    ), 'hex')
  INTO v_count, v_worked, v_late, v_ot, v_hash
  FROM public.attendances
  WHERE company_id = p_company_id
    AND work_date BETWEEN p_period_start AND p_period_end;

  INSERT INTO public.attendance_locked_periods (
    company_id, period_start, period_end, snapshot_hash,
    attendance_count, total_worked_minutes, total_late_minutes, total_overtime_minutes, locked_by
  ) VALUES (
    p_company_id, p_period_start, p_period_end, v_hash,
    v_count, v_worked, v_late, v_ot, auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'locked_period_id', v_id,
    'company_id', p_company_id,
    'period_start', p_period_start,
    'period_end', p_period_end,
    'snapshot_hash', v_hash,
    'attendance_count', v_count,
    'total_worked_minutes', v_worked
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.queue_post_lock_adjustment(
  p_company_id uuid,
  p_locked_period_id uuid,
  p_employee_id uuid,
  p_work_date date,
  p_adjustment_type text,
  p_delta_minutes integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  IF NOT public.can_access_company(p_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('attendance.manage', 'company', p_company_id)
       OR public.has_operational_permission('payroll.manage', 'company', p_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin menambahkan penyesuaian pasca-kunci.';
  END IF;

  INSERT INTO public.post_lock_adjustment_queue (
    company_id, locked_period_id, employee_id, work_date, adjustment_type, delta_minutes, reason, requested_by
  ) VALUES (
    p_company_id, p_locked_period_id, p_employee_id, p_work_date, p_adjustment_type, p_delta_minutes, btrim(p_reason), auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('adjustment_id', v_id, 'status', 'queued');
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Explicit execute grants (least privilege)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.get_company_timezone(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.validate_attendance_gps(uuid, uuid, double precision, double precision, double precision) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revise_employee_schedule_versioned(uuid, uuid, integer, uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reconcile_attendance_batch(uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lock_attendance_period(uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.queue_post_lock_adjustment(uuid, uuid, uuid, date, text, integer, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_company_timezone(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.validate_attendance_gps(uuid, uuid, double precision, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revise_employee_schedule_versioned(uuid, uuid, integer, uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_attendance_batch(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lock_attendance_period(uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.queue_post_lock_adjustment(uuid, uuid, uuid, date, text, integer, text) TO authenticated;
