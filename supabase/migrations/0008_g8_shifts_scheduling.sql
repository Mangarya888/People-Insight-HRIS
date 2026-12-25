-- PeopleInsight — Migration 0008: G8 Advanced Shift Management & Workforce Scheduling
-- Additive migration preserving G1-G7 (0001-0007)
-- Tables: workforce_policies, shifts, shift_templates, shift_template_slots,
--         employee_schedules, schedule_change_logs
-- Extends: attendances

-- ============================================================
-- 1. WORKFORCE POLICIES & SHIFT MASTER TABLES
-- ============================================================

CREATE TABLE public.workforce_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  default_grace_minutes integer NOT NULL DEFAULT 0 CHECK (default_grace_minutes BETWEEN 0 AND 120),
  default_break_minutes integer NOT NULL DEFAULT 60 CHECK (default_break_minutes BETWEEN 0 AND 240),
  default_break_is_paid boolean NOT NULL DEFAULT false,
  allow_flexible_shifts boolean NOT NULL DEFAULT true,
  default_flex_window_minutes integer NOT NULL DEFAULT 60 CHECK (default_flex_window_minutes BETWEEN 0 AND 240),
  max_daily_overtime_minutes integer NOT NULL DEFAULT 240 CHECK (max_daily_overtime_minutes BETWEEN 0 AND 720),
  max_weekly_overtime_minutes integer NOT NULL DEFAULT 1080 CHECK (max_weekly_overtime_minutes BETWEEN 0 AND 3600),
  allow_self_correction boolean NOT NULL DEFAULT true,
  correction_window_days integer NOT NULL DEFAULT 7 CHECK (correction_window_days BETWEEN 1 AND 31),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_workforce_policies_updated_at
  BEFORE UPDATE ON public.workforce_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.workforce_policies (code, name)
VALUES ('default_company_policy', 'Kebijakan Jam Kerja Standar Perusahaan')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE public.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-zA-Z0-9_-]{2,30}$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  start_time time NOT NULL,
  end_time time NOT NULL,
  is_overnight boolean NOT NULL DEFAULT false,
  is_flexible boolean NOT NULL DEFAULT false,
  flex_window_minutes integer NOT NULL DEFAULT 0 CHECK (flex_window_minutes BETWEEN 0 AND 240),
  break_minutes integer NOT NULL DEFAULT 60 CHECK (break_minutes BETWEEN 0 AND 240),
  break_is_paid boolean NOT NULL DEFAULT false,
  grace_minutes integer NOT NULL DEFAULT 0 CHECK (grace_minutes BETWEEN 0 AND 120),
  expected_work_minutes integer NOT NULL CHECK (expected_work_minutes BETWEEN 60 AND 1440),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shifts_flex_consistency CHECK (
    (is_flexible = false AND flex_window_minutes = 0)
    OR (is_flexible = true AND flex_window_minutes > 0)
  )
);

CREATE TRIGGER trg_shifts_updated_at
  BEFORE UPDATE ON public.shifts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.shift_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-zA-Z0-9_-]{2,40}$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  cycle_days integer NOT NULL CHECK (cycle_days IN (7, 14, 28)),
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_shift_templates_updated_at
  BEFORE UPDATE ON public.shift_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.shift_template_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.shift_templates(id) ON DELETE CASCADE,
  day_offset integer NOT NULL CHECK (day_offset >= 0 AND day_offset < 28),
  shift_id uuid REFERENCES public.shifts(id) ON DELETE RESTRICT,
  is_day_off boolean NOT NULL DEFAULT false,
  CONSTRAINT shift_template_slots_unique_day UNIQUE (template_id, day_offset),
  CONSTRAINT shift_template_slots_off_consistency CHECK (
    (is_day_off = true AND shift_id IS NULL)
    OR (is_day_off = false AND shift_id IS NOT NULL)
  )
);

-- ============================================================
-- 2. EMPLOYEE SCHEDULES & APPEND-ONLY AUDIT LOGS
-- ============================================================

