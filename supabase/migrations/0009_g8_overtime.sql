-- PeopleInsight — Migration 0009: G8 Task 08C Advanced Overtime Management & Payroll Integration
-- Additive migration preserving G1-G7 (0001-0007) & G8 Task 08B (0008)
-- Tables: overtime_policies, overtime_requests, overtime_approval_logs
-- Extends: payroll_records (overtime_auto, overtime_manual_adjustment)

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================
-- 1. OVERTIME POLICIES, REQUESTS & APPROVAL LOGS
-- ============================================================

CREATE TABLE public.overtime_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  rounding_minutes integer NOT NULL DEFAULT 15 CHECK (rounding_minutes IN (1, 15, 30)),
  rounding_mode text NOT NULL DEFAULT 'floor' CHECK (rounding_mode IN ('floor', 'nearest', 'ceil')),
  min_overtime_minutes integer NOT NULL DEFAULT 30 CHECK (min_overtime_minutes BETWEEN 0 AND 240),
  salary_basis_divisor integer NOT NULL DEFAULT 173 CHECK (salary_basis_divisor BETWEEN 1 AND 500),
  weekday_first_hour_multiplier numeric(4,2) NOT NULL DEFAULT 1.50 CHECK (weekday_first_hour_multiplier >= 1.00 AND weekday_first_hour_multiplier <= 10.00),
  weekday_subsequent_multiplier numeric(4,2) NOT NULL DEFAULT 2.00 CHECK (weekday_subsequent_multiplier >= 1.00 AND weekday_subsequent_multiplier <= 10.00),
  holiday_first_hour_multiplier numeric(4,2) NOT NULL DEFAULT 2.00 CHECK (holiday_first_hour_multiplier >= 1.00 AND holiday_first_hour_multiplier <= 10.00),
  holiday_subsequent_multiplier numeric(4,2) NOT NULL DEFAULT 3.00 CHECK (holiday_subsequent_multiplier >= 1.00 AND holiday_subsequent_multiplier <= 10.00),
  max_daily_minutes integer NOT NULL DEFAULT 240 CHECK (max_daily_minutes BETWEEN 30 AND 720),
  max_weekly_minutes integer NOT NULL DEFAULT 1080 CHECK (max_weekly_minutes BETWEEN 30 AND 3600),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_overtime_policies_updated_at
  BEFORE UPDATE ON public.overtime_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.overtime_policies (code, name)
VALUES ('default_overtime_policy', 'Kebijakan Lembur Standar')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE public.overtime_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  requested_start_at timestamptz NOT NULL,
  requested_end_at timestamptz NOT NULL,
  estimated_minutes integer NOT NULL CHECK (estimated_minutes BETWEEN 15 AND 720),
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 5 AND 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  assigned_manager_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  approval_stage text NOT NULL DEFAULT 'hr' CHECK (approval_stage IN ('manager', 'hr', 'returned', 'completed')),
  manager_reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  manager_reviewed_at timestamptz,
  manager_note text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  review_note text,
  policy_id uuid REFERENCES public.overtime_policies(id) ON DELETE RESTRICT,
  attendance_id uuid REFERENCES public.attendances(id) ON DELETE RESTRICT,
  is_holiday_rate boolean NOT NULL DEFAULT false,
  actual_verified_minutes integer CHECK (actual_verified_minutes IS NULL OR actual_verified_minutes >= 0),
  approved_minutes integer CHECK (approved_minutes IS NULL OR approved_minutes >= 0),
  hourly_rate_snapshot numeric(12,2),
  calculated_amount bigint NOT NULL DEFAULT 0 CHECK (calculated_amount >= 0),
  payroll_period_id uuid REFERENCES public.payroll_periods(id) ON DELETE RESTRICT,
  is_locked_in_payroll boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT overtime_requests_valid_range CHECK (requested_end_at > requested_start_at),
  CONSTRAINT overtime_requests_stage_consistency CHECK (
    (status = 'pending' AND approval_stage IN ('manager', 'hr', 'returned'))
    OR (status IN ('approved', 'rejected', 'cancelled') AND approval_stage = 'completed')
  ),
  CONSTRAINT overtime_requests_no_overlap EXCLUDE USING gist (
    employee_id WITH =,
    tstzrange(requested_start_at, requested_end_at, '[)') WITH &&
  ) WHERE (status IN ('pending', 'approved'))
);

