-- PeopleInsight — Migration 0003: Gate G3 Smart Attendance & Leave Management
-- Tables: attendances, leave_requests
-- Private Storage Buckets: attendance-photos (JPEG <= 300 KB), leave-evidence (JPG/PNG/PDF <= 1 MB)
-- RPCs: admin_set_office, record_check_in, record_check_out, create_leave_request, cancel_leave_request, review_leave_request

-- 1. Tables
CREATE TABLE public.attendances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  office_id uuid NOT NULL REFERENCES public.office_locations(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  check_in_at timestamptz NOT NULL,
  check_out_at timestamptz,
  in_photo_path text NOT NULL UNIQUE,
  out_photo_path text UNIQUE,
  in_lat double precision NOT NULL CHECK (in_lat BETWEEN -90 AND 90),
  in_lng double precision NOT NULL CHECK (in_lng BETWEEN -180 AND 180),
  in_accuracy_m double precision NOT NULL CHECK (in_accuracy_m >= 0),
  in_distance_m double precision NOT NULL CHECK (in_distance_m >= 0),
  out_lat double precision CHECK (out_lat IS NULL OR out_lat BETWEEN -90 AND 90),
  out_lng double precision CHECK (out_lng IS NULL OR out_lng BETWEEN -180 AND 180),
  out_accuracy_m double precision CHECK (out_accuracy_m IS NULL OR out_accuracy_m >= 0),
  out_distance_m double precision CHECK (out_distance_m IS NULL OR out_distance_m >= 0),
  in_office_lat double precision NOT NULL,
  in_office_lng double precision NOT NULL,
  in_radius_m integer NOT NULL,
  out_office_lat double precision,
  out_office_lng double precision,
  out_radius_m integer,
  scheduled_start time NOT NULL,
  scheduled_end time NOT NULL,
  grace_minutes integer NOT NULL,
  late_minutes integer NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendances_unique_emp_day UNIQUE (employee_id, work_date),
  CONSTRAINT attendances_checkout_after_checkin CHECK (check_out_at IS NULL OR check_out_at >= check_in_at),
  CONSTRAINT attendances_distinct_photos CHECK (out_photo_path IS NULL OR out_photo_path <> in_photo_path)
);

CREATE TABLE public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  leave_type text NOT NULL CHECK (leave_type IN ('permission', 'sick', 'annual_leave')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 5 AND 500),
  evidence_path text UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_requests_valid_range CHECK (end_date >= start_date AND (end_date - start_date) <= 29)
);

CREATE INDEX idx_attendances_work_date_dept ON public.attendances(work_date, department_id);
CREATE INDEX idx_leave_requests_emp_range_status ON public.leave_requests(employee_id, start_date, end_date, status);

CREATE TRIGGER trg_attendances_updated_at
  BEFORE UPDATE ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_leave_requests_updated_at
  BEFORE UPDATE ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Privileges & RLS
REVOKE ALL ON TABLE public.attendances, public.leave_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendances, public.leave_requests TO authenticated;

ALTER TABLE public.attendances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY attendances_select_own_or_admin ON public.attendances
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_employee() AND employee_id = public.current_employee_id())
  );

CREATE POLICY leave_requests_select_own_or_admin ON public.leave_requests
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_employee() AND employee_id = public.current_employee_id())
  );

