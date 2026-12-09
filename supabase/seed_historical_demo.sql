-- PeopleInsight — Synthetic Historical Attendance & Leave Seed (November 2026)
-- Tujuan: menyediakan data historis sintetis bulan selesai (Nov 2026) untuk pengujian Payroll (G4) & Analytics (G5).
-- Tidak mengubah jam server; menggunakan timestamp historis sintetis.

DO $$
DECLARE
  v_office_id uuid;
  v_office_lat double precision;
  v_office_lng double precision;
  v_office_rad integer;
  v_emp record;
  v_dt date;
  v_is_late boolean;
  v_late_min integer;
  v_in_ts timestamptz;
  v_out_ts timestamptz;
  v_day_idx integer := 0;
BEGIN
  SELECT id, latitude, longitude, radius_m
  INTO v_office_id, v_office_lat, v_office_lng, v_office_rad
  FROM public.office_locations
  WHERE is_active = true
  LIMIT 1;

  IF v_office_id IS NULL THEN
    INSERT INTO public.office_locations (name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active)
    VALUES ('Kantor Pusat Demo (Makassar)', -5.147665, 119.432731, 100, '08:00:00', '17:00:00', 0, true)
    RETURNING id, latitude, longitude, radius_m INTO v_office_id, v_office_lat, v_office_lng, v_office_rad;
  END IF;

  -- Generate synthetic Nov 2026 weekday attendance for active employees
  FOR v_emp IN
    SELECT e.id, e.employee_code, e.department_id
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE COALESCE(p.role, 'employee') = 'employee'
      AND e.status = 'active'
    ORDER BY e.employee_code
  LOOP
    v_day_idx := 0;
    FOR v_dt IN
      SELECT d::date
      FROM generate_series('2026-11-02'::date, '2026-11-30'::date, interval '1 day') AS d
      WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
    LOOP
      v_day_idx := v_day_idx + 1;

      -- PI-001 gets 20 present days (skip 1 day as absent for realistic variance)
      IF v_emp.employee_code = 'PI-001' AND v_day_idx = 21 THEN
        CONTINUE;
      END IF;
      -- PI-003 gets 18 present days (skip 3 days)
      IF v_emp.employee_code = 'PI-003' AND v_day_idx IN (10, 11, 20) THEN
        CONTINUE;
      END IF;

      v_is_late := (v_day_idx IN (4, 12));
      v_late_min := CASE WHEN v_is_late THEN 15 ELSE 0 END;

      v_in_ts := (v_dt::text || CASE WHEN v_is_late THEN ' 08:15:00+08' ELSE ' 07:55:00+08' END)::timestamptz;
      v_out_ts := CASE
        WHEN v_emp.employee_code = 'PI-002' AND v_day_idx = 18 THEN NULL -- 1 incomplete case
        ELSE (v_dt::text || ' 17:05:00+08')::timestamptz
      END;

      INSERT INTO public.attendances (
        employee_id, work_date, office_id, department_id,
        check_in_at, check_out_at,
        in_photo_path, out_photo_path,
        in_lat, in_lng, in_accuracy_m, in_distance_m,
        out_lat, out_lng, out_accuracy_m, out_distance_m,
        in_office_lat, in_office_lng, in_radius_m,
        out_office_lat, out_office_lng, out_radius_m,
        scheduled_start, scheduled_end, grace_minutes, late_minutes
      )
      VALUES (
        v_emp.id, v_dt, v_office_id, v_emp.department_id,
        v_in_ts, v_out_ts,
        'seed/' || v_emp.employee_code || '/' || v_dt::text || '-in.jpg',
        CASE WHEN v_out_ts IS NOT NULL THEN 'seed/' || v_emp.employee_code || '/' || v_dt::text || '-out.jpg' ELSE NULL END,
        v_office_lat, v_office_lng, 10, 15,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_lat ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_lng ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN 10 ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN 15 ELSE NULL END,
        v_office_lat, v_office_lng, v_office_rad,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_lat ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_lng ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_rad ELSE NULL END,
        '08:00:00', '17:00:00', 0, v_late_min
      )
      ON CONFLICT (employee_id, work_date) DO NOTHING;
    END LOOP;
  END LOOP;
END $$;
