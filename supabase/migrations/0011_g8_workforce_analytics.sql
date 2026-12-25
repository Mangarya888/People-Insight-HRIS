-- PeopleInsight — Migration 0011: G8 Task 08E Workforce Analytics & Consolidated Reporting
-- Additive migration preserving G1-G7 (0001-0007) & G8 Tasks 08B-08D (0008-0010)
-- Extends: attendance_daily_facts, refresh_attendance_facts
-- RPCs: get_workforce_analytics, get_my_workforce_summary

-- ============================================================
-- 1. EXTEND attendance_daily_facts (Additive, G5 Compatible)
-- ============================================================

ALTER TABLE public.attendance_daily_facts
  ADD COLUMN IF NOT EXISTS shift_id uuid REFERENCES public.shifts(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS is_scheduled_day boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS scheduled_minutes integer,
  ADD COLUMN IF NOT EXISTS actual_minutes integer,
  ADD COLUMN IF NOT EXISTS overtime_minutes integer NOT NULL DEFAULT 0;

-- Update refresh_attendance_facts to incorporate shift schedules & approved overtime while keeping G5 KPIs intact
CREATE OR REPLACE FUNCTION public.refresh_attendance_facts(
  p_start_date date,
  p_end_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.today_wita();
  v_now timestamptz := now();
  v_office_end time := '17:00:00'::time;
  v_rows_written integer := 0;
  v_run_id uuid;
  v_started_at timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal ETL tidak valid.';
  END IF;
  IF p_end_date > v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal akhir ETL tidak boleh melebihi hari ini (WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang ETL maksimal 366 hari per eksekusi.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('etl:attendance_facts'));

  SELECT COALESCE(o.work_end, '17:00:00'::time)
  INTO v_office_end
  FROM public.office_locations o
  WHERE o.is_active = true
  LIMIT 1;

  DELETE FROM public.attendance_daily_facts
  WHERE work_date BETWEEN p_start_date AND p_end_date;

  WITH all_dates AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
  ),
  eligible_emp_days AS (
    SELECT
      e.id AS employee_id,
      e.department_id AS current_dept_id,
      ad.work_date,
      es.shift_id,
      (es.id IS NOT NULL) AS has_schedule,
      COALESCE(es.is_day_off, false) AS is_day_off,
      sh.expected_work_minutes AS shift_expected_minutes,
      es.scheduled_end_at AS sched_end_at
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN all_dates ad
    LEFT JOIN public.employee_schedules es
      ON es.employee_id = e.id
     AND es.work_date = ad.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= ad.work_date
      AND (e.end_date IS NULL OR e.end_date >= ad.work_date)
      AND (
        (es.id IS NOT NULL AND es.is_day_off = false)
        OR (es.id IS NULL AND EXTRACT(ISODOW FROM ad.work_date) BETWEEN 1 AND 5)
      )
  ),
  joined AS (
    SELECT
      eed.employee_id,
      eed.work_date,
      COALESCE(a.department_id, eed.current_dept_id) AS department_id,
      CASE
        WHEN a.id IS NOT NULL THEN 'present'
        WHEN lr.id IS NOT NULL THEN 'leave'
        WHEN eed.work_date = v_today AND COALESCE(eed.sched_end_at, (eed.work_date::text || ' ' || v_office_end::text)::timestamp AT TIME ZONE 'Asia/Makassar') >= v_now THEN 'pending'
        ELSE 'absent'
      END AS status,
      CASE
        WHEN a.id IS NULL AND lr.id IS NOT NULL THEN lr.leave_type
        ELSE NULL
      END AS leave_type,
      CASE
        WHEN a.id IS NOT NULL AND a.late_minutes > 0 THEN true
        ELSE false
      END AS is_late,
      COALESCE(a.late_minutes, 0) AS late_minutes,
      CASE
        WHEN a.id IS NOT NULL
             AND a.check_out_at IS NULL
             AND v_now > COALESCE(a.scheduled_end_at, eed.sched_end_at, (eed.work_date::text || ' ' || a.scheduled_end::text)::timestamp AT TIME ZONE 'Asia/Makassar')
        THEN true
        ELSE false
      END AS is_incomplete,
      eed.shift_id,
      eed.has_schedule AS is_scheduled_day,
      CASE WHEN eed.has_schedule THEN eed.shift_expected_minutes ELSE NULL END AS scheduled_minutes,
      CASE
        WHEN a.id IS NULL THEN NULL
        WHEN a.worked_minutes IS NOT NULL THEN a.worked_minutes
        WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer)
        ELSE NULL
      END AS actual_minutes,
      COALESCE((
        SELECT SUM(o.approved_minutes)::integer
        FROM public.overtime_requests o
        WHERE o.employee_id = eed.employee_id
          AND o.work_date = eed.work_date
          AND o.status = 'approved'
      ), 0) AS overtime_minutes
    FROM eligible_emp_days eed
    LEFT JOIN public.attendances a
      ON a.employee_id = eed.employee_id
     AND a.work_date = eed.work_date
    LEFT JOIN LATERAL (
      SELECT l.id, l.leave_type
      FROM public.leave_requests l
      WHERE l.employee_id = eed.employee_id
        AND l.status = 'approved'
        AND eed.work_date BETWEEN l.start_date AND l.end_date
      ORDER BY l.created_at DESC
      LIMIT 1
    ) lr ON true
  )
  INSERT INTO public.attendance_daily_facts (
    employee_id, work_date, department_id, status, leave_type,
    is_late, late_minutes, is_incomplete,
    shift_id, is_scheduled_day, scheduled_minutes, actual_minutes, overtime_minutes,
    refreshed_at
  )
  SELECT
    j.employee_id, j.work_date, j.department_id, j.status, j.leave_type,
    j.is_late, j.late_minutes, j.is_incomplete,
    j.shift_id, j.is_scheduled_day, j.scheduled_minutes, j.actual_minutes, j.overtime_minutes,
    now()
  FROM joined j;

  GET DIAGNOSTICS v_rows_written = ROW_COUNT;

  INSERT INTO public.etl_runs (
    run_type, range_start, range_end, started_by, started_at, finished_at,
    status, rows_read, rows_written, rows_rejected
  )
  VALUES (
    'attendance_facts', p_start_date, p_end_date, v_uid, v_started_at, now(),
    'success', v_rows_written, v_rows_written, 0
  )
  RETURNING id INTO v_run_id;

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'rows_written', v_rows_written,
    'status', 'success'
  );