CREATE TABLE public.employee_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  shift_id uuid REFERENCES public.shifts(id) ON DELETE RESTRICT,
  template_id uuid REFERENCES public.shift_templates(id) ON DELETE RESTRICT,
  scheduled_start_at timestamptz,
  scheduled_end_at timestamptz,
  is_day_off boolean NOT NULL DEFAULT false,
  source_type text NOT NULL CHECK (source_type IN ('manual', 'department', 'template_rotation')),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  note text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_schedules_unique_emp_date UNIQUE (employee_id, work_date),
  CONSTRAINT employee_schedules_day_off_consistency CHECK (
    (is_day_off = true AND shift_id IS NULL AND scheduled_start_at IS NULL AND scheduled_end_at IS NULL)
    OR (is_day_off = false AND shift_id IS NOT NULL AND scheduled_start_at IS NOT NULL AND scheduled_end_at IS NOT NULL AND scheduled_end_at > scheduled_start_at)
  )
);

CREATE INDEX idx_employee_schedules_date_emp ON public.employee_schedules(work_date, employee_id);
CREATE INDEX idx_employee_schedules_shift ON public.employee_schedules(shift_id);

CREATE TRIGGER trg_employee_schedules_updated_at
  BEFORE UPDATE ON public.employee_schedules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.schedule_change_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES public.employee_schedules(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  old_shift_id uuid REFERENCES public.shifts(id) ON DELETE RESTRICT,
  new_shift_id uuid REFERENCES public.shifts(id) ON DELETE RESTRICT,
  old_is_day_off boolean,
  new_is_day_off boolean NOT NULL,
  version integer NOT NULL,
  reason text,
  changed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_schedule_change_logs_sched ON public.schedule_change_logs(schedule_id, created_at DESC);
CREATE INDEX idx_schedule_change_logs_emp_date ON public.schedule_change_logs(employee_id, work_date);

CREATE OR REPLACE FUNCTION public.prevent_schedule_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'SCHEDULE_LOG_IMMUTABLE: Riwayat perubahan jadwal bersifat permanen dan tidak boleh diubah atau dihapus.';
END;
$$;

CREATE TRIGGER trg_schedule_change_logs_immutable
  BEFORE UPDATE OR DELETE ON public.schedule_change_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_schedule_log_mutation();

-- ============================================================
-- 3. EXTEND attendances (Additive)
-- ============================================================

ALTER TABLE public.attendances
  ADD COLUMN IF NOT EXISTS schedule_id uuid REFERENCES public.employee_schedules(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS shift_id uuid REFERENCES public.shifts(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS scheduled_start_at timestamptz,
  ADD COLUMN IF NOT EXISTS scheduled_end_at timestamptz,
  ADD COLUMN IF NOT EXISTS worked_minutes integer CHECK (worked_minutes IS NULL OR worked_minutes >= 0),
  ADD COLUMN IF NOT EXISTS is_corrected boolean NOT NULL DEFAULT false;

-- ============================================================
-- 4. RLS & PRIVILEGES
-- ============================================================

REVOKE ALL ON TABLE
  public.workforce_policies,
  public.shifts,
  public.shift_templates,
  public.shift_template_slots,
  public.employee_schedules,
  public.schedule_change_logs
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.workforce_policies,
  public.shifts,
  public.shift_templates,
  public.shift_template_slots,
  public.employee_schedules,
  public.schedule_change_logs
TO authenticated;

ALTER TABLE public.workforce_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_template_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_change_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY workforce_policies_select_authenticated ON public.workforce_policies
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_active_employee());

CREATE POLICY shifts_select_authenticated ON public.shifts
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_active_employee());

CREATE POLICY shift_templates_select_authenticated ON public.shift_templates
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_active_employee());

CREATE POLICY shift_template_slots_select_authenticated ON public.shift_template_slots
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_active_employee());

-- Employee sees only own schedules; managers cannot read other employees' schedules unless admin
CREATE POLICY employee_schedules_select_own_or_admin ON public.employee_schedules
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND employee_id = public.current_employee_id()));

CREATE POLICY schedule_change_logs_select_own_or_admin ON public.schedule_change_logs
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND employee_id = public.current_employee_id()));

-- ============================================================
-- 5. HELPER FUNCTIONS (Asia/Makassar Shift Timestamps)
-- ============================================================

CREATE OR REPLACE FUNCTION public.compute_shift_window_wita(
  p_work_date date,
  p_start_time time,
  p_end_time time,
  p_is_overnight boolean
)
RETURNS TABLE (start_at timestamptz, end_at timestamptz)
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT
    ((p_work_date::text || ' ' || p_start_time::text)::timestamp AT TIME ZONE 'Asia/Makassar') AS start_at,
    ((
      (CASE WHEN p_is_overnight OR p_end_time <= p_start_time THEN (p_work_date + 1) ELSE p_work_date END)::text
      || ' ' || p_end_time::text
    )::timestamp AT TIME ZONE 'Asia/Makassar') AS end_at;
