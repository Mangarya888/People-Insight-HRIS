-- PeopleInsight — Migration 0005: Gate G5 Data Engineering, ETL & People Analytics
-- Tables: attendance_daily_facts, etl_runs
-- RPCs: import_employee_rows, refresh_attendance_facts, get_hr_analytics, get_hr_report

-- 1. Tables
CREATE TABLE public.attendance_daily_facts (
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('present', 'leave', 'absent', 'pending')),
  leave_type text CHECK (leave_type IS NULL OR leave_type IN ('permission', 'sick', 'annual_leave')),
  is_late boolean NOT NULL DEFAULT false,
  late_minutes integer NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  is_incomplete boolean NOT NULL DEFAULT false,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, work_date)
);

CREATE TABLE public.etl_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_type text NOT NULL CHECK (run_type IN ('import_employees', 'attendance_facts')),
  range_start date,
  range_end date,
  started_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL CHECK (status IN ('running', 'success', 'failed')),
  rows_read integer NOT NULL DEFAULT 0,
  rows_written integer NOT NULL DEFAULT 0,
  rows_rejected integer NOT NULL DEFAULT 0,
  error_summary text
);

CREATE INDEX idx_facts_work_date_dept ON public.attendance_daily_facts(work_date, department_id);
CREATE INDEX idx_etl_runs_started_at ON public.etl_runs(started_at DESC);

-- 2. Privileges & RLS (Admin-only)
REVOKE ALL ON TABLE public.attendance_daily_facts, public.etl_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendance_daily_facts, public.etl_runs TO authenticated;

ALTER TABLE public.attendance_daily_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etl_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY attendance_daily_facts_admin_only ON public.attendance_daily_facts
  FOR SELECT TO authenticated
  USING (public.is_admin());

CREATE POLICY etl_runs_admin_only ON public.etl_runs
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 3. Pipeline A RPC: import_employee_rows
CREATE OR REPLACE FUNCTION public.import_employee_rows(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_total integer;
  v_written integer := 0;
  v_rejected integer := 0;
  v_rejections jsonb := '[]'::jsonb;
  v_run_id uuid;
  v_idx integer := 0;
  v_item jsonb;
  v_code text;
  v_name text;
  v_dept_code text;
  v_pos text;
  v_hire_str text;
  v_hire_date date;
  v_type text;
  v_dept_id uuid;
  v_reason text;
  v_dup_codes text[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payload import harus berupa array baris CSV.';
  END IF;

  v_total := jsonb_array_length(p_rows);
  IF v_total = 0 OR v_total > 1000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jumlah baris import harus 1 s.d. 1000 baris.';
  END IF;

  -- Find duplicate employee_code values inside the batch (reject entire duplicate group)
  SELECT array_agg(code) INTO v_dup_codes
  FROM (
    SELECT upper(trim(COALESCE(elem->>'employee_code', ''))) AS code
    FROM jsonb_array_elements(p_rows) AS elem
    WHERE trim(COALESCE(elem->>'employee_code', '')) <> ''
    GROUP BY 1
    HAVING count(*) > 1
  ) d;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_rows)
  LOOP
    v_idx := v_idx + 1;
    v_reason := NULL;

    v_code := upper(trim(COALESCE(v_item->>'employee_code', '')));
    v_name := trim(COALESCE(v_item->>'full_name', ''));
    v_dept_code := upper(trim(COALESCE(v_item->>'department_code', '')));
    v_pos := trim(COALESCE(v_item->>'position', ''));
    v_hire_str := trim(COALESCE(v_item->>'hire_date', ''));
    v_type := lower(trim(COALESCE(v_item->>'employment_type', '')));

    IF char_length(v_code) < 2 OR char_length(v_code) > 30 THEN
      v_reason := 'employee_code tidak valid (2-30 karakter)';
    ELSIF v_dup_codes IS NOT NULL AND v_code = ANY(v_dup_codes) THEN
      v_reason := 'employee_code duplikat di dalam batch CSV';
    ELSIF EXISTS (SELECT 1 FROM public.employees e WHERE e.employee_code = v_code) THEN
      v_reason := 'employee_code sudah terdaftar di database';
    ELSIF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
      v_reason := 'full_name tidak valid (2-100 karakter)';
    ELSIF char_length(v_pos) < 2 OR char_length(v_pos) > 100 THEN
      v_reason := 'position tidak valid (2-100 karakter)';
    ELSIF v_type NOT IN ('permanent', 'contract', 'intern') THEN
      v_reason := 'employment_type harus permanent, contract, atau intern';
    ELSIF v_hire_str !~ '^\d{4}-\d{2}-\d{2}$' THEN
      v_reason := 'hire_date harus format YYYY-MM-DD';
    ELSE
      BEGIN
        v_hire_date := v_hire_str::date;
      EXCEPTION WHEN OTHERS THEN
        v_reason := 'hire_date bukan tanggal kalender valid';
      END;
    END IF;

    IF v_reason IS NULL THEN
      SELECT d.id INTO v_dept_id
      FROM public.departments d
      WHERE d.code = v_dept_code AND d.is_active = true
      LIMIT 1;

      IF v_dept_id IS NULL THEN
        v_reason := 'department_code tidak ditemukan atau nonaktif';
      END IF;
    END IF;

    IF v_reason IS NOT NULL THEN
      v_rejected := v_rejected + 1;
      v_rejections := v_rejections || jsonb_build_object(
        'row', v_idx,
        'employee_code', v_code,
        'reason', v_reason
      );
    ELSE
      INSERT INTO public.employees (
        employee_code, full_name, department_id, position, hire_date, employment_type, status
      )
      VALUES (
        v_code, v_name, v_dept_id, v_pos, v_hire_date, v_type, 'active'
      );
      v_written := v_written + 1;
    END IF;
  END LOOP;

  INSERT INTO public.etl_runs (
    run_type, started_by, finished_at, status, rows_read, rows_written, rows_rejected
  )
  VALUES (
    'import_employees', v_uid, now(), 'success', v_total, v_written, v_rejected
  )
  RETURNING id INTO v_run_id;

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'rows_read', v_total,
    'rows_written', v_written,
    'rows_rejected', v_rejected,
    'rejections', v_rejections
  );
