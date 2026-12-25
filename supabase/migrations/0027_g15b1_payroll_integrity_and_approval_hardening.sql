-- ============================================================================
-- Migration 0027: G15-B.1 Payroll Integrity, Deterministic Locking,
--                 Immutability Guard & Enterprise Approval Engine Integration
-- ============================================================================
-- Defects Remediated:
--   - DEF-G15B1-01 (P1): Eliminate AB-BA advisory/row deadlock hazards across
--     finalize_payroll, update_payroll_draft, admin_set_salary_component,
--     mark_payroll_paid, generate_payroll, and process_approval_action by
--     enforcing strict canonical lock ordering:
--       1. pg_advisory_xact_lock(hashtext('payroll:<company_id>:<period_start>'))
--       2. payroll_periods FOR UPDATE
--       3. payroll_records FOR UPDATE ORDER BY employee_id ASC
--     In admin_set_salary_component, lock all existing company payroll_periods
--     with period_start >= p_effective_from (ASC) plus p_effective_from itself,
--     serializing concurrent finalize_payroll vs salary component changes.
--   - DEF-G15B1-02 (P1): Revalidate & re-sync active salary_components (company-
--     scoped) inside finalize_payroll (PRD PAY-05) while preserving manual
--     overtime_manual_adjustment, bonus, and deduction edits.
--   - DEF-G15B1-03 (P1): Complete Enterprise Approval Engine integration for
--     module_type = 'payroll':
--       * Block finalize_payroll if an attached approval_instance_id is pending,
--         returned, or rejected (APPROVAL_REQUIRED).
--       * Block generate_payroll / update_payroll_draft while attached approval
--         instance is pending (INVALID_STATUS).
--       * Atomically invoke finalize_payroll(entity_id) when process_approval_action
--         completes final approval of a 'payroll' workflow instance.
--   - DEF-G15B1-04 (P1): Enforce database-level BEFORE UPDATE immutability triggers
--     on finalized payroll_periods and payroll_records (allowing ONLY unpaid->paid
--     payment_status & paid_at updates on finalized records).
--   - DEF-G15B1-06 (P2): Enforce active-company boundary (company_id =
--     current_active_company_id()) consistently on admin_set_salary_component,
--     update_payroll_draft, and mark_payroll_paid.
--   - DEF-G15B1-08 (P1): Fix concurrent idempotency race (double-checked
--     idempotency after advisory lock + cross-tenant guard) in both
--     submit_approval_instance and process_approval_action, and acquire the
--     canonical payroll advisory lock in submit_approval_instance('payroll').
--
-- Compliance:
--   - Additive migration only; migrations 0001-0026 untouched.
--   - CREATE OR REPLACE FUNCTION only (no DROP FUNCTION).
--   - Exact existing RPC signatures, return types, SECURITY DEFINER,
--     SET search_path = '', and GRANT/REVOKE preserved 100%.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Database-level immutability triggers on finalized payroll_periods & records
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_finalized_payroll_period_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'finalized' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.period_start IS DISTINCT FROM OLD.period_start
       OR NEW.period_end IS DISTINCT FROM OLD.period_end
       OR NEW.finalized_by IS DISTINCT FROM OLD.finalized_by
       OR NEW.finalized_at IS DISTINCT FROM OLD.finalized_at THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED: Periode payroll final bersifat immutable dan tidak dapat dibuka kembali atau diubah.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_finalized_payroll_period_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_payroll_periods_immutable_final ON public.payroll_periods;
CREATE TRIGGER trg_payroll_periods_immutable_final
  BEFORE UPDATE ON public.payroll_periods
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_finalized_payroll_period_mutation();

CREATE OR REPLACE FUNCTION public.prevent_finalized_payroll_record_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period_status text;
BEGIN
  SELECT pp.status INTO v_period_status
  FROM public.payroll_periods pp
  WHERE pp.id = OLD.period_id;

  IF v_period_status = 'finalized' THEN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.period_id IS DISTINCT FROM OLD.period_id
       OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.employee_code_snapshot IS DISTINCT FROM OLD.employee_code_snapshot
       OR NEW.name_snapshot IS DISTINCT FROM OLD.name_snapshot
       OR NEW.department_id IS DISTINCT FROM OLD.department_id
       OR NEW.department_name_snapshot IS DISTINCT FROM OLD.department_name_snapshot
       OR NEW.base_salary IS DISTINCT FROM OLD.base_salary
       OR NEW.fixed_allowance IS DISTINCT FROM OLD.fixed_allowance
       OR NEW.meal_rate IS DISTINCT FROM OLD.meal_rate
       OR NEW.present_days IS DISTINCT FROM OLD.present_days
       OR NEW.meal_total IS DISTINCT FROM OLD.meal_total
       OR NEW.overtime_auto IS DISTINCT FROM OLD.overtime_auto
       OR NEW.overtime_manual_adjustment IS DISTINCT FROM OLD.overtime_manual_adjustment
       OR NEW.overtime IS DISTINCT FROM OLD.overtime
       OR NEW.bonus IS DISTINCT FROM OLD.bonus
       OR NEW.deduction IS DISTINCT FROM OLD.deduction
       OR NEW.gross IS DISTINCT FROM OLD.gross
       OR NEW.net IS DISTINCT FROM OLD.net THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED: Snapshot record payroll final bersifat immutable.';
    END IF;

    IF OLD.payment_status = 'paid' AND NEW.payment_status <> 'paid' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Status pembayaran paid tidak dapat dikembalikan ke unpaid.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_finalized_payroll_record_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_payroll_records_immutable_final ON public.payroll_records;
