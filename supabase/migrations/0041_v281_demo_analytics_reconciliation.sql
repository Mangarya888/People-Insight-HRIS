-- ============================================================================
-- Migration 0041: v2.8.1 Demo Analytics Reconciliation
-- Purpose: Exclude today's still-pending (not yet ended, no check-in) rows
--          from get_workforce_analytics scheduled_working_days and
--          dept_wd.scheduled_days so Kepatuhan Kehadiran denominator matches
--          get_hr_analytics expected_workdays (e.g. 201/229 = 87.8%, not 201/239).
-- Safety:  Additive CREATE OR REPLACE FUNCTION only; zero DDL/data mutation.
--          Preserves SECURITY DEFINER, SET search_path = '', and RPC grants.
-- ============================================================================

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
      -- v2.8.1: exclude still-pending rows for today so denominator aligns with get_hr_analytics.expected_workdays
      count(*) FILTER (WHERE NOT wd.on_approved_leave AND NOT (wd.attendance_id IS NULL AND wd.work_date = v_today AND wd.eff_sched_end_at >= v_now))::integer AS scheduled_days,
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
        -- v2.8.1: exclude still-pending rows for today so denominator aligns with get_hr_analytics.expected_workdays
        'scheduled_working_days', count(*) FILTER (WHERE NOT on_approved_leave AND NOT (attendance_id IS NULL AND work_date = v_today AND eff_sched_end_at >= v_now))::integer,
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