END;
$$;

-- 4. Pipeline B RPC: refresh_attendance_facts (idempotent, max 366 days, advisory lock)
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
  v_now_time time := (now() AT TIME ZONE 'Asia/Makassar')::time;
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

  WITH workdays AS (
    SELECT d::date AS work_date
    FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
    WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
  ),
  eligible_emp_days AS (
    SELECT
      e.id AS employee_id,
      e.department_id AS current_dept_id,
      w.work_date
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN workdays w
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= w.work_date
      AND (e.end_date IS NULL OR e.end_date >= w.work_date)
  ),
  joined AS (
    SELECT
      eed.employee_id,
      eed.work_date,
      COALESCE(a.department_id, eed.current_dept_id) AS department_id,
      CASE
        WHEN a.id IS NOT NULL THEN 'present'
        WHEN lr.id IS NOT NULL THEN 'leave'
        WHEN eed.work_date = v_today AND v_now_time <= v_office_end THEN 'pending'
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
             AND (eed.work_date < v_today OR v_now_time > a.scheduled_end)
        THEN true
        ELSE false
      END AS is_incomplete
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
    is_late, late_minutes, is_incomplete, refreshed_at
  )
  SELECT
    j.employee_id, j.work_date, j.department_id, j.status, j.leave_type,
    j.is_late, j.late_minutes, j.is_incomplete, now()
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
    'range_start', p_start_date,
    'range_end', p_end_date,
    'rows_written', v_rows_written,
    'status', 'success'
  );
END;
$$;