-- 3. Private Storage Buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('attendance-photos', 'attendance-photos', false, 307200, ARRAY['image/jpeg']),
  ('leave-evidence', 'leave-evidence', false, 1048576, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage policies: attendance-photos
CREATE POLICY attendance_photos_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'attendance-photos'
    AND public.is_active_employee()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY attendance_photos_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'attendance-photos'
    AND (
      public.is_admin()
      OR (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

CREATE POLICY attendance_photos_storage_delete_orphan ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'attendance-photos'
    AND public.is_active_employee()
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND NOT EXISTS (
      SELECT 1 FROM public.attendances a
      WHERE a.in_photo_path = name OR a.out_photo_path = name
    )
  );

-- Storage policies: leave-evidence
CREATE POLICY leave_evidence_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'leave-evidence'
    AND public.is_active_employee()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY leave_evidence_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'leave-evidence'
    AND (
      public.is_admin()
      OR (public.is_active_employee() AND (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

CREATE POLICY leave_evidence_storage_delete_orphan ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'leave-evidence'
    AND public.is_active_employee()
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND NOT EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.evidence_path = name
    )
  );

-- 4. Haversine helper (Earth radius 6,371,000 m, clamped intermediate value [0,1])
CREATE OR REPLACE FUNCTION public.haversine_distance_m(
  p_lat1 double precision,
  p_lng1 double precision,
  p_lat2 double precision,
  p_lng2 double precision
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT
    6371000.0 * 2.0 * asin(
      sqrt(
        LEAST(
          1.0,
          GREATEST(
            0.0,
            power(sin(radians(p_lat2 - p_lat1) / 2.0), 2)
            + cos(radians(p_lat1)) * cos(radians(p_lat2))
            * power(sin(radians(p_lng2 - p_lng1) / 2.0), 2)
          )
        )
      )
    );
$$;

-- 5. RPC: admin_set_office
CREATE OR REPLACE FUNCTION public.admin_set_office(
  p_name text,
  p_latitude double precision,
  p_longitude double precision,
  p_radius_m integer DEFAULT 100,
  p_work_start time DEFAULT '08:00:00',
  p_work_end time DEFAULT '17:00:00',
  p_late_grace_minutes integer DEFAULT 0
)
RETURNS public.office_locations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text := trim(COALESCE(p_name, ''));
  v_existing_id uuid;
  v_row public.office_locations;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama kantor harus 2-120 karakter.';
  END IF;
  IF p_latitude IS NULL OR p_latitude < -90 OR p_latitude > 90 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Latitude harus di antara -90 dan 90.';
  END IF;
  IF p_longitude IS NULL OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Longitude harus di antara -180 dan 180.';
  END IF;
  IF p_radius_m IS NULL OR p_radius_m < 50 OR p_radius_m > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Radius absensi harus 50-500 meter.';
  END IF;
  IF p_work_start IS NULL OR p_work_end IS NULL OR p_work_start >= p_work_end THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jam masuk harus sebelum jam pulang.';
  END IF;
  IF p_late_grace_minutes IS NULL OR p_late_grace_minutes < 0 OR p_late_grace_minutes > 60 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Toleransi keterlambatan harus 0-60 menit.';
  END IF;

  SELECT id INTO v_existing_id
  FROM public.office_locations
  WHERE is_active = true
  LIMIT 1
  FOR UPDATE;

  IF v_existing_id IS NULL THEN
    INSERT INTO public.office_locations (
      name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active
    )
    VALUES (
      v_name, p_latitude, p_longitude, p_radius_m, p_work_start, p_work_end, p_late_grace_minutes, true
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.office_locations
    SET
      name = v_name,
      latitude = p_latitude,
      longitude = p_longitude,
      radius_m = p_radius_m,
      work_start = p_work_start,
      work_end = p_work_end,
      late_grace_minutes = p_late_grace_minutes
    WHERE id = v_existing_id
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
END;
$$;

-- 6. RPC: record_check_in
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
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Makassar')::date;
  v_time time := (v_now AT TIME ZONE 'Asia/Makassar')::time;
  v_distance double precision;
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

  IF EXTRACT(ISODOW FROM v_today) NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'NOT_WORKDAY';
  END IF;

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
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = 'attendance-photos' AND o.name = v_path
  ) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto absensi tidak ditemukan.';
  END IF;

  SELECT * INTO v_office FROM public.office_locations WHERE is_active = true LIMIT 1;
  IF v_office.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor belum dikonfigurasi oleh HR.';
  END IF;

  v_distance := public.haversine_distance_m(p_lat, p_lng, v_office.latitude, v_office.longitude);
  IF v_distance > v_office.radius_m THEN
    RAISE EXCEPTION 'OUTSIDE_RADIUS';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id
      AND lr.status = 'approved'
      AND v_today BETWEEN lr.start_date AND lr.end_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp.id AND a.work_date = v_today
  ) THEN
    RAISE EXCEPTION 'ALREADY_CHECKED_IN';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.in_photo_path = v_path OR a.out_photo_path = v_path
  ) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto sudah digunakan pada transaksi lain.';
  END IF;

  v_late_seconds := EXTRACT(EPOCH FROM (v_time - (v_office.work_start + make_interval(mins => v_office.late_grace_minutes))));
  IF v_late_seconds > 0 THEN
    v_late_minutes := CEIL(v_late_seconds / 60.0)::integer;
  END IF;

  INSERT INTO public.attendances (
    employee_id, work_date, office_id, department_id,
    check_in_at, in_photo_path,
    in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m,
    scheduled_start, scheduled_end, grace_minutes, late_minutes
  )
  VALUES (
    v_emp.id, v_today, v_office.id, v_emp.department_id,
    v_now, v_path,
    p_lat, p_lng, p_accuracy_m, v_distance,
    v_office.latitude, v_office.longitude, v_office.radius_m,
    v_office.work_start, v_office.work_end, v_office.late_grace_minutes, v_late_minutes
  )
  RETURNING * INTO v_row;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'ALREADY_CHECKED_IN';
END;
$$;

-- 7. RPC: record_check_out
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
  v_emp_id uuid;
  v_office public.office_locations;
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Makassar')::date;
  v_distance double precision;
  v_path text := trim(COALESCE(p_photo_path, ''));
  v_existing public.attendances;
  v_row public.attendances;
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

  IF EXTRACT(ISODOW FROM v_today) NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'NOT_WORKDAY';
  END IF;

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
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = 'attendance-photos' AND o.name = v_path
  ) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto absensi tidak ditemukan.';
  END IF;

  SELECT * INTO v_office FROM public.office_locations WHERE is_active = true LIMIT 1;
  IF v_office.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor belum dikonfigurasi oleh HR.';
  END IF;

  v_distance := public.haversine_distance_m(p_lat, p_lng, v_office.latitude, v_office.longitude);
  IF v_distance > v_office.radius_m THEN
    RAISE EXCEPTION 'OUTSIDE_RADIUS';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));

  SELECT * INTO v_existing
  FROM public.attendances a
  WHERE a.employee_id = v_emp_id AND a.work_date = v_today
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'NO_CHECK_IN';
  END IF;
  IF v_existing.check_out_at IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_CHECKED_OUT';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.in_photo_path = v_path OR a.out_photo_path = v_path
  ) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto sudah digunakan pada transaksi lain.';
  END IF;

  UPDATE public.attendances
  SET
    check_out_at = v_now,
    out_photo_path = v_path,
    out_lat = p_lat,
    out_lng = p_lng,
    out_accuracy_m = p_accuracy_m,
    out_distance_m = v_distance,
    out_office_lat = v_office.latitude,
    out_office_lng = v_office.longitude,
    out_radius_m = v_office.radius_m
  WHERE id = v_existing.id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 8. RPC: create_leave_request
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
  v_emp_id uuid;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_has_weekday boolean;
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

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp_id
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

  INSERT INTO public.leave_requests (
    employee_id, leave_type, start_date, end_date, reason, evidence_path, status
  )
  VALUES (
    v_emp_id, v_type, p_start_date, p_end_date, v_reason, v_path, 'pending'
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 9. RPC: cancel_leave_request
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
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'ACCOUNT_INACTIVE'; END IF;

  v_emp_id := public.current_employee_id();
  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_existing.status <> 'pending' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  UPDATE public.leave_requests
  SET status = 'cancelled'
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 10. RPC: review_leave_request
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
  IF v_existing.status <> 'pending' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  IF v_decision = 'approved' THEN
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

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
    reviewed_by = v_uid,
    reviewed_at = now(),
    review_note = v_note
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- Restrict RPC execute grants
REVOKE ALL ON FUNCTION public.haversine_distance_m(double precision, double precision, double precision, double precision) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_office(text, double precision, double precision, integer, time, time, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_check_in(double precision, double precision, double precision, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_check_out(double precision, double precision, double precision, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_leave_request(text, date, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_leave_request(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_leave_request(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.haversine_distance_m(double precision, double precision, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_office(text, double precision, double precision, integer, time, time, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_check_in(double precision, double precision, double precision, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_check_out(double precision, double precision, double precision, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_leave_request(text, date, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_leave_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_leave_request(uuid, text, text) TO authenticated;
