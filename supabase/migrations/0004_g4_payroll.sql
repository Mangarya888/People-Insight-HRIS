-- PeopleInsight — Migration 0004: Gate G4 Simple Payroll & PDF Payslip (Simulation Only)
-- Tables: salary_components, payroll_periods, payroll_records
-- RPCs: admin_set_salary_component, generate_payroll, update_payroll_draft, finalize_payroll, mark_payroll_paid, get_my_payslips

-- 1. Tables
CREATE TABLE public.salary_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  effective_from date NOT NULL CHECK (EXTRACT(DAY FROM effective_from) = 1),
  base_salary bigint NOT NULL CHECK (base_salary BETWEEN 0 AND 1000000000),
  fixed_allowance bigint NOT NULL CHECK (fixed_allowance BETWEEN 0 AND 1000000000),
  meal_rate bigint NOT NULL CHECK (meal_rate BETWEEN 0 AND 1000000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT salary_components_unique_emp_eff UNIQUE (employee_id, effective_from)
);

CREATE TABLE public.payroll_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_start date NOT NULL UNIQUE CHECK (EXTRACT(DAY FROM period_start) = 1),
  period_end date NOT NULL CHECK (period_end = (date_trunc('month', period_start)::date + interval '1 month - 1 day')::date),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
  finalized_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payroll_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id uuid NOT NULL REFERENCES public.payroll_periods(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  employee_code_snapshot text NOT NULL,
  name_snapshot text NOT NULL,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  department_name_snapshot text NOT NULL,
  base_salary bigint NOT NULL CHECK (base_salary >= 0),
  fixed_allowance bigint NOT NULL CHECK (fixed_allowance >= 0),
  meal_rate bigint NOT NULL CHECK (meal_rate >= 0),
  present_days integer NOT NULL CHECK (present_days >= 0),
  meal_total bigint NOT NULL CHECK (meal_total = present_days::bigint * meal_rate),
  overtime bigint NOT NULL DEFAULT 0 CHECK (overtime BETWEEN 0 AND 1000000000),
  bonus bigint NOT NULL DEFAULT 0 CHECK (bonus BETWEEN 0 AND 1000000000),
  deduction bigint NOT NULL DEFAULT 0 CHECK (deduction BETWEEN 0 AND 1000000000),
  gross bigint NOT NULL CHECK (gross = base_salary + fixed_allowance + meal_total + overtime + bonus),
  net bigint NOT NULL CHECK (net = gross - deduction AND net >= 0),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payroll_records_unique_period_emp UNIQUE (period_id, employee_id)
);

CREATE INDEX idx_payroll_records_period_dept ON public.payroll_records(period_id, department_id);
CREATE INDEX idx_salary_components_emp_eff ON public.salary_components(employee_id, effective_from DESC);

CREATE TRIGGER trg_salary_components_updated_at
  BEFORE UPDATE ON public.salary_components
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_payroll_periods_updated_at
  BEFORE UPDATE ON public.payroll_periods
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_payroll_records_updated_at
  BEFORE UPDATE ON public.payroll_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Privileges & RLS
REVOKE ALL ON TABLE public.salary_components, public.payroll_periods, public.payroll_records FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.salary_components, public.payroll_periods, public.payroll_records TO authenticated;

ALTER TABLE public.salary_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_records ENABLE ROW LEVEL SECURITY;

-- salary_components: admin only
CREATE POLICY salary_components_admin_select ON public.salary_components
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- Helper to avoid RLS recursion between payroll_periods and payroll_records
CREATE OR REPLACE FUNCTION public.employee_has_finalized_payslip(p_period_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.payroll_records pr
    JOIN public.payroll_periods pp ON pp.id = pr.period_id
    WHERE pr.period_id = p_period_id
      AND pr.employee_id = public.current_employee_id()
      AND pp.status = 'finalized'
  );
$$;

REVOKE ALL ON FUNCTION public.employee_has_finalized_payslip(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_has_finalized_payslip(uuid) TO authenticated;

-- payroll_periods: admin all, or active employee only for finalized periods they belong to
CREATE POLICY payroll_periods_select ON public.payroll_periods
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      status = 'finalized'
      AND public.is_active_employee()
      AND public.employee_has_finalized_payslip(id)
    )
  );