-- 5. RPC: get_hr_analytics (queries attendance_daily_facts + live finalized payroll_records)
CREATE OR REPLACE FUNCTION public.get_hr_analytics(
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
  v_today date := public.today_wita();
  v_now_time time := (now() AT TIME ZONE 'Asia/Makassar')::time;
  v_office_end time := '17:00:00'::time;
  v_last_refreshed timestamptz;
  v_latest_source_update timestamptz;
  v_expected_weekdays integer := 0;
  v_covered_weekdays integer := 0;
  v_is_stale boolean := false;
  v_stale_reason text := NULL;
  v_headcount integer := 0;
  v_kpis jsonb;
  v_dept_headcount jsonb;
  v_status_dist jsonb;
  v_weekly_trend jsonb;
  v_late_by_dept jsonb;
  v_payroll_monthly jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal analitik tidak valid.';
  END IF;

  SELECT COALESCE(o.work_end, '17:00:00'::time)
  INTO v_office_end
  FROM public.office_locations o
  WHERE o.is_active = true
  LIMIT 1;

  SELECT max(f.refreshed_at), count(DISTINCT f.work_date)::integer
  INTO v_last_refreshed, v_covered_weekdays
  FROM public.attendance_daily_facts f
  WHERE f.work_date BETWEEN p_start_date AND p_end_date;

  SELECT count(*)::integer
  INTO v_expected_weekdays
  FROM generate_series(p_start_date, LEAST(p_end_date, v_today), interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5;

  SELECT GREATEST(
    COALESCE((SELECT max(updated_at) FROM public.employees), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.attendances), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.leave_requests), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.departments), '1970-01-01'::timestamptz),
    COALESCE((SELECT max(updated_at) FROM public.office_locations), '1970-01-01'::timestamptz)
  ) INTO v_latest_source_update;

  IF v_last_refreshed IS NULL THEN
    v_is_stale := true;
    v_stale_reason := 'Data fakta belum diproses untuk rentang ini.';
  ELSIF v_covered_weekdays < v_expected_weekdays THEN
    v_is_stale := true;
    v_stale_reason := 'Cakupan hari kerja belum lengkap. Klik Perbarui analitik.';
  ELSIF v_latest_source_update > v_last_refreshed THEN
    v_is_stale := true;
    v_stale_reason := 'Terdapat transaksi baru setelah refresh ETL terakhir.';
  ELSIF p_end_date >= v_today
        AND (v_last_refreshed AT TIME ZONE 'Asia/Makassar')::date = v_today
        AND (v_last_refreshed AT TIME ZONE 'Asia/Makassar')::time <= v_office_end
        AND v_now_time > v_office_end THEN
    v_is_stale := true;
    v_stale_reason := 'Jam pulang hari ini telah lewat sejak refresh terakhir.';
  END IF;

  -- Active headcount on reference date (LEAST(p_end_date, v_today))
  SELECT count(*)::integer INTO v_headcount
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= LEAST(p_end_date, v_today)
    AND (e.end_date IS NULL OR e.end_date >= LEAST(p_end_date, v_today))
    AND (p_department_id IS NULL OR e.department_id = p_department_id);

  -- KPI aggregate from facts
  SELECT jsonb_build_object(
    'active_headcount', v_headcount,
    'expected_workdays', count(*)::integer,
    'present_days', count(*) FILTER (WHERE f.status = 'present')::integer,
    'late_days', count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer,
    'absent_days', count(*) FILTER (WHERE f.status = 'absent')::integer,
    'leave_days', count(*) FILTER (WHERE f.status = 'leave')::integer,
    'pending_days', count(*) FILTER (WHERE f.status = 'pending')::integer,
    'incomplete_days', count(*) FILTER (WHERE f.status = 'present' AND f.is_incomplete)::integer
  )
  INTO v_kpis
  FROM public.attendance_daily_facts f
  WHERE f.work_date BETWEEN p_start_date AND p_end_date
    AND (p_department_id IS NULL OR f.department_id = p_department_id);

  -- Headcount per department
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_dept_headcount
  FROM (
    SELECT
      d.name AS departemen,
      count(e.id)::integer AS aktif
    FROM public.departments d
    LEFT JOIN public.employees e
      ON e.department_id = d.id
     AND e.hire_date <= LEAST(p_end_date, v_today)
     AND (e.end_date IS NULL OR e.end_date >= LEAST(p_end_date, v_today))
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p WHERE p.id = e.profile_id AND p.role = 'admin'
     )
    WHERE d.is_active = true
      AND (p_department_id IS NULL OR d.id = p_department_id)
    GROUP BY d.id, d.name
    ORDER BY d.name
  ) t;

  -- Exclusive status distribution
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_status_dist
  FROM (
    SELECT
      f.status,
      count(*)::integer AS total
    FROM public.attendance_daily_facts f
    WHERE f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY f.status
    ORDER BY f.status
  ) t;

  -- Weekly presence trend
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_weekly_trend
  FROM (
    SELECT
      to_char(date_trunc('week', f.work_date)::date, 'YYYY-MM-DD') AS minggu,
      count(*)::integer AS expected_days,
      count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
      count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days
    FROM public.attendance_daily_facts f
    WHERE f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY date_trunc('week', f.work_date)::date
    ORDER BY date_trunc('week', f.work_date)::date
  ) t;

  -- Late by department
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_late_by_dept
  FROM (
    SELECT
      d.name AS departemen,
      count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS telat,
      count(*) FILTER (WHERE f.status = 'present')::integer AS hadir
    FROM public.attendance_daily_facts f
    JOIN public.departments d ON d.id = f.department_id
    WHERE f.work_date BETWEEN p_start_date AND p_end_date
      AND (p_department_id IS NULL OR f.department_id = p_department_id)
    GROUP BY d.id, d.name
    ORDER BY d.name
  ) t;

  -- Monthly finalized payroll (live snapshot, independent of attendance date filter)
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_payroll_monthly
  FROM (
    SELECT
      to_char(pp.period_start, 'YYYY-MM') AS bulan,
      COALESCE(sum(pr.gross), 0)::bigint AS gross,
      COALESCE(sum(pr.net), 0)::bigint AS net
    FROM public.payroll_periods pp
    JOIN public.payroll_records pr ON pr.period_id = pp.id
    WHERE pp.status = 'finalized'
      AND (p_department_id IS NULL OR pr.department_id = p_department_id)
    GROUP BY pp.period_start
    ORDER BY pp.period_start
  ) t;

  RETURN jsonb_build_object(
    'freshness', jsonb_build_object(
      'last_refreshed_at', v_last_refreshed,
      'is_stale', v_is_stale,
      'stale_reason', v_stale_reason,
      'has_facts', (v_last_refreshed IS NOT NULL)
    ),
    'kpis', v_kpis,
    'headcount_by_department', v_dept_headcount,
    'status_distribution', v_status_dist,
    'weekly_trend', v_weekly_trend,
    'late_by_department', v_late_by_dept,
    'monthly_payroll', v_payroll_monthly
  );