CREATE INDEX idx_overtime_requests_emp_date ON public.overtime_requests(employee_id, work_date DESC);
CREATE INDEX idx_overtime_requests_stage ON public.overtime_requests(status, approval_stage, assigned_manager_id);
CREATE INDEX idx_overtime_requests_payroll ON public.overtime_requests(payroll_period_id, status);

CREATE TRIGGER trg_overtime_requests_updated_at
  BEFORE UPDATE ON public.overtime_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.overtime_approval_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  overtime_request_id uuid NOT NULL REFERENCES public.overtime_requests(id) ON DELETE RESTRICT,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role_label text NOT NULL CHECK (actor_role_label IN ('employee', 'manager', 'hr')),
  action text NOT NULL CHECK (action IN ('submitted', 'resubmitted', 'approved', 'rejected', 'returned', 'cancelled', 'escalated')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_overtime_approval_logs_req ON public.overtime_approval_logs(overtime_request_id, created_at ASC);

CREATE OR REPLACE FUNCTION public.prevent_overtime_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'OVERTIME_LOG_IMMUTABLE: Riwayat persetujuan lembur tidak boleh diubah atau dihapus.';
END;
$$;

CREATE TRIGGER trg_overtime_approval_logs_immutable
  BEFORE UPDATE OR DELETE ON public.overtime_approval_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_overtime_log_mutation();

-- ============================================================
-- 2. EXTEND payroll_records (Additive, Zero Historical Recalculation)
-- ============================================================

ALTER TABLE public.payroll_records
  ADD COLUMN IF NOT EXISTS overtime_auto bigint NOT NULL DEFAULT 0 CHECK (overtime_auto >= 0),
  ADD COLUMN IF NOT EXISTS overtime_manual_adjustment bigint NOT NULL DEFAULT 0 CHECK (overtime_manual_adjustment BETWEEN 0 AND 1000000000);

-- Backfill existing historical rows so overtime = overtime_auto + overtime_manual_adjustment
UPDATE public.payroll_records
SET
  overtime_auto = 0,
  overtime_manual_adjustment = overtime
WHERE overtime_auto = 0
  AND overtime_manual_adjustment <> overtime;

ALTER TABLE public.payroll_records
  DROP CONSTRAINT IF EXISTS payroll_records_overtime_sum_check;

ALTER TABLE public.payroll_records
  ADD CONSTRAINT payroll_records_overtime_sum_check
  CHECK (overtime = overtime_auto + overtime_manual_adjustment);

-- ============================================================
-- 3. RLS & PRIVILEGES
-- ============================================================

REVOKE ALL ON TABLE
  public.overtime_policies,
  public.overtime_requests,
  public.overtime_approval_logs
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.overtime_policies,
  public.overtime_requests,
  public.overtime_approval_logs
TO authenticated;

ALTER TABLE public.overtime_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.overtime_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.overtime_approval_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY overtime_policies_select_authenticated ON public.overtime_policies
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_active_employee());

CREATE POLICY overtime_requests_select_own_mgr_or_admin ON public.overtime_requests
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_employee()
      AND (
        employee_id = public.current_employee_id()
        OR assigned_manager_id = public.current_employee_id()
      )
    )
  );

CREATE POLICY overtime_approval_logs_select_own_mgr_or_admin ON public.overtime_approval_logs
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_employee()
      AND EXISTS (
        SELECT 1 FROM public.overtime_requests r
        WHERE r.id = overtime_request_id
          AND (
            r.employee_id = public.current_employee_id()
            OR r.assigned_manager_id = public.current_employee_id()
          )
      )
    )
  );

-- ============================================================
-- 4. OVERTIME CALCULATION HELPERS
-- ============================================================

CREATE OR REPLACE FUNCTION public.round_overtime_minutes(
  p_raw_minutes integer,
  p_rounding_minutes integer,
  p_rounding_mode text,
  p_min_minutes integer
)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_raw_minutes IS NULL OR p_raw_minutes < p_min_minutes THEN 0
    WHEN p_rounding_minutes <= 1 THEN p_raw_minutes
    WHEN p_rounding_mode = 'ceil' THEN (CEIL(p_raw_minutes::numeric / p_rounding_minutes::numeric)::integer * p_rounding_minutes)
    WHEN p_rounding_mode = 'nearest' THEN (ROUND(p_raw_minutes::numeric / p_rounding_minutes::numeric)::integer * p_rounding_minutes)
    ELSE (FLOOR(p_raw_minutes::numeric / p_rounding_minutes::numeric)::integer * p_rounding_minutes)
  END;
$$;

