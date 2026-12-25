-- PeopleInsight — Synthetic Historical Attendance & Payroll-Readiness Demo Seed (November 2026)
-- Tujuan: menyediakan data historis sintetis bulan selesai (Nov 2026) dan komponen gaji sintetis
--         KHUSUS untuk perusahaan default PI-HQ agar pengujian Payroll (G4), Analytics (G5),
--         Workforce Analytics (G8), dan E2E (G15) berjalan deterministik & idempoten.
-- Keamanan Multi-Company (DEF-G9.3-04):
--   - Seluruh query dan INSERT dibatasi eksplisit ke PI-HQ ('00000000-0000-4000-8000-000000000010'::uuid).
--   - Tidak pernah menyentuh office_locations, employees, attendances, atau salary_components perusahaan lain.
--   - 100% idempoten (ON CONFLICT DO NOTHING / lookup deterministik per company_id).
--   - Tidak mengubah jam server; menggunakan timestamp historis sintetis WITA (+08).

DO $$
DECLARE
  v_company_id uuid := '00000000-0000-4000-8000-000000000010'::uuid;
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
  v_sched_start_at timestamptz;
  v_sched_end_at timestamptz;
  v_worked_min integer;
  v_day_idx integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_company_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Default company PI-HQ (%) belum tersedia. Jalankan migrasi 0001-0023 terlebih dahulu.', v_company_id;
  END IF;

  -- 1. Ensure active office_locations strictly for PI-HQ (company-scoped & idempotent)
  SELECT o.id, o.latitude, o.longitude, o.radius_m
  INTO v_office_id, v_office_lat, v_office_lng, v_office_rad
  FROM public.office_locations o
  WHERE o.company_id = v_company_id
    AND o.is_active = true
  ORDER BY o.created_at ASC
  LIMIT 1;

  IF v_office_id IS NULL THEN
    INSERT INTO public.office_locations (
      company_id, name, latitude, longitude, radius_m,
      work_start, work_end, late_grace_minutes, is_active
    )
    VALUES (
      v_company_id, 'Kantor Pusat Demo (Makassar)', -5.147665, 119.432731, 100,
      '08:00:00', '17:00:00', 0, true
    )
    ON CONFLICT (company_id) WHERE is_active = true DO NOTHING;

    SELECT o.id, o.latitude, o.longitude, o.radius_m
    INTO v_office_id, v_office_lat, v_office_lng, v_office_rad
    FROM public.office_locations o
    WHERE o.company_id = v_company_id
      AND o.is_active = true
    ORDER BY o.created_at ASC
    LIMIT 1;
  END IF;

  -- 2. Seed synthetic salary_components (integer IDR) strictly for active PI-HQ demo employees (idempotent)
  INSERT INTO public.salary_components (
    company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate
  )
  SELECT
    v_company_id,
    e.id,
    '2026-01-01'::date,
    CASE upper(e.employee_code)
      WHEN 'PI-001' THEN 7500000
      WHEN 'PI-002' THEN 6500000
      WHEN 'PI-003' THEN 6000000
      WHEN 'PI-004' THEN 3500000
      ELSE 5000000
    END,
    CASE upper(e.employee_code)
      WHEN 'PI-001' THEN 750000
      WHEN 'PI-002' THEN 600000
      WHEN 'PI-003' THEN 500000
      WHEN 'PI-004' THEN 250000
      ELSE 500000
    END,
    CASE upper(e.employee_code)
      WHEN 'PI-001' THEN 35000
      WHEN 'PI-002' THEN 35000
      WHEN 'PI-003' THEN 30000
      WHEN 'PI-004' THEN 25000
      ELSE 25000
    END
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_company_id
    AND COALESCE(p.role, 'employee') = 'employee'
    AND e.status = 'active'
  ON CONFLICT (employee_id, effective_from) DO NOTHING;

  -- 3. Generate synthetic Nov 2026 weekday attendance strictly for active PI-HQ employees (idempotent)
  FOR v_emp IN
    SELECT e.id, e.employee_code, e.department_id
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id
      AND COALESCE(p.role, 'employee') = 'employee'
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
      IF upper(v_emp.employee_code) = 'PI-001' AND v_day_idx = 21 THEN
        CONTINUE;
      END IF;
      -- PI-003 gets 18 present days (skip 3 days)
      IF upper(v_emp.employee_code) = 'PI-003' AND v_day_idx IN (10, 11, 20) THEN
        CONTINUE;
      END IF;

      v_is_late := (v_day_idx IN (4, 12));
      v_late_min := CASE WHEN v_is_late THEN 15 ELSE 0 END;

      v_sched_start_at := (v_dt::text || ' 08:00:00+08')::timestamptz;
      v_sched_end_at := (v_dt::text || ' 17:00:00+08')::timestamptz;
      v_in_ts := (v_dt::text || CASE WHEN v_is_late THEN ' 08:15:00+08' ELSE ' 07:55:00+08' END)::timestamptz;
      v_out_ts := CASE
        WHEN upper(v_emp.employee_code) = 'PI-002' AND v_day_idx = 18 THEN NULL -- 1 incomplete case
        ELSE (v_dt::text || ' 17:05:00+08')::timestamptz
      END;
      v_worked_min := CASE
        WHEN v_out_ts IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_out_ts - v_in_ts)) / 60.0)::integer)
        ELSE NULL
      END;

      INSERT INTO public.attendances (
        company_id, employee_id, work_date, office_id, department_id,
        check_in_at, check_out_at,
        in_photo_path, out_photo_path,
        in_lat, in_lng, in_accuracy_m, in_distance_m,
        out_lat, out_lng, out_accuracy_m, out_distance_m,
        in_office_lat, in_office_lng, in_radius_m,
        out_office_lat, out_office_lng, out_radius_m,
        scheduled_start, scheduled_end, grace_minutes, late_minutes,
        scheduled_start_at, scheduled_end_at, worked_minutes
      )
      VALUES (
        v_company_id, v_emp.id, v_dt, v_office_id, v_emp.department_id,
        v_in_ts, v_out_ts,
        'seed/pi-hq/' || upper(v_emp.employee_code) || '/' || v_dt::text || '-in.jpg',
        CASE WHEN v_out_ts IS NOT NULL THEN 'seed/pi-hq/' || upper(v_emp.employee_code) || '/' || v_dt::text || '-out.jpg' ELSE NULL END,
        v_office_lat, v_office_lng, 10, 15,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_lat ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_lng ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN 10 ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN 15 ELSE NULL END,
        v_office_lat, v_office_lng, v_office_rad,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_lat ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_lng ELSE NULL END,
        CASE WHEN v_out_ts IS NOT NULL THEN v_office_rad ELSE NULL END,
        '08:00:00', '17:00:00', 0, v_late_min,
        v_sched_start_at, v_sched_end_at, v_worked_min
      )
      ON CONFLICT (employee_id, work_date) DO NOTHING;
    END LOOP;
  END LOOP;
END $$;