-- payroll_records: admin all, or active employee own finalized only
CREATE POLICY payroll_records_select ON public.payroll_records
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_employee()
      AND employee_id = public.current_employee_id()
      AND EXISTS (
        SELECT 1 FROM public.payroll_periods pp
        WHERE pp.id = payroll_records.period_id
          AND pp.status = 'finalized'
      )
    )
  );

-- 3. RPCs
CREATE OR REPLACE FUNCTION public.admin_set_salary_component(
  p_employee_id uuid,
  p_effective_from date,
  p_base_salary bigint,
  p_fixed_allowance bigint,
  p_meal_rate bigint
)
RETURNS public.salary_components
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.salary_components;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF p_employee_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee_id) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;
  IF p_effective_from IS NULL OR EXTRACT(DAY FROM p_effective_from) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif komponen gaji harus tanggal 1 awal bulan.';
  END IF;
  IF p_base_salary IS NULL OR p_base_salary < 0 OR p_base_salary > 1000000000
     OR p_fixed_allowance IS NULL OR p_fixed_allowance < 0 OR p_fixed_allowance > 1000000000
     OR p_meal_rate IS NULL OR p_meal_rate < 0 OR p_meal_rate > 1000000000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nominal komponen gaji harus integer 0 s.d. Rp1.000.000.000.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payroll_periods pp
    WHERE pp.status = 'finalized'
      AND pp.period_start >= p_effective_from
  ) THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  INSERT INTO public.salary_components (
    employee_id, effective_from, base_salary, fixed_allowance, meal_rate
  )
  VALUES (
    p_employee_id, p_effective_from, p_base_salary, p_fixed_allowance, p_meal_rate
  )
  ON CONFLICT (employee_id, effective_from) DO UPDATE
  SET
    base_salary = EXCLUDED.base_salary,
    fixed_allowance = EXCLUDED.fixed_allowance,
    meal_rate = EXCLUDED.meal_rate
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_payroll(p_period_start date)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period_end date;
  v_today date := public.today_wita();
  v_period public.payroll_periods;
  v_missing text;
  v_emp record;
  v_comp public.salary_components;
  v_present integer;
  v_meal bigint;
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

  SELECT * INTO v_period
  FROM public.payroll_periods pp
  WHERE pp.period_start = p_period_start
  FOR UPDATE;

  IF v_period.id IS NOT NULL AND v_period.status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  -- Check missing salary components for all eligible employees
  SELECT string_agg(e.employee_code || ' (' || e.full_name || ')', ', ' ORDER BY e.employee_code)
  INTO v_missing
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period_end
    AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id
        AND sc.effective_from <= p_period_start
    );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'MISSING_SALARY: %', v_missing;
  END IF;

  IF v_period.id IS NULL THEN
    INSERT INTO public.payroll_periods (period_start, period_end, status)
    VALUES (p_period_start, v_period_end, 'draft')
    RETURNING * INTO v_period;
  ELSE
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
    ORDER BY e.employee_code
  LOOP
    SELECT * INTO v_comp
    FROM public.salary_components sc
    WHERE sc.employee_id = v_emp.id
      AND sc.effective_from <= p_period_start
    ORDER BY sc.effective_from DESC
    LIMIT 1;

    SELECT count(*)::integer INTO v_present
    FROM public.attendances a
    WHERE a.employee_id = v_emp.id
      AND a.work_date BETWEEN p_period_start AND v_period_end
      AND EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5;

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_gross := v_comp.base_salary + v_comp.fixed_allowance + v_meal;

    INSERT INTO public.payroll_records (
      period_id, employee_id, employee_code_snapshot, name_snapshot,
      department_id, department_name_snapshot,
      base_salary, fixed_allowance, meal_rate, present_days,
      meal_total, overtime, bonus, deduction, gross, net, payment_status
    )
    VALUES (
      v_period.id, v_emp.id, v_emp.employee_code, v_emp.full_name,
      v_emp.department_id, v_emp.department_name,
      v_comp.base_salary, v_comp.fixed_allowance, v_comp.meal_rate, v_present,
      v_meal, 0, 0, 0, v_gross, v_gross, 'unpaid'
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
  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = v_rec.period_id FOR UPDATE;
  IF v_period.status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_rec.meal_total + p_overtime + p_bonus;
  v_net := v_gross - p_deduction;

  IF v_net < 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih (net) tidak boleh negatif.';
  END IF;

  UPDATE public.payroll_records
  SET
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
  v_gross bigint;
  v_net bigint;
  v_final public.payroll_periods;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = p_period_id FOR UPDATE;
  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.';
  END IF;
  IF v_period.status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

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

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'MISSING_SALARY: %', v_missing;
  END IF;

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
    SELECT * FROM public.payroll_records pr WHERE pr.period_id = v_period.id FOR UPDATE
  LOOP
    SELECT count(*)::integer INTO v_present
    FROM public.attendances a
    WHERE a.employee_id = v_rec.employee_id
      AND a.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5;

    v_meal := v_present::bigint * v_rec.meal_rate;
    v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_meal + v_rec.overtime + v_rec.bonus;
    v_net := v_gross - v_rec.deduction;

    IF v_net < 0 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Terdapat gaji bersih negatif pada %.', v_rec.employee_code_snapshot;
    END IF;

    UPDATE public.payroll_records
    SET
      present_days = v_present,
      meal_total = v_meal,
      gross = v_gross,
      net = v_net
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.payroll_periods
  SET
    status = 'finalized',
    finalized_by = v_uid,
    finalized_at = now()
  WHERE id = v_period.id
  RETURNING * INTO v_final;

  RETURN v_final;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_payroll_paid(p_record_id uuid)
RETURNS public.payroll_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec public.payroll_records;
  v_period_status text;
  v_updated public.payroll_records;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_rec FROM public.payroll_records pr WHERE pr.id = p_record_id FOR UPDATE;
  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  SELECT pp.status INTO v_period_status
  FROM public.payroll_periods pp WHERE pp.id = v_rec.period_id;

  IF v_period_status <> 'finalized' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Hanya payroll yang sudah final dapat ditandai dibayar.';
  END IF;

  UPDATE public.payroll_records
  SET
    payment_status = 'paid',
    paid_at = COALESCE(paid_at, now())
  WHERE id = p_record_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_payslips()
RETURNS TABLE (
  id uuid,
  period_id uuid,
  period_start date,
  period_end date,
  finalized_at timestamptz,
  employee_code_snapshot text,
  name_snapshot text,
  department_name_snapshot text,
  base_salary bigint,
  fixed_allowance bigint,
  meal_rate bigint,
  present_days integer,
  meal_total bigint,
  overtime bigint,
  bonus bigint,
  deduction bigint,
  gross bigint,
  net bigint,
  payment_status text,
  paid_at timestamptz
)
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
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_emp_id := public.current_employee_id();
  RETURN QUERY
  SELECT
    pr.id,
    pr.period_id,
    pp.period_start,
    pp.period_end,
    pp.finalized_at,
    pr.employee_code_snapshot,
    pr.name_snapshot,
    pr.department_name_snapshot,
    pr.base_salary,
    pr.fixed_allowance,
    pr.meal_rate,
    pr.present_days,
    pr.meal_total,
    pr.overtime,
    pr.bonus,
    pr.deduction,
    pr.gross,
    pr.net,
    pr.payment_status,
    pr.paid_at
  FROM public.payroll_records pr
  JOIN public.payroll_periods pp ON pp.id = pr.period_id
  WHERE pr.employee_id = v_emp_id
    AND pp.status = 'finalized'
  ORDER BY pp.period_start DESC;
END;
$$;

-- Restrict RPC execute grants
REVOKE ALL ON FUNCTION public.admin_set_salary_component(uuid, date, bigint, bigint, bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.generate_payroll(date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_payroll_draft(uuid, bigint, bigint, bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_payroll(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_payroll_paid(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_payslips() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_set_salary_component(uuid, date, bigint, bigint, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_payroll(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_payroll_draft(uuid, bigint, bigint, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_payroll(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_payroll_paid(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_payslips() TO authenticated;