-- Server-side verification & integer IDR calculation
CREATE OR REPLACE FUNCTION public.compute_verified_overtime(
  p_req public.overtime_requests,
  p_pol public.overtime_policies
)
RETURNS TABLE (
  attendance_id uuid,
  is_holiday_rate boolean,
  raw_verified_minutes integer,
  approved_minutes integer,
  hourly_rate_snapshot numeric,
  calculated_amount bigint
)
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_att public.attendances;
  v_sched public.employee_schedules;
  v_shift public.shifts;
  v_win record;
  v_eff_start timestamptz;
  v_eff_end timestamptz;
  v_overlap_start timestamptz;
  v_overlap_end timestamptz;
  v_sched_inside_secs double precision := 0;
  v_inside_start timestamptz;
  v_inside_end timestamptz;
  v_raw_secs double precision;
  v_raw_mins integer := 0;
  v_rounded_mins integer := 0;
  v_week_start date;
  v_week_end date;
  v_week_used integer := 0;
  v_avail_weekly integer;
  v_final_mins integer := 0;
  v_holiday boolean := false;
  v_base_salary bigint := 0;
  v_hourly numeric(12,2) := 0;
  v_first_mins integer;
  v_sub_mins integer;
  v_mult1 numeric(4,2);
  v_mult2 numeric(4,2);
  v_amt bigint := 0;
BEGIN
  SELECT * INTO v_att
  FROM public.attendances a
  WHERE a.employee_id = p_req.employee_id
    AND a.work_date = p_req.work_date
  LIMIT 1;

  IF v_att.id IS NULL OR v_att.check_out_at IS NULL THEN
    RAISE EXCEPTION 'OVERTIME_UNVERIFIED: Catatan check-in dan check-out lengkap wajib tersedia sebelum persetujuan lembur.';
  END IF;

  SELECT * INTO v_sched
  FROM public.employee_schedules es
  WHERE es.employee_id = p_req.employee_id
    AND es.work_date = p_req.work_date
  LIMIT 1;

  IF v_sched.id IS NOT NULL THEN
    IF v_sched.is_day_off THEN
      v_holiday := true;
    ELSE
      SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_sched.shift_id;
    END IF;
  ELSE
    IF EXTRACT(ISODOW FROM p_req.work_date) NOT BETWEEN 1 AND 5 THEN
      v_holiday := true;
    END IF;
  END IF;

  -- Overlap between requested overtime window and actual checked-in attendance window
  v_overlap_start := GREATEST(p_req.requested_start_at, v_att.check_in_at);
  v_overlap_end := LEAST(p_req.requested_end_at, v_att.check_out_at);

  IF v_overlap_end <= v_overlap_start THEN
    v_raw_secs := 0;
  ELSE
    v_raw_secs := EXTRACT(EPOCH FROM (v_overlap_end - v_overlap_start));

    IF NOT v_holiday THEN
      -- Determine effective regular shift window (handles overnight & flexible shift)
      IF v_att.scheduled_start_at IS NOT NULL AND v_att.scheduled_end_at IS NOT NULL THEN
        v_eff_start := v_att.scheduled_start_at;
        v_eff_end := v_att.scheduled_end_at;
      ELSE
        SELECT w.start_at, w.end_at INTO v_win
        FROM public.compute_shift_window_wita(
          p_req.work_date, v_att.scheduled_start, v_att.scheduled_end, v_att.scheduled_end <= v_att.scheduled_start
        ) w;
        v_eff_start := v_win.start_at;
        v_eff_end := v_win.end_at;
      END IF;

      -- For flexible shifts, regular window shifts by actual arrival within flex window
      IF v_shift.id IS NOT NULL AND v_shift.is_flexible AND v_att.check_in_at > v_eff_start THEN
        v_eff_start := LEAST(v_att.check_in_at, v_eff_start + make_interval(mins => v_shift.flex_window_minutes));
        v_eff_end := v_eff_start + make_interval(mins => (v_shift.expected_work_minutes + CASE WHEN v_shift.break_is_paid THEN 0 ELSE v_shift.break_minutes END));
      END IF;

      v_inside_start := GREATEST(v_overlap_start, v_eff_start);
      v_inside_end := LEAST(v_overlap_end, v_eff_end);
      IF v_inside_end > v_inside_start THEN
        v_sched_inside_secs := EXTRACT(EPOCH FROM (v_inside_end - v_inside_start));
      END IF;
      v_raw_secs := GREATEST(0, v_raw_secs - v_sched_inside_secs);
    END IF;
  END IF;

  v_raw_mins := FLOOR(v_raw_secs / 60.0)::integer;
  v_rounded_mins := public.round_overtime_minutes(
    v_raw_mins, p_pol.rounding_minutes, p_pol.rounding_mode, p_pol.min_overtime_minutes
  );

  -- Enforce daily and weekly caps (Monday-Sunday ISO week)
  v_week_start := date_trunc('week', p_req.work_date)::date;
  v_week_end := v_week_start + 6;
  SELECT COALESCE(SUM(o.approved_minutes), 0)::integer INTO v_week_used
  FROM public.overtime_requests o
  WHERE o.employee_id = p_req.employee_id
    AND o.id <> p_req.id
    AND o.status = 'approved'
    AND o.work_date BETWEEN v_week_start AND v_week_end;

  v_avail_weekly := GREATEST(0, p_pol.max_weekly_minutes - v_week_used);
  v_final_mins := LEAST(v_rounded_mins, p_pol.max_daily_minutes, v_avail_weekly);

  SELECT COALESCE(sc.base_salary, 0) INTO v_base_salary
  FROM public.salary_components sc
  WHERE sc.employee_id = p_req.employee_id
    AND sc.effective_from <= p_req.work_date
  ORDER BY sc.effective_from DESC
  LIMIT 1;

  v_hourly := ROUND(COALESCE(v_base_salary, 0)::numeric / p_pol.salary_basis_divisor::numeric, 2);
  v_first_mins := LEAST(60, v_final_mins);
  v_sub_mins := GREATEST(0, v_final_mins - 60);

  IF v_holiday THEN
    v_mult1 := p_pol.holiday_first_hour_multiplier;
    v_mult2 := p_pol.holiday_subsequent_multiplier;
  ELSE
    v_mult1 := p_pol.weekday_first_hour_multiplier;
    v_mult2 := p_pol.weekday_subsequent_multiplier;
  END IF;

  v_amt := ROUND(
    (((v_first_mins::numeric / 60.0) * v_mult1) + ((v_sub_mins::numeric / 60.0) * v_mult2))
    * v_hourly
  )::bigint;

  RETURN QUERY SELECT v_att.id, v_holiday, v_raw_mins, v_final_mins, v_hourly, GREATEST(0::bigint, v_amt);