$$;

-- ============================================================
-- 6. WORKFORCE POLICY, SHIFT & SCHEDULING RPCs
-- ============================================================

-- 6.1 admin_upsert_workforce_policy
CREATE OR REPLACE FUNCTION public.admin_upsert_workforce_policy(
  p_id uuid,
  p_code text,
  p_name text,
  p_default_grace_minutes integer,
  p_default_break_minutes integer,
  p_default_break_is_paid boolean,
  p_allow_flexible_shifts boolean,
  p_default_flex_window_minutes integer,
  p_max_daily_overtime_minutes integer,
  p_max_weekly_overtime_minutes integer,
  p_allow_self_correction boolean,
  p_correction_window_days integer,
  p_is_active boolean
)
RETURNS public.workforce_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.workforce_policies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan harus huruf kecil/angka/underscore.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan harus 2-100 karakter.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.workforce_policies (
      code, name, default_grace_minutes, default_break_minutes, default_break_is_paid,
      allow_flexible_shifts, default_flex_window_minutes, max_daily_overtime_minutes,
      max_weekly_overtime_minutes, allow_self_correction, correction_window_days,
      is_active, created_by
    )
    VALUES (
      v_code, v_name, COALESCE(p_default_grace_minutes, 0), COALESCE(p_default_break_minutes, 60),
      COALESCE(p_default_break_is_paid, false), COALESCE(p_allow_flexible_shifts, true),
      COALESCE(p_default_flex_window_minutes, 60), COALESCE(p_max_daily_overtime_minutes, 240),
      COALESCE(p_max_weekly_overtime_minutes, 1080), COALESCE(p_allow_self_correction, true),
      COALESCE(p_correction_window_days, 7), COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.workforce_policies
    SET
      name = v_name,
      default_grace_minutes = COALESCE(p_default_grace_minutes, 0),
      default_break_minutes = COALESCE(p_default_break_minutes, 60),
      default_break_is_paid = COALESCE(p_default_break_is_paid, false),
      allow_flexible_shifts = COALESCE(p_allow_flexible_shifts, true),
      default_flex_window_minutes = COALESCE(p_default_flex_window_minutes, 60),
      max_daily_overtime_minutes = COALESCE(p_max_daily_overtime_minutes, 240),
      max_weekly_overtime_minutes = COALESCE(p_max_weekly_overtime_minutes, 1080),
      allow_self_correction = COALESCE(p_allow_self_correction, true),
      correction_window_days = COALESCE(p_correction_window_days, 7),
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan tenaga kerja tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- 6.2 admin_upsert_shift
CREATE OR REPLACE FUNCTION public.admin_upsert_shift(
  p_id uuid,
  p_code text,
  p_name text,
  p_start_time time,
  p_end_time time,
  p_is_overnight boolean,
  p_is_flexible boolean,
  p_flex_window_minutes integer,
  p_break_minutes integer,
  p_break_is_paid boolean,
  p_grace_minutes integer,
  p_is_active boolean
)
RETURNS public.shifts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := trim(COALESCE(p_code, ''));
  v_name text := trim(COALESCE(p_name, ''));
  v_overnight boolean;
  v_flex_win integer;
  v_gross_mins integer;
  v_expected_mins integer;
  v_row public.shifts;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_code !~ '^[a-zA-Z0-9_-]{2,30}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode shift harus 2-30 karakter alfanumerik/dash/underscore.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama shift harus 2-100 karakter.';
  END IF;
  IF p_start_time IS NULL OR p_end_time IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jam mulai dan selesai shift wajib diisi.';
  END IF;

  v_overnight := COALESCE(p_is_overnight, false) OR (p_end_time <= p_start_time);
  v_flex_win := CASE WHEN COALESCE(p_is_flexible, false) THEN COALESCE(p_flex_window_minutes, 0) ELSE 0 END;

  IF COALESCE(p_is_flexible, false) AND v_flex_win <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Shift fleksibel wajib memiliki jendela fleksibilitas > 0 menit.';
  END IF;

  v_gross_mins := CASE
    WHEN v_overnight THEN ((EXTRACT(EPOCH FROM (p_end_time - p_start_time)) / 60.0)::integer + 1440)
    ELSE (EXTRACT(EPOCH FROM (p_end_time - p_start_time)) / 60.0)::integer
  END;

  v_expected_mins := v_gross_mins - CASE WHEN COALESCE(p_break_is_paid, false) THEN 0 ELSE COALESCE(p_break_minutes, 0) END;
  IF v_expected_mins < 60 OR v_expected_mins > 1440 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Durasi kerja efektif shift harus antara 60 dan 1440 menit.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.shifts (
      code, name, start_time, end_time, is_overnight, is_flexible,
      flex_window_minutes, break_minutes, break_is_paid, grace_minutes,
      expected_work_minutes, is_active, created_by
    )
    VALUES (
      v_code, v_name, p_start_time, p_end_time, v_overnight, COALESCE(p_is_flexible, false),
      v_flex_win, COALESCE(p_break_minutes, 0), COALESCE(p_break_is_paid, false),
      COALESCE(p_grace_minutes, 0), v_expected_mins, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.shifts
    SET
      code = v_code,
      name = v_name,
      start_time = p_start_time,
      end_time = p_end_time,
      is_overnight = v_overnight,
      is_flexible = COALESCE(p_is_flexible, false),
      flex_window_minutes = v_flex_win,
      break_minutes = COALESCE(p_break_minutes, 0),
      break_is_paid = COALESCE(p_break_is_paid, false),
      grace_minutes = COALESCE(p_grace_minutes, 0),
      expected_work_minutes = v_expected_mins,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Shift tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- 6.3 admin_upsert_shift_template
CREATE OR REPLACE FUNCTION public.admin_upsert_shift_template(
  p_id uuid,
  p_code text,
  p_name text,
  p_cycle_days integer,
  p_description text,
  p_is_active boolean,
  p_slots jsonb
)
RETURNS public.shift_templates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := trim(COALESCE(p_code, ''));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.shift_templates;
  v_item jsonb;
  v_offset integer;
  v_shift_id uuid;
  v_off boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_code !~ '^[a-zA-Z0-9_-]{2,40}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode template tidak valid.';
  END IF;
  IF p_cycle_days NOT IN (7, 14, 28) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Siklus template harus 7, 14, atau 28 hari.';
  END IF;
  IF p_slots IS NULL OR jsonb_typeof(p_slots) <> 'array' OR jsonb_array_length(p_slots) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Slot jadwal template wajib diisi.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.shift_templates (code, name, cycle_days, description, is_active, created_by)
    VALUES (
      v_code, v_name, p_cycle_days, NULLIF(trim(COALESCE(p_description, '')), ''),
      COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.shift_templates
    SET
      code = v_code,
      name = v_name,
      cycle_days = p_cycle_days,
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Template shift tidak ditemukan.';
    END IF;

    DELETE FROM public.shift_template_slots WHERE template_id = v_row.id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_slots)
  LOOP
    v_offset := (v_item->>'day_offset')::integer;
    v_off := COALESCE((v_item->>'is_day_off')::boolean, false);
    v_shift_id := NULLIF(trim(COALESCE(v_item->>'shift_id', '')), '')::uuid;

    IF v_offset < 0 OR v_offset >= p_cycle_days THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: day_offset di luar siklus template.';
    END IF;

    INSERT INTO public.shift_template_slots (template_id, day_offset, shift_id, is_day_off)
    VALUES (v_row.id, v_offset, CASE WHEN v_off THEN NULL ELSE v_shift_id END, v_off);
  END LOOP;

  RETURN v_row;
END;
$$;

-- Internal helper to upsert single schedule row with payroll lock, conflict check & audit log
CREATE OR REPLACE FUNCTION public.internal_upsert_employee_schedule(
  p_actor_uid uuid,
  p_employee_id uuid,
  p_work_date date,
  p_shift_id uuid,
  p_template_id uuid,
  p_is_day_off boolean,
  p_source_type text,
  p_note text,
  p_allow_overwrite boolean
)
RETURNS public.employee_schedules
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_emp public.employees;
  v_shift public.shifts;
  v_existing public.employee_schedules;
  v_win record;
  v_period_finalized boolean := false;
  v_row public.employee_schedules;
BEGIN
  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id;
  IF v_emp.id IS NULL OR v_emp.status <> 'active' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan atau tidak aktif.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || p_employee_id::text));
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || date_trunc('month', p_work_date)::date::text));

  IF to_regclass('public.payroll_periods') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE status = ''finalized'' AND period_start <= $1 AND period_end >= $1)'
    INTO v_period_finalized
    USING p_work_date;
    IF v_period_finalized THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED';
    END IF;
  END IF;

  -- Do not silently overwrite dates that already have recorded attendance
  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = p_employee_id AND a.work_date = p_work_date
  ) THEN
    RAISE EXCEPTION 'SCHEDULE_CONFLICT: Absensi sudah tercatat pada tanggal tersebut.';
  END IF;

  IF NOT p_is_day_off THEN
    SELECT * INTO v_shift FROM public.shifts WHERE id = p_shift_id AND is_active = true;
    IF v_shift.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Shift tidak ditemukan atau tidak aktif.';
    END IF;
    SELECT * INTO v_win FROM public.compute_shift_window_wita(
      p_work_date, v_shift.start_time, v_shift.end_time, v_shift.is_overnight
    );
  END IF;

  SELECT * INTO v_existing
  FROM public.employee_schedules s
  WHERE s.employee_id = p_employee_id AND s.work_date = p_work_date
  FOR UPDATE;

  IF v_existing.id IS NOT NULL AND NOT p_allow_overwrite THEN
    RAISE EXCEPTION 'SCHEDULE_CONFLICT: Jadwal karyawan pada tanggal % sudah ada.', p_work_date;
  END IF;

  -- Overnight overlap check against previous day's overnight shift or next day's shift
  IF NOT p_is_day_off THEN
    IF EXISTS (
      SELECT 1 FROM public.employee_schedules other
      WHERE other.employee_id = p_employee_id
        AND other.work_date <> p_work_date
        AND other.is_day_off = false
        AND tstzrange(other.scheduled_start_at, other.scheduled_end_at, '[)') &&
            tstzrange(v_win.start_at, v_win.end_at, '[)')
    ) THEN
      RAISE EXCEPTION 'SCHEDULE_CONFLICT: Jam shift bertumpang tindih dengan jadwal hari berdekatan.';
    END IF;
  END IF;

  IF v_existing.id IS NULL THEN
    INSERT INTO public.employee_schedules (
      employee_id, work_date, shift_id, template_id, scheduled_start_at, scheduled_end_at,
      is_day_off, source_type, version, note, created_by
    )
    VALUES (
      p_employee_id, p_work_date,
      CASE WHEN p_is_day_off THEN NULL ELSE v_shift.id END,
      p_template_id,
      CASE WHEN p_is_day_off THEN NULL ELSE v_win.start_at END,
      CASE WHEN p_is_day_off THEN NULL ELSE v_win.end_at END,
      p_is_day_off, p_source_type, 1, NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.employee_schedules
    SET
      shift_id = CASE WHEN p_is_day_off THEN NULL ELSE v_shift.id END,
      template_id = p_template_id,
      scheduled_start_at = CASE WHEN p_is_day_off THEN NULL ELSE v_win.start_at END,
      scheduled_end_at = CASE WHEN p_is_day_off THEN NULL ELSE v_win.end_at END,
      is_day_off = p_is_day_off,
      source_type = p_source_type,
      version = v_existing.version + 1,
      note = NULLIF(trim(COALESCE(p_note, '')), '')
    WHERE id = v_existing.id
    RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.schedule_change_logs (
    schedule_id, employee_id, work_date, old_shift_id, new_shift_id,
    old_is_day_off, new_is_day_off, version, reason, changed_by
  )
  VALUES (
    v_row.id, p_employee_id, p_work_date, v_existing.shift_id, v_row.shift_id,
    v_existing.is_day_off, v_row.is_day_off, v_row.version,
    NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_uid
  );

  RETURN v_row;
END;
$$;

-- 6.4 admin_assign_employee_schedule
CREATE OR REPLACE FUNCTION public.admin_assign_employee_schedule(
  p_employee_id uuid,
  p_work_date date,
  p_shift_id uuid,
  p_is_day_off boolean DEFAULT false,
  p_note text DEFAULT NULL,
  p_allow_overwrite boolean DEFAULT true
)
RETURNS public.employee_schedules
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_work_date IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal jadwal wajib diisi.';
  END IF;

  RETURN public.internal_upsert_employee_schedule(
    v_uid, p_employee_id, p_work_date, p_shift_id, NULL,
    COALESCE(p_is_day_off, false), 'manual', p_note, COALESCE(p_allow_overwrite, true)
  );
END;
$$;

-- 6.5 admin_generate_schedules_from_template (individual or whole department, ordered deterministically)
CREATE OR REPLACE FUNCTION public.admin_generate_schedules_from_template(
  p_template_id uuid,
  p_start_date date,
  p_end_date date,
  p_employee_id uuid DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_overwrite boolean DEFAULT false,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tpl public.shift_templates;
  v_emp record;
  v_d date;
  v_offset integer;
  v_slot public.shift_template_slots;
  v_source text;
  v_created_or_updated integer := 0;
  v_skipped integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date OR (p_end_date - p_start_date + 1) > 93 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang generate jadwal tidak valid (maks 93 hari).';
  END IF;
  IF p_employee_id IS NULL AND p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih karyawan atau departemen target.';
  END IF;

  SELECT * INTO v_tpl FROM public.shift_templates WHERE id = p_template_id AND is_active = true;
  IF v_tpl.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Template shift tidak ditemukan atau tidak aktif.';
  END IF;

  v_source := CASE WHEN p_employee_id IS NULL THEN 'department' ELSE 'template_rotation' END;

  FOR v_emp IN
    SELECT e.id
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.status = 'active'
      AND COALESCE(p.role, 'employee') = 'employee'
      AND (p_employee_id IS NULL OR e.id = p_employee_id)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    ORDER BY e.id ASC
  LOOP
    FOR v_d IN SELECT d::date FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d LOOP
      v_offset := ((v_d - p_start_date) % v_tpl.cycle_days);
      SELECT * INTO v_slot
      FROM public.shift_template_slots s
      WHERE s.template_id = v_tpl.id AND s.day_offset = v_offset;

      IF v_slot.id IS NULL THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      IF NOT p_overwrite AND EXISTS (
        SELECT 1 FROM public.employee_schedules es WHERE es.employee_id = v_emp.id AND es.work_date = v_d
      ) THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      PERFORM public.internal_upsert_employee_schedule(
        v_uid, v_emp.id, v_d, v_slot.shift_id, v_tpl.id,
        v_slot.is_day_off, v_source, COALESCE(p_note, 'Generate template ' || v_tpl.code), true
      );
      v_created_or_updated := v_created_or_updated + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('applied', v_created_or_updated, 'skipped', v_skipped);
END;
$$;

-- ============================================================
-- 7. INTEGRATED ATTENDANCE CHECK-IN / CHECK-OUT RPCs (G3 compatible + Overnight + Flexible)
-- ============================================================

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
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Makassar')::date;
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

  SELECT * INTO v_sched
  FROM public.employee_schedules es
  WHERE es.employee_id = v_emp.id AND es.work_date = v_today
  LIMIT 1;

  IF v_sched.id IS NOT NULL THEN
    IF v_sched.is_day_off THEN
      RAISE EXCEPTION 'DAY_OFF_SCHEDULED: Hari ini merupakan jadwal libur Anda.';
    END IF;
    SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_sched.shift_id;
    v_sched_start := v_shift.start_time;
    v_sched_end := v_shift.end_time;
    v_sched_start_at := v_sched.scheduled_start_at;
    v_sched_end_at := v_sched.scheduled_end_at;
    v_grace := v_shift.grace_minutes;
    v_late_threshold := v_sched_start_at + make_interval(mins => (v_shift.flex_window_minutes + v_grace));
  ELSE
    -- Preserve G3 default Mon-Fri office schedule when no shift is assigned
    IF EXTRACT(ISODOW FROM v_today) NOT BETWEEN 1 AND 5 THEN
      RAISE EXCEPTION 'NOT_WORKDAY';
    END IF;
    v_sched_start := v_office.work_start;
    v_sched_end := v_office.work_end;
    SELECT w.start_at, w.end_at INTO v_sched_start_at, v_sched_end_at
    FROM public.compute_shift_window_wita(v_today, v_office.work_start, v_office.work_end, v_office.work_end <= v_office.work_start) w;
    v_grace := v_office.late_grace_minutes;
    v_late_threshold := v_sched_start_at + make_interval(mins => v_grace);
  END IF;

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

  v_late_seconds := EXTRACT(EPOCH FROM (v_now - v_late_threshold));
  IF v_late_seconds > 0 THEN
    v_late_minutes := CEIL(v_late_seconds / 60.0)::integer;
  END IF;

  INSERT INTO public.attendances (
    employee_id, work_date, office_id, department_id,
    check_in_at, in_photo_path,
    in_lat, in_lng, in_accuracy_m, in_distance_m,
    in_office_lat, in_office_lng, in_radius_m,
    scheduled_start, scheduled_end, grace_minutes, late_minutes,
    schedule_id, shift_id, scheduled_start_at, scheduled_end_at
  )
  VALUES (
    v_emp.id, v_today, v_office.id, v_emp.department_id,
    v_now, v_path,
    p_lat, p_lng, p_accuracy_m, v_distance,
    v_office.latitude, v_office.longitude, v_office.radius_m,
    v_sched_start, v_sched_end, v_grace, v_late_minutes,
    v_sched.id, v_shift.id, v_sched_start_at, v_sched_end_at
  )
  RETURNING * INTO v_row;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'ALREADY_CHECKED_IN';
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
  v_emp_id uuid;
  v_office public.office_locations;
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Makassar')::date;
  v_distance double precision;
  v_path text := trim(COALESCE(p_photo_path, ''));
  v_existing public.attendances;
  v_shift public.shifts;
  v_raw_minutes integer;
  v_break_deduction integer := 0;
  v_worked_minutes integer;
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

  -- Recognize today's check-in OR open overnight check-in from yesterday within 12h after scheduled_end_at
  SELECT * INTO v_existing
  FROM public.attendances a
  WHERE a.employee_id = v_emp_id
    AND a.check_out_at IS NULL
    AND (
      a.work_date = v_today
      OR (
        a.work_date = (v_today - 1)
        AND a.scheduled_end_at IS NOT NULL
        AND v_now <= (a.scheduled_end_at + interval '12 hours')
      )
    )
  ORDER BY a.work_date DESC
  LIMIT 1
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.attendances a
      WHERE a.employee_id = v_emp_id AND a.work_date = v_today AND a.check_out_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'ALREADY_CHECKED_OUT';
    END IF;
    IF EXTRACT(ISODOW FROM v_today) NOT BETWEEN 1 AND 5
       AND NOT EXISTS (SELECT 1 FROM public.employee_schedules es WHERE es.employee_id = v_emp_id AND es.work_date = v_today AND es.is_day_off = false) THEN
      RAISE EXCEPTION 'NOT_WORKDAY';
    END IF;
    RAISE EXCEPTION 'NO_CHECK_IN';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.in_photo_path = v_path OR a.out_photo_path = v_path
  ) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Foto sudah digunakan pada transaksi lain.';
  END IF;

  v_raw_minutes := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_existing.check_in_at)) / 60.0)::integer);
  IF v_existing.shift_id IS NOT NULL THEN
    SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_existing.shift_id;
    IF v_shift.id IS NOT NULL AND NOT v_shift.break_is_paid AND v_raw_minutes >= v_shift.break_minutes THEN
      v_break_deduction := v_shift.break_minutes;
    END IF;
  END IF;
  v_worked_minutes := GREATEST(0, v_raw_minutes - v_break_deduction);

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
    out_radius_m = v_office.radius_m,
    worked_minutes = v_worked_minutes
  WHERE id = v_existing.id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- ============================================================
-- 8. FUNCTION GRANTS
-- ============================================================

REVOKE ALL ON FUNCTION
  public.admin_upsert_workforce_policy(uuid, text, text, integer, integer, boolean, boolean, integer, integer, integer, boolean, integer, boolean),
  public.admin_upsert_shift(uuid, text, text, time, time, boolean, boolean, integer, integer, boolean, integer, boolean),
  public.admin_upsert_shift_template(uuid, text, text, integer, text, boolean, jsonb),
  public.admin_assign_employee_schedule(uuid, date, uuid, boolean, text, boolean),
  public.admin_generate_schedules_from_template(uuid, date, date, uuid, uuid, boolean, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.admin_upsert_workforce_policy(uuid, text, text, integer, integer, boolean, boolean, integer, integer, integer, boolean, integer, boolean),
  public.admin_upsert_shift(uuid, text, text, time, time, boolean, boolean, integer, integer, boolean, integer, boolean),
  public.admin_upsert_shift_template(uuid, text, text, integer, text, boolean, jsonb),
  public.admin_assign_employee_schedule(uuid, date, uuid, boolean, text, boolean),
  public.admin_generate_schedules_from_template(uuid, date, date, uuid, uuid, boolean, text)
TO authenticated;
