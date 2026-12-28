-- ============================================================================
-- Migration 0040: v2.6.1 — Bulk Attendance Import (CSV / Excel .xlsx)
-- Additive & backward-compatible migration:
--   1. Adds nullable `notes text` column to `public.attendances` to preserve
--      optional operational notes supplied during bulk imports.
--   2. Adds `SECURITY DEFINER` RPC `public.admin_import_attendances`:
--      - Enforces non-suspended session, `can_access_company(v_company_id)`,
--        and `has_operational_permission('attendance.manage', 'company', v_company_id)`.
--      - Supports `p_mode IN ('skip', 'overwrite')` and max 1,000 rows/batch.
--      - Resolves employee shift schedules (`employee_schedules` + `shifts`)
--        or active company office hours (`office_locations`) in the company's
--        IANA timezone via `compute_shift_window_tz`.
--      - Computes `check_in_at`, `check_out_at`, `late_minutes`,
--        `early_leave_minutes`, `overtime_minutes`, `worked_minutes`, and
--        derived status (`present` / `late` / `incomplete`).
--      - Keeps invalid rows non-blocking by collecting them into `errors[]`.
--      - Automatically refreshes `attendance_daily_facts` for imported dates.
-- ============================================================================

ALTER TABLE public.attendances
  ADD COLUMN IF NOT EXISTS notes text;

