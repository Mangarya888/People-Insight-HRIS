-- ============================================================================
-- Migration 0028: G15-B.2 Enterprise Analytics, ETL Hardening, Reporting,
--                 Group Dashboard Scope Isolation & Performance Optimization
-- ============================================================================
-- Defects Remediated:
--   - DEF-G15B2-01 (P1): Fix get_group_dashboard approved leave days calculation
--     (actual approved leave working days overlapping window instead of count(*))
--     and add full date/org filters + group_dashboard_v2 analytics sections.
--   - DEF-G15B2-02 (P1): Fix get_hr_analytics freshness staleness detection
--     (include employee_schedules, overtime_requests, attendance_correction_requests,
--     and empty-dept guard) + expand Scope A Enterprise HR Analytics sections.
--   - DEF-G15B2-03 (P1): Enhance ETL engine (duration_ms, execution_mode full/
--     incremental/retry, retry_of_run_id, error_details, failure audit RPC,
--     eliminate O(N*D) correlated overtime subquery) + append-only
--     report_export_logs audit table with strict RLS.
--   - DEF-G15B2-04 (P1): Fix payroll_final date filter + currency in get_hr_report
--     and expand to full 11-report enterprise catalog with backend RBAC gates.
--   - DEF-G15B2-06 (P2): Align dept_summary.absent_days boundary with
--     summary.absences in get_workforce_analytics and consolidate 3 redundant
--     generate_series scans into 1 materialized CTE pass.
--   - DEF-G15B2-07 (P1): Enforce department-scoped reports.view isolation in
--     get_group_dashboard (department_manager only sees authorized departments)
--     and gate overtime_by_employee in get_workforce_analytics by overtime.view.
--
-- Compliance:
--   - Additive migration only; migrations 0001-0027 untouched.
--   - CREATE OR REPLACE FUNCTION only (no DROP FUNCTION, no ambiguous overloads).
--   - 100% SECURITY DEFINER with SET search_path = '' and strict RLS.
--   - Preserves G15-B.1 Payroll immutability, locks, and multi-currency rules.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Evidence-backed Composite Indexes (Scope G Performance)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_facts_company_date_dept
  ON public.attendance_daily_facts (company_id, work_date, department_id);

CREATE INDEX IF NOT EXISTS idx_attendances_company_date
  ON public.attendances (company_id, work_date, employee_id);

CREATE INDEX IF NOT EXISTS idx_leave_requests_company_status_dates
  ON public.leave_requests (company_id, status, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_overtime_requests_company_status_date
  ON public.overtime_requests (company_id, status, work_date);

CREATE INDEX IF NOT EXISTS idx_payroll_records_company_period_dept
  ON public.payroll_records (company_id, period_id, department_id);

CREATE INDEX IF NOT EXISTS idx_etl_runs_company_started
  ON public.etl_runs (company_id, started_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Additive ETL Operational Metadata on public.etl_runs
-- ----------------------------------------------------------------------------
ALTER TABLE public.etl_runs
  ADD COLUMN IF NOT EXISTS execution_mode text NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS duration_ms integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retry_of_run_id uuid REFERENCES public.etl_runs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS error_details jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'etl_runs_execution_mode_check'
      AND conrelid = 'public.etl_runs'::regclass
  ) THEN
    ALTER TABLE public.etl_runs
      ADD CONSTRAINT etl_runs_execution_mode_check
      CHECK (execution_mode IN ('full', 'incremental', 'retry'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'etl_runs_duration_ms_check'
      AND conrelid = 'public.etl_runs'::regclass
  ) THEN
    ALTER TABLE public.etl_runs
      ADD CONSTRAINT etl_runs_duration_ms_check
      CHECK (duration_ms >= 0);
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Append-Only Report & Export History Audit Table (Scope E)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.report_export_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  report_type text NOT NULL CHECK (char_length(trim(report_type)) BETWEEN 2 AND 60),
  export_format text NOT NULL CHECK (export_format IN ('preview', 'csv', 'xlsx', 'pdf')),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  status text NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_report_export_logs_company_created
  ON public.report_export_logs (company_id, created_at DESC);

ALTER TABLE public.report_export_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.report_export_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.report_export_logs TO authenticated;

DROP POLICY IF EXISTS report_export_logs_select_authorized ON public.report_export_logs;
CREATE POLICY report_export_logs_select_authorized
  ON public.report_export_logs
  FOR SELECT
  TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      actor_profile_id = auth.uid()
      OR public.has_operational_permission('reports.view', 'company', company_id)
      OR public.has_operational_permission('access_control.view', 'company', company_id)
    )
  );

CREATE OR REPLACE FUNCTION public.prevent_report_export_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'FORBIDDEN: Riwayat ekspor laporan bersifat append-only dan tidak dapat diubah atau dihapus.';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_report_export_log_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_report_export_logs_immutable ON public.report_export_logs;
CREATE TRIGGER trg_report_export_logs_immutable
  BEFORE UPDATE OR DELETE ON public.report_export_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_report_export_log_mutation();

