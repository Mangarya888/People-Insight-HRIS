-- ============================================================================
-- Migration 0044: v3.0.0 Wave C — Per-Company Holiday Calendar & Holiday-Aware Leave Days
-- 1. Creates public.company_holidays (unique (company_id, holiday_date)) with strict
--    company-scoped RLS (82/82 tables RLS enabled).
-- 2. Adds SECURITY DEFINER RPCs (SET search_path = '', REVOKE ALL FROM anon,
--    GRANT EXECUTE TO authenticated) for single upsert, bulk preset upsert, and delete.
-- 3. Updates public.leave_working_dates & public.count_leave_working_days (plus explicit
--    company-scoped helpers) to exclude active public.company_holidays for that company
--    so national/company holidays are never deducted from annual leave balance.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.company_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  holiday_date date NOT NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_holidays_company_date_unique UNIQUE (company_id, holiday_date)
);

CREATE INDEX IF NOT EXISTS idx_company_holidays_company_active_date
  ON public.company_holidays (company_id, holiday_date)
  WHERE is_active = true;

ALTER TABLE public.company_holidays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.company_holidays FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.company_holidays TO authenticated;

DROP POLICY IF EXISTS company_holidays_select_authenticated ON public.company_holidays;
CREATE POLICY company_holidays_select_authenticated
  ON public.company_holidays
  FOR SELECT
  TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.is_active_employee()
      OR public.has_operational_permission('attendance.view', 'company', company_id)
      OR public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('organization.view', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
      OR public.has_operational_permission('leave.view', 'company', company_id)
      OR public.has_operational_permission('leave.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS company_holidays_insert_admin ON public.company_holidays;
CREATE POLICY company_holidays_insert_admin
  ON public.company_holidays
  FOR INSERT
  TO authenticated
  WITH CHECK (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS company_holidays_update_admin ON public.company_holidays;
CREATE POLICY company_holidays_update_admin
  ON public.company_holidays
  FOR UPDATE
  TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  )
  WITH CHECK (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

DROP POLICY IF EXISTS company_holidays_delete_admin ON public.company_holidays;
CREATE POLICY company_holidays_delete_admin
  ON public.company_holidays
  FOR DELETE
  TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND (
      public.has_operational_permission('attendance.manage', 'company', company_id)
      OR public.has_operational_permission('organization.manage', 'company', company_id)
    )
  );

-- ----------------------------------------------------------------------------
-- Admin CRUD & Preset Bulk Upsert RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_upsert_company_holiday(
  p_holiday_date date,
  p_name text,
  p_is_active boolean DEFAULT true,
  p_id uuid DEFAULT NULL::uuid
)
RETURNS public.company_holidays
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.company_holidays;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.can_access_company(v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT (
    public.has_operational_permission('attendance.manage', 'company', v_company_id)
    OR public.has_operational_permission('organization.manage', 'company', v_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_holiday_date IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal hari libur wajib diisi.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama hari libur wajib 2-120 karakter.';
  END IF;

  IF p_id IS NOT NULL THEN
    UPDATE public.company_holidays
    SET holiday_date = p_holiday_date,
        name = v_name,
        is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
      AND company_id = v_company_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Data hari libur tidak ditemukan pada perusahaan aktif.';
    END IF;
    RETURN v_row;
  END IF;

  INSERT INTO public.company_holidays (company_id, holiday_date, name, is_active)
  VALUES (v_company_id, p_holiday_date, v_name, COALESCE(p_is_active, true))
  ON CONFLICT (company_id, holiday_date)
  DO UPDATE SET
    name = EXCLUDED.name,
    is_active = EXCLUDED.is_active
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_upsert_company_holiday(date, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_company_holiday(date, text, boolean, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_bulk_upsert_company_holidays(
  p_items jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_item jsonb;
  v_date date;
  v_name text;
  v_active boolean;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.can_access_company(v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT (
    public.has_operational_permission('attendance.manage', 'company', v_company_id)
    OR public.has_operational_permission('organization.manage', 'company', v_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Daftar hari libur harus berupa array JSON.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS value LOOP
    v_date := NULLIF(trim(COALESCE(v_item->>'holiday_date', '')), '')::date;
    v_name := trim(COALESCE(v_item->>'name', ''));
    v_active := COALESCE((v_item->>'is_active')::boolean, true);

    IF v_date IS NULL OR char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Setiap hari libur preset wajib memiliki tanggal valid dan nama 2-120 karakter.';
    END IF;

    INSERT INTO public.company_holidays (company_id, holiday_date, name, is_active)
    VALUES (v_company_id, v_date, v_name, v_active)
    ON CONFLICT (company_id, holiday_date)
    DO UPDATE SET
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_bulk_upsert_company_holidays(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_bulk_upsert_company_holidays(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_company_holiday(
  p_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_deleted integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.can_access_company(v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT (
    public.has_operational_permission('attendance.manage', 'company', v_company_id)
    OR public.has_operational_permission('organization.manage', 'company', v_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  DELETE FROM public.company_holidays
  WHERE id = p_id
    AND company_id = v_company_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN v_deleted > 0;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_company_holiday(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_company_holiday(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- Holiday-Aware Leave Working Dates & Count Helpers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.leave_working_dates_for_company(
  p_start_date date,
  p_end_date date,
  p_company_id uuid
)
RETURNS SETOF date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT d::date
  FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
    AND (
      p_company_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.company_holidays ch
        WHERE ch.company_id = p_company_id
          AND ch.is_active = true
          AND ch.holiday_date = d::date
      )
    )
  ORDER BY d ASC;
$function$;

REVOKE ALL ON FUNCTION public.leave_working_dates_for_company(date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_working_dates_for_company(date, date, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.count_leave_working_days_for_company(
  p_start_date date,
  p_end_date date,
  p_company_id uuid
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(count(*)::integer, 0)
  FROM public.leave_working_dates_for_company(p_start_date, p_end_date, p_company_id);
$function$;

REVOKE ALL ON FUNCTION public.count_leave_working_days_for_company(date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.count_leave_working_days_for_company(date, date, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.leave_working_dates(
  p_start_date date,
  p_end_date date
)
RETURNS SETOF date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.leave_working_dates_for_company(
    p_start_date,
    p_end_date,
    public.current_active_company_id()
  );
$function$;

REVOKE ALL ON FUNCTION public.leave_working_dates(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_working_dates(date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.count_leave_working_days(
  p_start_date date,
  p_end_date date
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.count_leave_working_days_for_company(
    p_start_date,
    p_end_date,
    public.current_active_company_id()
  );
$function$;

REVOKE ALL ON FUNCTION public.count_leave_working_days(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.count_leave_working_days(date, date) TO authenticated;