END;
$$;

-- ============================================================
-- 5. OVERTIME WORKFLOW & POLICY RPCs
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_upsert_overtime_policy(
  p_id uuid,
  p_code text,
  p_name text,
  p_rounding_minutes integer,
  p_rounding_mode text,
  p_min_overtime_minutes integer,
  p_salary_basis_divisor integer,
  p_weekday_first_hour_multiplier numeric,
  p_weekday_subsequent_multiplier numeric,
  p_holiday_first_hour_multiplier numeric,
  p_holiday_subsequent_multiplier numeric,
  p_max_daily_minutes integer,
  p_max_weekly_minutes integer,
  p_is_active boolean
)
RETURNS public.overtime_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.overtime_policies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan lembur tidak valid.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan lembur harus 2-100 karakter.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.overtime_policies (
      code, name, rounding_minutes, rounding_mode, min_overtime_minutes, salary_basis_divisor,
      weekday_first_hour_multiplier, weekday_subsequent_multiplier,
      holiday_first_hour_multiplier, holiday_subsequent_multiplier,
      max_daily_minutes, max_weekly_minutes, is_active, created_by
    )
    VALUES (
      v_code, v_name, p_rounding_minutes, p_rounding_mode, p_min_overtime_minutes, p_salary_basis_divisor,
      p_weekday_first_hour_multiplier, p_weekday_subsequent_multiplier,
      p_holiday_first_hour_multiplier, p_holiday_subsequent_multiplier,
      p_max_daily_minutes, p_max_weekly_minutes, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.overtime_policies
    SET
      name = v_name,
      rounding_minutes = p_rounding_minutes,
      rounding_mode = p_rounding_mode,
      min_overtime_minutes = p_min_overtime_minutes,
      salary_basis_divisor = p_salary_basis_divisor,
      weekday_first_hour_multiplier = p_weekday_first_hour_multiplier,
      weekday_subsequent_multiplier = p_weekday_subsequent_multiplier,
      holiday_first_hour_multiplier = p_holiday_first_hour_multiplier,
      holiday_subsequent_multiplier = p_holiday_subsequent_multiplier,
      max_daily_minutes = p_max_daily_minutes,
      max_weekly_minutes = p_max_weekly_minutes,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan lembur tidak ditemukan.'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_overtime_request(
  p_work_date date,
  p_requested_start_at timestamptz,
  p_requested_end_at timestamptz,
  p_reason text
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_reason text := trim(COALESCE(p_reason, ''));
  v_est integer;
  v_stage text;
  v_period_finalized boolean := false;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_emp FROM public.employees WHERE profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_work_date IS NULL OR p_requested_start_at IS NULL OR p_requested_end_at IS NULL OR p_requested_end_at <= p_requested_start_at THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang waktu lembur tidak valid.';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan lembur harus 5-500 karakter.';
  END IF;

  v_est := FLOOR(EXTRACT(EPOCH FROM (p_requested_end_at - p_requested_start_at)) / 60.0)::integer;
  IF v_est < 15 OR v_est > 720 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Durasi pengajuan lembur harus antara 15 dan 720 menit.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  SELECT EXISTS(
    SELECT 1 FROM public.payroll_periods pp
    WHERE pp.status = 'finalized' AND p_work_date BETWEEN pp.period_start AND pp.period_end
  ) INTO v_period_finalized;
  IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  v_stage := CASE WHEN v_emp.manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  INSERT INTO public.overtime_requests (
    employee_id, work_date, requested_start_at, requested_end_at, estimated_minutes,
    reason, status, assigned_manager_id, approval_stage
  )
  VALUES (
    v_emp.id, p_work_date, p_requested_start_at, p_requested_end_at, v_est,
    v_reason, 'pending', v_emp.manager_id, v_stage
  )
  RETURNING * INTO v_row;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'submitted', NULL);

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'OVERTIME_OVERLAP: Waktu lembur bertumpang tindih dengan pengajuan lain.';
END;
$$;