CREATE OR REPLACE FUNCTION public.log_report_export(
  p_report_type text,
  p_export_format text,
  p_filters jsonb DEFAULT '{}'::jsonb,
  p_row_count integer DEFAULT 0,
  p_status text DEFAULT 'success',
  p_error_message text DEFAULT NULL::text
)
RETURNS public.report_export_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_type text := lower(trim(COALESCE(p_report_type, '')));
  v_fmt text := lower(trim(COALESCE(p_export_format, '')));
  v_status text := lower(trim(COALESCE(p_status, 'success')));
  v_row public.report_export_logs;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.can_access_company(v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT (
    public.has_any_operational_permission('reports.export')
    OR public.has_any_operational_permission('reports.view')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_fmt NOT IN ('preview', 'csv', 'xlsx', 'pdf') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Format ekspor tidak valid.';
  END IF;
  IF v_status NOT IN ('success', 'failed') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Status log ekspor tidak valid.';
  END IF;
  IF char_length(v_type) < 2 OR char_length(v_type) > 60 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis laporan tidak valid.';
  END IF;

  INSERT INTO public.report_export_logs (
    company_id, actor_profile_id, report_type, export_format, filters, row_count, status, error_message
  )
  VALUES (
    v_company_id,
    v_uid,
    v_type,
    v_fmt,
    COALESCE(p_filters, '{}'::jsonb),
    GREATEST(0, COALESCE(p_row_count, 0)),
    v_status,
    NULLIF(left(trim(COALESCE(p_error_message, '')), 500), '')
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.log_report_export(text, text, jsonb, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_report_export(text, text, jsonb, integer, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Hardened & Optimized ETL Engine (Scope B & E)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_record_etl_failure(
  p_run_type text,
  p_range_start date,
  p_range_end date,
  p_error_summary text,
  p_error_details jsonb DEFAULT NULL::jsonb,
  p_execution_mode text DEFAULT 'full'::text
)
RETURNS public.etl_runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_run_type text := lower(trim(COALESCE(p_run_type, '')));
  v_mode text := lower(trim(COALESCE(p_execution_mode, 'full')));
  v_row public.etl_runs;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_run_type NOT IN ('attendance_facts', 'import_employees') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tipe ETL tidak valid.';
  END IF;
  IF v_mode NOT IN ('full', 'incremental', 'retry') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Mode eksekusi ETL tidak valid.';
  END IF;
  IF p_error_summary IS NULL OR char_length(trim(p_error_summary)) < 3 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Ringkasan kegagalan wajib diisi.';
  END IF;

  INSERT INTO public.etl_runs (
    company_id, run_type, execution_mode, range_start, range_end, started_by,
    started_at, finished_at, duration_ms, status, rows_read, rows_written, rows_rejected,
    error_summary, error_details
  )
  VALUES (
    v_company_id, v_run_type, v_mode, p_range_start, p_range_end, v_uid,
    now(), now(), 0, 'failed', 0, 0, 0,
    left(trim(p_error_summary), 500), p_error_details
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_etl_failure(text, date, date, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_etl_failure(text, date, date, text, jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.refresh_attendance_facts_v2(
  p_start_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date,
  p_mode text DEFAULT 'full'::text,
  p_retry_of_run_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_today date := public.today_wita();
  v_now timestamptz := now();
  v_clock_start timestamptz := clock_timestamp();
  v_mode text := lower(trim(COALESCE(p_mode, 'full')));
  v_start date := p_start_date;
  v_end date := p_end_date;
  v_failed_run public.etl_runs;
  v_last_fact_date date;
  v_office_end time := '17:00:00'::time;
  v_rows_written integer := 0;
  v_duration_ms integer := 0;
  v_run_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_mode NOT IN ('full', 'incremental', 'retry') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Mode ETL harus full, incremental, atau retry.';
  END IF;

  IF v_mode = 'retry' THEN
    IF p_retry_of_run_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: ID run yang gagal wajib diisi untuk mode retry.';
    END IF;
    SELECT * INTO v_failed_run
    FROM public.etl_runs er
    WHERE er.id = p_retry_of_run_id;
    IF v_failed_run.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Riwayat ETL tidak ditemukan.';
    END IF;
    IF v_failed_run.company_id <> v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Riwayat ETL berada di luar perusahaan aktif Anda.';
    END IF;
    IF v_failed_run.run_type <> 'attendance_facts' THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Hanya job attendance_facts yang dapat di-retry otomatis.';
    END IF;
    IF v_failed_run.status <> 'failed' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Hanya job berstatus gagal yang perlu di-retry.';
    END IF;
    v_start := COALESCE(v_start, v_failed_run.range_start, date_trunc('month', v_today)::date);
    v_end := LEAST(COALESCE(v_end, v_failed_run.range_end, v_today), v_today);
  ELSIF v_mode = 'incremental' THEN
    SELECT MAX(f.work_date) INTO v_last_fact_date
    FROM public.attendance_daily_facts f
    WHERE f.company_id = v_company_id;
    -- Cover from 7 days before last materialized date (or start of month) up to today WITA
    v_start := COALESCE(v_start, LEAST(COALESCE(v_last_fact_date - 7, date_trunc('month', v_today)::date), date_trunc('month', v_today)::date));
    v_end := LEAST(COALESCE(v_end, v_today), v_today);
  END IF;

  IF v_start IS NULL OR v_end IS NULL OR v_start > v_end OR v_end > v_today OR (v_end - v_start + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal ETL tidak valid (maks 366 hari s.d. hari ini WITA).';
  END IF;

  -- Company-scoped transaction advisory lock prevents concurrent ETL overlap / duplicate facts
  PERFORM pg_advisory_xact_lock(hashtext('etl:attendance_facts:' || v_company_id::text));

  SELECT COALESCE(o.work_end, '17:00:00'::time) INTO v_office_end
  FROM public.office_locations o WHERE o.company_id = v_company_id AND o.is_active = true LIMIT 1;

  DELETE FROM public.attendance_daily_facts
  WHERE company_id = v_company_id AND work_date BETWEEN v_start AND v_end;

  -- Single-pass CTE: eliminates O(N*D) correlated overtime subquery
  WITH all_dates AS (
    SELECT d::date AS work_date FROM generate_series(v_start, v_end, interval '1 day') AS d
  ),
  eligible_emp_days AS (
    SELECT
      e.id AS employee_id,
      e.department_id AS current_dept_id,
      ad.work_date,
      es.shift_id,
      (es.id IS NOT NULL) AS has_schedule,
      sh.expected_work_minutes AS shift_expected_minutes,
      es.scheduled_end_at AS sched_end_at
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN all_dates ad
    LEFT JOIN public.employee_schedules es
      ON es.employee_id = e.id AND es.work_date = ad.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    WHERE e.company_id = v_company_id
      AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= ad.work_date
      AND (e.end_date IS NULL OR e.end_date >= ad.work_date)
      AND (
        (es.id IS NOT NULL AND es.is_day_off = false)
        OR (es.id IS NULL AND EXTRACT(ISODOW FROM ad.work_date) BETWEEN 1 AND 5)
      )
  ),
  ot_daily AS (
    SELECT o.employee_id, o.work_date, COALESCE(SUM(o.approved_minutes), 0)::integer AS approved_mins
    FROM public.overtime_requests o
    WHERE o.company_id = v_company_id
      AND o.status = 'approved'
      AND o.work_date BETWEEN v_start AND v_end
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
    WHERE l.company_id = v_company_id
      AND l.status = 'approved'
      AND l.end_date >= v_start
      AND l.start_date <= v_end
    ORDER BY l.employee_id, d.work_date, l.created_at DESC
  )
  INSERT INTO public.attendance_daily_facts (
    company_id, employee_id, work_date, department_id, status, leave_type,
    is_late, late_minutes, is_incomplete, shift_id, is_scheduled_day,
    scheduled_minutes, actual_minutes, overtime_minutes, refreshed_at
  )
  SELECT
    v_company_id,
    eed.employee_id,
    eed.work_date,
    COALESCE(a.department_id, eed.current_dept_id),
    CASE
      WHEN a.id IS NOT NULL THEN 'present'
      WHEN lv.leave_id IS NOT NULL THEN 'leave'
      WHEN eed.work_date = v_today
        AND COALESCE(eed.sched_end_at, (eed.work_date::text || ' ' || v_office_end::text)::timestamp AT TIME ZONE 'Asia/Makassar') >= v_now
        THEN 'pending'
      ELSE 'absent'
    END,
    CASE WHEN a.id IS NULL AND lv.leave_id IS NOT NULL THEN lv.leave_type ELSE NULL END,
    (a.id IS NOT NULL AND a.late_minutes > 0),
    COALESCE(a.late_minutes, 0),
    (
      a.id IS NOT NULL
      AND a.check_out_at IS NULL
      AND v_now > COALESCE(a.scheduled_end_at, eed.sched_end_at, (eed.work_date::text || ' ' || a.scheduled_end::text)::timestamp AT TIME ZONE 'Asia/Makassar')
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
    now()
  FROM eligible_emp_days eed
  LEFT JOIN public.attendances a
    ON a.employee_id = eed.employee_id AND a.work_date = eed.work_date
  LEFT JOIN lv_approved lv
    ON lv.employee_id = eed.employee_id AND lv.work_date = eed.work_date
  LEFT JOIN ot_daily ot
    ON ot.employee_id = eed.employee_id AND ot.work_date = eed.work_date;

  GET DIAGNOSTICS v_rows_written = ROW_COUNT;
  v_duration_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - v_clock_start)) * 1000)::integer);

  INSERT INTO public.etl_runs (
    company_id, run_type, execution_mode, retry_of_run_id,
    range_start, range_end, started_by, started_at, finished_at, duration_ms,
    status, rows_read, rows_written, rows_rejected
  )
  VALUES (
    v_company_id, 'attendance_facts', v_mode, p_retry_of_run_id,
    v_start, v_end, v_uid, v_clock_start, clock_timestamp(), v_duration_ms,
    'success', v_rows_written, v_rows_written, 0
  )
  RETURNING id INTO v_run_id;

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'rows_written', v_rows_written,
    'status', 'success',
    'execution_mode', v_mode,
    'duration_ms', v_duration_ms,
    'range_start', v_start,
    'range_end', v_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_attendance_facts_v2(date, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_attendance_facts_v2(date, date, text, uuid) TO authenticated;

-- Preserve exact 2-arg signature for backward compatibility
CREATE OR REPLACE FUNCTION public.refresh_attendance_facts(p_start_date date, p_end_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN public.refresh_attendance_facts_v2(p_start_date, p_end_date, 'full', NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_attendance_facts(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_attendance_facts(date, date) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Enterprise HR Analytics — Scope A (Backward Compatible + Full Dimensions)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_hr_analytics(
  p_start_date date,
  p_end_date date,
  p_department_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_currency text := 'IDR';
  v_scope_type text := CASE WHEN p_department_id IS NULL THEN 'company' ELSE 'department' END;
  v_scope_id uuid := COALESCE(p_department_id, v_company_id);
  v_today date := public.today_wita();
  v_ref_date date;
  v_now_time time := (now() AT TIME ZONE 'Asia/Makassar')::time;
  v_office_end time := '17:00:00'::time;
  v_can_view_payroll boolean := false;
  v_last_refreshed timestamptz;
  v_latest_source_update timestamptz;
  v_expected_weekdays integer := 0;
  v_covered_weekdays integer := 0;
  v_is_stale boolean := false;
  v_stale_reason text := NULL;
  v_headcount integer := 0;
  v_early_leave integer := 0;
  v_kpis jsonb;
  v_dept_headcount jsonb;
  v_status_dist jsonb;
  v_weekly_trend jsonb;
  v_late_by_dept jsonb;
  v_payroll_monthly jsonb := '[]'::jsonb;
  v_employee_analytics jsonb;
  v_attendance_analytics jsonb;
  v_leave_analytics jsonb;
  v_overtime_analytics jsonb;
  v_workforce_dist jsonb;
  v_payroll_analytics jsonb := NULL;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
  END IF;

  IF NOT public.has_operational_permission('reports.view', v_scope_type, v_scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_can_view_payroll := public.has_operational_permission('payroll.view', v_scope_type, v_scope_id)
                     OR public.has_operational_permission('payroll.approve', v_scope_type, v_scope_id);

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal analitik tidak valid.';
  END IF;

  v_ref_date := LEAST(p_end_date, v_today);

  SELECT COALESCE(c.currency, 'IDR') INTO v_currency
  FROM public.companies c WHERE c.id = v_company_id;

  SELECT COALESCE(o.work_end, '17:00:00'::time) INTO v_office_end
  FROM public.office_locations o WHERE o.company_id = v_company_id AND o.is_active = true LIMIT 1;

  -- Active headcount as of ref_date
  SELECT count(*)::integer INTO v_headcount
  FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_company_id AND COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_ref_date
    AND (e.end_date IS NULL OR e.end_date >= v_ref_date)
    AND (p_department_id IS NULL OR e.department_id = p_department_id);

  -- Freshness & staleness (DEF-G15B2-02: monitors schedules, overtime & corrections too)
  SELECT max(f.refreshed_at), count(DISTINCT f.work_date)::integer
  INTO v_last_refreshed, v_covered_weekdays
  FROM public.attendance_daily_facts f
  WHERE f.company_id = v_company_id
    AND f.work_date BETWEEN p_start_date AND p_end_date
    AND (p_department_id IS NULL OR f.department_id = p_department_id);

  SELECT count(*)::integer INTO v_expected_weekdays
  FROM generate_series(p_start_date, v_ref_date, interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5;

  SELECT GREATEST(
    COALESCE((SELECT max(updated_at) FROM public.employees WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.attendances WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.leave_requests WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.departments WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.office_locations WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.employee_schedules WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.overtime_requests WHERE company_id = v_company_id), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.attendance_correction_requests WHERE company_id = v_company_id), '1970-01-01'::timestamptz)
  ) INTO v_latest_source_update;

  IF v_last_refreshed IS NULL THEN
    IF v_headcount > 0 THEN
      v_is_stale := true; v_stale_reason := 'Data fakta belum diproses untuk rentang ini.';
    END IF;
  ELSIF v_headcount > 0 AND v_covered_weekdays < v_expected_weekdays THEN
    v_is_stale := true; v_stale_reason := 'Cakupan hari kerja belum lengkap. Klik Perbarui analitik.';
  ELSIF v_latest_source_update > v_last_refreshed THEN
    v_is_stale := true; v_stale_reason := 'Terdapat transaksi baru setelah refresh ETL terakhir.';
  ELSIF p_end_date >= v_today
        AND (v_last_refreshed AT TIME ZONE 'Asia/Makassar')::date = v_today
        AND (v_last_refreshed AT TIME ZONE 'Asia/Makassar')::time <= v_office_end
        AND v_now_time > v_office_end THEN
    v_is_stale := true; v_stale_reason := 'Jam pulang hari ini telah lewat sejak refresh terakhir.';
  END IF;

  -- Legacy + core attendance KPIs
  SELECT count(*)::integer INTO v_early_leave
  FROM public.attendances a
  JOIN public.employees e ON e.id = a.employee_id
  WHERE a.company_id = v_company_id
    AND a.work_date BETWEEN p_start_date AND p_end_date
    AND (p_department_id IS NULL OR a.department_id = p_department_id)
    AND a.check_out_at IS NOT NULL
    AND a.check_out_at < COALESCE(a.scheduled_end_at, (a.work_date::text || ' ' || COALESCE(a.scheduled_end, v_office_end)::text)::timestamp AT TIME ZONE 'Asia/Makassar');

  SELECT jsonb_build_object(
    'active_headcount', v_headcount,
    'expected_workdays', count(*)::integer,
    'present_days', count(*) FILTER (WHERE f.status = 'present')::integer,
    'late_days', count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer,
    'absent_days', count(*) FILTER (WHERE f.status = 'absent')::integer,
    'leave_days', count(*) FILTER (WHERE f.status = 'leave')::integer,
    'pending_days', count(*) FILTER (WHERE f.status = 'pending')::integer,
    'incomplete_days', count(*) FILTER (WHERE f.status = 'present' AND f.is_incomplete)::integer
  ) INTO v_kpis
  FROM public.attendance_daily_facts f
  WHERE f.company_id = v_company_id AND f.work_date BETWEEN p_start_date AND p_end_date
    AND (p_department_id IS NULL OR f.department_id = p_department_id);

  v_attendance_analytics := jsonb_build_object(
    'total_attendance', (v_kpis->>'expected_workdays')::integer,
    'present', (v_kpis->>'present_days')::integer,
    'absent', (v_kpis->>'absent_days')::integer,
    'late_arrival', (v_kpis->>'late_days')::integer,
    'early_leave', v_early_leave,
    'incomplete', (v_kpis->>'incomplete_days')::integer,
    'leave_days', (v_kpis->>'leave_days')::integer,
    'pending_days', (v_kpis->>'pending_days')::integer,
    'attendance_rate_pct', CASE
      WHEN (v_kpis->>'expected_workdays')::integer > 0
      THEN ROUND(((v_kpis->>'present_days')::numeric / (v_kpis->>'expected_workdays')::numeric) * 100.0, 1)
      ELSE 0
    END
  );

  -- Employee Analytics (Scope A)
  WITH emp_scoped AS (
    SELECT e.*
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id
      AND COALESCE(p.role, 'employee') = 'employee'
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  ),
  months_6 AS (
    SELECT date_trunc('month', m)::date AS m_start,
           (date_trunc('month', m)::date + interval '1 month - 1 day')::date AS m_end
    FROM generate_series(
      date_trunc('month', v_ref_date)::date - interval '5 months',
      date_trunc('month', v_ref_date)::date,
      interval '1 month'
    ) AS m
  )
  SELECT jsonb_build_object(
    'total_employees', (SELECT count(*)::integer FROM emp_scoped),
    'active_employees', (SELECT count(*)::integer FROM emp_scoped WHERE status = 'active'),
    'inactive_employees', (SELECT count(*)::integer FROM emp_scoped WHERE status = 'inactive'),
    'new_hires', (SELECT count(*)::integer FROM emp_scoped WHERE hire_date BETWEEN p_start_date AND p_end_date),
    'turnover_count', (SELECT count(*)::integer FROM emp_scoped WHERE end_date IS NOT NULL AND end_date BETWEEN p_start_date AND p_end_date),
    'turnover_rate_pct', CASE
      WHEN v_headcount > 0 THEN ROUND(
        ((SELECT count(*)::numeric FROM emp_scoped WHERE end_date IS NOT NULL AND end_date BETWEEN p_start_date AND p_end_date) / v_headcount::numeric) * 100.0,
        1
      )
      ELSE 0
    END,
    'by_status', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('status', s.status, 'total', s.cnt) ORDER BY s.status)
      FROM (SELECT status, count(*)::integer AS cnt FROM emp_scoped GROUP BY status) s
    ), '[]'::jsonb),
    'by_employment_type', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('employment_type', t.employment_type, 'total', t.cnt) ORDER BY t.employment_type)
      FROM (SELECT employment_type, count(*)::integer AS cnt FROM emp_scoped GROUP BY employment_type) t
    ), '[]'::jsonb),
    'monthly_growth', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'month', to_char(ms.m_start, 'YYYY-MM'),
        'headcount', (SELECT count(*)::integer FROM emp_scoped e WHERE e.hire_date <= LEAST(ms.m_end, v_today) AND (e.end_date IS NULL OR e.end_date >= LEAST(ms.m_end, v_today))),
        'new_hires', (SELECT count(*)::integer FROM emp_scoped e WHERE e.hire_date BETWEEN ms.m_start AND ms.m_end),
        'exits', (SELECT count(*)::integer FROM emp_scoped e WHERE e.end_date IS NOT NULL AND e.end_date BETWEEN ms.m_start AND ms.m_end)
      ) ORDER BY ms.m_start)
      FROM months_6 ms
    ), '[]'::jsonb)
  ) INTO v_employee_analytics;

  -- Legacy department headcount, status distribution, weekly trend, late by department
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_dept_headcount FROM (
    SELECT d.name AS departemen, count(e.id)::integer AS aktif
    FROM public.departments d
    LEFT JOIN public.employees e ON e.department_id = d.id AND e.company_id = v_company_id
     AND e.hire_date <= v_ref_date AND (e.end_date IS NULL OR e.end_date >= v_ref_date)
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = e.profile_id AND p.role = 'admin')
    WHERE d.company_id = v_company_id AND d.is_active = true AND (p_department_id IS NULL OR d.id = p_department_id)
    GROUP BY d.id, d.name ORDER BY d.name
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_status_dist FROM (
    SELECT f.status, count(*)::integer AS total
    FROM public.attendance_daily_facts f
    WHERE f.company_id = v_company_id AND f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY f.status ORDER BY f.status
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_weekly_trend FROM (
    SELECT to_char(date_trunc('week', f.work_date)::date, 'YYYY-MM-DD') AS minggu,
           count(*)::integer AS expected_days,
           count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
           count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days
    FROM public.attendance_daily_facts f
    WHERE f.company_id = v_company_id AND f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY date_trunc('week', f.work_date)::date ORDER BY date_trunc('week', f.work_date)::date
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_late_by_dept FROM (
    SELECT d.name AS departemen,
           count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS telat,
           count(*) FILTER (WHERE f.status = 'present')::integer AS hadir
    FROM public.attendance_daily_facts f JOIN public.departments d ON d.id = f.department_id
    WHERE f.company_id = v_company_id AND f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY d.id, d.name ORDER BY d.name
  ) t;

  -- Leave Analytics (Scope A)
  WITH lv_scoped AS (
    SELECT lr.*
    FROM public.leave_requests lr
    JOIN public.employees e ON e.id = lr.employee_id
    WHERE lr.company_id = v_company_id
      AND lr.end_date >= p_start_date AND lr.start_date <= p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  )
  SELECT jsonb_build_object(
    'total_requests', (SELECT count(*)::integer FROM lv_scoped),
    'approved', (SELECT count(*)::integer FROM lv_scoped WHERE status = 'approved'),
    'rejected', (SELECT count(*)::integer FROM lv_scoped WHERE status = 'rejected'),
    'pending', (SELECT count(*)::integer FROM lv_scoped WHERE status = 'pending'),
    'cancelled', (SELECT count(*)::integer FROM lv_scoped WHERE status = 'cancelled'),
    'by_type', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('leave_type', t.leave_type, 'total', t.cnt, 'approved', t.app_cnt) ORDER BY t.cnt DESC, t.leave_type)
      FROM (
        SELECT leave_type, count(*)::integer AS cnt, count(*) FILTER (WHERE status = 'approved')::integer AS app_cnt
        FROM lv_scoped GROUP BY leave_type
      ) t
    ), '[]'::jsonb),
    'balance_summary', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'leave_type_code', b.code,
        'leave_type_name', b.name,
        'total_granted', b.granted,
        'total_used', b.used,
        'total_remaining', b.remaining
      ) ORDER BY b.code)
      FROM (
        SELECT
          lt.code,
          lt.name,
          COALESCE(SUM(l.delta_days) FILTER (WHERE l.delta_days > 0), 0)::numeric(10,2) AS granted,
          COALESCE(ABS(SUM(l.delta_days) FILTER (WHERE l.entry_type = 'approved_deduction')), 0)::numeric(10,2) AS used,
          COALESCE(SUM(l.delta_days), 0)::numeric(10,2) AS remaining
        FROM public.leave_balance_ledger l
        JOIN public.leave_types lt ON lt.id = l.leave_type_id
        JOIN public.employees e ON e.id = l.employee_id
        WHERE l.company_id = v_company_id
          AND (p_department_id IS NULL OR e.department_id = p_department_id)
          AND (l.expires_at IS NULL OR l.expires_at >= v_today)
        GROUP BY lt.code, lt.name
      ) b
    ), '[]'::jsonb),
    'monthly_trends', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('month', m.m_key, 'total', m.tot, 'approved', m.app) ORDER BY m.m_key)
      FROM (
        SELECT to_char(date_trunc('month', start_date), 'YYYY-MM') AS m_key,
               count(*)::integer AS tot,
               count(*) FILTER (WHERE status = 'approved')::integer AS app
        FROM lv_scoped GROUP BY 1
      ) m
    ), '[]'::jsonb)
  ) INTO v_leave_analytics;

  -- Overtime Analytics (Scope A)
  WITH ot_scoped AS (
    SELECT o.*
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.company_id = v_company_id
      AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  )
  SELECT jsonb_build_object(
    'total_requests', (SELECT count(*)::integer FROM ot_scoped),
    'approved', (SELECT count(*)::integer FROM ot_scoped WHERE status = 'approved'),
    'rejected', (SELECT count(*)::integer FROM ot_scoped WHERE status = 'rejected'),
    'pending', (SELECT count(*)::integer FROM ot_scoped WHERE status = 'pending'),
    'approved_hours', ROUND(COALESCE((SELECT SUM(approved_minutes) FROM ot_scoped WHERE status = 'approved'), 0) / 60.0, 2),
    'approved_cost', COALESCE((SELECT SUM(calculated_amount) FROM ot_scoped WHERE status = 'approved'), 0)::bigint,
    'monthly_trends', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('month', m.m_key, 'requests', m.cnt, 'approved_hours', m.hrs, 'approved_cost', m.cost) ORDER BY m.m_key)
      FROM (
        SELECT to_char(date_trunc('month', work_date), 'YYYY-MM') AS m_key,
               count(*)::integer AS cnt,
               ROUND(COALESCE(SUM(approved_minutes) FILTER (WHERE status = 'approved'), 0) / 60.0, 2) AS hrs,
               COALESCE(SUM(calculated_amount) FILTER (WHERE status = 'approved'), 0)::bigint AS cost
        FROM ot_scoped GROUP BY 1
      ) m
    ), '[]'::jsonb)
  ) INTO v_overtime_analytics;

  -- Workforce Org Distribution (Scope A)
  WITH active_emp AS (
    SELECT e.*
    FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= v_ref_date AND (e.end_date IS NULL OR e.end_date >= v_ref_date)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  )
  SELECT jsonb_build_object(
    'by_branch', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('branch', b.label, 'total', b.cnt) ORDER BY b.cnt DESC, b.label)
      FROM (
        SELECT COALESCE(br.name, 'Belum ditetapkan') AS label, count(*)::integer AS cnt
        FROM active_emp e LEFT JOIN public.branches br ON br.id = e.home_branch_id
        GROUP BY 1
      ) b
    ), '[]'::jsonb),
    'by_business_unit', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('business_unit', bu.label, 'total', bu.cnt) ORDER BY bu.cnt DESC, bu.label)
      FROM (
        SELECT COALESCE(u.name, 'Umum / Tanpa BU') AS label, count(*)::integer AS cnt
        FROM active_emp e
        JOIN public.departments d ON d.id = e.department_id
        LEFT JOIN public.business_units u ON u.id = d.business_unit_id
        GROUP BY 1
      ) bu
    ), '[]'::jsonb),
    'by_position', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('position', p.label, 'total', p.cnt) ORDER BY p.cnt DESC, p.label)
      FROM (
        SELECT COALESCE(jp.title, e.position) AS label, count(*)::integer AS cnt
        FROM active_emp e LEFT JOIN public.job_positions jp ON jp.id = e.job_position_id
        GROUP BY 1
      ) p
    ), '[]'::jsonb),
    'by_job_grade', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('job_grade', g.label, 'total', g.cnt) ORDER BY g.lvl NULLS LAST, g.label)
      FROM (
        SELECT COALESCE(jg.code || ' · ' || jg.name, 'Belum ditetapkan') AS label, MIN(jg.grade_level) AS lvl, count(*)::integer AS cnt
        FROM active_emp e LEFT JOIN public.job_grades jg ON jg.id = e.job_grade_id
        GROUP BY 1
      ) g
    ), '[]'::jsonb),
    'workforce_movement', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'assignment_type', mv.assignment_type,
        'total', mv.cnt
      ) ORDER BY mv.assignment_type)
      FROM (
        SELECT ea.assignment_type, count(*)::integer AS cnt
        FROM public.employee_assignments ea
        JOIN public.employees e ON e.id = ea.employee_id
        WHERE ea.company_id = v_company_id
          AND ea.effective_from BETWEEN p_start_date AND p_end_date
          AND (p_department_id IS NULL OR ea.department_id = p_department_id)
        GROUP BY ea.assignment_type
      ) mv
    ), '[]'::jsonb),
    'department_indicators', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'department_id', di.dept_id,
        'department_name', di.dept_name,
        'headcount', di.hc,
        'present_days', di.pres,
        'expected_days', di.exp,
        'presence_rate_pct', CASE WHEN di.exp > 0 THEN ROUND((di.pres::numeric / di.exp::numeric) * 100.0, 1) ELSE 0 END,
        'late_days', di.late_d,
        'overtime_hours', di.ot_hrs
      ) ORDER BY di.dept_name)
      FROM (
        SELECT
          d.id AS dept_id,
          d.name AS dept_name,
          (SELECT count(*)::integer FROM active_emp ae WHERE ae.department_id = d.id) AS hc,
          COALESCE((SELECT count(*) FILTER (WHERE f.status = 'present')::integer FROM public.attendance_daily_facts f WHERE f.company_id = v_company_id AND f.department_id = d.id AND f.work_date BETWEEN p_start_date AND p_end_date), 0) AS pres,
          COALESCE((SELECT count(*)::integer FROM public.attendance_daily_facts f WHERE f.company_id = v_company_id AND f.department_id = d.id AND f.work_date BETWEEN p_start_date AND p_end_date), 0) AS exp,
          COALESCE((SELECT count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer FROM public.attendance_daily_facts f WHERE f.company_id = v_company_id AND f.department_id = d.id AND f.work_date BETWEEN p_start_date AND p_end_date), 0) AS late_d,
          ROUND(COALESCE((SELECT SUM(o.approved_minutes) FROM public.overtime_requests o JOIN public.employees e2 ON e2.id = o.employee_id WHERE o.company_id = v_company_id AND e2.department_id = d.id AND o.status = 'approved' AND o.work_date BETWEEN p_start_date AND p_end_date), 0) / 60.0, 2) AS ot_hrs
        FROM public.departments d
        WHERE d.company_id = v_company_id AND d.is_active = true
          AND (p_department_id IS NULL OR d.id = p_department_id)
      ) di
    ), '[]'::jsonb)
  ) INTO v_workforce_dist;

  -- Payroll Analytics (Scope A — STRICTLY finalized periods, active company currency only)
  IF v_can_view_payroll THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_payroll_monthly FROM (
      SELECT to_char(pp.period_start, 'YYYY-MM') AS bulan,
             COALESCE(sum(pr.gross), 0)::bigint AS gross,
             COALESCE(sum(pr.net), 0)::bigint AS net,
             COALESCE(sum(pr.fixed_allowance + pr.meal_total + pr.overtime + pr.bonus), 0)::bigint AS allowances,
             COALESCE(sum(pr.deduction), 0)::bigint AS deductions
      FROM public.payroll_periods pp JOIN public.payroll_records pr ON pr.period_id = pp.id
      WHERE pp.company_id = v_company_id AND pp.status = 'finalized'
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      GROUP BY pp.period_start ORDER BY pp.period_start
    ) t;

    WITH fin_recs AS (
      SELECT pp.period_start, pr.*
      FROM public.payroll_periods pp
      JOIN public.payroll_records pr ON pr.period_id = pp.id AND pr.company_id = v_company_id
      WHERE pp.company_id = v_company_id AND pp.status = 'finalized'
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
    ),
    ordered_months AS (
      SELECT to_char(period_start, 'YYYY-MM') AS month_key,
             SUM(gross)::bigint AS gross,
             SUM(net)::bigint AS net,
             ROW_NUMBER() OVER (ORDER BY period_start DESC) AS rn
      FROM fin_recs GROUP BY period_start
    )
    SELECT jsonb_build_object(
      'currency', v_currency,
      'finalized_periods_count', (SELECT count(DISTINCT period_id)::integer FROM fin_recs),
      'total_gross', COALESCE((SELECT SUM(gross)::bigint FROM fin_recs), 0),
      'total_net', COALESCE((SELECT SUM(net)::bigint FROM fin_recs), 0),
      'total_allowances', COALESCE((SELECT SUM(fixed_allowance + meal_total + overtime + bonus)::bigint FROM fin_recs), 0),
      'total_deductions', COALESCE((SELECT SUM(deduction)::bigint FROM fin_recs), 0),
      'by_department', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'department_name', pd.department_name_snapshot,
          'employees', pd.emp_cnt,
          'gross', pd.g,
          'net', pd.n,
          'allowances', pd.alw,
          'deductions', pd.ded
        ) ORDER BY pd.n DESC, pd.department_name_snapshot)
        FROM (
          SELECT department_name_snapshot,
                 count(DISTINCT employee_id)::integer AS emp_cnt,
                 SUM(gross)::bigint AS g,
                 SUM(net)::bigint AS n,
                 SUM(fixed_allowance + meal_total + overtime + bonus)::bigint AS alw,
                 SUM(deduction)::bigint AS ded
          FROM fin_recs GROUP BY department_name_snapshot
        ) pd
      ), '[]'::jsonb),
      'latest_vs_previous', jsonb_build_object(
        'latest_month', (SELECT month_key FROM ordered_months WHERE rn = 1),
        'latest_net', COALESCE((SELECT net FROM ordered_months WHERE rn = 1), 0),
        'previous_month', (SELECT month_key FROM ordered_months WHERE rn = 2),
        'previous_net', (SELECT net FROM ordered_months WHERE rn = 2)
      )
    ) INTO v_payroll_analytics;
  END IF;

  RETURN jsonb_build_object(
    'currency', v_currency,
    'freshness', jsonb_build_object('last_refreshed_at', v_last_refreshed, 'is_stale', v_is_stale, 'stale_reason', v_stale_reason, 'has_facts', (v_last_refreshed IS NOT NULL)),
    'kpis', v_kpis,
    'headcount_by_department', v_dept_headcount,
    'status_distribution', v_status_dist,
    'weekly_trend', v_weekly_trend,
    'late_by_department', v_late_by_dept,
    'monthly_payroll', v_payroll_monthly,
    'employee_analytics', v_employee_analytics,
    'attendance_analytics', v_attendance_analytics,
    'leave_analytics', v_leave_analytics,
    'overtime_analytics', v_overtime_analytics,
    'workforce_distribution', v_workforce_dist,
    'payroll_analytics', v_payroll_analytics
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_hr_analytics(date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hr_analytics(date, date, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Optimized get_workforce_analytics — Single-Pass CTE + Reconciliation Fix
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_workforce_analytics(
  p_start_date date,
  p_end_date date,
  p_department_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_currency text := 'IDR';
  v_scope_type text := CASE WHEN p_department_id IS NULL THEN 'company' ELSE 'department' END;
  v_scope_id uuid := COALESCE(p_department_id, v_company_id);
  v_today date := public.today_wita();
  v_now timestamptz := now();
  v_office_end time := '17:00:00'::time;
  v_can_view_attendance boolean := false;
  v_can_view_overtime boolean := false;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
  END IF;

  IF NOT public.has_operational_permission('reports.view', v_scope_type, v_scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_can_view_attendance := public.has_operational_permission('attendance.view', v_scope_type, v_scope_id)
                        OR public.has_operational_permission('attendance.manage', v_scope_type, v_scope_id);
  v_can_view_overtime := public.has_operational_permission('overtime.view', v_scope_type, v_scope_id)
                      OR public.has_operational_permission('overtime.approve', v_scope_type, v_scope_id);

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal analitik tidak valid.';
  END IF;
  IF (p_end_date - p_start_date + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang analitik maksimal 366 hari.';
  END IF;

  SELECT COALESCE(c.currency, 'IDR') INTO v_currency FROM public.companies c WHERE c.id = v_company_id;
  SELECT COALESCE(o.work_end, '17:00:00'::time) INTO v_office_end
  FROM public.office_locations o WHERE o.company_id = v_company_id AND o.is_active = true LIMIT 1;

  -- Single materialized pass over dates/employees/schedules/attendances/leaves (eliminates 3x scan)
  WITH dates AS MATERIALIZED (
    SELECT d::date AS work_date FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  ),
  lv_days AS MATERIALIZED (
    SELECT DISTINCT lr.employee_id, d.work_date
    FROM public.leave_requests lr
    JOIN dates d ON d.work_date BETWEEN lr.start_date AND lr.end_date
    WHERE lr.company_id = v_company_id
      AND lr.status = 'approved'
      AND lr.end_date >= p_start_date
      AND lr.start_date <= LEAST(p_end_date, v_today)
  ),
  work_days AS MATERIALIZED (
    SELECT
      e.id AS employee_id,
      e.department_id,
      d.work_date,
      date_trunc('week', d.work_date)::date AS week_start,
      es.id AS schedule_id,
      es.is_day_off,
      sh.expected_work_minutes,
      a.id AS attendance_id,
      a.check_in_at,
      a.check_out_at,
      a.late_minutes,
      COALESCE(
        a.worked_minutes,
        CASE WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer) ELSE NULL END
      ) AS eff_worked_minutes,
      COALESCE(
        a.scheduled_end_at,
        es.scheduled_end_at,
        (d.work_date::text || ' ' || COALESCE(a.scheduled_end, v_office_end)::text)::timestamp AT TIME ZONE 'Asia/Makassar'
      ) AS eff_sched_end_at,
      (lv.employee_id IS NOT NULL) AS on_approved_leave
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    LEFT JOIN public.attendances a ON a.employee_id = e.id AND a.work_date = d.work_date
    LEFT JOIN lv_days lv ON lv.employee_id = e.id AND lv.work_date = d.work_date
    WHERE e.company_id = v_company_id
      AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= d.work_date
      AND (e.end_date IS NULL OR e.end_date >= d.work_date)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
      AND (
        (es.id IS NOT NULL AND es.is_day_off = false)
        OR (es.id IS NULL AND EXTRACT(ISODOW FROM d.work_date) BETWEEN 1 AND 5)
      )
  ),
  ot_scoped AS MATERIALIZED (
    SELECT o.employee_id, e.department_id, e.employee_code, e.full_name, o.work_date,
           o.approved_minutes, o.calculated_amount, o.is_holiday_rate
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.company_id = v_company_id
      AND o.status = 'approved'
      AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  ),
  corr_agg AS (
    SELECT
      count(*)::integer AS total_corr,
      count(*) FILTER (WHERE c.status = 'approved')::integer AS approved_corr,
      count(*) FILTER (WHERE c.status = 'rejected')::integer AS rejected_corr,
      count(*) FILTER (WHERE c.status = 'pending')::integer AS pending_corr,
      count(*) FILTER (WHERE c.correction_type = 'missing_checkin')::integer AS missing_in,
      count(*) FILTER (WHERE c.correction_type = 'missing_checkout')::integer AS missing_out
    FROM public.attendance_correction_requests c
    JOIN public.employees e ON e.id = c.employee_id
    WHERE c.company_id = v_company_id
      AND c.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  ),
  dept_wd AS (
    SELECT
      wd.department_id,
      count(*) FILTER (WHERE NOT wd.on_approved_leave)::integer AS scheduled_days,
      count(*) FILTER (WHERE wd.attendance_id IS NOT NULL)::integer AS present_days,
      count(*) FILTER (WHERE wd.attendance_id IS NOT NULL AND wd.late_minutes > 0)::integer AS late_days,
      -- DEF-G15B2-06: exact same absence cutoff as summary.absences
      count(*) FILTER (WHERE wd.attendance_id IS NULL AND NOT wd.on_approved_leave AND NOT (wd.work_date = v_today AND wd.eff_sched_end_at >= v_now))::integer AS absent_days,
      count(*) FILTER (WHERE wd.schedule_id IS NOT NULL AND wd.is_day_off = false)::integer AS scheduled_shifts,
      count(*) FILTER (WHERE wd.schedule_id IS NOT NULL AND wd.is_day_off = false AND wd.attendance_id IS NOT NULL)::integer AS filled_shifts,
      CASE WHEN count(*) FILTER (WHERE wd.schedule_id IS NOT NULL AND wd.is_day_off = false) > 0
           THEN ROUND(SUM(COALESCE(wd.expected_work_minutes, 0)) FILTER (WHERE wd.schedule_id IS NOT NULL AND wd.is_day_off = false) / 60.0, 2)
           ELSE NULL END AS scheduled_hours,
      CASE WHEN count(*) FILTER (WHERE wd.eff_worked_minutes IS NOT NULL) > 0
           THEN ROUND(SUM(wd.eff_worked_minutes) / 60.0, 2)
           ELSE NULL END AS actual_hours
    FROM work_days wd
    GROUP BY wd.department_id
  ),
  dept_ot AS (
    SELECT department_id, COALESCE(SUM(approved_minutes), 0) AS ot_mins, COALESCE(SUM(calculated_amount), 0)::bigint AS ot_cost
    FROM ot_scoped GROUP BY department_id
  )
  SELECT jsonb_build_object(
    'currency', v_currency,
    'summary', (
      SELECT jsonb_build_object(
        'scheduled_working_days', count(*) FILTER (WHERE NOT on_approved_leave)::integer,
        'present_count', count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer,
        'late_arrivals', count(*) FILTER (WHERE attendance_id IS NOT NULL AND late_minutes > 0)::integer,
        'early_departures', count(*) FILTER (WHERE attendance_id IS NOT NULL AND check_out_at IS NOT NULL AND check_out_at < eff_sched_end_at)::integer,
        'absences', count(*) FILTER (WHERE attendance_id IS NULL AND NOT on_approved_leave AND NOT (work_date = v_today AND eff_sched_end_at >= v_now))::integer,
        'approved_leave_days', count(*) FILTER (WHERE attendance_id IS NULL AND on_approved_leave)::integer,
        'scheduled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false)::integer,
        'filled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false AND attendance_id IS NOT NULL)::integer,
        'unfilled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false AND attendance_id IS NULL AND NOT on_approved_leave)::integer,
        'schedule_conflicts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false AND on_approved_leave)::integer,
        'scheduled_hours', CASE WHEN count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false) > 0 THEN ROUND(SUM(COALESCE(expected_work_minutes, 0)) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false) / 60.0, 2) ELSE NULL END,
        'actual_hours', CASE WHEN count(*) FILTER (WHERE eff_worked_minutes IS NOT NULL) > 0 THEN ROUND(SUM(eff_worked_minutes) / 60.0, 2) ELSE NULL END,
        'total_overtime_hours', ROUND(COALESCE((SELECT SUM(approved_minutes) FROM ot_scoped), 0) / 60.0, 2),
        'total_overtime_cost', COALESCE((SELECT SUM(calculated_amount) FROM ot_scoped), 0)::bigint,
        'weekday_overtime_hours', ROUND(COALESCE((SELECT SUM(approved_minutes) FILTER (WHERE NOT is_holiday_rate) FROM ot_scoped), 0) / 60.0, 2),
        'holiday_overtime_hours', ROUND(COALESCE((SELECT SUM(approved_minutes) FILTER (WHERE is_holiday_rate) FROM ot_scoped), 0) / 60.0, 2),
        'total_corrections', (SELECT total_corr FROM corr_agg),
        'approved_corrections', (SELECT approved_corr FROM corr_agg),
        'rejected_corrections', (SELECT rejected_corr FROM corr_agg),
        'pending_corrections', (SELECT pending_corr FROM corr_agg),
        'missing_checkin_count', (SELECT missing_in FROM corr_agg),
        'missing_checkout_count', (SELECT missing_out FROM corr_agg)
      )
      FROM work_days
    ),
    'attendance_trends', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'week', to_char(w.week_start, 'YYYY-MM-DD'),
        'present', w.present_cnt,
        'late', w.late_cnt,
        'early_departure', w.early_cnt,
        'absent', w.absent_cnt,
        'leave', w.leave_cnt
      ) ORDER BY w.week_start ASC)
      FROM (
        SELECT
          week_start,
          count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer AS present_cnt,
          count(*) FILTER (WHERE attendance_id IS NOT NULL AND late_minutes > 0)::integer AS late_cnt,
          count(*) FILTER (WHERE attendance_id IS NOT NULL AND check_out_at IS NOT NULL AND check_out_at < eff_sched_end_at)::integer AS early_cnt,
          count(*) FILTER (WHERE attendance_id IS NULL AND NOT on_approved_leave AND NOT (work_date = v_today AND eff_sched_end_at >= v_now))::integer AS absent_cnt,
          count(*) FILTER (WHERE attendance_id IS NULL AND on_approved_leave)::integer AS leave_cnt
        FROM work_days GROUP BY week_start
      ) w
    ), '[]'::jsonb),
    'department_metrics', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'department_id', dept.id,
        'department_name', dept.name,
        'scheduled_days', COALESCE(dwd.scheduled_days, 0),
        'present_days', COALESCE(dwd.present_days, 0),
        'late_days', COALESCE(dwd.late_days, 0),
        'absent_days', COALESCE(dwd.absent_days, 0),
        'scheduled_shifts', COALESCE(dwd.scheduled_shifts, 0),
        'filled_shifts', COALESCE(dwd.filled_shifts, 0),
        'scheduled_hours', dwd.scheduled_hours,
        'actual_hours', dwd.actual_hours,
        'overtime_hours', ROUND(COALESCE(dot.ot_mins, 0) / 60.0, 2),
        'overtime_cost', COALESCE(dot.ot_cost, 0)
      ) ORDER BY dept.name ASC)
      FROM public.departments dept
      LEFT JOIN dept_wd dwd ON dwd.department_id = dept.id
      LEFT JOIN dept_ot dot ON dot.department_id = dept.id
      WHERE dept.company_id = v_company_id AND dept.is_active = true
        AND (p_department_id IS NULL OR dept.id = p_department_id)
    ), '[]'::jsonb),
    'overtime_trends', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'month', m.m_key,
        'weekday_hours', ROUND(m.wd_mins / 60.0, 2),
        'holiday_hours', ROUND(m.hol_mins / 60.0, 2),
        'total_hours', ROUND(m.tot_mins / 60.0, 2),
        'total_cost', m.tot_cost
      ) ORDER BY m.m_key ASC)
      FROM (
        SELECT to_char(date_trunc('month', work_date), 'YYYY-MM') AS m_key,
               COALESCE(SUM(approved_minutes) FILTER (WHERE NOT is_holiday_rate), 0) AS wd_mins,
               COALESCE(SUM(approved_minutes) FILTER (WHERE is_holiday_rate), 0) AS hol_mins,
               COALESCE(SUM(approved_minutes), 0) AS tot_mins,
               COALESCE(SUM(calculated_amount), 0)::bigint AS tot_cost
        FROM ot_scoped GROUP BY 1
      ) m
    ), '[]'::jsonb),
    'overtime_by_employee', CASE WHEN v_can_view_overtime THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'employee_code', oe.employee_code,
        'full_name', oe.full_name,
        'department_name', oe.department_name,
        'approved_hours', ROUND(oe.mins / 60.0, 2),
        'total_cost', oe.cost,
        'request_count', oe.req_cnt
      ) ORDER BY oe.mins DESC, oe.employee_code ASC)
      FROM (
        SELECT o.employee_code, o.full_name, d.name AS department_name,
               SUM(o.approved_minutes) AS mins, SUM(o.calculated_amount)::bigint AS cost, count(*)::integer AS req_cnt
        FROM ot_scoped o JOIN public.departments d ON d.id = o.department_id
        GROUP BY o.employee_id, o.employee_code, o.full_name, d.name LIMIT 20
      ) oe
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'correction_patterns', CASE WHEN v_can_view_attendance THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'employee_code', cp.employee_code,
        'full_name', cp.full_name,
        'total_requests', cp.total_req,
        'missing_checkin', cp.m_in,
        'missing_checkout', cp.m_out,
        'approved', cp.app_cnt,
        'rejected', cp.rej_cnt,
        'pending', cp.pend_cnt
      ) ORDER BY cp.total_req DESC, cp.employee_code ASC)
      FROM (
        SELECT e.employee_code, e.full_name, count(*)::integer AS total_req,
               count(*) FILTER (WHERE c.correction_type = 'missing_checkin')::integer AS m_in,
               count(*) FILTER (WHERE c.correction_type = 'missing_checkout')::integer AS m_out,
               count(*) FILTER (WHERE c.status = 'approved')::integer AS app_cnt,
               count(*) FILTER (WHERE c.status = 'rejected')::integer AS rej_cnt,
               count(*) FILTER (WHERE c.status = 'pending')::integer AS pend_cnt
        FROM public.attendance_correction_requests c JOIN public.employees e ON e.id = c.employee_id
        WHERE c.company_id = v_company_id AND c.work_date BETWEEN p_start_date AND p_end_date
          AND c.status <> 'cancelled' AND (p_department_id IS NULL OR e.department_id = p_department_id)
        GROUP BY e.id, e.employee_code, e.full_name HAVING count(*) >= 2
      ) cp
    ), '[]'::jsonb) ELSE '[]'::jsonb END
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_workforce_analytics(date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_workforce_analytics(date, date, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Enterprise Group Dashboard v2 + Exact 2-Arg Backward-Compatible Wrapper
--    Fixes DEF-G15B2-01 (actual approved leave working days) & DEF-G15B2-07
--    (department_manager strict scope isolation)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_group_dashboard_v2(
  p_group_id uuid DEFAULT NULL::uuid,
  p_company_id uuid DEFAULT NULL::uuid,
  p_start_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date,
  p_department_id uuid DEFAULT NULL::uuid,
  p_branch_id uuid DEFAULT NULL::uuid,
  p_business_unit_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.today_wita();
  v_start date := COALESCE(p_start_date, v_today - 30);
  v_end date := COALESCE(p_end_date, v_today);
  v_total_companies integer := 0;
  v_total_employees integer := 0;
  v_total_active_employees integer := 0;
  v_pending_approvals integer := 0;
  v_company_breakdown jsonb;
  v_payroll_by_currency jsonb;
  v_attendance_summary jsonb;
  v_leave_summary jsonb;
  v_dept_comparison jsonb;
  v_monthly_trends jsonb;
  v_filter_options jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.has_any_operational_permission('reports.view')
    OR public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('payroll.approve')
    OR public.has_any_operational_permission('access_control.view')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_start > v_end THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal Group Dashboard tidak valid.';
  END IF;

  IF p_company_id IS NOT NULL AND NOT public.can_access_company(p_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Perusahaan yang diminta berada di luar otorisasi Anda.';
  END IF;

  IF p_group_id IS NOT NULL AND NOT (
    public.is_explicit_global_super_admin(v_uid)
    OR EXISTS (
      SELECT 1 FROM public.companies c WHERE c.group_id = p_group_id AND public.can_access_company(c.id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Grup perusahaan yang diminta berada di luar otorisasi Anda.';
  END IF;

  -- Validate optional org filters belong to accessible companies (anti-parameter-tampering)
  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments d
    WHERE d.id = p_department_id AND public.can_access_company(d.company_id)
      AND (p_company_id IS NULL OR d.company_id = p_company_id)
      AND (
        public.has_operational_permission('reports.view', 'company', d.company_id)
        OR public.has_operational_permission('organization.view', 'company', d.company_id)
        OR public.has_operational_permission('payroll.approve', 'company', d.company_id)
        OR public.has_operational_permission('access_control.view', 'company', d.company_id)
        OR public.has_operational_permission('reports.view', 'department', d.id)
      )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Departemen yang diminta berada di luar otorisasi Anda.';
  END IF;

  IF p_branch_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.branches b
    WHERE b.id = p_branch_id AND public.can_access_company(b.company_id)
      AND (p_company_id IS NULL OR b.company_id = p_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Cabang yang diminta berada di luar otorisasi Anda.';
  END IF;

  IF p_business_unit_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.business_units bu
    WHERE bu.id = p_business_unit_id AND public.can_access_company(bu.company_id)
      AND (p_company_id IS NULL OR bu.company_id = p_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Unit bisnis yang diminta berada di luar otorisasi Anda.';
  END IF;

  WITH auth_companies AS MATERIALIZED (
    SELECT
      c.id,
      c.group_id,
      c.code,
      c.display_name,
      c.currency,
      c.timezone,
      (
        public.has_operational_permission('reports.view', 'company', c.id)
        OR public.has_operational_permission('organization.view', 'company', c.id)
        OR public.has_operational_permission('payroll.approve', 'company', c.id)
        OR public.has_operational_permission('access_control.view', 'company', c.id)
      ) AS has_company_scope,
      (
        public.has_operational_permission('payroll.view', 'company', c.id)
        OR public.has_operational_permission('payroll.approve', 'company', c.id)
      ) AS can_view_payroll
    FROM public.companies c
    WHERE public.can_access_company(c.id)
      AND (p_group_id IS NULL OR c.group_id = p_group_id)
      AND (p_company_id IS NULL OR c.id = p_company_id)
  ),
  -- DEF-G15B2-07: Strict department scope enforcement for department_manager
  auth_depts AS MATERIALIZED (
    SELECT d.id, d.company_id, d.name, d.business_unit_id, d.branch_id
    FROM public.departments d
    JOIN auth_companies ac ON ac.id = d.company_id
    WHERE (p_department_id IS NULL OR d.id = p_department_id)
      AND (p_business_unit_id IS NULL OR d.business_unit_id = p_business_unit_id)
      AND (
        ac.has_company_scope
        OR public.has_operational_permission('reports.view', 'department', d.id)
      )
  ),
  scoped_emps AS MATERIALIZED (
    SELECT e.id, e.company_id, e.department_id, e.status, e.home_branch_id
    FROM public.employees e
    JOIN auth_depts ad ON ad.id = e.department_id AND ad.company_id = e.company_id
    WHERE (p_branch_id IS NULL OR e.home_branch_id = p_branch_id)
  ),
  emp_stats AS (
    SELECT
      company_id,
      count(*)::integer AS total_count,
      count(*) FILTER (WHERE status = 'active')::integer AS active_count
    FROM scoped_emps
    GROUP BY company_id
  ),
  att_stats AS (
    SELECT
      f.company_id,
      count(*)::integer AS expected_days,
      count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
      count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days,
      count(*) FILTER (WHERE f.status = 'absent')::integer AS absent_days,
      count(*) FILTER (WHERE f.status = 'leave')::integer AS fact_leave_days
    FROM public.attendance_daily_facts f
    JOIN scoped_emps se ON se.id = f.employee_id
    WHERE f.work_date BETWEEN v_start AND v_end
    GROUP BY f.company_id
  ),
  -- DEF-G15B2-01: Actual approved leave working days overlapping [v_start, v_end]
  lv_stats AS (
    SELECT
      lr.company_id,
      count(DISTINCT lr.id)::integer AS approved_requests,
      COALESCE(SUM((
        SELECT count(*)::integer
        FROM generate_series(GREATEST(lr.start_date, v_start), LEAST(lr.end_date, v_end), interval '1 day') AS d
        WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
      )), 0)::integer AS leave_days
    FROM public.leave_requests lr
    JOIN scoped_emps se ON se.id = lr.employee_id
    WHERE lr.status = 'approved'
      AND lr.end_date >= v_start
      AND lr.start_date <= v_end
    GROUP BY lr.company_id
  ),
  ot_stats AS (
    SELECT
      o.company_id,
      ROUND(COALESCE(SUM(o.approved_minutes), 0) / 60.0, 2) AS overtime_hours
    FROM public.overtime_requests o
    JOIN scoped_emps se ON se.id = o.employee_id
    WHERE o.status = 'approved'
      AND o.work_date BETWEEN v_start AND v_end
    GROUP BY o.company_id
  ),
  app_stats AS (
    SELECT
      ai.company_id,
      count(*)::integer AS pending_count
    FROM public.approval_instances ai
    JOIN auth_companies ac ON ac.id = ai.company_id
    WHERE ai.overall_status = 'pending'
      AND (
        ac.has_company_scope
        OR ai.department_id IN (SELECT id FROM auth_depts)
      )
    GROUP BY ai.company_id
  ),
  pay_stats AS MATERIALIZED (
    SELECT
      pp.company_id,
      COALESCE(SUM(pr.gross), 0)::bigint AS total_gross,
      COALESCE(SUM(pr.net), 0)::bigint AS total_net
    FROM public.payroll_periods pp
    JOIN public.payroll_records pr
      ON pr.period_id = pp.id AND pr.company_id = pp.company_id
    JOIN auth_companies ac ON ac.id = pp.company_id
    WHERE pp.status = 'finalized'
      AND (p_start_date IS NULL OR pp.period_end >= p_start_date)
      AND (p_end_date IS NULL OR pp.period_start <= p_end_date)
      AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      AND (p_branch_id IS NULL OR pr.employee_id IN (SELECT id FROM scoped_emps))
      AND (p_business_unit_id IS NULL OR pr.department_id IN (SELECT id FROM auth_depts))
    GROUP BY pp.company_id
  )
  SELECT
    (SELECT count(*)::integer FROM auth_companies),
    COALESCE((SELECT SUM(total_count)::integer FROM emp_stats), 0),
    COALESCE((SELECT SUM(active_count)::integer FROM emp_stats), 0),
    COALESCE((SELECT SUM(pending_count)::integer FROM app_stats), 0),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'company_id', ac.id,
        'company_code', ac.code,
        'display_name', ac.display_name,
        'currency', ac.currency,
        'timezone', ac.timezone,
        'total_employees', COALESCE(es.total_count, 0),
        'active_employees', COALESCE(es.active_count, 0),
        'present_days_30d', COALESCE(att.present_days, 0),
        'late_days_30d', COALESCE(att.late_days, 0),
        'absent_days_30d', COALESCE(att.absent_days, 0),
        'approved_leave_days_30d', COALESCE(lv.leave_days, 0),
        'approved_overtime_hours_30d', COALESCE(ot.overtime_hours, 0),
        'pending_approvals', COALESCE(ap.pending_count, 0),
        'finalized_payroll_net', CASE WHEN ac.can_view_payroll THEN COALESCE(ps.total_net, 0) ELSE NULL END,
        'finalized_payroll_gross', CASE WHEN ac.can_view_payroll THEN COALESCE(ps.total_gross, 0) ELSE NULL END
      ) ORDER BY ac.display_name ASC)
      FROM auth_companies ac
      LEFT JOIN emp_stats es ON es.company_id = ac.id
      LEFT JOIN att_stats att ON att.company_id = ac.id
      LEFT JOIN lv_stats lv ON lv.company_id = ac.id
      LEFT JOIN ot_stats ot ON ot.company_id = ac.id
      LEFT JOIN app_stats ap ON ap.company_id = ac.id
      LEFT JOIN pay_stats ps ON ps.company_id = ac.id
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'currency', sub.currency,
        'company_count', sub.company_count,
        'total_finalized_net', sub.total_net,
        'total_finalized_gross', sub.total_gross
      ) ORDER BY sub.currency ASC)
      FROM (
        SELECT
          ac.currency,
          count(DISTINCT ac.id)::integer AS company_count,
          COALESCE(SUM(ps.total_net), 0)::bigint AS total_net,
          COALESCE(SUM(ps.total_gross), 0)::bigint AS total_gross
        FROM auth_companies ac
        LEFT JOIN pay_stats ps ON ps.company_id = ac.id
        WHERE ac.can_view_payroll
        GROUP BY ac.currency
      ) sub
    ), '[]'::jsonb),
    jsonb_build_object(
      'expected_days', COALESCE((SELECT SUM(expected_days)::integer FROM att_stats), 0),
      'present_days', COALESCE((SELECT SUM(present_days)::integer FROM att_stats), 0),
      'late_days', COALESCE((SELECT SUM(late_days)::integer FROM att_stats), 0),
      'absent_days', COALESCE((SELECT SUM(absent_days)::integer FROM att_stats), 0),
      'presence_rate_pct', CASE
        WHEN COALESCE((SELECT SUM(expected_days) FROM att_stats), 0) > 0
        THEN ROUND((COALESCE((SELECT SUM(present_days) FROM att_stats), 0)::numeric / (SELECT SUM(expected_days) FROM att_stats)::numeric) * 100.0, 1)
        ELSE 0
      END
    ),
    jsonb_build_object(
      'approved_requests', COALESCE((SELECT SUM(approved_requests)::integer FROM lv_stats), 0),
      'approved_working_days', COALESCE((SELECT SUM(leave_days)::integer FROM lv_stats), 0)
    ),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'company_code', ac.code,
        'department_id', ad.id,
        'department_name', ad.name,
        'active_employees', (SELECT count(*)::integer FROM scoped_emps se WHERE se.department_id = ad.id AND se.status = 'active'),
        'present_days', COALESCE((SELECT count(*) FILTER (WHERE f.status = 'present')::integer FROM public.attendance_daily_facts f JOIN scoped_emps se ON se.id = f.employee_id WHERE se.department_id = ad.id AND f.work_date BETWEEN v_start AND v_end), 0),
        'late_days', COALESCE((SELECT count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer FROM public.attendance_daily_facts f JOIN scoped_emps se ON se.id = f.employee_id WHERE se.department_id = ad.id AND f.work_date BETWEEN v_start AND v_end), 0)
      ) ORDER BY ac.code, ad.name)
      FROM auth_depts ad JOIN auth_companies ac ON ac.id = ad.company_id
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'month', mt.m_key,
        'present_days', mt.pres,
        'absent_days', mt.abs_d,
        'late_days', mt.late_d
      ) ORDER BY mt.m_key)
      FROM (
        SELECT
          to_char(date_trunc('month', f.work_date), 'YYYY-MM') AS m_key,
          count(*) FILTER (WHERE f.status = 'present')::integer AS pres,
          count(*) FILTER (WHERE f.status = 'absent')::integer AS abs_d,
          count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_d
        FROM public.attendance_daily_facts f
        JOIN scoped_emps se ON se.id = f.employee_id
        WHERE f.work_date BETWEEN v_start AND v_end
        GROUP BY 1
      ) mt
    ), '[]'::jsonb),
    jsonb_build_object(
      'departments', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', ad.id, 'company_id', ad.company_id, 'company_code', ac.code, 'name', ad.name) ORDER BY ac.code, ad.name)
        FROM auth_depts ad JOIN auth_companies ac ON ac.id = ad.company_id
      ), '[]'::jsonb),
      'branches', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', b.id, 'company_id', b.company_id, 'company_code', ac.code, 'name', b.name) ORDER BY ac.code, b.name)
        FROM public.branches b JOIN auth_companies ac ON ac.id = b.company_id WHERE b.is_active = true
      ), '[]'::jsonb),
      'business_units', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', bu.id, 'company_id', bu.company_id, 'company_code', ac.code, 'name', bu.name) ORDER BY ac.code, bu.name)
        FROM public.business_units bu JOIN auth_companies ac ON ac.id = bu.company_id WHERE bu.is_active = true
      ), '[]'::jsonb)
    )
  INTO
    v_total_companies, v_total_employees, v_total_active_employees, v_pending_approvals,
    v_company_breakdown, v_payroll_by_currency, v_attendance_summary, v_leave_summary,
    v_dept_comparison, v_monthly_trends, v_filter_options;

  RETURN jsonb_build_object(
    'total_companies', v_total_companies,
    'total_employees', v_total_employees,
    'total_active_employees', v_total_active_employees,
    'pending_approvals', v_pending_approvals,
    'date_range', jsonb_build_object('start_date', v_start, 'end_date', v_end),
    'payroll_by_currency', v_payroll_by_currency,
    'attendance_summary', v_attendance_summary,
    'leave_summary', v_leave_summary,
    'companies', v_company_breakdown,
    'department_comparison', v_dept_comparison,
    'monthly_trends', v_monthly_trends,
    'filter_options', v_filter_options
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_group_dashboard_v2(uuid, uuid, date, date, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_dashboard_v2(uuid, uuid, date, date, uuid, uuid, uuid) TO authenticated;

-- Preserve exact 2-arg signature for full backward compatibility
CREATE OR REPLACE FUNCTION public.get_group_dashboard(
  p_group_id uuid DEFAULT NULL::uuid,
  p_company_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN public.get_group_dashboard_v2(p_group_id, p_company_id, NULL, NULL, NULL, NULL, NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.get_group_dashboard(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_dashboard(uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Enterprise Reporting Engine — Scope D (11 Report Types, Strict Backend RBAC)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_hr_report(
  p_report_type text,
  p_start_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date,
  p_department_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_currency text := 'IDR';
  v_type text := lower(trim(COALESCE(p_report_type, '')));
  v_scope_type text := CASE WHEN p_department_id IS NULL THEN 'company' ELSE 'department' END;
  v_scope_id uuid := COALESCE(p_department_id, v_company_id);
  v_today date := public.today_wita();
  v_rows jsonb;
  v_grp jsonb;
  v_can_view_payroll boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
  END IF;

  IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal laporan tidak valid.';
  END IF;

  IF NOT (
    public.has_operational_permission('reports.view', v_scope_type, v_scope_id)
    AND public.has_operational_permission('reports.export', v_scope_type, v_scope_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(c.currency, 'IDR') INTO v_currency FROM public.companies c WHERE c.id = v_company_id;
  v_can_view_payroll := public.has_operational_permission('payroll.view', v_scope_type, v_scope_id)
                     OR public.has_operational_permission('payroll.approve', v_scope_type, v_scope_id);

  IF v_type = 'employees' THEN
    IF NOT public.has_operational_permission('employee.view', v_scope_type, v_scope_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT e.employee_code, e.full_name, d.code AS department_code, d.name AS department_name,
             e.position, COALESCE(jg.code, '—') AS job_grade, COALESCE(br.name, '—') AS branch_name,
             e.hire_date, e.end_date, e.employment_type, e.status
      FROM public.employees e
      JOIN public.departments d ON d.id = e.department_id
      LEFT JOIN public.job_grades jg ON jg.id = e.job_grade_id
      LEFT JOIN public.branches br ON br.id = e.home_branch_id
      WHERE e.company_id = v_company_id AND (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY e.employee_code
    ) t;

  ELSIF v_type = 'employee_movement' THEN
    IF NOT (
      public.has_operational_permission('employee.view', v_scope_type, v_scope_id)
      AND public.has_operational_permission('organization.view', v_scope_type, v_scope_id)
    ) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT e.employee_code, e.full_name, ea.assignment_type, d.name AS department_name,
             COALESCE(br.name, '—') AS branch_name, ea.position_title_snapshot AS position_title,
             ea.allocation_pct, ea.effective_from, ea.effective_to, ea.is_active
      FROM public.employee_assignments ea
      JOIN public.employees e ON e.id = ea.employee_id
      JOIN public.departments d ON d.id = ea.department_id
      LEFT JOIN public.branches br ON br.id = ea.branch_id
      WHERE ea.company_id = v_company_id
        AND (p_start_date IS NULL OR ea.effective_from >= p_start_date)
        AND (p_end_date IS NULL OR ea.effective_from <= p_end_date)
        AND (p_department_id IS NULL OR ea.department_id = p_department_id)
      ORDER BY ea.effective_from DESC, e.employee_code
    ) t;

  ELSIF v_type = 'attendance_daily' THEN
    IF NOT public.has_operational_permission('attendance.view', v_scope_type, v_scope_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT f.work_date, e.employee_code, e.full_name, d.name AS department_name,
             f.status,
             CASE WHEN a.check_in_at IS NOT NULL THEN to_char(a.check_in_at AT TIME ZONE 'Asia/Makassar', 'HH24:MI') ELSE '—' END AS check_in_wita,
             CASE WHEN a.check_out_at IS NOT NULL THEN to_char(a.check_out_at AT TIME ZONE 'Asia/Makassar', 'HH24:MI') ELSE '—' END AS check_out_wita,
             f.late_minutes, f.is_incomplete, COALESCE(f.actual_minutes, 0) AS worked_minutes
      FROM public.attendance_daily_facts f
      JOIN public.employees e ON e.id = f.employee_id
      JOIN public.departments d ON d.id = f.department_id
      LEFT JOIN public.attendances a ON a.employee_id = f.employee_id AND a.work_date = f.work_date
      WHERE f.company_id = v_company_id
        AND (p_start_date IS NULL OR f.work_date >= p_start_date)
        AND (p_end_date IS NULL OR f.work_date <= p_end_date)
        AND (p_department_id IS NULL OR f.department_id = p_department_id)
      ORDER BY f.work_date DESC, e.employee_code
    ) t;

  ELSIF v_type = 'attendance_summary' THEN
    IF NOT public.has_operational_permission('attendance.view', v_scope_type, v_scope_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT e.employee_code, e.full_name, d.name AS department_name,
             count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
             count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days,
             COALESCE(sum(f.late_minutes), 0)::integer AS total_late_minutes,
             count(*) FILTER (WHERE f.status = 'leave')::integer AS leave_days,
             count(*) FILTER (WHERE f.status = 'absent')::integer AS absent_days,
             count(*) FILTER (WHERE f.status = 'present' AND f.is_incomplete)::integer AS incomplete_days
      FROM public.attendance_daily_facts f
      JOIN public.employees e ON e.id = f.employee_id
      JOIN public.departments d ON d.id = f.department_id
      WHERE f.company_id = v_company_id
        AND (p_start_date IS NULL OR f.work_date >= p_start_date)
        AND (p_end_date IS NULL OR f.work_date <= p_end_date)
        AND (p_department_id IS NULL OR f.department_id = p_department_id)
      GROUP BY e.employee_code, e.full_name, d.name ORDER BY e.employee_code
    ) t;

  ELSIF v_type = 'leave_summary' THEN
    IF NOT public.has_operational_permission('leave.view', v_scope_type, v_scope_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT e.employee_code, e.full_name, d.name AS department_name,
             lr.leave_type, lr.start_date, lr.end_date,
             COALESCE(lr.deducted_working_days, 0) AS working_days,
             lr.approval_stage, lr.status
      FROM public.leave_requests lr
      JOIN public.employees e ON e.id = lr.employee_id
      JOIN public.departments d ON d.id = e.department_id
      WHERE lr.company_id = v_company_id
        AND (p_start_date IS NULL OR lr.end_date >= p_start_date)
        AND (p_end_date IS NULL OR lr.start_date <= p_end_date)
        AND (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY lr.created_at DESC
    ) t;

  ELSIF v_type = 'leave_balance' THEN
    IF NOT public.has_operational_permission('leave.view', v_scope_type, v_scope_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT e.employee_code, e.full_name, d.name AS department_name,
             lt.code AS leave_type_code, lt.name AS leave_type_name,
             COALESCE(SUM(l.delta_days) FILTER (WHERE l.delta_days > 0), 0)::numeric(10,2) AS granted_days,
             COALESCE(ABS(SUM(l.delta_days) FILTER (WHERE l.entry_type = 'approved_deduction')), 0)::numeric(10,2) AS used_days,
             COALESCE(SUM(l.delta_days), 0)::numeric(10,2) AS remaining_days
      FROM public.leave_balance_ledger l
      JOIN public.leave_types lt ON lt.id = l.leave_type_id
      JOIN public.employees e ON e.id = l.employee_id
      JOIN public.departments d ON d.id = e.department_id
      WHERE l.company_id = v_company_id
        AND (l.expires_at IS NULL OR l.expires_at >= v_today)
        AND (p_department_id IS NULL OR e.department_id = p_department_id)
      GROUP BY e.employee_code, e.full_name, d.name, lt.code, lt.name
      ORDER BY e.employee_code, lt.code
    ) t;

  ELSIF v_type = 'overtime_summary' THEN
    IF NOT (
      public.has_operational_permission('overtime.view', v_scope_type, v_scope_id)
      OR public.has_operational_permission('overtime.approve', v_scope_type, v_scope_id)
    ) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT o.work_date, e.employee_code, e.full_name, d.name AS department_name,
             o.estimated_minutes, COALESCE(o.approved_minutes, 0) AS approved_minutes,
             ROUND(COALESCE(o.approved_minutes, 0) / 60.0, 2) AS approved_hours,
             v_currency AS currency, o.calculated_amount, o.approval_stage, o.status
      FROM public.overtime_requests o
      JOIN public.employees e ON e.id = o.employee_id
      JOIN public.departments d ON d.id = e.department_id
      WHERE o.company_id = v_company_id
        AND (p_start_date IS NULL OR o.work_date >= p_start_date)
        AND (p_end_date IS NULL OR o.work_date <= p_end_date)
        AND (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY o.work_date DESC, e.employee_code
    ) t;

  ELSIF v_type = 'payroll_final' THEN
    IF NOT v_can_view_payroll THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT to_char(pp.period_start, 'YYYY-MM') AS period,
             v_currency AS currency,
             pr.employee_code_snapshot AS employee_code,
             pr.name_snapshot AS full_name,
             pr.department_name_snapshot AS department_name,
             pr.present_days, pr.base_salary, pr.fixed_allowance, pr.meal_total,
             pr.overtime, pr.bonus, pr.deduction, pr.gross, pr.net, pr.payment_status
      FROM public.payroll_records pr
      JOIN public.payroll_periods pp ON pp.id = pr.period_id
      WHERE pr.company_id = v_company_id
        AND pp.status = 'finalized'
        AND (p_start_date IS NULL OR pp.period_end >= p_start_date)
        AND (p_end_date IS NULL OR pp.period_start <= p_end_date)
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      ORDER BY pp.period_start DESC, pr.employee_code_snapshot
    ) t;

  ELSIF v_type = 'payroll_by_department' THEN
    IF NOT v_can_view_payroll THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT to_char(pp.period_start, 'YYYY-MM') AS period,
             v_currency AS currency,
             pr.department_name_snapshot AS department_name,
             count(*)::integer AS employee_count,
             SUM(pr.base_salary)::bigint AS total_base,
             SUM(pr.fixed_allowance + pr.meal_total + pr.overtime + pr.bonus)::bigint AS total_allowances,
             SUM(pr.deduction)::bigint AS total_deductions,
             SUM(pr.gross)::bigint AS total_gross,
             SUM(pr.net)::bigint AS total_net,
             count(*) FILTER (WHERE pr.payment_status = 'paid')::integer AS paid_count
      FROM public.payroll_records pr
      JOIN public.payroll_periods pp ON pp.id = pr.period_id
      WHERE pr.company_id = v_company_id
        AND pp.status = 'finalized'
        AND (p_start_date IS NULL OR pp.period_end >= p_start_date)
        AND (p_end_date IS NULL OR pp.period_start <= p_end_date)
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      GROUP BY pp.period_start, pr.department_name_snapshot
      ORDER BY pp.period_start DESC, pr.department_name_snapshot
    ) t;

  ELSIF v_type = 'executive_summary' THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
      SELECT
        d.name AS department_name,
        v_currency AS currency,
        (SELECT count(*)::integer FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id WHERE e.company_id = v_company_id AND e.department_id = d.id AND COALESCE(p.role, 'employee') = 'employee' AND e.status = 'active') AS active_employees,
        COALESCE((SELECT count(*) FILTER (WHERE f.status = 'present')::integer FROM public.attendance_daily_facts f WHERE f.company_id = v_company_id AND f.department_id = d.id AND (p_start_date IS NULL OR f.work_date >= p_start_date) AND (p_end_date IS NULL OR f.work_date <= p_end_date)), 0) AS present_days,
        COALESCE((SELECT count(*) FILTER (WHERE f.status = 'absent')::integer FROM public.attendance_daily_facts f WHERE f.company_id = v_company_id AND f.department_id = d.id AND (p_start_date IS NULL OR f.work_date >= p_start_date) AND (p_end_date IS NULL OR f.work_date <= p_end_date)), 0) AS absent_days,
        COALESCE((SELECT count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer FROM public.attendance_daily_facts f WHERE f.company_id = v_company_id AND f.department_id = d.id AND (p_start_date IS NULL OR f.work_date >= p_start_date) AND (p_end_date IS NULL OR f.work_date <= p_end_date)), 0) AS late_days,
        ROUND(COALESCE((SELECT SUM(o.approved_minutes) FROM public.overtime_requests o JOIN public.employees e2 ON e2.id = o.employee_id WHERE o.company_id = v_company_id AND e2.department_id = d.id AND o.status = 'approved' AND (p_start_date IS NULL OR o.work_date >= p_start_date) AND (p_end_date IS NULL OR o.work_date <= p_end_date)), 0) / 60.0, 2) AS approved_overtime_hours,
        CASE WHEN v_can_view_payroll THEN COALESCE((SELECT SUM(pr.net)::bigint FROM public.payroll_records pr JOIN public.payroll_periods pp ON pp.id = pr.period_id WHERE pr.company_id = v_company_id AND pr.department_id = d.id AND pp.status = 'finalized' AND (p_start_date IS NULL OR pp.period_end >= p_start_date) AND (p_end_date IS NULL OR pp.period_start <= p_end_date)), 0) ELSE NULL END AS finalized_payroll_net
      FROM public.departments d
      WHERE d.company_id = v_company_id AND d.is_active = true
        AND (p_department_id IS NULL OR d.id = p_department_id)
      ORDER BY d.name
    ) t;

  ELSIF v_type = 'group_performance' THEN
    v_grp := public.get_group_dashboard_v2(NULL, NULL, p_start_date, p_end_date, p_department_id, NULL, NULL);
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'company_code', c->>'company_code',
      'company_name', c->>'display_name',
      'currency', c->>'currency',
      'timezone', c->>'timezone',
      'active_employees', (c->>'active_employees')::integer,
      'present_days', (c->>'present_days_30d')::integer,
      'late_days', (c->>'late_days_30d')::integer,
      'approved_leave_days', (c->>'approved_leave_days_30d')::integer,
      'approved_overtime_hours', (c->>'approved_overtime_hours_30d')::numeric,
      'pending_approvals', (c->>'pending_approvals')::integer,
      'finalized_payroll_net', CASE WHEN c->>'finalized_payroll_net' IS NULL THEN NULL ELSE (c->>'finalized_payroll_net')::bigint END
    )), '[]'::jsonb) INTO v_rows
    FROM jsonb_array_elements(v_grp->'companies') c;

  ELSE
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis laporan tidak valid.';
  END IF;

  RETURN COALESCE(v_rows, '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_hr_report(text, date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hr_report(text, date, date, uuid) TO authenticated;
