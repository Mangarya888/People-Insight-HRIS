-- PeopleInsight HRIS 2.0 — Migration 0021 (Completes Approved DEF-G9.3-11)
-- Fixes INSERT into public.schedule_change_logs inside internal_upsert_employee_schedule
-- (schedule_change_logs does not carry a company_id column; company scope is enforced via employee_id/schedule_id).

BEGIN;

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
  v_start_at timestamptz := NULL;
  v_end_at timestamptz := NULL;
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
    EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE company_id = $1 AND status = ''finalized'' AND period_start <= $2 AND period_end >= $2)'
    INTO v_period_finalized
    USING v_emp.company_id, p_work_date;
    IF v_period_finalized THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = p_employee_id AND a.work_date = p_work_date
  ) THEN
    RAISE EXCEPTION 'SCHEDULE_CONFLICT: Absensi sudah tercatat pada tanggal tersebut.';
  END IF;

  IF NOT p_is_day_off THEN
    SELECT * INTO v_shift
    FROM public.shifts
    WHERE id = p_shift_id
      AND company_id = v_emp.company_id
      AND is_active = true;
    IF v_shift.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Shift tidak ditemukan atau tidak aktif.';
    END IF;
    SELECT w.start_at, w.end_at INTO v_start_at, v_end_at
    FROM public.compute_shift_window_wita(
      p_work_date, v_shift.start_time, v_shift.end_time, v_shift.is_overnight
    ) AS w;
  END IF;

  SELECT * INTO v_existing
  FROM public.employee_schedules s
  WHERE s.employee_id = p_employee_id AND s.work_date = p_work_date
  FOR UPDATE;

  IF v_existing.id IS NOT NULL AND NOT p_allow_overwrite THEN
    RAISE EXCEPTION 'SCHEDULE_CONFLICT: Jadwal karyawan pada tanggal % sudah ada.', p_work_date;
  END IF;

  IF NOT p_is_day_off THEN
    IF EXISTS (
      SELECT 1 FROM public.employee_schedules other
      WHERE other.employee_id = p_employee_id
        AND other.work_date <> p_work_date
        AND other.is_day_off = false
        AND tstzrange(other.scheduled_start_at, other.scheduled_end_at, '[)') &&
            tstzrange(v_start_at, v_end_at, '[)')
    ) THEN
      RAISE EXCEPTION 'SCHEDULE_CONFLICT: Jam shift bertumpang tindih dengan jadwal hari berdekatan.';
    END IF;
  END IF;

  IF v_existing.id IS NULL THEN
    INSERT INTO public.employee_schedules (
      company_id, employee_id, work_date, shift_id, template_id, scheduled_start_at, scheduled_end_at,
      is_day_off, source_type, version, note, created_by
    )
    VALUES (
      v_emp.company_id, p_employee_id, p_work_date,
      CASE WHEN p_is_day_off THEN NULL ELSE v_shift.id END,
      p_template_id,
      v_start_at,
      v_end_at,
      p_is_day_off, p_source_type, 1, NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_uid
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.employee_schedules
    SET
      shift_id = CASE WHEN p_is_day_off THEN NULL ELSE v_shift.id END,
      template_id = p_template_id,
      scheduled_start_at = v_start_at,
      scheduled_end_at = v_end_at,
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

REVOKE ALL ON FUNCTION public.internal_upsert_employee_schedule(uuid, uuid, date, uuid, uuid, boolean, text, text, boolean) FROM PUBLIC, authenticated, anon;

COMMIT;