CREATE OR REPLACE FUNCTION public.resubmit_overtime_request(
  p_overtime_id uuid,
  p_work_date date,
  p_requested_start_at timestamptz,
  p_requested_end_at timestamptz,
  p_reason text
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.overtime_requests;
  v_reason text := trim(COALESCE(p_reason, ''));
  v_est integer;
  v_next_stage text;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  IF p_work_date IS NULL OR p_requested_start_at IS NULL OR p_requested_end_at IS NULL OR p_requested_end_at <= p_requested_start_at THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang waktu lembur tidak valid.';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan lembur harus 5-500 karakter.';
  END IF;

  v_est := FLOOR(EXTRACT(EPOCH FROM (p_requested_end_at - p_requested_start_at)) / 60.0)::integer;
  IF v_est < 15 OR v_est > 720 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Durasi pengajuan lembur harus antara 15 dan 720 menit.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));

  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  UPDATE public.overtime_requests
  SET
    work_date = p_work_date,
    requested_start_at = p_requested_start_at,
    requested_end_at = p_requested_end_at,
    estimated_minutes = v_est,
    reason = v_reason,
    approval_stage = v_next_stage
  WHERE id = p_overtime_id
  RETURNING * INTO v_row;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'resubmitted', NULL);

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'OVERTIME_OVERLAP: Waktu lembur bertumpang tindih dengan pengajuan lain.';
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_overtime_request(p_overtime_id uuid)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.overtime_requests;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  UPDATE public.overtime_requests
  SET status = 'cancelled', approval_stage = 'completed'
  WHERE id = p_overtime_id
  RETURNING * INTO v_row;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'cancelled', NULL);

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.manager_review_overtime_request(
  p_overtime_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mgr_emp_id uuid;
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.overtime_requests;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_mgr_emp_id := public.current_employee_id();

  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.'; END IF;
  IF v_existing.employee_id = v_mgr_emp_id THEN RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menyetujui pengajuan sendiri.'; END IF;
  IF v_existing.assigned_manager_id IS DISTINCT FROM v_mgr_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  UPDATE public.overtime_requests
  SET
    status = CASE WHEN v_decision = 'rejected' THEN 'rejected' ELSE 'pending' END,
    approval_stage = CASE v_decision
      WHEN 'approved' THEN 'hr'
      WHEN 'returned' THEN 'returned'
      ELSE 'completed'
    END,
    manager_reviewed_by = v_uid,
    manager_reviewed_at = now(),
    manager_note = v_note
  WHERE id = p_overtime_id
  RETURNING * INTO v_row;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'manager', v_decision, v_note);

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_overtime_request(
  p_overtime_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.overtime_requests;
  v_pol public.overtime_policies;
  v_calc record;
  v_month_start date;
  v_period_finalized boolean := false;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.'; END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));
  v_month_start := date_trunc('month', v_existing.work_date)::date;
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_month_start::text));

  IF v_decision = 'approved' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.status = 'finalized' AND v_existing.work_date BETWEEN pp.period_start AND pp.period_end
    ) INTO v_period_finalized;
    IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

    SELECT * INTO v_pol FROM public.overtime_policies WHERE is_active = true ORDER BY created_at DESC LIMIT 1;
    IF v_pol.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan lembur aktif belum tersedia.'; END IF;

    SELECT * INTO v_calc FROM public.compute_verified_overtime(v_existing, v_pol);
    IF v_calc.approved_minutes <= 0 THEN
      RAISE EXCEPTION 'OVERTIME_UNVERIFIED: Durasi lembur terverifikasi 0 menit (tidak memenuhi durasi minimum atau tidak ada jam lembur aktual).';
    END IF;

    UPDATE public.overtime_requests
    SET
      status = 'approved',
      approval_stage = 'completed',
      reviewed_by = v_uid,
      reviewed_at = now(),
      review_note = v_note,
      policy_id = v_pol.id,
      attendance_id = v_calc.attendance_id,
      is_holiday_rate = v_calc.is_holiday_rate,
      actual_verified_minutes = v_calc.raw_verified_minutes,
      approved_minutes = v_calc.approved_minutes,
      hourly_rate_snapshot = v_calc.hourly_rate_snapshot,
      calculated_amount = v_calc.calculated_amount
    WHERE id = p_overtime_id
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.overtime_requests
    SET
      status = 'rejected',
      approval_stage = 'completed',
      reviewed_by = v_uid,
      reviewed_at = now(),
      review_note = v_note
    WHERE id = p_overtime_id
    RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'hr', v_decision, v_note);

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_manager_overtime_requests()
RETURNS TABLE (
  id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  work_date date,
  requested_start_at timestamptz,
  requested_end_at timestamptz,
  estimated_minutes integer,
  reason text,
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
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_mgr_emp_id := public.current_employee_id();

  RETURN QUERY
  SELECT
    o.id, o.employee_id, e.employee_code, e.full_name,
    o.work_date, o.requested_start_at, o.requested_end_at, o.estimated_minutes,
    o.reason, o.status, o.approval_stage, o.manager_note, o.created_at
  FROM public.overtime_requests o
  JOIN public.employees e ON e.id = o.employee_id
  WHERE o.assigned_manager_id = v_mgr_emp_id
  ORDER BY (o.status = 'pending' AND o.approval_stage = 'manager') DESC, o.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_overtime_approval_logs(p_overtime_id uuid)
RETURNS TABLE (
  id uuid,
  overtime_request_id uuid,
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
  v_emp_id uuid := public.current_employee_id();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN
    IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.overtime_requests r
      WHERE r.id = p_overtime_id
        AND (r.employee_id = v_emp_id OR r.assigned_manager_id = v_emp_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  RETURN QUERY
  SELECT l.id, l.overtime_request_id, l.actor_role_label, l.action, l.note, l.created_at
  FROM public.overtime_approval_logs l
  WHERE l.overtime_request_id = p_overtime_id
  ORDER BY l.created_at ASC;
END;
$$;

-- ============================================================
-- 6. PAYROLL INTEGRATION (0004 Signatures Preserved, Zero Historical Recalc)
-- ============================================================

CREATE OR REPLACE FUNCTION public.generate_payroll(p_period_start date)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := public.today_wita();
  v_period_end date;
  v_period public.payroll_periods;
  v_missing text;
  v_emp record;
  v_comp public.salary_components;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_gross bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_period_start IS NULL OR EXTRACT(DAY FROM p_period_start) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Awal periode harus tanggal 1 bulan kalender.';
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::date + interval '1 month - 1 day')::date;
  IF v_period_end >= v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payroll hanya dapat di-generate untuk bulan kalender yang sudah selesai (WITA).';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || p_period_start::text));

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.period_start = p_period_start FOR UPDATE;
  IF v_period.id IS NOT NULL AND v_period.status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  SELECT string_agg(e.employee_code || ' (' || e.full_name || ')', ', ' ORDER BY e.employee_code)
  INTO v_missing
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period_end
    AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.effective_from <= p_period_start
    );

  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'MISSING_SALARY: %', v_missing; END IF;

  IF v_period.id IS NULL THEN
    INSERT INTO public.payroll_periods (period_start, period_end, status)
    VALUES (p_period_start, v_period_end, 'draft')
    RETURNING * INTO v_period;
  ELSE
    -- Release draft period link before recalculating draft (never finalized)
    UPDATE public.overtime_requests
    SET payroll_period_id = NULL
    WHERE payroll_period_id = v_period.id
      AND is_locked_in_payroll = false;

    DELETE FROM public.payroll_records WHERE period_id = v_period.id;
  END IF;

  FOR v_emp IN
    SELECT e.id, e.employee_code, e.full_name, e.department_id, d.name AS department_name
    FROM public.employees e
    JOIN public.departments d ON d.id = e.department_id
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= v_period_end
      AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    ORDER BY e.id ASC
  LOOP
    SELECT * INTO v_comp
    FROM public.salary_components sc
    WHERE sc.employee_id = v_emp.id AND sc.effective_from <= p_period_start
    ORDER BY sc.effective_from DESC
    LIMIT 1;

    SELECT count(*)::integer INTO v_present
    FROM public.attendances a
    WHERE a.employee_id = v_emp.id
      AND a.work_date BETWEEN p_period_start AND v_period_end
      AND (
        EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5
        OR EXISTS (
          SELECT 1 FROM public.employee_schedules es
          WHERE es.employee_id = a.employee_id AND es.work_date = a.work_date AND es.is_day_off = false
        )
      );

    SELECT COALESCE(SUM(o.calculated_amount), 0)::bigint INTO v_ot_auto
    FROM public.overtime_requests o
    WHERE o.employee_id = v_emp.id
      AND o.status = 'approved'
      AND o.work_date BETWEEN p_period_start AND v_period_end
      AND o.is_locked_in_payroll = false
      AND (o.payroll_period_id IS NULL OR o.payroll_period_id = v_period.id);

    UPDATE public.overtime_requests
    SET payroll_period_id = v_period.id
    WHERE employee_id = v_emp.id
      AND status = 'approved'
      AND work_date BETWEEN p_period_start AND v_period_end
      AND is_locked_in_payroll = false
      AND payroll_period_id IS NULL;

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_gross := v_comp.base_salary + v_comp.fixed_allowance + v_meal + v_ot_auto;

    INSERT INTO public.payroll_records (
      period_id, employee_id, employee_code_snapshot, name_snapshot,
      department_id, department_name_snapshot,
      base_salary, fixed_allowance, meal_rate, present_days,
      meal_total, overtime_auto, overtime_manual_adjustment, overtime, bonus, deduction, gross, net, payment_status
    )
    VALUES (
      v_period.id, v_emp.id, v_emp.employee_code, v_emp.full_name,
      v_emp.department_id, v_emp.department_name,
      v_comp.base_salary, v_comp.fixed_allowance, v_comp.meal_rate, v_present,
      v_meal, v_ot_auto, 0, v_ot_auto, 0, 0, v_gross, v_gross, 'unpaid'
    );
  END LOOP;

  RETURN v_period;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_payroll_draft(
  p_record_id uuid,
  p_overtime bigint,
  p_bonus bigint,
  p_deduction bigint
)
RETURNS public.payroll_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec public.payroll_records;
  v_period public.payroll_periods;
  v_manual_ot bigint;
  v_gross bigint;
  v_net bigint;
  v_updated public.payroll_records;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_overtime IS NULL OR p_overtime < 0 OR p_overtime > 1000000000
     OR p_bonus IS NULL OR p_bonus < 0 OR p_bonus > 1000000000
     OR p_deduction IS NULL OR p_deduction < 0 OR p_deduction > 1000000000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nilai lembur, bonus, dan potongan harus 0 s.d. Rp1.000.000.000.';
  END IF;

  SELECT * INTO v_rec FROM public.payroll_records pr WHERE pr.id = p_record_id FOR UPDATE;
  IF v_rec.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.'; END IF;

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = v_rec.period_id FOR UPDATE;
  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  IF p_overtime < v_rec.overtime_auto THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Total lembur tidak boleh lebih kecil dari lembur otomatis terverifikasi (Rp%).', v_rec.overtime_auto;
  END IF;

  v_manual_ot := p_overtime - v_rec.overtime_auto;
  v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_rec.meal_total + p_overtime + p_bonus;
  v_net := v_gross - p_deduction;

  IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih (net) tidak boleh negatif.'; END IF;

  UPDATE public.payroll_records
  SET
    overtime_manual_adjustment = v_manual_ot,
    overtime = p_overtime,
    bonus = p_bonus,
    deduction = p_deduction,
    gross = v_gross,
    net = v_net
  WHERE id = p_record_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_payroll(p_period_id uuid)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_period public.payroll_periods;
  v_eligible_count integer;
  v_record_count integer;
  v_missing text;
  v_rec record;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_total_ot bigint;
  v_gross bigint;
  v_net bigint;
  v_final public.payroll_periods;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = p_period_id FOR UPDATE;
  IF v_period.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;
  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_period.period_start::text));

  SELECT string_agg(e.employee_code, ', ')
  INTO v_missing
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end
    AND (e.end_date IS NULL OR e.end_date >= v_period.period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.effective_from <= v_period.period_start
    );

  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'MISSING_SALARY: %', v_missing; END IF;

  SELECT count(*)::integer INTO v_eligible_count
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end
    AND (e.end_date IS NULL OR e.end_date >= v_period.period_start);

  SELECT count(*)::integer INTO v_record_count
  FROM public.payroll_records pr WHERE pr.period_id = v_period.id;

  IF v_eligible_count = 0 OR v_record_count <> v_eligible_count THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Daftar record draft tidak cocok dengan jumlah karyawan eligible. Lakukan generate ulang.';
  END IF;

  FOR v_rec IN
    SELECT * FROM public.payroll_records pr WHERE pr.period_id = v_period.id ORDER BY pr.employee_id ASC FOR UPDATE
  LOOP
    SELECT count(*)::integer INTO v_present
    FROM public.attendances a
    WHERE a.employee_id = v_rec.employee_id
      AND a.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND (
        EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5
        OR EXISTS (
          SELECT 1 FROM public.employee_schedules es
          WHERE es.employee_id = a.employee_id AND es.work_date = a.work_date AND es.is_day_off = false
        )
      );

    SELECT COALESCE(SUM(o.calculated_amount), 0)::bigint INTO v_ot_auto
    FROM public.overtime_requests o
    WHERE o.employee_id = v_rec.employee_id
      AND o.status = 'approved'
      AND o.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND (o.is_locked_in_payroll = false)
      AND (o.payroll_period_id IS NULL OR o.payroll_period_id = v_period.id);

    UPDATE public.overtime_requests
    SET payroll_period_id = v_period.id, is_locked_in_payroll = true
    WHERE employee_id = v_rec.employee_id
      AND status = 'approved'
      AND work_date BETWEEN v_period.period_start AND v_period.period_end
      AND is_locked_in_payroll = false
      AND (payroll_period_id IS NULL OR payroll_period_id = v_period.id);

    v_meal := v_present::bigint * v_rec.meal_rate;
    v_total_ot := v_ot_auto + v_rec.overtime_manual_adjustment;
    v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_meal + v_total_ot + v_rec.bonus;
    v_net := v_gross - v_rec.deduction;

    IF v_net < 0 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Terdapat gaji bersih negatif pada %.', v_rec.employee_code_snapshot;
    END IF;

    UPDATE public.payroll_records
    SET
      present_days = v_present,
      meal_total = v_meal,
      overtime_auto = v_ot_auto,
      overtime = v_total_ot,
      gross = v_gross,
      net = v_net
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.payroll_periods
  SET status = 'finalized', finalized_by = v_uid, finalized_at = now()
  WHERE id = v_period.id
  RETURNING * INTO v_final;

  RETURN v_final;
END;
$$;

-- ============================================================
-- 7. GRANTS
-- ============================================================

REVOKE ALL ON FUNCTION
  public.admin_upsert_overtime_policy(uuid, text, text, integer, text, integer, integer, numeric, numeric, numeric, numeric, integer, integer, boolean),
  public.create_overtime_request(date, timestamptz, timestamptz, text),
  public.resubmit_overtime_request(uuid, date, timestamptz, timestamptz, text),
  public.cancel_overtime_request(uuid),
  public.manager_review_overtime_request(uuid, text, text),
  public.review_overtime_request(uuid, text, text),
  public.get_manager_overtime_requests(),
  public.get_overtime_approval_logs(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.admin_upsert_overtime_policy(uuid, text, text, integer, text, integer, integer, numeric, numeric, numeric, numeric, integer, integer, boolean),
  public.create_overtime_request(date, timestamptz, timestamptz, text),
  public.resubmit_overtime_request(uuid, date, timestamptz, timestamptz, text),
  public.cancel_overtime_request(uuid),
  public.manager_review_overtime_request(uuid, text, text),
  public.review_overtime_request(uuid, text, text),
  public.get_manager_overtime_requests(),
  public.get_overtime_approval_logs(uuid)
TO authenticated;