END;
$$;

-- ============================================================
-- 2. EXECUTIVE WORKFORCE ANALYTICS RPC (Admin Only, Real DB Source of Truth)
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_workforce_analytics(
  p_start_date date,
  p_end_date date,
  p_department_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.today_wita();
  v_now timestamptz := now();
  v_office_end time := '17:00:00'::time;
  v_summary jsonb;
  v_att_trends jsonb;
  v_dept_metrics jsonb;
  v_ot_trends jsonb;
  v_ot_by_emp jsonb;
  v_corr_patterns jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal analitik tidak valid.';
  END IF;
  IF (p_end_date - p_start_date + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang analitik maksimal 366 hari.';
  END IF;

  SELECT COALESCE(o.work_end, '17:00:00'::time)
  INTO v_office_end
  FROM public.office_locations o
  WHERE o.is_active = true
  LIMIT 1;

  -- Core consolidated summary (no fabricated schedules; unavailable scheduled hours return NULL)
  WITH dates AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  ),
  emp_days AS (
    SELECT
      e.id AS employee_id,
      e.department_id,
      d.work_date,
      es.id AS schedule_id,
      es.is_day_off,
      es.scheduled_end_at,
      sh.expected_work_minutes,
      a.id AS attendance_id,
      a.check_in_at,
      a.check_out_at,
      a.late_minutes,
      COALESCE(
        a.worked_minutes,
        CASE
          WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer)
          ELSE NULL
        END
      ) AS eff_worked_minutes,
      COALESCE(
        a.scheduled_end_at,
        es.scheduled_end_at,
        (d.work_date::text || ' ' || COALESCE(a.scheduled_end, v_office_end)::text)::timestamp AT TIME ZONE 'Asia/Makassar'
      ) AS eff_sched_end_at,
      EXISTS (
        SELECT 1 FROM public.leave_requests lr
        WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date
      ) AS on_approved_leave
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es
      ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    LEFT JOIN public.attendances a
      ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= d.work_date
      AND (e.end_date IS NULL OR e.end_date >= d.work_date)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  ),
  work_days AS (
    SELECT *
    FROM emp_days
    WHERE (schedule_id IS NOT NULL AND is_day_off = false)
       OR (schedule_id IS NULL AND EXTRACT(ISODOW FROM work_date) BETWEEN 1 AND 5)
  ),
  ot_agg AS (
    SELECT
      COALESCE(SUM(o.approved_minutes), 0) AS total_ot_mins,
      COALESCE(SUM(o.calculated_amount), 0)::bigint AS total_ot_cost,
      COALESCE(SUM(o.approved_minutes) FILTER (WHERE NOT o.is_holiday_rate), 0) AS weekday_ot_mins,
      COALESCE(SUM(o.approved_minutes) FILTER (WHERE o.is_holiday_rate), 0) AS holiday_ot_mins
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.status = 'approved'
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
    WHERE c.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
  )
  SELECT jsonb_build_object(
    'scheduled_working_days', count(*) FILTER (WHERE NOT on_approved_leave)::integer,
    'present_count', count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer,
    'late_arrivals', count(*) FILTER (WHERE attendance_id IS NOT NULL AND late_minutes > 0)::integer,
    'early_departures', count(*) FILTER (
      WHERE attendance_id IS NOT NULL AND check_out_at IS NOT NULL AND check_out_at < eff_sched_end_at
    )::integer,
    'absences', count(*) FILTER (
      WHERE attendance_id IS NULL AND NOT on_approved_leave AND NOT (work_date = v_today AND eff_sched_end_at >= v_now)
    )::integer,
    'approved_leave_days', count(*) FILTER (WHERE attendance_id IS NULL AND on_approved_leave)::integer,
    'scheduled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false)::integer,
    'filled_shifts', count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false AND attendance_id IS NOT NULL)::integer,
    'unfilled_shifts', count(*) FILTER (
      WHERE schedule_id IS NOT NULL AND is_day_off = false AND attendance_id IS NULL AND NOT on_approved_leave
    )::integer,
    'schedule_conflicts', count(*) FILTER (
      WHERE schedule_id IS NOT NULL AND is_day_off = false AND on_approved_leave
    )::integer,
    'scheduled_hours', CASE
      WHEN count(*) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false) > 0
      THEN ROUND(SUM(COALESCE(expected_work_minutes, 0)) FILTER (WHERE schedule_id IS NOT NULL AND is_day_off = false) / 60.0, 2)
      ELSE NULL
    END,
    'actual_hours', CASE
      WHEN count(*) FILTER (WHERE eff_worked_minutes IS NOT NULL) > 0
      THEN ROUND(SUM(eff_worked_minutes) / 60.0, 2)
      ELSE NULL
    END,
    'total_overtime_hours', ROUND((SELECT total_ot_mins FROM ot_agg) / 60.0, 2),
    'total_overtime_cost', (SELECT total_ot_cost FROM ot_agg),
    'weekday_overtime_hours', ROUND((SELECT weekday_ot_mins FROM ot_agg) / 60.0, 2),
    'holiday_overtime_hours', ROUND((SELECT holiday_ot_mins FROM ot_agg) / 60.0, 2),
    'total_corrections', (SELECT total_corr FROM corr_agg),
    'approved_corrections', (SELECT approved_corr FROM corr_agg),
    'rejected_corrections', (SELECT rejected_corr FROM corr_agg),
    'pending_corrections', (SELECT pending_corr FROM corr_agg),
    'missing_checkin_count', (SELECT missing_in FROM corr_agg),
    'missing_checkout_count', (SELECT missing_out FROM corr_agg)
  ) INTO v_summary
  FROM work_days;

  -- Weekly attendance trends
  WITH dates AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  ),
  work_days AS (
    SELECT
      date_trunc('week', d.work_date)::date AS week_start,
      d.work_date,
      a.id AS attendance_id,
      a.late_minutes,
      a.check_out_at,
      COALESCE(
        a.scheduled_end_at,
        es.scheduled_end_at,
        (d.work_date::text || ' ' || COALESCE(a.scheduled_end, v_office_end)::text)::timestamp AT TIME ZONE 'Asia/Makassar'
      ) AS eff_sched_end_at,
      EXISTS (
        SELECT 1 FROM public.leave_requests lr
        WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date
      ) AS on_approved_leave
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.attendances a ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= d.work_date
      AND (e.end_date IS NULL OR e.end_date >= d.work_date)
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
      AND ((es.id IS NOT NULL AND es.is_day_off = false) OR (es.id IS NULL AND EXTRACT(ISODOW FROM d.work_date) BETWEEN 1 AND 5))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'week', to_char(w.week_start, 'YYYY-MM-DD'),
    'present', w.present_cnt,
    'late', w.late_cnt,
    'early_departure', w.early_cnt,
    'absent', w.absent_cnt,
    'leave', w.leave_cnt
  ) ORDER BY w.week_start ASC), '[]'::jsonb)
  INTO v_att_trends
  FROM (
    SELECT
      week_start,
      count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer AS present_cnt,
      count(*) FILTER (WHERE attendance_id IS NOT NULL AND late_minutes > 0)::integer AS late_cnt,
      count(*) FILTER (WHERE attendance_id IS NOT NULL AND check_out_at IS NOT NULL AND check_out_at < eff_sched_end_at)::integer AS early_cnt,
      count(*) FILTER (WHERE attendance_id IS NULL AND NOT on_approved_leave AND NOT (work_date = v_today AND eff_sched_end_at >= v_now))::integer AS absent_cnt,
      count(*) FILTER (WHERE attendance_id IS NULL AND on_approved_leave)::integer AS leave_cnt
    FROM work_days
    GROUP BY week_start
  ) w;

  -- Department comparison
  WITH dates AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  ),
  dept_days AS (
    SELECT
      dept.id AS dept_id,
      dept.name AS dept_name,
      e.id AS employee_id,
      d.work_date,
      es.id AS schedule_id,
      es.is_day_off,
      sh.expected_work_minutes,
      a.id AS attendance_id,
      a.late_minutes,
      COALESCE(
        a.worked_minutes,
        CASE
          WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer)
          ELSE NULL
        END
      ) AS eff_worked_minutes,
      EXISTS (
        SELECT 1 FROM public.leave_requests lr
        WHERE lr.employee_id = e.id AND lr.status = 'approved' AND d.work_date BETWEEN lr.start_date AND lr.end_date
      ) AS on_approved_leave
    FROM public.departments dept
    LEFT JOIN public.employees e ON e.department_id = dept.id
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN dates d
    LEFT JOIN public.employee_schedules es ON es.employee_id = e.id AND es.work_date = d.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    LEFT JOIN public.attendances a ON a.employee_id = e.id AND a.work_date = d.work_date
    WHERE dept.is_active = true
      AND (p_department_id IS NULL OR dept.id = p_department_id)
      AND (e.id IS NULL OR (
        COALESCE(p.role, 'employee') = 'employee'
        AND e.hire_date <= d.work_date
        AND (e.end_date IS NULL OR e.end_date >= d.work_date)
        AND ((es.id IS NOT NULL AND es.is_day_off = false) OR (es.id IS NULL AND EXTRACT(ISODOW FROM d.work_date) BETWEEN 1 AND 5))
      ))
  ),
  dept_ot AS (
    SELECT
      e.department_id,
      COALESCE(SUM(o.approved_minutes), 0) AS ot_mins,
      COALESCE(SUM(o.calculated_amount), 0)::bigint AS ot_cost
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.status = 'approved' AND o.work_date BETWEEN p_start_date AND p_end_date
    GROUP BY e.department_id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'department_id', dd.dept_id,
    'department_name', dd.dept_name,
    'scheduled_days', count(*) FILTER (WHERE dd.employee_id IS NOT NULL AND NOT dd.on_approved_leave)::integer,
    'present_days', count(*) FILTER (WHERE dd.attendance_id IS NOT NULL)::integer,
    'late_days', count(*) FILTER (WHERE dd.attendance_id IS NOT NULL AND dd.late_minutes > 0)::integer,
    'absent_days', count(*) FILTER (WHERE dd.employee_id IS NOT NULL AND dd.attendance_id IS NULL AND NOT dd.on_approved_leave AND dd.work_date < v_today)::integer,
    'scheduled_shifts', count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false)::integer,
    'filled_shifts', count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false AND dd.attendance_id IS NOT NULL)::integer,
    'scheduled_hours', CASE
      WHEN count(*) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false) > 0
      THEN ROUND(SUM(COALESCE(dd.expected_work_minutes, 0)) FILTER (WHERE dd.schedule_id IS NOT NULL AND dd.is_day_off = false) / 60.0, 2)
      ELSE NULL
    END,
    'actual_hours', CASE
      WHEN count(*) FILTER (WHERE dd.eff_worked_minutes IS NOT NULL) > 0
      THEN ROUND(SUM(dd.eff_worked_minutes) / 60.0, 2)
      ELSE NULL
    END,
    'overtime_hours', ROUND(COALESCE(MAX(dot.ot_mins), 0) / 60.0, 2),
    'overtime_cost', COALESCE(MAX(dot.ot_cost), 0)
  ) ORDER BY dd.dept_name ASC), '[]'::jsonb)
  INTO v_dept_metrics
  FROM dept_days dd
  LEFT JOIN dept_ot dot ON dot.department_id = dd.dept_id
  GROUP BY dd.dept_id, dd.dept_name;

  -- Monthly overtime trends
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'month', m.m_key,
    'weekday_hours', ROUND(m.wd_mins / 60.0, 2),
    'holiday_hours', ROUND(m.hol_mins / 60.0, 2),
    'total_hours', ROUND(m.tot_mins / 60.0, 2),
    'total_cost', m.tot_cost
  ) ORDER BY m.m_key ASC), '[]'::jsonb)
  INTO v_ot_trends
  FROM (
    SELECT
      to_char(date_trunc('month', o.work_date), 'YYYY-MM') AS m_key,
      COALESCE(SUM(o.approved_minutes) FILTER (WHERE NOT o.is_holiday_rate), 0) AS wd_mins,
      COALESCE(SUM(o.approved_minutes) FILTER (WHERE o.is_holiday_rate), 0) AS hol_mins,
      COALESCE(SUM(o.approved_minutes), 0) AS tot_mins,
      COALESCE(SUM(o.calculated_amount), 0)::bigint AS tot_cost
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.status = 'approved'
      AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    GROUP BY to_char(date_trunc('month', o.work_date), 'YYYY-MM')
  ) m;

  -- Overtime by employee (no base salary exposed)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'employee_code', oe.employee_code,
    'full_name', oe.full_name,
    'department_name', oe.department_name,
    'approved_hours', ROUND(oe.mins / 60.0, 2),
    'total_cost', oe.cost,
    'request_count', oe.req_cnt
  ) ORDER BY oe.mins DESC, oe.employee_code ASC), '[]'::jsonb)
  INTO v_ot_by_emp
  FROM (
    SELECT
      e.employee_code, e.full_name, d.name AS department_name,
      SUM(o.approved_minutes) AS mins,
      SUM(o.calculated_amount)::bigint AS cost,
      count(*)::integer AS req_cnt
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    JOIN public.departments d ON d.id = e.department_id
    WHERE o.status = 'approved'
      AND o.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    GROUP BY e.id, e.employee_code, e.full_name, d.name
    LIMIT 20
  ) oe;

  -- Repeated correction patterns (>= 2 requests in period)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'employee_code', cp.employee_code,
    'full_name', cp.full_name,
    'total_requests', cp.total_req,
    'missing_checkin', cp.m_in,
    'missing_checkout', cp.m_out,
    'approved', cp.app_cnt,
    'rejected', cp.rej_cnt,
    'pending', cp.pend_cnt
  ) ORDER BY cp.total_req DESC, cp.employee_code ASC), '[]'::jsonb)
  INTO v_corr_patterns
  FROM (
    SELECT
      e.employee_code, e.full_name,
      count(*)::integer AS total_req,
      count(*) FILTER (WHERE c.correction_type = 'missing_checkin')::integer AS m_in,
      count(*) FILTER (WHERE c.correction_type = 'missing_checkout')::integer AS m_out,
      count(*) FILTER (WHERE c.status = 'approved')::integer AS app_cnt,
      count(*) FILTER (WHERE c.status = 'rejected')::integer AS rej_cnt,
      count(*) FILTER (WHERE c.status = 'pending')::integer AS pend_cnt
    FROM public.attendance_correction_requests c
    JOIN public.employees e ON e.id = c.employee_id
    WHERE c.work_date BETWEEN p_start_date AND p_end_date
      AND c.status <> 'cancelled'
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    GROUP BY e.id, e.employee_code, e.full_name
    HAVING count(*) >= 2
  ) cp;

  RETURN jsonb_build_object(
    'summary', v_summary,
    'attendance_trends', v_att_trends,
    'department_metrics', v_dept_metrics,
    'overtime_trends', v_ot_trends,
    'overtime_by_employee', v_ot_by_emp,
    'correction_patterns', v_corr_patterns
  );