CREATE OR REPLACE FUNCTION public.admin_import_attendances(
  p_rows jsonb,
  p_mode text DEFAULT 'skip',
  p_company_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_active_company_id uuid := public.current_active_company_id();
  v_company_id uuid;
  v_mode text := lower(btrim(COALESCE(p_mode, 'skip')));
  v_tz text;
  v_office public.office_locations;
  v_total integer := 0;
  v_idx integer := 0;
  v_item jsonb;

  v_emp_code text;
  v_work_date_str text;
  v_check_in_str text;
  v_check_out_str text;
  v_notes text;

  v_work_date date;
  v_check_in_time time;
  v_check_out_time time;
  v_check_in_at timestamptz;
  v_check_out_at timestamptz;

  v_emp public.employees;
  v_sched public.employee_schedules;
  v_shift public.shifts;
  v_sched_start time;
  v_sched_end time;
  v_sched_start_at timestamptz;
  v_sched_end_at timestamptz;
  v_is_overnight boolean := false;
  v_grace integer := 0;
  v_flex integer := 0;
  v_late_threshold timestamptz;
  v_late_seconds double precision;
  v_late_minutes integer := 0;
  v_early_leave_minutes integer := 0;
  v_overtime_minutes integer := 0;
  v_raw_minutes integer := 0;
  v_break_deduction integer := 0;
  v_worked_minutes integer;
  v_computed_status text;

  v_existing_id uuid;
  v_reason text;

  v_inserted_count integer := 0;
  v_updated_count integer := 0;
  v_skipped_count integer := 0;
  v_failed_count integer := 0;
  v_present_count integer := 0;
  v_late_count integer := 0;
  v_incomplete_count integer := 0;
  v_errors jsonb := '[]'::jsonb;

  v_min_date date;
  v_max_date date;
  v_refresh_start date;
  v_refresh_end date;
  v_facts_refreshed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF public.is_current_user_suspended() THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED: Akun Anda sedang ditangguhkan oleh admin.';
  END IF;

  v_company_id := COALESCE(p_company_id, v_active_company_id);
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: Perusahaan aktif tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak memiliki akses ke perusahaan ini.';
  END IF;

  IF NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Diperlukan izin attendance.manage pada perusahaan aktif.';
  END IF;

  IF v_mode NOT IN ('skip', 'overwrite') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Mode duplikat harus skip atau overwrite.';
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payload impor absensi harus berupa array baris.';
  END IF;

  v_total := jsonb_array_length(p_rows);
  IF v_total = 0 OR v_total > 1000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jumlah baris impor harus antara 1 s.d. 1.000 baris.';
  END IF;

  SELECT * INTO v_office
  FROM public.office_locations o
  WHERE o.company_id = v_company_id
  ORDER BY o.is_active DESC, o.created_at ASC
  LIMIT 1;

  IF v_office.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi & jam kerja kantor perusahaan belum dikonfigurasi oleh HR.';
  END IF;

  v_tz := public.get_company_timezone(v_company_id);

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_rows)
  LOOP
    v_idx := v_idx + 1;
    v_reason := NULL;
    v_work_date := NULL;
    v_check_in_time := NULL;
    v_check_out_time := NULL;
    v_check_in_at := NULL;
    v_check_out_at := NULL;
    v_worked_minutes := NULL;
    v_late_minutes := 0;
    v_early_leave_minutes := 0;
    v_overtime_minutes := 0;
    v_break_deduction := 0;
    v_existing_id := NULL;
    v_emp := NULL;
    v_sched := NULL;
    v_shift := NULL;

    IF jsonb_typeof(v_item) <> 'object' THEN
      v_failed_count := v_failed_count + 1;
      v_errors := v_errors || jsonb_build_object(
        'row_index', v_idx,
        'employee_code', '',
        'work_date', '',
        'reason', 'Format baris tidak valid (harus objek JSON).'
      );
      CONTINUE;
    END IF;

    v_emp_code := upper(btrim(COALESCE(v_item->>'employee_code', '')));
    v_work_date_str := btrim(COALESCE(v_item->>'work_date', ''));
    v_check_in_str := btrim(COALESCE(v_item->>'check_in', ''));
    v_check_out_str := btrim(COALESCE(v_item->>'check_out', ''));
    v_notes := NULLIF(left(btrim(COALESCE(v_item->>'notes', '')), 500), '');

    -- 1. Validate required fields & formats
    IF v_emp_code = '' THEN
      v_reason := 'Kode karyawan wajib diisi.';
    ELSIF v_work_date_str !~ '^\d{4}-\d{2}-\d{2}$' THEN
      v_reason := 'Format tanggal kerja tidak valid (gunakan YYYY-MM-DD).';
    ELSIF v_check_in_str = '' THEN
      v_reason := 'Jam masuk (check_in) wajib diisi (HH:mm).';
    ELSIF v_check_in_str !~ '^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$' THEN
      v_reason := 'Format jam masuk tidak valid (gunakan HH:mm atau HH:mm:ss).';
    ELSIF v_check_out_str <> '' AND v_check_out_str !~ '^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$' THEN
      v_reason := 'Format jam pulang tidak valid (gunakan HH:mm atau HH:mm:ss).';
    END IF;

    -- Parse calendar date safely (rejects 2026-02-30 etc.)
    IF v_reason IS NULL THEN
      BEGIN
        v_work_date := v_work_date_str::date;
        IF to_char(v_work_date, 'YYYY-MM-DD') <> v_work_date_str THEN
          v_reason := 'Tanggal kerja bukan tanggal kalender yang valid.';
        END IF;
      EXCEPTION WHEN OTHERS THEN
        v_reason := 'Tanggal kerja bukan tanggal kalender yang valid.';
      END;
    END IF;

    -- Parse time strings safely
    IF v_reason IS NULL THEN
      BEGIN
        v_check_in_time := v_check_in_str::time;
        IF v_check_out_str <> '' THEN
          v_check_out_time := v_check_out_str::time;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        v_reason := 'Jam masuk atau jam pulang tidak valid.';
      END;
    END IF;

    -- 2. Resolve employee within active company
    IF v_reason IS NULL THEN
      SELECT * INTO v_emp
      FROM public.employees e
      WHERE e.company_id = v_company_id
        AND upper(btrim(e.employee_code)) = v_emp_code
      LIMIT 1;

      IF v_emp.id IS NULL THEN
        v_reason := format('Kode karyawan %s tidak ditemukan di perusahaan aktif.', v_emp_code);
      END IF;
    END IF;

    -- 3. Reject locked attendance periods
    IF v_reason IS NULL THEN
      IF EXISTS (
        SELECT 1
        FROM public.attendance_locked_periods lp
        WHERE lp.company_id = v_company_id
          AND v_work_date BETWEEN lp.period_start AND lp.period_end
      ) THEN
        v_reason := format('Periode absensi untuk tanggal %s sudah dikunci.', v_work_date_str);
      END IF;
    END IF;

    -- 4. Resolve shift schedule or company office hours via compute_shift_window_tz
    IF v_reason IS NULL THEN
      SELECT * INTO v_sched
      FROM public.employee_schedules es
      WHERE es.company_id = v_company_id
        AND es.employee_id = v_emp.id
        AND es.work_date = v_work_date
      LIMIT 1;

      IF v_sched.id IS NOT NULL AND v_sched.shift_id IS NOT NULL AND NOT COALESCE(v_sched.is_day_off, false) THEN
        SELECT * INTO v_shift
        FROM public.shifts s
        WHERE s.id = v_sched.shift_id
          AND s.company_id = v_company_id;
      END IF;

      IF v_shift.id IS NOT NULL THEN
        v_sched_start := v_shift.start_time;
        v_sched_end := v_shift.end_time;
        v_is_overnight := COALESCE(v_shift.is_overnight, false) OR (v_shift.end_time <= v_shift.start_time);
        v_grace := COALESCE(v_shift.grace_minutes, 0);
        v_flex := COALESCE(v_shift.flex_window_minutes, 0);
      ELSE
        v_sched := NULL;
        v_shift := NULL;
        v_sched_start := v_office.work_start;
        v_sched_end := v_office.work_end;
        v_is_overnight := (v_office.work_end <= v_office.work_start);
        v_grace := COALESCE(v_office.late_grace_minutes, 0);
        v_flex := 0;
      END IF;

      SELECT w.start_at, w.end_at
      INTO v_sched_start_at, v_sched_end_at
      FROM public.compute_shift_window_tz(
        v_work_date,
        v_sched_start,
        v_sched_end,
        v_is_overnight,
        v_tz
      ) w;

      v_check_in_at := ((v_work_date::text || ' ' || v_check_in_time::text)::timestamp AT TIME ZONE v_tz);

      IF v_check_out_time IS NOT NULL THEN
        IF v_is_overnight AND v_check_out_time <= v_check_in_time THEN
          v_check_out_at := (((v_work_date + 1)::text || ' ' || v_check_out_time::text)::timestamp AT TIME ZONE v_tz);
        ELSIF v_check_out_time < v_check_in_time THEN
          v_reason := 'Jam pulang tidak boleh lebih awal dari jam masuk.';
        ELSE
          v_check_out_at := ((v_work_date::text || ' ' || v_check_out_time::text)::timestamp AT TIME ZONE v_tz);
        END IF;
      END IF;
    END IF;

    IF v_reason IS NOT NULL THEN
      v_failed_count := v_failed_count + 1;
      v_errors := v_errors || jsonb_build_object(
        'row_index', v_idx,
        'employee_code', v_emp_code,
        'work_date', v_work_date_str,
        'reason', v_reason
      );
      CONTINUE;
    END IF;

    -- 5. Compute late_minutes, worked_minutes, early_leave_minutes, overtime_minutes
    v_late_threshold := v_sched_start_at + make_interval(mins => (v_flex + v_grace));
    v_late_seconds := EXTRACT(EPOCH FROM (v_check_in_at - v_late_threshold));
    IF v_late_seconds > 0 THEN
      v_late_minutes := CEIL(v_late_seconds / 60.0)::integer;
    ELSE
      v_late_minutes := 0;
    END IF;

    IF v_check_out_at IS NOT NULL THEN
      v_raw_minutes := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_check_out_at - v_check_in_at)) / 60.0)::integer);
      IF v_shift.id IS NOT NULL AND NOT COALESCE(v_shift.break_is_paid, false) AND v_raw_minutes > COALESCE(v_shift.break_minutes, 0) THEN
        v_break_deduction := COALESCE(v_shift.break_minutes, 0);
      END IF;
      v_worked_minutes := GREATEST(0, v_raw_minutes - v_break_deduction);

      IF v_check_out_at < v_sched_end_at THEN
        v_early_leave_minutes := CEIL(EXTRACT(EPOCH FROM (v_sched_end_at - v_check_out_at)) / 60.0)::integer;
      ELSIF v_check_out_at > v_sched_end_at THEN
        v_overtime_minutes := FLOOR(EXTRACT(EPOCH FROM (v_check_out_at - v_sched_end_at)) / 60.0)::integer;
      END IF;
    END IF;

    v_computed_status := CASE
      WHEN v_check_out_at IS NULL THEN 'incomplete'
      WHEN v_late_minutes > 0 THEN 'late'
      ELSE 'present'
    END;

    -- 6. Insert or handle duplicate per p_mode ('skip' | 'overwrite')
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

    SELECT a.id INTO v_existing_id
    FROM public.attendances a
    WHERE a.company_id = v_company_id
      AND a.employee_id = v_emp.id
      AND a.work_date = v_work_date
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      IF v_mode = 'skip' THEN
        v_skipped_count := v_skipped_count + 1;
        CONTINUE;
      END IF;

      UPDATE public.attendances
      SET
        office_id = v_office.id,
        department_id = v_emp.department_id,
        check_in_at = v_check_in_at,
        check_out_at = v_check_out_at,
        scheduled_start = v_sched_start,
        scheduled_end = v_sched_end,
        grace_minutes = v_grace,
        late_minutes = v_late_minutes,
        early_leave_minutes = v_early_leave_minutes,
        overtime_minutes = v_overtime_minutes,
        worked_minutes = v_worked_minutes,
        schedule_id = v_sched.id,
        shift_id = v_shift.id,
        scheduled_start_at = v_sched_start_at,
        scheduled_end_at = v_sched_end_at,
        is_corrected = true,
        notes = v_notes
      WHERE id = v_existing_id;

      v_updated_count := v_updated_count + 1;
    ELSE
      INSERT INTO public.attendances (
        company_id,
        employee_id,
        work_date,
        office_id,
        department_id,
        check_in_at,
        check_out_at,
        scheduled_start,
        scheduled_end,
        grace_minutes,
        late_minutes,
        early_leave_minutes,
        overtime_minutes,
        worked_minutes,
        schedule_id,
        shift_id,
        scheduled_start_at,
        scheduled_end_at,
        is_corrected,
        notes
      )
      VALUES (
        v_company_id,
        v_emp.id,
        v_work_date,
        v_office.id,
        v_emp.department_id,
        v_check_in_at,
        v_check_out_at,
        v_sched_start,
        v_sched_end,
        v_grace,
        v_late_minutes,
        v_early_leave_minutes,
        v_overtime_minutes,
        v_worked_minutes,
        v_sched.id,
        v_shift.id,
        v_sched_start_at,
        v_sched_end_at,
        true,
        v_notes
      );

      v_inserted_count := v_inserted_count + 1;
    END IF;

    IF v_computed_status = 'incomplete' THEN
      v_incomplete_count := v_incomplete_count + 1;
    ELSIF v_computed_status = 'late' THEN
      v_late_count := v_late_count + 1;
    ELSE
      v_present_count := v_present_count + 1;
    END IF;

    IF v_min_date IS NULL OR v_work_date < v_min_date THEN
      v_min_date := v_work_date;
    END IF;
    IF v_max_date IS NULL OR v_work_date > v_max_date THEN
      v_max_date := v_work_date;
    END IF;
  END LOOP;

  -- 7. Synchronize attendance_daily_facts for imported date window (analytics & payroll)
  IF (v_inserted_count + v_updated_count) > 0 AND v_min_date IS NOT NULL THEN
    v_refresh_end := LEAST(v_max_date, public.today_wita());
    v_refresh_start := GREATEST(v_min_date, v_refresh_end - 365);

    IF v_refresh_start <= v_refresh_end AND v_company_id = v_active_company_id THEN
      PERFORM public.refresh_attendance_facts(v_refresh_start, v_refresh_end);
      v_facts_refreshed := true;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'inserted_count', v_inserted_count,
    'updated_count', v_updated_count,
    'skipped_count', v_skipped_count,
    'failed_count', v_failed_count,
    'present_count', v_present_count,
    'late_count', v_late_count,
    'incomplete_count', v_incomplete_count,
    'facts_refreshed', v_facts_refreshed,
    'range_start', v_min_date,
    'range_end', v_max_date,
    'errors', v_errors
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_import_attendances(jsonb, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_import_attendances(jsonb, text, uuid) TO authenticated;