END;
$$;

-- 6. RPC: get_hr_report (safe export rows without NIK, phone, address, raw GPS, or paths)
CREATE OR REPLACE FUNCTION public.get_hr_report(
  p_report_type text,
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_department_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_type text := lower(trim(COALESCE(p_report_type, '')));
  v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_type = 'employees' THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT
        e.employee_code,
        e.full_name,
        d.code AS department_code,
        d.name AS department_name,
        e.position,
        e.hire_date,
        e.end_date,
        e.employment_type,
        e.status
      FROM public.employees e
      JOIN public.departments d ON d.id = e.department_id
      WHERE (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY e.employee_code
    ) t;
  ELSIF v_type = 'attendance_summary' THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT
        e.employee_code,
        e.full_name,
        d.name AS department_name,
        count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
        count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days,
        COALESCE(sum(f.late_minutes), 0)::integer AS total_late_minutes,
        count(*) FILTER (WHERE f.status = 'leave')::integer AS leave_days,
        count(*) FILTER (WHERE f.status = 'absent')::integer AS absent_days,
        count(*) FILTER (WHERE f.status = 'present' AND f.is_incomplete)::integer AS incomplete_days
      FROM public.attendance_daily_facts f
      JOIN public.employees e ON e.id = f.employee_id
      JOIN public.departments d ON d.id = f.department_id
      WHERE (p_start_date IS NULL OR f.work_date >= p_start_date)
        AND (p_end_date IS NULL OR f.work_date <= p_end_date)
        AND (p_department_id IS NULL OR f.department_id = p_department_id)
      GROUP BY e.id, e.employee_code, e.full_name, d.name
      ORDER BY e.employee_code
    ) t;
  ELSIF v_type = 'leave_summary' THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT
        e.employee_code,
        e.full_name,
        d.name AS department_name,
        lr.leave_type,
        lr.start_date,
        lr.end_date,
        lr.status
      FROM public.leave_requests lr
      JOIN public.employees e ON e.id = lr.employee_id
      JOIN public.departments d ON d.id = e.department_id
      WHERE (p_start_date IS NULL OR lr.end_date >= p_start_date)
        AND (p_end_date IS NULL OR lr.start_date <= p_end_date)
        AND (p_department_id IS NULL OR e.department_id = p_department_id)
      ORDER BY lr.start_date DESC
    ) t;
  ELSIF v_type = 'payroll_final' THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT
        to_char(pp.period_start, 'YYYY-MM') AS period,
        pr.employee_code_snapshot AS employee_code,
        pr.name_snapshot AS full_name,
        pr.department_name_snapshot AS department_name,
        pr.present_days,
        pr.base_salary,
        pr.fixed_allowance,
        pr.meal_total,
        pr.overtime,
        pr.bonus,
        pr.deduction,
        pr.gross,
        pr.net,
        pr.payment_status
      FROM public.payroll_records pr
      JOIN public.payroll_periods pp ON pp.id = pr.period_id
      WHERE pp.status = 'finalized'
        AND (p_department_id IS NULL OR pr.department_id = p_department_id)
      ORDER BY pp.period_start DESC, pr.employee_code_snapshot
    ) t;
  ELSE
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis laporan tidak valid.';
  END IF;

  RETURN COALESCE(v_rows, '[]'::jsonb);
END;
$$;

-- Restrict RPC execute grants
REVOKE ALL ON FUNCTION public.import_employee_rows(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.refresh_attendance_facts(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_hr_analytics(date, date, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_hr_report(text, date, date, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.import_employee_rows(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_attendance_facts(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_hr_analytics(date, date, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_hr_report(text, date, date, uuid) TO authenticated;