END;
$$;

-- ============================================================
-- 3. EMPLOYEE-SCOPED WORKFORCE SUMMARY RPC (Own Data Only)
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_my_workforce_summary(
  p_start_date date,
  p_end_date date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal tidak valid.';
  END IF;

  RETURN jsonb_build_object(
    'present_days', (
      SELECT count(*)::integer FROM public.attendances a
      WHERE a.employee_id = v_emp_id AND a.work_date BETWEEN p_start_date AND p_end_date
    ),
    'late_days', (
      SELECT count(*)::integer FROM public.attendances a
      WHERE a.employee_id = v_emp_id AND a.work_date BETWEEN p_start_date AND p_end_date AND a.late_minutes > 0
    ),
    'approved_overtime_hours', (
      SELECT ROUND(COALESCE(SUM(o.approved_minutes), 0) / 60.0, 2)
      FROM public.overtime_requests o
      WHERE o.employee_id = v_emp_id AND o.status = 'approved' AND o.work_date BETWEEN p_start_date AND p_end_date
    ),
    'pending_corrections', (
      SELECT count(*)::integer FROM public.attendance_correction_requests c
      WHERE c.employee_id = v_emp_id AND c.status = 'pending' AND c.work_date BETWEEN p_start_date AND p_end_date
    )
  );
END;
$$;

-- ============================================================
-- 4. GRANTS
-- ============================================================

REVOKE ALL ON FUNCTION
  public.get_workforce_analytics(date, date, uuid),
  public.get_my_workforce_summary(date, date)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.get_workforce_analytics(date, date, uuid),
  public.get_my_workforce_summary(date, date)
TO authenticated;