CREATE TRIGGER trg_payroll_records_immutable_final
  BEFORE UPDATE ON public.payroll_records
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_finalized_payroll_record_mutation();

-- ----------------------------------------------------------------------------
-- 2. admin_set_salary_component — active-company gate + multi-period advisory lock
-- ----------------------------------------------------------------------------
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
  v_emp_company_id uuid;
  v_lock_start date;
  v_locked_eff boolean := false;
  v_row public.salary_components;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT e.company_id INTO v_emp_company_id
  FROM public.employees e
  WHERE e.id = p_employee_id;

  IF p_employee_id IS NULL OR v_emp_company_id IS NULL THEN
    IF NOT public.has_any_operational_permission('payroll.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND p_employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengatur komponen gaji milik sendiri.';
  END IF;
  IF NOT (
    public.can_access_company(v_emp_company_id)
    AND v_emp_company_id = public.current_active_company_id()
    AND public.has_employee_permission('payroll.manage', p_employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_effective_from IS NULL OR EXTRACT(DAY FROM p_effective_from) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif komponen gaji harus tanggal 1 awal bulan.';
  END IF;
  IF p_base_salary IS NULL OR p_base_salary < 0 OR p_base_salary > 1000000000
     OR p_fixed_allowance IS NULL OR p_fixed_allowance < 0 OR p_fixed_allowance > 1000000000
     OR p_meal_rate IS NULL OR p_meal_rate < 0 OR p_meal_rate > 1000000000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nominal komponen gaji harus integer 0 s.d. 1.000.000.000.';
  END IF;

  -- Deterministic ascending payroll advisory locks covering p_effective_from and all
  -- existing company payroll periods >= p_effective_from to serialize against finalize_payroll.
  FOR v_lock_start IN
    SELECT DISTINCT d FROM (
      SELECT p_effective_from AS d
      UNION ALL
      SELECT pp.period_start AS d
      FROM public.payroll_periods pp
      WHERE pp.company_id = v_emp_company_id
        AND pp.period_start >= p_effective_from
    ) s
    ORDER BY d ASC
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp_company_id::text || ':' || v_lock_start::text));
    IF v_lock_start = p_effective_from THEN v_locked_eff := true; END IF;
  END LOOP;

  IF NOT v_locked_eff THEN
    PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp_company_id::text || ':' || p_effective_from::text));
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payroll_periods pp
    WHERE pp.company_id = v_emp_company_id
      AND pp.status = 'finalized'
      AND pp.period_start >= p_effective_from
  ) THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED';
  END IF;

  INSERT INTO public.salary_components (
    company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate
  )
  VALUES (
    v_emp_company_id, p_employee_id, p_effective_from, p_base_salary, p_fixed_allowance, p_meal_rate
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

REVOKE ALL ON FUNCTION public.admin_set_salary_component(uuid, date, bigint, bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_salary_component(uuid, date, bigint, bigint, bigint) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. generate_payroll — block regenerate while Enterprise Approval is pending
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_payroll(p_period_start date)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_today date := public.today_wita();
  v_period_end date;
  v_period public.payroll_periods;
  v_inst_status text;
  v_missing text;
  v_emp record;
  v_comp public.salary_components;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_gross bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT public.has_operational_permission('payroll.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_period_start IS NULL OR EXTRACT(DAY FROM p_period_start) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Awal periode harus tanggal 1 bulan kalender.';
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::date + interval '1 month - 1 day')::date;
  IF v_period_end >= v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payroll hanya dapat di-generate untuk bulan kalender yang sudah selesai (WITA).';
  END IF;

  -- Step 1: Canonical company-scoped advisory lock FIRST
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_company_id::text || ':' || p_period_start::text));

  -- Step 2: Row lock on payroll_periods
  SELECT * INTO v_period FROM public.payroll_periods pp
  WHERE pp.company_id = v_company_id AND pp.period_start = p_period_start FOR UPDATE;
  IF v_period.id IS NOT NULL AND v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  IF v_period.id IS NOT NULL AND v_period.approval_instance_id IS NOT NULL THEN
    SELECT ai.overall_status INTO v_inst_status
    FROM public.approval_instances ai
    WHERE ai.id = v_period.approval_instance_id;
    IF v_inst_status = 'pending' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Periode payroll sedang dalam antrean persetujuan Enterprise.';
    END IF;
  END IF;

  SELECT string_agg(e.employee_code || ' (' || e.full_name || ')', ', ' ORDER BY e.employee_code)
  INTO v_missing
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_company_id
    AND COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period_end
    AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.company_id = v_company_id AND sc.effective_from <= p_period_start
    );

  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'MISSING_SALARY: %', v_missing; END IF;

  IF v_period.id IS NULL THEN
    INSERT INTO public.payroll_periods (company_id, period_start, period_end, status)
    VALUES (v_company_id, p_period_start, v_period_end, 'draft')
    RETURNING * INTO v_period;
  ELSE
    UPDATE public.overtime_requests SET payroll_period_id = NULL
    WHERE company_id = v_company_id AND payroll_period_id = v_period.id AND is_locked_in_payroll = false;
    DELETE FROM public.payroll_records WHERE period_id = v_period.id AND company_id = v_company_id;
  END IF;

  FOR v_emp IN
    SELECT e.id, e.employee_code, e.full_name, e.department_id, d.name AS department_name
    FROM public.employees e
    JOIN public.departments d ON d.id = e.department_id
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id
      AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= v_period_end
      AND (e.end_date IS NULL OR e.end_date >= p_period_start)
    ORDER BY e.id ASC
  LOOP
    SELECT * INTO v_comp FROM public.salary_components sc
    WHERE sc.employee_id = v_emp.id AND sc.company_id = v_company_id AND sc.effective_from <= p_period_start
    ORDER BY sc.effective_from DESC LIMIT 1;

    SELECT count(*)::integer INTO v_present FROM public.attendances a
    WHERE a.employee_id = v_emp.id AND a.company_id = v_company_id
      AND a.work_date BETWEEN p_period_start AND v_period_end
      AND (EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5 OR EXISTS (
        SELECT 1 FROM public.employee_schedules es WHERE es.employee_id = a.employee_id AND es.work_date = a.work_date AND es.is_day_off = false
      ));

    SELECT COALESCE(SUM(o.calculated_amount), 0)::bigint INTO v_ot_auto FROM public.overtime_requests o
    WHERE o.employee_id = v_emp.id AND o.company_id = v_company_id AND o.status = 'approved'
      AND o.work_date BETWEEN p_period_start AND v_period_end
      AND o.is_locked_in_payroll = false AND (o.payroll_period_id IS NULL OR o.payroll_period_id = v_period.id);

    UPDATE public.overtime_requests SET payroll_period_id = v_period.id
    WHERE employee_id = v_emp.id AND company_id = v_company_id AND status = 'approved'
      AND work_date BETWEEN p_period_start AND v_period_end AND is_locked_in_payroll = false AND payroll_period_id IS NULL;

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_gross := v_comp.base_salary + v_comp.fixed_allowance + v_meal + v_ot_auto;

    INSERT INTO public.payroll_records (
      company_id, period_id, employee_id, employee_code_snapshot, name_snapshot,
      department_id, department_name_snapshot,
      base_salary, fixed_allowance, meal_rate, present_days,
      meal_total, overtime_auto, overtime_manual_adjustment, overtime, bonus, deduction, gross, net, payment_status
    )
    VALUES (
      v_company_id, v_period.id, v_emp.id, v_emp.employee_code, v_emp.full_name,
      v_emp.department_id, v_emp.department_name,
      v_comp.base_salary, v_comp.fixed_allowance, v_comp.meal_rate, v_present,
      v_meal, v_ot_auto, 0, v_ot_auto, 0, 0, v_gross, v_gross, 'unpaid'
    );
  END LOOP;

  RETURN v_period;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_payroll(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_payroll(date) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. update_payroll_draft — canonical lock order + active company + pending guard
-- ----------------------------------------------------------------------------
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
  v_lock_period_id uuid;
  v_lock_co uuid;
  v_lock_start date;
  v_rec public.payroll_records;
  v_period public.payroll_periods;
  v_inst_status text;
  v_manual_ot bigint;
  v_gross bigint;
  v_net bigint;
  v_updated public.payroll_records;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  -- Non-locking lookup to establish canonical advisory lock order
  SELECT pr.period_id, pp.company_id, pp.period_start
  INTO v_lock_period_id, v_lock_co, v_lock_start
  FROM public.payroll_records pr
  JOIN public.payroll_periods pp ON pp.id = pr.period_id
  WHERE pr.id = p_record_id;

  IF v_lock_period_id IS NULL THEN
    IF NOT public.has_any_operational_permission('payroll.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  -- Step 1: Canonical advisory lock FIRST
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_lock_co::text || ':' || v_lock_start::text));

  -- Step 2: Lock payroll_periods BEFORE payroll_records (matches finalize_payroll)
  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = v_lock_period_id FOR UPDATE;
  SELECT * INTO v_rec FROM public.payroll_records pr WHERE pr.id = p_record_id FOR UPDATE;

  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_rec.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengubah draft payroll milik sendiri.';
  END IF;
  IF NOT (
    public.can_access_company(v_rec.company_id)
    AND v_rec.company_id = public.current_active_company_id()
    AND public.has_employee_permission('payroll.manage', v_rec.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  IF v_period.approval_instance_id IS NOT NULL THEN
    SELECT ai.overall_status INTO v_inst_status
    FROM public.approval_instances ai
    WHERE ai.id = v_period.approval_instance_id;
    IF v_inst_status = 'pending' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Draft sedang menunggu persetujuan Enterprise; tarik/kembalikan terlebih dahulu.';
    END IF;
  END IF;

  IF p_overtime IS NULL OR p_overtime < 0 OR p_overtime > 1000000000
     OR p_bonus IS NULL OR p_bonus < 0 OR p_bonus > 1000000000
     OR p_deduction IS NULL OR p_deduction < 0 OR p_deduction > 1000000000 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nilai lembur, bonus, dan potongan harus 0 s.d. 1.000.000.000.';
  END IF;

  IF p_overtime < v_rec.overtime_auto THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Total lembur tidak boleh lebih kecil dari lembur otomatis terverifikasi (%).', v_rec.overtime_auto;
  END IF;

  v_manual_ot := p_overtime - v_rec.overtime_auto;
  v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_rec.meal_total + p_overtime + p_bonus;
  v_net := v_gross - p_deduction;

  IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih (net) tidak boleh negatif.'; END IF;

  UPDATE public.payroll_records
  SET
    overtime_manual_adjustment = v_manual_ot,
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

REVOKE ALL ON FUNCTION public.update_payroll_draft(uuid, bigint, bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_payroll_draft(uuid, bigint, bigint, bigint) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. finalize_payroll — canonical lock order, salary re-sync & approval gate
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_payroll(p_period_id uuid)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_engine_active boolean := (COALESCE(current_setting('peopleinsight.approval_engine_ctx', true), '') = 'active');
  v_lock_co uuid;
  v_lock_start date;
  v_period public.payroll_periods;
  v_inst_status text;
  v_eligible_count integer;
  v_record_count integer;
  v_missing text;
  v_rec record;
  v_comp public.salary_components;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_total_ot bigint;
  v_gross bigint;
  v_net bigint;
  v_final public.payroll_periods;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  -- Non-locking lookup to acquire canonical advisory lock FIRST (prevents AB-BA deadlock)
  SELECT pp.company_id, pp.period_start
  INTO v_lock_co, v_lock_start
  FROM public.payroll_periods pp
  WHERE pp.id = p_period_id;

  IF v_lock_co IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.';
  END IF;

  -- Step 1: Canonical advisory lock FIRST
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_lock_co::text || ':' || v_lock_start::text));

  -- Step 2: Row lock on payroll_periods
  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = p_period_id FOR UPDATE;
  IF v_period.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;

  IF NOT (
    public.can_access_company(v_period.company_id)
    AND (v_engine_active OR v_period.company_id = public.current_active_company_id())
    AND public.has_operational_permission('payroll.approve', 'company', v_period.company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  -- Enterprise Approval Engine gate (DEF-G15B1-03): block bypass if attached workflow is not approved
  IF v_period.approval_instance_id IS NOT NULL AND NOT v_engine_active THEN
    SELECT ai.overall_status INTO v_inst_status
    FROM public.approval_instances ai
    WHERE ai.id = v_period.approval_instance_id;
    IF v_inst_status IN ('pending', 'returned', 'rejected') THEN
      RAISE EXCEPTION 'APPROVAL_REQUIRED: Periode payroll memiliki proses persetujuan Enterprise yang belum disetujui (status: %).', v_inst_status;
    END IF;
  END IF;

  SELECT string_agg(e.employee_code, ', ') INTO v_missing
  FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_period.company_id AND COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end AND (e.end_date IS NULL OR e.end_date >= v_period.period_start)
    AND NOT EXISTS (
      SELECT 1 FROM public.salary_components sc
      WHERE sc.employee_id = e.id AND sc.company_id = v_period.company_id AND sc.effective_from <= v_period.period_start
    );
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'MISSING_SALARY: %', v_missing; END IF;

  SELECT count(*)::integer INTO v_eligible_count
  FROM public.employees e LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.company_id = v_period.company_id AND COALESCE(p.role, 'employee') = 'employee'
    AND e.hire_date <= v_period.period_end AND (e.end_date IS NULL OR e.end_date >= v_period.period_start);

  SELECT count(*)::integer INTO v_record_count FROM public.payroll_records pr WHERE pr.period_id = v_period.id;
  IF v_eligible_count = 0 OR v_record_count <> v_eligible_count THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Daftar record draft tidak cocok dengan jumlah karyawan eligible perusahaan.';
  END IF;

  -- Step 3: Lock payroll_records in deterministic employee_id ASC order and revalidate
  -- salary components (PAY-05), attendance, overtime, and net formula atomically.
  FOR v_rec IN SELECT * FROM public.payroll_records pr WHERE pr.period_id = v_period.id ORDER BY pr.employee_id ASC FOR UPDATE LOOP
    SELECT * INTO v_comp FROM public.salary_components sc
    WHERE sc.employee_id = v_rec.employee_id
      AND sc.company_id = v_period.company_id
      AND sc.effective_from <= v_period.period_start
    ORDER BY sc.effective_from DESC
    LIMIT 1;

    IF v_comp.id IS NULL THEN
      RAISE EXCEPTION 'MISSING_SALARY: %', v_rec.employee_code_snapshot;
    END IF;

    SELECT count(*)::integer INTO v_present FROM public.attendances a
    WHERE a.employee_id = v_rec.employee_id AND a.company_id = v_period.company_id
      AND a.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND (EXTRACT(ISODOW FROM a.work_date) BETWEEN 1 AND 5 OR EXISTS (
        SELECT 1 FROM public.employee_schedules es WHERE es.employee_id = a.employee_id AND es.work_date = a.work_date AND es.is_day_off = false
      ));

    SELECT COALESCE(SUM(o.calculated_amount), 0)::bigint INTO v_ot_auto FROM public.overtime_requests o
    WHERE o.employee_id = v_rec.employee_id AND o.company_id = v_period.company_id AND o.status = 'approved'
      AND o.work_date BETWEEN v_period.period_start AND v_period.period_end
      AND o.is_locked_in_payroll = false AND (o.payroll_period_id IS NULL OR o.payroll_period_id = v_period.id);

    UPDATE public.overtime_requests SET payroll_period_id = v_period.id, is_locked_in_payroll = true
    WHERE employee_id = v_rec.employee_id AND company_id = v_period.company_id AND status = 'approved'
      AND work_date BETWEEN v_period.period_start AND v_period.period_end AND is_locked_in_payroll = false
      AND (payroll_period_id IS NULL OR payroll_period_id = v_period.id);

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_total_ot := v_ot_auto + v_rec.overtime_manual_adjustment;
    v_gross := v_comp.base_salary + v_comp.fixed_allowance + v_meal + v_total_ot + v_rec.bonus;
    v_net := v_gross - v_rec.deduction;
    IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih negatif pada %.', v_rec.employee_code_snapshot; END IF;

    UPDATE public.payroll_records
    SET
      base_salary = v_comp.base_salary,
      fixed_allowance = v_comp.fixed_allowance,
      meal_rate = v_comp.meal_rate,
      present_days = v_present,
      meal_total = v_meal,
      overtime_auto = v_ot_auto,
      overtime = v_total_ot,
      gross = v_gross,
      net = v_net
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.payroll_periods SET status = 'finalized', finalized_by = v_uid, finalized_at = now()
  WHERE id = v_period.id RETURNING * INTO v_final;
  RETURN v_final;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_payroll(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_payroll(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. mark_payroll_paid — canonical lock order + active-company gate
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_payroll_paid(p_record_id uuid)
RETURNS public.payroll_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lock_co uuid;
  v_lock_start date;
  v_rec public.payroll_records;
  v_period_status text;
  v_updated public.payroll_records;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT pp.company_id, pp.period_start
  INTO v_lock_co, v_lock_start
  FROM public.payroll_records pr
  JOIN public.payroll_periods pp ON pp.id = pr.period_id
  WHERE pr.id = p_record_id;

  IF v_lock_co IS NULL THEN
    IF NOT public.has_any_operational_permission('payroll.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_lock_co::text || ':' || v_lock_start::text));

  SELECT * INTO v_rec FROM public.payroll_records pr WHERE pr.id = p_record_id FOR UPDATE;
  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  IF NOT (
    public.can_access_company(v_rec.company_id)
    AND v_rec.company_id = public.current_active_company_id()
    AND (
      public.has_employee_permission('payroll.approve', v_rec.employee_id)
      OR public.has_operational_permission('payroll.approve', 'department', v_rec.department_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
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

REVOKE ALL ON FUNCTION public.mark_payroll_paid(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_payroll_paid(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. process_approval_action — canonical payroll lock + atomic auto-finalization
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_approval_action(
  p_instance_id uuid,
  p_action text,
  p_note text DEFAULT NULL::text,
  p_step_id uuid DEFAULT NULL::uuid,
  p_idempotency_key text DEFAULT NULL::text
)
RETURNS public.approval_instances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_action text := lower(trim(COALESCE(p_action, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_inst public.approval_instances;
  v_actor_emp_id uuid;
  v_existing_dec public.approval_step_decisions;
  v_step jsonb;
  v_matched_step jsonb := NULL;
  v_via_del_id uuid := NULL;
  v_on_behalf uuid := NULL;
  v_check record;
  v_group_mode text := 'all';
  v_group_total integer := 0;
  v_group_approved integer := 0;
  v_next_order integer := NULL;
  v_next_sla integer := 24;
  v_first_order integer := 1;
  v_first_sla integer := 24;
  v_period_start date;
  v_period_status text;
  v_updated public.approval_instances;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_action NOT IN ('approved', 'rejected', 'returned', 'resubmitted', 'cancelled') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Aksi tidak valid.';
  END IF;

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_dec FROM public.approval_step_decisions WHERE idempotency_key = v_idem;
    IF v_existing_dec.id IS NOT NULL THEN
      IF NOT public.can_access_company(v_existing_dec.company_id) THEN
        RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kunci idempotensi berada di luar otorisasi perusahaan Anda.';
      END IF;
      IF v_existing_dec.instance_id <> p_instance_id OR v_existing_dec.action <> v_action THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
      END IF;
      SELECT * INTO v_updated FROM public.approval_instances WHERE id = p_instance_id;
      RETURN v_updated;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_instance:' || p_instance_id::text));

  -- Post-lock double-check for concurrent retries sharing the exact same p_idempotency_key (DEF-G15B1-08)
  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_dec FROM public.approval_step_decisions WHERE idempotency_key = v_idem;
    IF v_existing_dec.id IS NOT NULL THEN
      IF NOT public.can_access_company(v_existing_dec.company_id) THEN
        RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kunci idempotensi berada di luar otorisasi perusahaan Anda.';
      END IF;
      IF v_existing_dec.instance_id <> p_instance_id OR v_existing_dec.action <> v_action THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
      END IF;
      SELECT * INTO v_updated FROM public.approval_instances WHERE id = p_instance_id;
      RETURN v_updated;
    END IF;
  END IF;

  SELECT * INTO v_inst FROM public.approval_instances WHERE id = p_instance_id FOR UPDATE;
  IF v_inst.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Instance persetujuan tidak ditemukan.'; END IF;

  -- Mandatory Tenant Isolation Gate
  IF NOT public.can_access_company(v_inst.company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Instance persetujuan berada di luar otorisasi perusahaan Anda.';
  END IF;

  IF v_inst.requester_employee_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_inst.requester_employee_id::text));
  END IF;

  IF v_inst.module_type = 'payroll' THEN
    SELECT pp.period_start INTO v_period_start FROM public.payroll_periods pp WHERE pp.id = v_inst.entity_id;
    IF v_period_start IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_inst.company_id::text || ':' || v_period_start::text));
    END IF;
    SELECT status INTO v_period_status FROM public.payroll_periods WHERE id = v_inst.entity_id FOR UPDATE;
    IF v_period_status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;
  END IF;

  -- Mark transaction context as authorized Enterprise Approval Engine transition
  PERFORM set_config('peopleinsight.approval_engine_ctx', 'active', true);

  SELECT e.id INTO v_actor_emp_id FROM public.employees e
  WHERE e.profile_id = v_uid AND e.company_id = v_inst.company_id AND e.status = 'active' LIMIT 1;

  IF v_action = 'cancelled' THEN
    IF v_inst.requester_profile_id <> v_uid THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF v_inst.overall_status NOT IN ('pending', 'returned') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
    UPDATE public.approval_instances SET overall_status = 'cancelled', completed_at = now() WHERE id = v_inst.id RETURNING * INTO v_updated;
    INSERT INTO public.approval_step_decisions (company_id, instance_id, step_order, step_name, approver_type, actor_profile_id, actor_employee_id, action, note, idempotency_key)
    VALUES (v_inst.company_id, v_inst.id, v_inst.current_step_order, 'Pembatalan Pemohon', 'requester', v_uid, v_actor_emp_id, 'cancelled', v_note, v_idem);
    IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;
    RETURN v_updated;
  END IF;

  IF v_action = 'resubmitted' THEN
    IF v_inst.requester_profile_id <> v_uid THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF v_inst.overall_status <> 'returned' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
    SELECT MIN((s->>'step_order')::integer) INTO v_first_order FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s;
    SELECT COALESCE((s->>'sla_hours')::integer, 24) INTO v_first_sla FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s WHERE (s->>'step_order')::integer = v_first_order LIMIT 1;
    UPDATE public.approval_instances SET overall_status = 'pending', current_step_order = v_first_order, current_step_started_at = now(), current_step_due_at = now() + make_interval(hours => v_first_sla)
    WHERE id = v_inst.id RETURNING * INTO v_updated;
    INSERT INTO public.approval_step_decisions (company_id, instance_id, step_order, step_name, approver_type, actor_profile_id, actor_employee_id, action, note, idempotency_key)
    VALUES (v_inst.company_id, v_inst.id, v_first_order, 'Pengiriman Ulang Revisi', 'requester', v_uid, v_actor_emp_id, 'resubmitted', v_note, v_idem);
    RETURN v_updated;
  END IF;

  IF v_inst.overall_status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  IF v_action IN ('rejected', 'returned') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan wajib minimal 3 karakter.';
  END IF;
  IF v_uid = v_inst.requester_profile_id OR (v_inst.requester_employee_id IS NOT NULL AND v_actor_emp_id = v_inst.requester_employee_id) THEN
    RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN';
  END IF;

  FOR v_step IN
    SELECT s FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_inst.current_step_order AND (p_step_id IS NULL OR (s->>'id')::uuid = p_step_id)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.approval_step_decisions d
      WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order AND d.step_id = (v_step->>'id')::uuid
        AND d.action = 'approved' AND d.created_at >= v_inst.current_step_started_at
    ) THEN CONTINUE; END IF;

    SELECT * INTO v_check FROM public.can_profile_act_on_approval_step(v_uid, v_inst, v_step);
    IF v_check.is_allowed THEN
      v_matched_step := v_step; v_via_del_id := v_check.via_delegation_id; v_on_behalf := v_check.on_behalf_of_profile_id; EXIT;
    END IF;
  END LOOP;

  IF v_matched_step IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  INSERT INTO public.approval_step_decisions (
    company_id, instance_id, step_order, step_id, step_name, approver_type,
    actor_profile_id, actor_employee_id, acted_via_delegation_id, on_behalf_of_profile_id, action, note, idempotency_key
  )
  VALUES (
    v_inst.company_id, v_inst.id, v_inst.current_step_order, (v_matched_step->>'id')::uuid,
    v_matched_step->>'step_name', v_matched_step->>'approver_type', v_uid, v_actor_emp_id, v_via_del_id, v_on_behalf, v_action,
    CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END, v_idem
  );

  IF v_action = 'rejected' THEN
    UPDATE public.approval_instances SET overall_status = 'rejected', completed_at = now() WHERE id = v_inst.id RETURNING * INTO v_updated;
    IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET status = 'rejected', approval_stage = 'completed', review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET status = 'rejected', approval_stage = 'completed', hr_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET status = 'rejected', approval_stage = 'completed', hr_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;
    RETURN v_updated;
  END IF;

  IF v_action = 'returned' THEN
    UPDATE public.approval_instances SET overall_status = 'returned' WHERE id = v_inst.id RETURNING * INTO v_updated;
    IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;
    RETURN v_updated;
  END IF;

  v_group_mode := COALESCE(v_matched_step->>'approval_mode', 'all');
  SELECT count(*)::integer INTO v_group_total FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s WHERE (s->>'step_order')::integer = v_inst.current_step_order;
  SELECT count(DISTINCT d.step_id)::integer INTO v_group_approved FROM public.approval_step_decisions d
  WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order AND d.action = 'approved' AND d.created_at >= v_inst.current_step_started_at;

  IF v_group_mode = 'all' AND v_group_approved < v_group_total THEN RETURN v_inst; END IF;

  SELECT MIN((s->>'step_order')::integer) INTO v_next_order FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s WHERE (s->>'step_order')::integer > v_inst.current_step_order;
  IF v_next_order IS NOT NULL THEN
    SELECT COALESCE((s->>'sla_hours')::integer, 24) INTO v_next_sla FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s WHERE (s->>'step_order')::integer = v_next_order LIMIT 1;
    UPDATE public.approval_instances SET current_step_order = v_next_order, current_step_started_at = now(), current_step_due_at = now() + make_interval(hours => v_next_sla)
    WHERE id = v_inst.id RETURNING * INTO v_updated;

    IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;
    RETURN v_updated;
  END IF;

  UPDATE public.approval_instances SET overall_status = 'approved', completed_at = now() WHERE id = v_inst.id RETURNING * INTO v_updated;
  IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET status = 'approved', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = now(), review_note = COALESCE(v_note, review_note) WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET status = 'approved', approval_stage = 'completed', hr_reviewed_by = v_uid, hr_reviewed_at = now(), hr_note = COALESCE(v_note, hr_note) WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET status = 'approved', approval_stage = 'completed', hr_reviewed_by = v_uid, hr_reviewed_at = now(), hr_note = COALESCE(v_note, hr_note) WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'payroll' THEN
    -- Atomically finalize the approved payroll period (revalidates salaries/attendance/overtime & locks snapshots)
    PERFORM public.finalize_payroll(v_inst.entity_id);
  END IF;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.process_approval_action(uuid, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_approval_action(uuid, text, text, uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. submit_approval_instance — double-checked idempotency + tenant guard + canonical payroll lock
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_approval_instance(
  p_module_type text,
  p_entity_id uuid,
  p_idempotency_key text DEFAULT NULL::text
)
RETURNS public.approval_instances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mod text := lower(trim(COALESCE(p_module_type, '')));
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing public.approval_instances;
  v_emp public.employees;
  v_entity_company_id uuid := NULL;
  v_dept_id uuid := NULL;
  v_branch_id uuid := NULL;
  v_bu_id uuid := NULL;
  v_manager_emp_id uuid := NULL;
  v_wf public.approval_workflows;
  v_steps_json jsonb := '[]'::jsonb;
  v_step record;
  v_first_order integer := NULL;
  v_first_sla integer := 24;
  v_lock_co uuid;
  v_lock_start date;
  v_period public.payroll_periods;
  v_inst public.approval_instances;
  v_today date := public.today_wita();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_mod NOT IN ('leave', 'overtime', 'attendance_correction', 'payroll') THEN RAISE EXCEPTION 'VALIDATION_FAILED: Modul persetujuan tidak valid.'; END IF;
  IF p_entity_id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: ID entitas wajib diisi.'; END IF;

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.approval_instances WHERE idempotency_key = v_idem;
    IF v_existing.id IS NOT NULL THEN
      IF NOT public.can_access_company(v_existing.company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
      IF v_existing.module_type <> v_mod OR v_existing.entity_id <> p_entity_id THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
      RETURN v_existing;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:' || v_mod || ':' || p_entity_id::text));

  -- Post-lock double-check for concurrent idempotent submit retries (DEF-G15B1-08)
  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.approval_instances WHERE idempotency_key = v_idem;
    IF v_existing.id IS NOT NULL THEN
      IF NOT public.can_access_company(v_existing.company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
      IF v_existing.module_type <> v_mod OR v_existing.entity_id <> p_entity_id THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
      RETURN v_existing;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.approval_instances WHERE module_type = v_mod AND entity_id = p_entity_id AND overall_status IN ('pending', 'returned')) THEN
    RAISE EXCEPTION 'DUPLICATE_APPROVAL_INSTANCE';
  END IF;

  IF v_mod = 'leave' THEN
    SELECT e.* INTO v_emp FROM public.leave_requests lr JOIN public.employees e ON e.id = lr.employee_id WHERE lr.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.'; END IF;
    SELECT lr.company_id, lr.assigned_manager_id INTO v_entity_company_id, v_manager_emp_id FROM public.leave_requests lr WHERE lr.id = p_entity_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('leave.manage', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSIF v_mod = 'overtime' THEN
    SELECT e.* INTO v_emp FROM public.overtime_requests o JOIN public.employees e ON e.id = o.employee_id WHERE o.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.'; END IF;
    v_entity_company_id := v_emp.company_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('overtime.approve', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT o.assigned_manager_id INTO v_manager_emp_id FROM public.overtime_requests o WHERE o.id = p_entity_id;
  ELSIF v_mod = 'attendance_correction' THEN
    SELECT e.* INTO v_emp FROM public.attendance_correction_requests c JOIN public.employees e ON e.id = c.employee_id WHERE c.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.'; END IF;
    v_entity_company_id := v_emp.company_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('attendance.manage', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    SELECT c.assigned_manager_id INTO v_manager_emp_id FROM public.attendance_correction_requests c WHERE c.id = p_entity_id;
  ELSIF v_mod = 'payroll' THEN
    SELECT pp.company_id, pp.period_start INTO v_lock_co, v_lock_start FROM public.payroll_periods pp WHERE pp.id = p_entity_id;
    IF v_lock_co IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;
    PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_lock_co::text || ':' || v_lock_start::text));
    SELECT * INTO v_period FROM public.payroll_periods WHERE id = p_entity_id FOR UPDATE;
    v_entity_company_id := v_period.company_id;
    IF NOT (
      public.can_access_company(v_entity_company_id)
      AND v_entity_company_id = public.current_active_company_id()
      AND public.has_operational_permission('payroll.manage', 'company', v_entity_company_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;
    SELECT e.* INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid AND e.company_id = v_entity_company_id LIMIT 1;
  END IF;

  IF v_emp.id IS NOT NULL THEN
    v_dept_id := v_emp.department_id; v_branch_id := v_emp.home_branch_id;
    SELECT d.business_unit_id INTO v_bu_id FROM public.departments d WHERE d.id = v_dept_id;
    v_manager_emp_id := COALESCE(v_manager_emp_id, v_emp.manager_id);
  END IF;

  SELECT w.* INTO v_wf
  FROM public.approval_workflows w
  WHERE w.module_type = v_mod AND w.is_active = true
    AND (w.company_id = v_entity_company_id OR w.company_id IS NULL)
    AND v_today BETWEEN w.effective_from AND COALESCE(w.effective_to, '9999-12-31'::date)
    AND (
      w.scope_type = 'global'
      OR (w.scope_type = 'company' AND w.scope_id = v_entity_company_id)
      OR (w.scope_type = 'department' AND v_dept_id IS NOT NULL AND public.rbac_scope_covers('department', w.scope_id, 'department', v_dept_id))
      OR (w.scope_type = 'branch' AND v_branch_id IS NOT NULL AND w.scope_id = v_branch_id)
      OR (w.scope_type = 'business_unit' AND v_bu_id IS NOT NULL AND w.scope_id = v_bu_id)
    )
  ORDER BY
    (w.company_id = v_entity_company_id) DESC,
    CASE w.scope_type WHEN 'department' THEN 1 WHEN 'branch' THEN 2 WHEN 'business_unit' THEN 3 WHEN 'company' THEN 4 ELSE 5 END ASC,
    w.version DESC
  LIMIT 1;

  IF v_wf.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Tidak ada workflow persetujuan aktif untuk modul %.', v_mod; END IF;

  UPDATE public.approval_workflows SET is_locked = true WHERE id = v_wf.id AND is_locked = false;

  FOR v_step IN SELECT * FROM public.approval_workflow_steps WHERE workflow_id = v_wf.id ORDER BY step_order ASC, created_at ASC LOOP
    IF v_step.approver_type = 'solid_manager' AND v_manager_emp_id IS NULL AND v_step.skip_if_unassigned THEN CONTINUE; END IF;

    v_steps_json := v_steps_json || jsonb_build_array(jsonb_build_object(
      'id', v_step.id, 'step_order', v_step.step_order, 'parallel_group_key', v_step.parallel_group_key,
      'approval_mode', v_step.approval_mode, 'step_name', v_step.step_name, 'approver_type', v_step.approver_type,
      'target_role_code', v_step.target_role_code, 'target_employee_id', v_step.target_employee_id,
      'resolved_manager_employee_id', CASE WHEN v_step.approver_type = 'solid_manager' THEN v_manager_emp_id ELSE NULL END,
      'allow_delegation', v_step.allow_delegation, 'skip_if_unassigned', v_step.skip_if_unassigned,
      'sla_hours', v_step.sla_hours, 'escalation_target', v_step.escalation_target
    ));

    IF v_first_order IS NULL THEN v_first_order := v_step.step_order; v_first_sla := v_step.sla_hours; END IF;
  END LOOP;

  IF v_first_order IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Workflow tidak menghasilkan langkah persetujuan yang valid.'; END IF;

  INSERT INTO public.approval_instances (
    company_id, module_type, entity_id, requester_employee_id, requester_profile_id, department_id,
    workflow_id, workflow_version, workflow_snapshot, overall_status, current_step_order,
    current_step_started_at, current_step_due_at, idempotency_key
  )
  VALUES (
    v_entity_company_id, v_mod, p_entity_id, v_emp.id, v_uid, v_dept_id,
    v_wf.id, v_wf.version,
    jsonb_build_object('workflow_code', v_wf.workflow_code, 'workflow_name', v_wf.name, 'version', v_wf.version, 'steps', v_steps_json),
    'pending', v_first_order, now(), now() + make_interval(hours => v_first_sla), v_idem
  )
  RETURNING * INTO v_inst;

  IF v_mod = 'leave' THEN UPDATE public.leave_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'overtime' THEN UPDATE public.overtime_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'payroll' THEN UPDATE public.payroll_periods SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  END IF;

  INSERT INTO public.approval_step_decisions (
    company_id, instance_id, step_order, step_name, approver_type, actor_profile_id, actor_employee_id, action, note
  )
  VALUES (
    v_entity_company_id, v_inst.id, v_first_order, 'Pengajuan Awal', 'requester',
    v_uid, v_emp.id, 'submitted', 'Workflow ' || v_wf.workflow_code || ' v' || v_wf.version::text
  );

  RETURN v_inst;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_approval_instance(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_approval_instance(text, uuid, text) TO authenticated;
