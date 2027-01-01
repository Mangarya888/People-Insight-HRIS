-- ============================================================================
-- Migration 0047: v3.3.0 Enterprise Governance & Traceability Upgrade
-- 1) Payroll Maker-Checker (calculated_by != approved_by) & Auto-STALE guard
-- 2) Source-data Auto-STALE triggers on draft payroll periods
-- 3) Optimistic Locking (p_expected_updated_at) on single & bulk approval RPCs
-- 4) Governance actor metadata lookup for Payroll & Explainable Payslip
-- Strictly additive, 100% SECURITY DEFINER + SET search_path = '' + REVOKE/GRANT
-- ============================================================================

-- 1. Tracking columns on public.payroll_periods
ALTER TABLE public.payroll_periods
  ADD COLUMN IF NOT EXISTS calculated_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS calculated_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_stale boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stale_reason text,
  ADD COLUMN IF NOT EXISTS stale_at timestamptz;

-- 2. Internal helper & triggers to mark overlapping DRAFT payroll periods STALE
--    Never mutates finalized payroll periods and only affects calculated drafts.
CREATE OR REPLACE FUNCTION public.mark_draft_payroll_periods_stale(
  p_company_id uuid,
  p_start_date date,
  p_end_date date,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_start date := COALESCE(p_start_date, '1900-01-01'::date);
  v_end date := COALESCE(p_end_date, '9999-12-31'::date);
  v_reason text := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Data sumber berubah sejak perhitungan terakhir.'
  );
BEGIN
  IF p_company_id IS NULL THEN
    RETURN;
  END IF;

  IF v_end < v_start THEN
    v_end := v_start;
  END IF;

  UPDATE public.payroll_periods pp
  SET
    is_stale = true,
    stale_reason = v_reason,
    stale_at = pg_catalog.now()
  WHERE pp.company_id = p_company_id
    AND pp.status = 'draft'
    AND pp.calculated_at IS NOT NULL
    AND pp.period_start <= v_end
    AND pp.period_end >= v_start;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_draft_payroll_periods_stale(uuid, date, date, text)
  FROM PUBLIC, anon, authenticated;

-- 2a. Trigger on public.attendances
CREATE OR REPLACE FUNCTION public.trg_mark_payroll_stale_on_attendance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.mark_draft_payroll_periods_stale(
      NEW.company_id,
      NEW.work_date,
      NEW.work_date,
      'Data absensi karyawan diperbarui'
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.mark_draft_payroll_periods_stale(
      OLD.company_id,
      OLD.work_date,
      OLD.work_date,
      'Data absensi karyawan dihapus'
    );
    RETURN OLD;
  ELSE
    IF NEW.work_date IS NOT DISTINCT FROM OLD.work_date
       AND NEW.check_in_at IS NOT DISTINCT FROM OLD.check_in_at
       AND NEW.check_out_at IS NOT DISTINCT FROM OLD.check_out_at
       AND NEW.late_minutes IS NOT DISTINCT FROM OLD.late_minutes
       AND NEW.worked_minutes IS NOT DISTINCT FROM OLD.worked_minutes
       AND NEW.early_leave_minutes IS NOT DISTINCT FROM OLD.early_leave_minutes
       AND NEW.overtime_minutes IS NOT DISTINCT FROM OLD.overtime_minutes
       AND NEW.is_corrected IS NOT DISTINCT FROM OLD.is_corrected THEN
      RETURN NEW;
    END IF;

    PERFORM public.mark_draft_payroll_periods_stale(
      NEW.company_id,
      LEAST(OLD.work_date, NEW.work_date),
      GREATEST(OLD.work_date, NEW.work_date),
      'Data absensi karyawan diperbarui'
    );
    RETURN NEW;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_mark_payroll_stale_on_attendance()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_v330_payroll_stale_attendances ON public.attendances;
CREATE TRIGGER trg_v330_payroll_stale_attendances
  AFTER INSERT OR UPDATE OR DELETE ON public.attendances
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_mark_payroll_stale_on_attendance();

-- 2b. Trigger on public.leave_requests (approved leave state changes only)
CREATE OR REPLACE FUNCTION public.trg_mark_payroll_stale_on_leave()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'approved' THEN
      PERFORM public.mark_draft_payroll_periods_stale(
        NEW.company_id,
        NEW.start_date,
        NEW.end_date,
        'Data izin/cuti disetujui diperbarui'
      );
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.status = 'approved' THEN
      PERFORM public.mark_draft_payroll_periods_stale(
        OLD.company_id,
        OLD.start_date,
        OLD.end_date,
        'Data izin/cuti disetujui berubah'
      );
    END IF;
    RETURN OLD;
  ELSE
    IF (NEW.status = 'approved' OR OLD.status = 'approved')
       AND (
         NEW.status IS DISTINCT FROM OLD.status
         OR NEW.start_date IS DISTINCT FROM OLD.start_date
         OR NEW.end_date IS DISTINCT FROM OLD.end_date
         OR NEW.deducted_working_days IS DISTINCT FROM OLD.deducted_working_days
       ) THEN
      PERFORM public.mark_draft_payroll_periods_stale(
        NEW.company_id,
        LEAST(OLD.start_date, NEW.start_date),
        GREATEST(OLD.end_date, NEW.end_date),
        'Data izin/cuti disetujui berubah'
      );
    END IF;
    RETURN NEW;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_mark_payroll_stale_on_leave()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_v330_payroll_stale_leaves ON public.leave_requests;
CREATE TRIGGER trg_v330_payroll_stale_leaves
  AFTER INSERT OR UPDATE OR DELETE ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_mark_payroll_stale_on_leave();

-- 2c. Trigger on public.overtime_requests (approved overtime changes only; ignores payroll_period_id linking)
CREATE OR REPLACE FUNCTION public.trg_mark_payroll_stale_on_overtime()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'approved' THEN
      PERFORM public.mark_draft_payroll_periods_stale(
        NEW.company_id,
        NEW.work_date,
        NEW.work_date,
        'Data lembur disetujui diperbarui'
      );
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.status = 'approved' THEN
      PERFORM public.mark_draft_payroll_periods_stale(
        OLD.company_id,
        OLD.work_date,
        OLD.work_date,
        'Data lembur disetujui berubah'
      );
    END IF;
    RETURN OLD;
  ELSE
    IF (NEW.status = 'approved' OR OLD.status = 'approved')
       AND (
         NEW.status IS DISTINCT FROM OLD.status
         OR NEW.work_date IS DISTINCT FROM OLD.work_date
         OR NEW.approved_minutes IS DISTINCT FROM OLD.approved_minutes
         OR NEW.calculated_amount IS DISTINCT FROM OLD.calculated_amount
       ) THEN
      PERFORM public.mark_draft_payroll_periods_stale(
        NEW.company_id,
        LEAST(OLD.work_date, NEW.work_date),
        GREATEST(OLD.work_date, NEW.work_date),
        'Data lembur disetujui berubah'
      );
    END IF;
    RETURN NEW;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_mark_payroll_stale_on_overtime()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_v330_payroll_stale_overtime ON public.overtime_requests;
CREATE TRIGGER trg_v330_payroll_stale_overtime
  AFTER INSERT OR UPDATE OR DELETE ON public.overtime_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_mark_payroll_stale_on_overtime();

-- 2d. Trigger on public.employee_custom_payroll_components
CREATE OR REPLACE FUNCTION public.trg_mark_payroll_stale_on_custom_comp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
  v_start date;
  v_end date;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.amount IS NOT DISTINCT FROM OLD.amount
       AND NEW.effective_from IS NOT DISTINCT FROM OLD.effective_from
       AND NEW.effective_to IS NOT DISTINCT FROM OLD.effective_to
       AND NEW.target_period_start IS NOT DISTINCT FROM OLD.target_period_start
       AND NEW.component_definition_id IS NOT DISTINCT FROM OLD.component_definition_id THEN
      RETURN NEW;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_company_id := OLD.company_id;
    IF OLD.target_period_start IS NOT NULL THEN
      v_start := OLD.target_period_start;
      v_end := (date_trunc('month', OLD.target_period_start)::date + interval '1 month - 1 day')::date;
    ELSE
      v_start := COALESCE(OLD.effective_from, '1900-01-01'::date);
      v_end := COALESCE(OLD.effective_to, '9999-12-31'::date);
    END IF;
    PERFORM public.mark_draft_payroll_periods_stale(
      v_company_id,
      v_start,
      v_end,
      'Komponen kustom payroll berubah'
    );
    RETURN OLD;
  END IF;

  v_company_id := NEW.company_id;
  IF NEW.target_period_start IS NOT NULL THEN
    v_start := NEW.target_period_start;
    v_end := (date_trunc('month', NEW.target_period_start)::date + interval '1 month - 1 day')::date;
  ELSE
    v_start := COALESCE(NEW.effective_from, '1900-01-01'::date);
    v_end := COALESCE(NEW.effective_to, '9999-12-31'::date);
  END IF;

  PERFORM public.mark_draft_payroll_periods_stale(
    v_company_id,
    v_start,
    v_end,
    'Komponen kustom payroll berubah'
  );

  IF TG_OP = 'UPDATE' AND OLD.target_period_start IS DISTINCT FROM NEW.target_period_start AND OLD.target_period_start IS NOT NULL THEN
    PERFORM public.mark_draft_payroll_periods_stale(
      OLD.company_id,
      OLD.target_period_start,
      (date_trunc('month', OLD.target_period_start)::date + interval '1 month - 1 day')::date,
      'Komponen kustom payroll berubah'
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_mark_payroll_stale_on_custom_comp()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_v330_payroll_stale_custom_comp ON public.employee_custom_payroll_components;
CREATE TRIGGER trg_v330_payroll_stale_custom_comp
  AFTER INSERT OR UPDATE OR DELETE ON public.employee_custom_payroll_components
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_mark_payroll_stale_on_custom_comp();

-- 2e. Trigger on public.salary_components
CREATE OR REPLACE FUNCTION public.trg_mark_payroll_stale_on_salary_comp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.mark_draft_payroll_periods_stale(
      NEW.company_id,
      NEW.effective_from,
      '9999-12-31'::date,
      'Komponen gaji pokok/tunjangan berubah'
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.mark_draft_payroll_periods_stale(
      OLD.company_id,
      OLD.effective_from,
      '9999-12-31'::date,
      'Komponen gaji pokok/tunjangan berubah'
    );
    RETURN OLD;
  ELSE
    IF NEW.effective_from IS NOT DISTINCT FROM OLD.effective_from
       AND NEW.base_salary IS NOT DISTINCT FROM OLD.base_salary
       AND NEW.fixed_allowance IS NOT DISTINCT FROM OLD.fixed_allowance
       AND NEW.meal_rate IS NOT DISTINCT FROM OLD.meal_rate THEN
      RETURN NEW;
    END IF;

    PERFORM public.mark_draft_payroll_periods_stale(
      NEW.company_id,
      LEAST(OLD.effective_from, NEW.effective_from),
      '9999-12-31'::date,
      'Komponen gaji pokok/tunjangan berubah'
    );
    RETURN NEW;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_mark_payroll_stale_on_salary_comp()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_v330_payroll_stale_salary_comp ON public.salary_components;
CREATE TRIGGER trg_v330_payroll_stale_salary_comp
  AFTER INSERT OR UPDATE OR DELETE ON public.salary_components
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_mark_payroll_stale_on_salary_comp();

-- 3. Update Payroll RPCs: generate_payroll, compute_payroll_period_statutory,
--    update_payroll_draft, finalize_payroll (all SECURITY DEFINER SET search_path = '')

CREATE OR REPLACE FUNCTION public.generate_payroll(p_period_start date)
RETURNS public.payroll_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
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
  v_ded bigint;
  v_rec_id uuid;
  v_sync record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', v_company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_period_start IS NULL OR EXTRACT(DAY FROM p_period_start) <> 1 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Awal periode harus tanggal 1 bulan kalender.';
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::date + interval '1 month - 1 day')::date;
  IF v_period_end >= v_today THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Payroll hanya dapat di-generate untuk bulan kalender yang sudah selesai (WITA).';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_company_id::text || ':' || p_period_start::text));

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
    INSERT INTO public.payroll_periods (
      company_id, period_start, period_end, status,
      calculated_by, calculated_at, is_stale, stale_reason, stale_at
    )
    VALUES (
      v_company_id, p_period_start, v_period_end, 'draft',
      v_uid, pg_catalog.now(), false, NULL, NULL
    )
    RETURNING * INTO v_period;
  ELSE
    UPDATE public.overtime_requests SET payroll_period_id = NULL
    WHERE company_id = v_company_id AND payroll_period_id = v_period.id AND is_locked_in_payroll = false;

    DELETE FROM public.payroll_record_line_items li
    USING public.payroll_records pr
    WHERE li.payroll_record_id = pr.id
      AND pr.period_id = v_period.id
      AND pr.company_id = v_company_id;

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
      meal_total, overtime_auto, overtime_manual_adjustment, overtime,
      custom_earning_total, custom_deduction_total, statutory_deduction_total, tax_allowance_total,
      manual_bonus, manual_deduction,
      bonus, deduction, gross, net, payment_status
    )
    VALUES (
      v_company_id, v_period.id, v_emp.id, v_emp.employee_code, v_emp.full_name,
      v_emp.department_id, v_emp.department_name,
      v_comp.base_salary, v_comp.fixed_allowance, v_comp.meal_rate, v_present,
      v_meal, v_ot_auto, 0, v_ot_auto,
      0, 0, 0, 0,
      0, 0,
      0, 0, v_gross, v_gross, 'unpaid'
    )
    RETURNING id INTO v_rec_id;

    SELECT * INTO v_sync
    FROM public.internal_sync_payroll_record_custom_components(
      v_company_id, p_period_start, v_period_end, v_rec_id, v_emp.id, v_present
    );

    IF COALESCE(v_sync.custom_earning_total, 0) > 0 OR COALESCE(v_sync.custom_deduction_total, 0) > 0 THEN
      v_gross := v_comp.base_salary + v_comp.fixed_allowance + v_meal + v_ot_auto + v_sync.custom_earning_total;
      v_ded := LEAST(v_gross, v_sync.custom_deduction_total);

      UPDATE public.payroll_records
      SET
        custom_earning_total = v_sync.custom_earning_total,
        custom_deduction_total = v_sync.custom_deduction_total,
        bonus = v_sync.custom_earning_total,
        deduction = v_ded,
        gross = v_gross,
        net = v_gross - v_ded
      WHERE id = v_rec_id;
    END IF;
  END LOOP;

  -- Record Maker & reset Auto-STALE after fresh calculation
  UPDATE public.payroll_periods
  SET
    calculated_by = v_uid,
    calculated_at = pg_catalog.now(),
    is_stale = false,
    stale_reason = NULL,
    stale_at = NULL
  WHERE id = v_period.id
  RETURNING * INTO v_period;

  RETURN v_period;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_payroll(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_payroll(date) TO authenticated;

CREATE OR REPLACE FUNCTION public.compute_payroll_period_statutory(p_period_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_period public.payroll_periods;
  v_locked_period_id uuid;
  v_rec public.payroll_records;
  v_comp public.salary_components;
  v_existing_psb public.payroll_statutory_breakdowns;
  v_sync record;
  v_prorata jsonb;
  v_factor numeric(8,6);
  v_active_days integer;
  v_total_days integer;
  v_source_base bigint;
  v_source_fixed bigint;
  v_prorated_base bigint;
  v_prorated_fixed bigint;
  v_ot_divisor integer := 173;
  v_ot_mult numeric(6,2) := 1.50;
  v_adj_count integer := 0;
  v_adj_earning_delta bigint := 0;
  v_adj_deduction_delta bigint := 0;
  v_adj_total_minutes integer := 0;
  v_taxable_gross bigint;
  v_bpjs_basis bigint;
  v_stat jsonb;
  v_tax_allowance bigint;
  v_stat_emp_ded bigint;
  v_new_bonus bigint;
  v_new_gross bigint;
  v_new_deduction bigint;
  v_new_net bigint;
  v_records_computed integer := 0;
  v_total_adj integer := 0;
  v_total_adj_earn bigint := 0;
  v_total_adj_ded bigint := 0;
  v_sum_emp_stat bigint := 0;
  v_sum_comp_stat bigint := 0;
  v_calc_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_period FROM public.payroll_periods WHERE id = p_period_id;
  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_period.company_id)
     OR v_period.company_id IS DISTINCT FROM public.current_active_company_id()
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', v_period.company_id)
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki izin menghitung statutory payroll perusahaan ini.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_period.company_id::text || ':' || v_period.period_start::text));

  SELECT * INTO v_period FROM public.payroll_periods WHERE id = p_period_id FOR UPDATE;
  IF v_period.status = 'finalized' THEN
    RAISE EXCEPTION 'PERIOD_FINALIZED: Periode payroll sudah final dan immutable.';
  END IF;

  SELECT lp.id INTO v_locked_period_id
  FROM public.attendance_locked_periods lp
  WHERE lp.company_id = v_period.company_id
    AND lp.period_start <= v_period.period_end
    AND lp.period_end >= v_period.period_start
  ORDER BY lp.locked_at DESC
  LIMIT 1;

  SELECT
    GREATEST(1, COALESCE(op.salary_basis_divisor, 173)),
    GREATEST(1.00, COALESCE(op.weekday_first_hour_multiplier, 1.50))
  INTO v_ot_divisor, v_ot_mult
  FROM public.overtime_policies op
  WHERE op.company_id = v_period.company_id
    AND op.is_active = true
  ORDER BY op.created_at ASC
  LIMIT 1;

  v_ot_divisor := GREATEST(1, COALESCE(v_ot_divisor, 173));
  v_ot_mult := GREATEST(1.00, COALESCE(v_ot_mult, 1.50));

  FOR v_rec IN
    SELECT * FROM public.payroll_records
    WHERE period_id = v_period.id AND company_id = v_period.company_id
    ORDER BY employee_id ASC
    FOR UPDATE
  LOOP
    v_comp := NULL;
    v_existing_psb := NULL;
    v_adj_count := 0;
    v_adj_earning_delta := 0;
    v_adj_deduction_delta := 0;
    v_adj_total_minutes := 0;

    SELECT * INTO v_comp
    FROM public.salary_components sc
    WHERE sc.employee_id = v_rec.employee_id
      AND sc.company_id = v_period.company_id
      AND sc.effective_from <= v_period.period_end
    ORDER BY sc.effective_from DESC
    LIMIT 1;

    SELECT * INTO v_existing_psb
    FROM public.payroll_statutory_breakdowns psb
    WHERE psb.payroll_record_id = v_rec.id;

    v_prorata := public.calculate_employee_prorata(
      v_period.company_id, v_rec.employee_id, v_period.period_start, v_period.period_end
    );
    v_factor := (v_prorata->>'prorata_factor')::numeric(8,6);
    v_active_days := (v_prorata->>'active_days')::integer;
    v_total_days := (v_prorata->>'total_days')::integer;

    IF v_comp.id IS NOT NULL THEN
      v_source_base := v_comp.base_salary;
      v_source_fixed := v_comp.fixed_allowance;
      v_prorated_base := ROUND(v_source_base::numeric * v_factor)::bigint;
      v_prorated_fixed := ROUND(v_source_fixed::numeric * v_factor)::bigint;
    ELSIF v_existing_psb.id IS NOT NULL
          AND NULLIF(v_existing_psb.calculation_snapshot->'prorata'->>'source_base_salary', '') IS NOT NULL THEN
      v_source_base := (v_existing_psb.calculation_snapshot->'prorata'->>'source_base_salary')::bigint;
      v_source_fixed := COALESCE(
        NULLIF(v_existing_psb.calculation_snapshot->'prorata'->>'source_fixed_allowance', '')::bigint,
        0
      );
      v_prorated_base := ROUND(v_source_base::numeric * v_factor)::bigint;
      v_prorated_fixed := ROUND(v_source_fixed::numeric * v_factor)::bigint;
    ELSIF v_existing_psb.id IS NOT NULL THEN
      v_source_base := CASE
        WHEN COALESCE(v_existing_psb.prorata_factor, 0) > 0
          THEN ROUND(v_existing_psb.prorated_base_salary::numeric / v_existing_psb.prorata_factor)::bigint
        ELSE v_rec.base_salary
      END;
      v_source_fixed := CASE
        WHEN COALESCE(v_existing_psb.prorata_factor, 0) > 0
          THEN ROUND(v_existing_psb.prorated_fixed_allowance::numeric / v_existing_psb.prorata_factor)::bigint
        ELSE v_rec.fixed_allowance
      END;
      IF v_existing_psb.prorata_factor = v_factor THEN
        v_prorated_base := v_existing_psb.prorated_base_salary;
        v_prorated_fixed := v_existing_psb.prorated_fixed_allowance;
      ELSE
        v_prorated_base := ROUND(v_source_base::numeric * v_factor)::bigint;
        v_prorated_fixed := ROUND(v_source_fixed::numeric * v_factor)::bigint;
      END IF;
    ELSE
      v_source_base := v_rec.base_salary;
      v_source_fixed := v_rec.fixed_allowance;
      v_prorated_base := ROUND(v_source_base::numeric * v_factor)::bigint;
      v_prorated_fixed := ROUND(v_source_fixed::numeric * v_factor)::bigint;
    END IF;

    WITH applicable_adj AS (
      SELECT
        q.id,
        q.adjustment_type,
        q.delta_minutes,
        CASE
          WHEN q.adjustment_type = 'overtime_delta' THEN
            ROUND((q.delta_minutes::numeric / 60.0) * (v_source_base::numeric / v_ot_divisor::numeric) * v_ot_mult)::bigint
          WHEN q.adjustment_type = 'worked_minutes_delta' THEN
            ROUND((q.delta_minutes::numeric / 60.0) * ((v_source_base + v_source_fixed)::numeric / v_ot_divisor::numeric))::bigint
          ELSE 0::bigint
        END AS financial_delta
      FROM public.post_lock_adjustment_queue q
      WHERE q.company_id = v_period.company_id
        AND q.employee_id = v_rec.employee_id
        AND (
          (q.status IN ('queued', 'approved') AND q.applied_payroll_period_id IS NULL AND q.work_date <= v_period.period_end)
          OR q.applied_payroll_period_id = v_period.id
        )
    )
    SELECT
      COUNT(*)::integer,
      COALESCE(SUM(CASE WHEN financial_delta > 0 THEN financial_delta ELSE 0 END), 0)::bigint,
      COALESCE(SUM(CASE WHEN financial_delta < 0 THEN -financial_delta ELSE 0 END), 0)::bigint,
      COALESCE(SUM(delta_minutes), 0)::integer
    INTO v_adj_count, v_adj_earning_delta, v_adj_deduction_delta, v_adj_total_minutes
    FROM applicable_adj;

    DELETE FROM public.payroll_record_line_items
    WHERE payroll_record_id = v_rec.id
      AND company_id = v_period.company_id
      AND component_definition_id IS NULL
      AND code IN ('POST_LOCK_ADJ_EARN', 'POST_LOCK_ADJ_DED');

    IF v_adj_earning_delta > 0 THEN
      INSERT INTO public.payroll_record_line_items (
        company_id, payroll_record_id, component_definition_id,
        code, name, category, calc_mode, is_taxable, is_bpjs_basis,
        quantity, unit_amount, total_amount
      ) VALUES (
        v_period.company_id, v_rec.id, NULL,
        'POST_LOCK_ADJ_EARN',
        'Penyesuaian Pasca-Kunci Absensi (Tambahan)',
        'earning', 'one_time', true, false,
        1, v_adj_earning_delta, v_adj_earning_delta
      )
      ON CONFLICT (payroll_record_id, code) DO UPDATE SET
        name = EXCLUDED.name,
        unit_amount = EXCLUDED.unit_amount,
        total_amount = EXCLUDED.total_amount;
    END IF;

    IF v_adj_deduction_delta > 0 THEN
      INSERT INTO public.payroll_record_line_items (
        company_id, payroll_record_id, component_definition_id,
        code, name, category, calc_mode, is_taxable, is_bpjs_basis,
        quantity, unit_amount, total_amount
      ) VALUES (
        v_period.company_id, v_rec.id, NULL,
        'POST_LOCK_ADJ_DED',
        'Penyesuaian Pasca-Kunci Absensi (Potongan)',
        'deduction', 'one_time', false, false,
        1, v_adj_deduction_delta, v_adj_deduction_delta
      )
      ON CONFLICT (payroll_record_id, code) DO UPDATE SET
        name = EXCLUDED.name,
        unit_amount = EXCLUDED.unit_amount,
        total_amount = EXCLUDED.total_amount;
    END IF;

    UPDATE public.post_lock_adjustment_queue q
    SET status = 'applied_next_period',
        applied_payroll_period_id = v_period.id,
        applied_at = pg_catalog.now()
    WHERE q.company_id = v_period.company_id
      AND q.employee_id = v_rec.employee_id
      AND q.status IN ('queued', 'approved')
      AND q.applied_payroll_period_id IS NULL
      AND q.work_date <= v_period.period_end;

    SELECT * INTO v_sync
    FROM public.internal_sync_payroll_record_custom_components(
      v_period.company_id,
      v_period.period_start,
      v_period.period_end,
      v_rec.id,
      v_rec.employee_id,
      v_rec.present_days
    );

    v_taxable_gross :=
      v_prorated_base
      + v_prorated_fixed
      + v_rec.meal_total
      + v_rec.overtime
      + COALESCE(v_rec.manual_bonus, 0)
      + COALESCE(v_sync.taxable_custom_earning_total, 0);

    v_bpjs_basis :=
      v_prorated_base
      + v_prorated_fixed
      + COALESCE(v_sync.bpjs_custom_earning_total, 0);

    v_stat := public.calculate_statutory_deductions(
      v_period.company_id,
      v_rec.employee_id,
      v_taxable_gross,
      v_bpjs_basis,
      v_period.period_start
    );

    v_tax_allowance := COALESCE((v_stat->>'tax_allowance_amount')::bigint, 0);
    v_stat_emp_ded := COALESCE((v_stat->>'total_employee_statutory')::bigint, 0);

    v_new_bonus :=
      COALESCE(v_rec.manual_bonus, 0)
      + COALESCE(v_sync.custom_earning_total, 0)
      + v_tax_allowance;

    v_new_gross :=
      v_prorated_base
      + v_prorated_fixed
      + v_rec.meal_total
      + v_rec.overtime
      + v_new_bonus;

    v_new_deduction := LEAST(
      v_new_gross,
      v_stat_emp_ded + COALESCE(v_sync.custom_deduction_total, 0) + COALESCE(v_rec.manual_deduction, 0)
    );
    v_new_net := v_new_gross - v_new_deduction;

    UPDATE public.payroll_records
    SET
      base_salary = v_prorated_base,
      fixed_allowance = v_prorated_fixed,
      custom_earning_total = COALESCE(v_sync.custom_earning_total, 0),
      custom_deduction_total = COALESCE(v_sync.custom_deduction_total, 0),
      statutory_deduction_total = v_stat_emp_ded,
      tax_allowance_total = v_tax_allowance,
      bonus = v_new_bonus,
      deduction = v_new_deduction,
      gross = v_new_gross,
      net = v_new_net
    WHERE id = v_rec.id;

    INSERT INTO public.payroll_statutory_breakdowns (
      company_id, period_id, payroll_record_id, employee_id,
      prorata_factor, active_contract_days, total_period_days,
      prorated_base_salary, prorated_fixed_allowance,
      attendance_locked_period_id, post_lock_adjustments_applied,
      country_code, ter_category, tax_rate_pct, pph21_amount,
      bpjs_kes_employee, bpjs_kes_employer,
      bpjs_tk_jht_employee, bpjs_tk_jht_employer,
      bpjs_tk_jp_employee, bpjs_tk_jp_employer,
      bpjs_tk_jkk_employer, bpjs_tk_jkm_employer,
      sg_cpf_employee, sg_cpf_employer,
      total_employee_statutory, total_employer_statutory,
      calculation_snapshot
    ) VALUES (
      v_period.company_id, v_period.id, v_rec.id, v_rec.employee_id,
      v_factor, v_active_days, v_total_days,
      v_prorated_base, v_prorated_fixed,
      v_locked_period_id, v_adj_count,
      v_stat->>'country_code', NULLIF(v_stat->>'ter_category', ''), (v_stat->>'tax_rate_pct')::numeric, (v_stat->>'pph21_amount')::bigint,
      (v_stat->>'bpjs_kes_employee')::bigint, (v_stat->>'bpjs_kes_employer')::bigint,
      (v_stat->>'bpjs_tk_jht_employee')::bigint, (v_stat->>'bpjs_tk_jht_employer')::bigint,
      (v_stat->>'bpjs_tk_jp_employee')::bigint, (v_stat->>'bpjs_tk_jp_employer')::bigint,
      (v_stat->>'bpjs_tk_jkk_employer')::bigint, (v_stat->>'bpjs_tk_jkm_employer')::bigint,
      (v_stat->>'sg_cpf_employee')::bigint, (v_stat->>'sg_cpf_employer')::bigint,
      v_stat_emp_ded, (v_stat->>'total_employer_statutory')::bigint,
      jsonb_build_object(
        'prorata', v_prorata || jsonb_build_object(
          'source_base_salary', v_source_base,
          'source_fixed_allowance', v_source_fixed
        ),
        'statutory', v_stat,
        'post_lock_adjustments', jsonb_build_object(
          'count', v_adj_count,
          'total_delta_minutes', v_adj_total_minutes,
          'earning_delta', v_adj_earning_delta,
          'deduction_delta', v_adj_deduction_delta,
          'salary_basis_divisor', v_ot_divisor,
          'overtime_multiplier', v_ot_mult
        ),
        'custom_components', jsonb_build_object(
          'custom_earning_total', COALESCE(v_sync.custom_earning_total, 0),
          'taxable_custom_earning_total', COALESCE(v_sync.taxable_custom_earning_total, 0),
          'non_taxable_custom_earning_total', COALESCE(v_sync.non_taxable_custom_earning_total, 0),
          'bpjs_custom_earning_total', COALESCE(v_sync.bpjs_custom_earning_total, 0),
          'custom_deduction_total', COALESCE(v_sync.custom_deduction_total, 0),
          'taxable_gross_basis', v_taxable_gross,
          'bpjs_basis', v_bpjs_basis
        )
      )
    )
    ON CONFLICT (payroll_record_id) DO UPDATE SET
      prorata_factor = EXCLUDED.prorata_factor,
      active_contract_days = EXCLUDED.active_contract_days,
      total_period_days = EXCLUDED.total_period_days,
      prorated_base_salary = EXCLUDED.prorated_base_salary,
      prorated_fixed_allowance = EXCLUDED.prorated_fixed_allowance,
      attendance_locked_period_id = EXCLUDED.attendance_locked_period_id,
      post_lock_adjustments_applied = EXCLUDED.post_lock_adjustments_applied,
      country_code = EXCLUDED.country_code,
      ter_category = EXCLUDED.ter_category,
      tax_rate_pct = EXCLUDED.tax_rate_pct,
      pph21_amount = EXCLUDED.pph21_amount,
      bpjs_kes_employee = EXCLUDED.bpjs_kes_employee,
      bpjs_kes_employer = EXCLUDED.bpjs_kes_employer,
      bpjs_tk_jht_employee = EXCLUDED.bpjs_tk_jht_employee,
      bpjs_tk_jht_employer = EXCLUDED.bpjs_tk_jht_employer,
      bpjs_tk_jp_employee = EXCLUDED.bpjs_tk_jp_employee,
      bpjs_tk_jp_employer = EXCLUDED.bpjs_tk_jp_employer,
      bpjs_tk_jkk_employer = EXCLUDED.bpjs_tk_jkk_employer,
      bpjs_tk_jkm_employer = EXCLUDED.bpjs_tk_jkm_employer,
      sg_cpf_employee = EXCLUDED.sg_cpf_employee,
      sg_cpf_employer = EXCLUDED.sg_cpf_employer,
      total_employee_statutory = EXCLUDED.total_employee_statutory,
      total_employer_statutory = EXCLUDED.total_employer_statutory,
      calculation_snapshot = EXCLUDED.calculation_snapshot;

    v_records_computed := v_records_computed + 1;
    v_total_adj := v_total_adj + v_adj_count;
    v_total_adj_earn := v_total_adj_earn + v_adj_earning_delta;
    v_total_adj_ded := v_total_adj_ded + v_adj_deduction_delta;
    v_sum_emp_stat := v_sum_emp_stat + v_stat_emp_ded;
    v_sum_comp_stat := v_sum_comp_stat + (v_stat->>'total_employer_statutory')::bigint;
  END LOOP;

  v_calc_at := pg_catalog.now();
  UPDATE public.payroll_periods
  SET
    calculated_by = v_uid,
    calculated_at = v_calc_at,
    is_stale = false,
    stale_reason = NULL,
    stale_at = NULL
  WHERE id = v_period.id;

  RETURN jsonb_build_object(
    'period_id', v_period.id,
    'company_id', v_period.company_id,
    'records_computed', v_records_computed,
    'attendance_locked_period_id', v_locked_period_id,
    'total_post_lock_adjustments_applied', v_total_adj,
    'total_post_lock_earning_delta', v_total_adj_earn,
    'total_post_lock_deduction_delta', v_total_adj_ded,
    'total_employee_statutory', v_sum_emp_stat,
    'total_employer_statutory', v_sum_comp_stat,
    'calculated_by', v_uid,
    'calculated_at', v_calc_at,
    'is_stale', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.compute_payroll_period_statutory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_payroll_period_statutory(uuid) TO authenticated;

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
  v_uid uuid := auth.uid();
  v_lock_period_id uuid;
  v_lock_co uuid;
  v_lock_start date;
  v_rec public.payroll_records;
  v_period public.payroll_periods;
  v_inst_status text;
  v_manual_ot bigint;
  v_min_auto_bonus bigint;
  v_min_auto_ded bigint;
  v_manual_bonus bigint;
  v_manual_ded bigint;
  v_gross bigint;
  v_net bigint;
  v_updated public.payroll_records;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT pr.period_id, pp.company_id, pp.period_start
  INTO v_lock_period_id, v_lock_co, v_lock_start
  FROM public.payroll_records pr
  JOIN public.payroll_periods pp ON pp.id = pr.period_id
  WHERE pr.id = p_record_id;

  IF v_lock_period_id IS NULL THEN
    IF NOT public.has_any_operational_permission('payroll.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Record payroll tidak ditemukan.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_lock_co::text || ':' || v_lock_start::text));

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
    AND (
      public.is_current_user_super_admin()
      OR public.has_employee_permission('payroll.manage', v_rec.employee_id)
    )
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

  v_min_auto_bonus := COALESCE(v_rec.custom_earning_total, 0) + COALESCE(v_rec.tax_allowance_total, 0);
  IF p_bonus < v_min_auto_bonus THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Total bonus tidak boleh lebih kecil dari komponen pendapatan kustom & tunjangan pajak (%).', v_min_auto_bonus;
  END IF;

  v_manual_ot := p_overtime - v_rec.overtime_auto;
  v_manual_bonus := p_bonus - v_min_auto_bonus;
  v_gross := v_rec.base_salary + v_rec.fixed_allowance + v_rec.meal_total + p_overtime + p_bonus;

  v_min_auto_ded := LEAST(v_gross, COALESCE(v_rec.statutory_deduction_total, 0) + COALESCE(v_rec.custom_deduction_total, 0));
  IF p_deduction < v_min_auto_ded THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Total potongan tidak boleh lebih kecil dari potongan statutory & komponen potongan kustom (%).', v_min_auto_ded;
  END IF;

  v_manual_ded := p_deduction - v_min_auto_ded;
  v_net := v_gross - p_deduction;

  IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih (net) tidak boleh negatif.'; END IF;

  UPDATE public.payroll_records
  SET
    overtime_manual_adjustment = v_manual_ot,
    overtime = p_overtime,
    manual_bonus = v_manual_bonus,
    manual_deduction = v_manual_ded,
    bonus = p_bonus,
    deduction = p_deduction,
    gross = v_gross,
    net = v_net
  WHERE id = p_record_id
  RETURNING * INTO v_updated;

  -- Track actor who last modified draft numbers as Maker
  UPDATE public.payroll_periods
  SET
    calculated_by = v_uid,
    calculated_at = pg_catalog.now()
  WHERE id = v_period.id
    AND status = 'draft';

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_payroll_draft(uuid, bigint, bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_payroll_draft(uuid, bigint, bigint, bigint) TO authenticated;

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
  v_rec public.payroll_records;
  v_comp public.salary_components;
  v_psb public.payroll_statutory_breakdowns;
  v_sync record;
  v_stat jsonb;
  v_eff_base bigint;
  v_eff_fixed bigint;
  v_present integer;
  v_meal bigint;
  v_ot_auto bigint;
  v_total_ot bigint;
  v_taxable_gross bigint;
  v_bpjs_basis bigint;
  v_tax_allowance bigint;
  v_stat_emp_ded bigint;
  v_bonus bigint;
  v_deduction bigint;
  v_gross bigint;
  v_net bigint;
  v_final public.payroll_periods;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT pp.company_id, pp.period_start
  INTO v_lock_co, v_lock_start
  FROM public.payroll_periods pp
  WHERE pp.id = p_period_id;

  IF v_lock_co IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_lock_co::text || ':' || v_lock_start::text));

  SELECT * INTO v_period FROM public.payroll_periods pp WHERE pp.id = p_period_id FOR UPDATE;
  IF v_period.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;

  IF NOT (
    public.can_access_company(v_period.company_id)
    AND (v_engine_active OR v_period.company_id = public.current_active_company_id())
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('payroll.approve', 'company', v_period.company_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_period.status = 'finalized' THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

  -- v3.3.0 Enforcement #1: Auto-STALE Guard
  IF COALESCE(v_period.is_stale, false) THEN
    RAISE EXCEPTION 'PAYROLL_STALE: Data sumber berubah sejak perhitungan terakhir. Jalankan Hitung Ulang terlebih dahulu.';
  END IF;

  -- v3.3.0 Enforcement #2: Maker-Checker Segregation of Duties
  IF v_period.calculated_by IS NOT NULL AND v_period.calculated_by = v_uid THEN
    RAISE EXCEPTION 'MAKER_CHECKER_VIOLATION: Pemisahan tugas: penghitung payroll tidak dapat menyetujui/memfinalisasi periode yang sama. Gunakan akun Admin/Finance berizin lain.';
  END IF;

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

    SELECT * INTO v_psb FROM public.payroll_statutory_breakdowns psb
    WHERE psb.payroll_record_id = v_rec.id;

    v_eff_base := COALESCE(v_psb.prorated_base_salary, v_comp.base_salary);
    v_eff_fixed := COALESCE(v_psb.prorated_fixed_allowance, v_comp.fixed_allowance);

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

    SELECT * INTO v_sync
    FROM public.internal_sync_payroll_record_custom_components(
      v_period.company_id,
      v_period.period_start,
      v_period.period_end,
      v_rec.id,
      v_rec.employee_id,
      v_present
    );

    v_meal := v_present::bigint * v_comp.meal_rate;
    v_total_ot := v_ot_auto + v_rec.overtime_manual_adjustment;

    IF v_psb.id IS NOT NULL THEN
      v_taxable_gross :=
        v_eff_base + v_eff_fixed + v_meal + v_total_ot
        + COALESCE(v_rec.manual_bonus, 0)
        + COALESCE(v_sync.taxable_custom_earning_total, 0);
      v_bpjs_basis :=
        v_eff_base + v_eff_fixed + COALESCE(v_sync.bpjs_custom_earning_total, 0);

      v_stat := public.calculate_statutory_deductions(
        v_period.company_id,
        v_rec.employee_id,
        v_taxable_gross,
        v_bpjs_basis,
        v_period.period_start
      );
      v_tax_allowance := COALESCE((v_stat->>'tax_allowance_amount')::bigint, 0);
      v_stat_emp_ded := COALESCE((v_stat->>'total_employee_statutory')::bigint, 0);

      UPDATE public.payroll_statutory_breakdowns
      SET
        ter_category = NULLIF(v_stat->>'ter_category', ''),
        tax_rate_pct = (v_stat->>'tax_rate_pct')::numeric,
        pph21_amount = (v_stat->>'pph21_amount')::bigint,
        bpjs_kes_employee = (v_stat->>'bpjs_kes_employee')::bigint,
        bpjs_kes_employer = (v_stat->>'bpjs_kes_employer')::bigint,
        bpjs_tk_jht_employee = (v_stat->>'bpjs_tk_jht_employee')::bigint,
        bpjs_tk_jht_employer = (v_stat->>'bpjs_tk_jht_employer')::bigint,
        bpjs_tk_jp_employee = (v_stat->>'bpjs_tk_jp_employee')::bigint,
        bpjs_tk_jp_employer = (v_stat->>'bpjs_tk_jp_employer')::bigint,
        bpjs_tk_jkk_employer = (v_stat->>'bpjs_tk_jkk_employer')::bigint,
        bpjs_tk_jkm_employer = (v_stat->>'bpjs_tk_jkm_employer')::bigint,
        sg_cpf_employee = (v_stat->>'sg_cpf_employee')::bigint,
        sg_cpf_employer = (v_stat->>'sg_cpf_employer')::bigint,
        total_employee_statutory = v_stat_emp_ded,
        total_employer_statutory = (v_stat->>'total_employer_statutory')::bigint
      WHERE id = v_psb.id;
    ELSE
      v_tax_allowance := COALESCE(v_rec.tax_allowance_total, 0);
      v_stat_emp_ded := COALESCE(v_rec.statutory_deduction_total, 0);
    END IF;

    v_bonus := COALESCE(v_rec.manual_bonus, 0) + COALESCE(v_sync.custom_earning_total, 0) + v_tax_allowance;
    v_gross := v_eff_base + v_eff_fixed + v_meal + v_total_ot + v_bonus;
    v_deduction := LEAST(
      v_gross,
      v_stat_emp_ded + COALESCE(v_sync.custom_deduction_total, 0) + COALESCE(v_rec.manual_deduction, 0)
    );
    v_net := v_gross - v_deduction;

    IF v_net < 0 THEN RAISE EXCEPTION 'VALIDATION_FAILED: Gaji bersih negatif pada %.', v_rec.employee_code_snapshot; END IF;

    UPDATE public.payroll_records
    SET
      base_salary = v_eff_base,
      fixed_allowance = v_eff_fixed,
      meal_rate = v_comp.meal_rate,
      present_days = v_present,
      meal_total = v_meal,
      overtime_auto = v_ot_auto,
      overtime = v_total_ot,
      custom_earning_total = COALESCE(v_sync.custom_earning_total, 0),
      custom_deduction_total = COALESCE(v_sync.custom_deduction_total, 0),
      statutory_deduction_total = v_stat_emp_ded,
      tax_allowance_total = v_tax_allowance,
      bonus = v_bonus,
      deduction = v_deduction,
      gross = v_gross,
      net = v_net
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.payroll_periods
  SET
    status = 'finalized',
    finalized_by = v_uid,
    finalized_at = pg_catalog.now(),
    approved_by = v_uid,
    approved_at = pg_catalog.now(),
    is_stale = false,
    stale_reason = NULL,
    stale_at = NULL
  WHERE id = v_period.id
  RETURNING * INTO v_final;

  RETURN v_final;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_payroll(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_payroll(uuid) TO authenticated;

-- 4. Governance Actor Metadata RPC (for Admin Payroll & Explainable Payslip)
CREATE OR REPLACE FUNCTION public.get_payroll_period_governance_meta(p_period_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_period_ids IS NULL OR cardinality(p_period_ids) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;

  v_emp_id := public.current_employee_id();

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'period_id', pp.id,
    'status', pp.status,
    'calculated_by', pp.calculated_by,
    'calculated_at', pp.calculated_at,
    'calculated_by_name', CASE
      WHEN pp.calculated_by IS NULL THEN NULL
      ELSE COALESCE(
        (SELECT e.full_name FROM public.employees e WHERE e.profile_id = pp.calculated_by AND e.company_id = pp.company_id LIMIT 1),
        (SELECT e2.full_name FROM public.employees e2 WHERE e2.profile_id = pp.calculated_by LIMIT 1),
        'Admin HR (' || left(pp.calculated_by::text, 8) || ')'
      )
    END,
    'approved_by', COALESCE(pp.approved_by, pp.finalized_by),
    'approved_at', COALESCE(pp.approved_at, pp.finalized_at),
    'approved_by_name', CASE
      WHEN COALESCE(pp.approved_by, pp.finalized_by) IS NULL THEN NULL
      ELSE COALESCE(
        (SELECT e.full_name FROM public.employees e WHERE e.profile_id = COALESCE(pp.approved_by, pp.finalized_by) AND e.company_id = pp.company_id LIMIT 1),
        (SELECT e2.full_name FROM public.employees e2 WHERE e2.profile_id = COALESCE(pp.approved_by, pp.finalized_by) LIMIT 1),
        'Admin Approver (' || left(COALESCE(pp.approved_by, pp.finalized_by)::text, 8) || ')'
      )
    END,
    'is_stale', pp.is_stale,
    'stale_reason', pp.stale_reason,
    'stale_at', pp.stale_at
  )), '[]'::jsonb)
  INTO v_rows
  FROM public.payroll_periods pp
  WHERE pp.id = ANY(p_period_ids)
    AND public.can_access_company(pp.company_id)
    AND (
      public.is_current_user_super_admin()
      OR public.has_operational_permission('payroll.manage', 'company', pp.company_id)
      OR public.has_operational_permission('payroll.approve', 'company', pp.company_id)
      OR public.has_operational_permission('reports.view', 'company', pp.company_id)
      OR (
        pp.status = 'finalized'
        AND v_emp_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.payroll_records pr
          WHERE pr.period_id = pp.id
            AND pr.employee_id = v_emp_id
        )
      )
    );

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_payroll_period_governance_meta(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_payroll_period_governance_meta(uuid[]) TO authenticated;

-- 5. Expose updated_at on Approval Inbox, Monitoring & Manager Queues for Optimistic Locking

CREATE OR REPLACE FUNCTION public.get_my_approval_inbox()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_inst public.approval_instances;
  v_step jsonb;
  v_check record;
  v_group_total integer;
  v_req_name text;
  v_req_code text;
  v_dept_name text;
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RETURN '[]'::jsonb; END IF;

  FOR v_inst IN
    SELECT * FROM public.approval_instances
    WHERE company_id = v_company_id
      AND public.can_access_company(company_id)
      AND overall_status = 'pending'
      AND requester_profile_id <> v_uid
    ORDER BY current_step_due_at ASC NULLS LAST, created_at ASC
  LOOP
    SELECT count(*)::integer INTO v_group_total
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_inst.current_step_order;

    IF v_group_total > 1 AND EXISTS (
      SELECT 1 FROM public.approval_step_decisions d
      WHERE d.instance_id = v_inst.id
        AND d.step_order = v_inst.current_step_order
        AND d.actor_profile_id = v_uid
        AND d.action = 'approved'
        AND d.created_at >= v_inst.current_step_started_at
    ) THEN
      CONTINUE;
    END IF;

    FOR v_step IN
      SELECT s FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
      WHERE (s->>'step_order')::integer = v_inst.current_step_order
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.approval_step_decisions d
        WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order
          AND d.step_id = (v_step->>'id')::uuid AND d.action = 'approved'
          AND d.created_at >= v_inst.current_step_started_at
      ) THEN CONTINUE; END IF;

      SELECT * INTO v_check FROM public.can_profile_act_on_approval_step(v_uid, v_inst, v_step);
      IF v_check.is_allowed THEN
        v_dept_name := NULL;
        IF v_inst.requester_employee_id IS NOT NULL THEN
          SELECT e.full_name, e.employee_code INTO v_req_name, v_req_code FROM public.employees e WHERE e.id = v_inst.requester_employee_id;
        ELSE
          v_req_name := 'Periode Payroll'; v_req_code := 'PAYROLL';
        END IF;
        IF v_inst.department_id IS NOT NULL THEN
          SELECT d.name INTO v_dept_name FROM public.departments d WHERE d.id = v_inst.department_id;
        END IF;

        v_items := v_items || jsonb_build_array(jsonb_build_object(
          'instance_id', v_inst.id, 'company_id', v_inst.company_id,
          'module_type', v_inst.module_type, 'entity_id', v_inst.entity_id,
          'department_id', v_inst.department_id, 'department_name', v_dept_name,
          'workflow_code', v_inst.workflow_snapshot->>'workflow_code',
          'workflow_name', v_inst.workflow_snapshot->>'workflow_name',
          'workflow_version', v_inst.workflow_version,
          'step_id', v_step->>'id', 'step_order', v_inst.current_step_order,
          'step_name', v_step->>'step_name', 'approver_type', v_step->>'approver_type',
          'approval_mode', v_step->>'approval_mode',
          'requester_name', COALESCE(v_req_name, 'Pemohon'),
          'requester_code', COALESCE(v_req_code, '-'),
          'overall_status', v_inst.overall_status,
          'current_step_due_at', v_inst.current_step_due_at,
          'is_overdue', (v_inst.current_step_due_at IS NOT NULL AND v_inst.current_step_due_at < pg_catalog.now()),
          'escalated_count', v_inst.escalated_count,
          'via_delegation_id', v_check.via_delegation_id,
          'on_behalf_of_profile_id', v_check.on_behalf_of_profile_id,
          'created_at', v_inst.created_at,
          'updated_at', v_inst.updated_at
        ));
        EXIT;
      END IF;
    END LOOP;
  END LOOP;

  RETURN v_items;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_approval_inbox() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_approval_inbox() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_approval_monitoring_v2(
  p_module_type text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_only_overdue boolean DEFAULT false,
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
  v_company_id uuid := public.current_active_company_id();
  v_is_finance_only boolean;
  v_dept_co uuid;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT (
    public.has_operational_permission('access_control.view', 'company', v_company_id)
    OR public.has_operational_permission('leave.manage', 'company', v_company_id)
    OR public.has_operational_permission('attendance.manage', 'company', v_company_id)
    OR public.has_operational_permission('payroll.approve', 'company', v_company_id)
    OR public.has_operational_permission('reports.view', 'company', v_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_department_id IS NOT NULL THEN
    SELECT company_id INTO v_dept_co FROM public.departments WHERE id = p_department_id;
    IF v_dept_co IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  v_is_finance_only :=
    public.has_operational_permission('payroll.approve', 'company', v_company_id)
    AND NOT public.has_operational_permission('employee.view', 'company', v_company_id)
    AND NOT public.has_operational_permission('leave.manage', 'company', v_company_id)
    AND NOT public.has_operational_permission('attendance.manage', 'company', v_company_id);

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
    SELECT ai.id AS instance_id, ai.company_id, ai.module_type, ai.entity_id, ai.department_id,
           dept.name AS department_name,
           ai.workflow_snapshot->>'workflow_code' AS workflow_code, ai.workflow_snapshot->>'workflow_name' AS workflow_name,
           ai.workflow_version, ai.overall_status, ai.current_step_order, ai.current_step_started_at, ai.current_step_due_at,
           (ai.overall_status = 'pending' AND ai.current_step_due_at IS NOT NULL AND ai.current_step_due_at < pg_catalog.now()) AS is_overdue,
           ai.escalated_count, ai.last_escalated_at, ai.completed_at, ai.created_at, ai.updated_at,
           CASE WHEN v_is_finance_only AND ai.module_type = 'payroll' THEN 'Periode Payroll' ELSE COALESCE(e.full_name, 'Admin') END AS requester_name,
           CASE WHEN v_is_finance_only AND ai.module_type = 'payroll' THEN 'PAYROLL' ELSE COALESCE(e.employee_code, '-') END AS requester_code
    FROM public.approval_instances ai
    LEFT JOIN public.employees e ON e.id = ai.requester_employee_id
    LEFT JOIN public.departments dept ON dept.id = ai.department_id
    WHERE ai.company_id = v_company_id
      AND (p_module_type IS NULL OR ai.module_type = lower(pg_catalog.btrim(p_module_type)))
      AND (p_status IS NULL OR ai.overall_status = lower(pg_catalog.btrim(p_status)))
      AND (p_department_id IS NULL OR ai.department_id = p_department_id)
      AND (NOT COALESCE(p_only_overdue, false) OR (ai.overall_status = 'pending' AND ai.current_step_due_at < pg_catalog.now()))
      AND (NOT v_is_finance_only OR ai.module_type IN ('payroll', 'overtime'))
    ORDER BY (ai.overall_status = 'pending' AND ai.current_step_due_at < pg_catalog.now()) DESC, ai.created_at DESC LIMIT 200
  ) t;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_approval_monitoring_v2(text, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_approval_monitoring_v2(text, text, boolean, uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.get_manager_leave_requests();
CREATE OR REPLACE FUNCTION public.get_manager_leave_requests()
RETURNS TABLE(
  id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  leave_type text,
  start_date date,
  end_date date,
  reason text,
  evidence_path text,
  status text,
  approval_stage text,
  manager_note text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_emp_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_actor_emp_id := public.current_employee_id();
  IF v_actor_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  RETURN QUERY
  SELECT
    lr.id,
    lr.employee_id,
    e.employee_code,
    e.full_name,
    lr.leave_type,
    lr.start_date,
    lr.end_date,
    lr.reason,
    lr.evidence_path,
    lr.status,
    lr.approval_stage,
    lr.manager_note,
    lr.created_at,
    lr.updated_at
  FROM public.leave_requests lr
  JOIN public.employees e ON e.id = lr.employee_id
  WHERE lr.employee_id <> v_actor_emp_id
    AND public.can_act_as_assigned_manager('leave.approve', lr.assigned_manager_id, lr.employee_id)
  ORDER BY
    CASE WHEN lr.status = 'pending' AND lr.approval_stage = 'manager' THEN 0 ELSE 1 END,
    lr.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_manager_leave_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_manager_leave_requests() TO authenticated;

DROP FUNCTION IF EXISTS public.get_manager_overtime_requests();
CREATE OR REPLACE FUNCTION public.get_manager_overtime_requests()
RETURNS TABLE(
  id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  work_date date,
  requested_start_at timestamptz,
  requested_end_at timestamptz,
  estimated_minutes integer,
  reason text,
  status text,
  approval_stage text,
  manager_note text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  RETURN QUERY
  SELECT
    o.id, o.employee_id, e.employee_code, e.full_name,
    o.work_date, o.requested_start_at, o.requested_end_at, o.estimated_minutes,
    o.reason, o.status, o.approval_stage, o.manager_note, o.created_at, o.updated_at
  FROM public.overtime_requests o
  JOIN public.employees e ON e.id = o.employee_id
  WHERE public.can_act_as_assigned_manager('overtime.approve', o.assigned_manager_id, o.employee_id)
  ORDER BY (o.status = 'pending' AND o.approval_stage = 'manager') DESC, o.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_manager_overtime_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_manager_overtime_requests() TO authenticated;

DROP FUNCTION IF EXISTS public.get_manager_attendance_corrections();
CREATE OR REPLACE FUNCTION public.get_manager_attendance_corrections()
RETURNS TABLE(
  id uuid,
  employee_id uuid,
  employee_code text,
  full_name text,
  work_date date,
  correction_type text,
  original_check_in_at timestamptz,
  original_check_out_at timestamptz,
  proposed_check_in_at timestamptz,
  proposed_check_out_at timestamptz,
  reason text,
  evidence_path text,
  status text,
  approval_stage text,
  manager_note text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  RETURN QUERY
  SELECT
    c.id, c.employee_id, e.employee_code, e.full_name,
    c.work_date, c.correction_type,
    c.original_check_in_at, c.original_check_out_at,
    c.proposed_check_in_at, c.proposed_check_out_at,
    c.reason, c.evidence_path, c.status, c.approval_stage, c.manager_note, c.created_at, c.updated_at
  FROM public.attendance_correction_requests c
  JOIN public.employees e ON e.id = c.employee_id
  WHERE public.can_act_as_assigned_manager('attendance.approve', c.assigned_manager_id, c.employee_id)
     OR public.can_act_as_assigned_manager('attendance.manage', c.assigned_manager_id, c.employee_id)
  ORDER BY (c.status = 'pending' AND c.approval_stage = 'manager') DESC, c.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_manager_attendance_corrections() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_manager_attendance_corrections() TO authenticated;

-- 6. Optimistic Locking (p_expected_updated_at) on Approval Decision RPCs
--    Drop old overloads cleanly so PostgREST resolves a single signature unambiguously.

DROP FUNCTION IF EXISTS public.process_approval_action(uuid, text, text, uuid, text);
CREATE OR REPLACE FUNCTION public.process_approval_action(
  p_instance_id uuid,
  p_action text,
  p_note text DEFAULT NULL,
  p_step_id uuid DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS public.approval_instances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_action text := lower(pg_catalog.btrim(COALESCE(p_action, '')));
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_idem text := NULLIF(pg_catalog.btrim(COALESCE(p_idempotency_key, '')), '');
  v_inst public.approval_instances;
  v_prev_status text;
  v_actor_emp_id uuid;
  v_existing_dec public.approval_step_decisions;
  v_step jsonb;
  v_matched_step jsonb := NULL;
  v_via_del_id uuid := NULL;
  v_on_behalf uuid := NULL;
  v_del_row public.permission_delegations;
  v_check record;
  v_group_mode text := 'all';
  v_group_total integer := 0;
  v_group_approved integer := 0;
  v_next_order integer := NULL;
  v_next_sla integer := 24;
  v_first_order integer := 1;
  v_first_sla integer := 24;
  v_first_approver_type text := 'hr';
  v_period_start date;
  v_period_status text;
  v_updated public.approval_instances;
  v_dec_id uuid;
  -- Leave finalization vars
  v_lr public.leave_requests;
  v_lt public.leave_types;
  v_pol public.leave_policies;
  v_assign public.employee_leave_policies;
  v_working_days integer := 0;
  v_month_start date;
  v_period_finalized boolean := false;
  v_debit_row public.leave_balance_ledger;
  v_d date;
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_lot record;
  -- Overtime finalization vars
  v_ot public.overtime_requests;
  v_ot_pol public.overtime_policies;
  v_ot_calc record;
  -- Attendance correction finalization vars
  v_corr public.attendance_correction_requests;
  v_emp public.employees;
  v_office public.office_locations;
  v_sched public.employee_schedules;
  v_shift public.shifts;
  v_att public.attendances;
  v_new_in timestamptz;
  v_new_out timestamptz;
  v_sched_start time;
  v_sched_end time;
  v_sched_start_at timestamptz;
  v_sched_end_at timestamptz;
  v_grace integer;
  v_late_threshold timestamptz;
  v_late_secs double precision;
  v_late_mins integer := 0;
  v_raw_mins integer;
  v_break_ded integer := 0;
  v_worked_mins integer := NULL;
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
  v_prev_status := v_inst.overall_status;

  IF NOT public.can_access_company(v_inst.company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Instance persetujuan berada di luar otorisasi perusahaan Anda.';
  END IF;

  -- v3.3.0 Optimistic Locking guard: never overwrite a concurrent decision
  IF p_expected_updated_at IS NOT NULL THEN
    IF ABS(EXTRACT(EPOCH FROM (v_inst.updated_at - p_expected_updated_at))) > 0.001
       OR (v_action IN ('approved', 'rejected', 'returned') AND v_inst.overall_status <> 'pending') THEN
      RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
    END IF;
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

  PERFORM set_config('peopleinsight.approval_engine_ctx', 'active', true);

  SELECT e.id INTO v_actor_emp_id FROM public.employees e
  WHERE e.profile_id = v_uid AND e.company_id = v_inst.company_id AND e.status = 'active' LIMIT 1;

  -- CANCELLED
  IF v_action = 'cancelled' THEN
    IF v_inst.requester_profile_id <> v_uid THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF v_inst.overall_status NOT IN ('pending', 'returned') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

    UPDATE public.approval_instances SET overall_status = 'cancelled', completed_at = pg_catalog.now()
    WHERE id = v_inst.id RETURNING * INTO v_updated;

    INSERT INTO public.approval_step_decisions (
      company_id, instance_id, step_order, step_name, approver_type,
      actor_profile_id, actor_employee_id, action, previous_status, new_status, note, idempotency_key
    )
    VALUES (
      v_inst.company_id, v_inst.id, v_inst.current_step_order, 'Pembatalan Pemohon', 'requester',
      v_uid, v_actor_emp_id, 'cancelled', v_prev_status, 'cancelled', v_note, v_idem
    )
    RETURNING id INTO v_dec_id;

    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;

    PERFORM public.emit_notification(
      v_inst.company_id, v_inst.requester_profile_id, v_uid, 'approval_cancelled',
      v_inst.module_type, v_inst.entity_id, v_inst.id,
      'Pengajuan Dibatalkan', 'Pengajuan modul ' || v_inst.module_type || ' telah dibatalkan.',
      jsonb_build_object('decision_id', v_dec_id), 'dec:' || v_dec_id::text || ':req'
    );
    RETURN v_updated;
  END IF;

  -- RESUBMITTED
  IF v_action = 'resubmitted' THEN
    IF v_inst.requester_profile_id <> v_uid THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF v_inst.overall_status <> 'returned' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

    SELECT MIN((s->>'step_order')::integer) INTO v_first_order FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s;
    SELECT COALESCE((s->>'sla_hours')::integer, 24), COALESCE(s->>'approver_type', 'hr')
    INTO v_first_sla, v_first_approver_type
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_first_order LIMIT 1;

    UPDATE public.approval_instances
    SET overall_status = 'pending', current_step_order = v_first_order,
        current_step_started_at = pg_catalog.now(), current_step_due_at = pg_catalog.now() + make_interval(hours => v_first_sla)
    WHERE id = v_inst.id RETURNING * INTO v_updated;

    INSERT INTO public.approval_step_decisions (
      company_id, instance_id, step_order, step_name, approver_type,
      actor_profile_id, actor_employee_id, action, previous_status, new_status, note, idempotency_key
    )
    VALUES (
      v_inst.company_id, v_inst.id, v_first_order, 'Pengiriman Ulang Revisi', 'requester',
      v_uid, v_actor_emp_id, 'resubmitted', v_prev_status, 'pending', v_note, v_idem
    )
    RETURNING id INTO v_dec_id;

    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET status = 'pending', approval_stage = CASE WHEN v_first_approver_type = 'solid_manager' THEN 'manager' ELSE 'hr' END WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET status = 'pending', approval_stage = CASE WHEN v_first_approver_type = 'solid_manager' THEN 'manager' ELSE 'hr' END WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET status = 'pending', approval_stage = CASE WHEN v_first_approver_type = 'solid_manager' THEN 'manager' ELSE 'hr' END WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;

    PERFORM public.emit_notification(
      v_inst.company_id, v_inst.requester_profile_id, v_uid, 'approval_resubmitted',
      v_inst.module_type, v_inst.entity_id, v_inst.id,
      'Pengajuan Diajukan Ulang', 'Revisi pengajuan modul ' || v_inst.module_type || ' telah dikirim ulang untuk persetujuan.',
      jsonb_build_object('decision_id', v_dec_id), 'dec:' || v_dec_id::text || ':req'
    );
    RETURN v_updated;
  END IF;

  -- APPROVE / REJECT / RETURN
  IF v_inst.overall_status <> 'pending' THEN RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.'; END IF;
  IF v_action IN ('rejected', 'returned') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan wajib minimal 3 karakter.';
  END IF;
  IF v_uid = v_inst.requester_profile_id OR (v_inst.requester_employee_id IS NOT NULL AND v_actor_emp_id = v_inst.requester_employee_id) THEN
    RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN';
  END IF;

  SELECT count(*)::integer INTO v_group_total
  FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
  WHERE (s->>'step_order')::integer = v_inst.current_step_order;

  IF v_action = 'approved' AND v_group_total > 1 AND EXISTS (
    SELECT 1 FROM public.approval_step_decisions d
    WHERE d.instance_id = v_inst.id
      AND d.step_order = v_inst.current_step_order
      AND d.actor_profile_id = v_uid
      AND d.action = 'approved'
      AND d.created_at >= v_inst.current_step_started_at
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_APPROVAL_ACTION: Anda sudah menyetujui tahap paralel ini.';
  END IF;

  FOR v_step IN
    SELECT s FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_inst.current_step_order
      AND (p_step_id IS NULL OR (s->>'id')::uuid = p_step_id)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.approval_step_decisions d
      WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order
        AND d.step_id = (v_step->>'id')::uuid AND d.action = 'approved'
        AND d.created_at >= v_inst.current_step_started_at
    ) THEN CONTINUE; END IF;

    SELECT * INTO v_check FROM public.can_profile_act_on_approval_step(v_uid, v_inst, v_step);
    IF v_check.is_allowed THEN
      v_matched_step := v_step; v_via_del_id := v_check.via_delegation_id; v_on_behalf := v_check.on_behalf_of_profile_id; EXIT;
    END IF;
  END LOOP;

  IF v_matched_step IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_via_del_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('rbac_delegation:' || v_via_del_id::text));
    SELECT * INTO v_del_row FROM public.permission_delegations WHERE id = v_via_del_id FOR SHARE;
    IF v_del_row.id IS NULL OR v_del_row.revoked_at IS NOT NULL OR NOT (pg_catalog.now() BETWEEN v_del_row.valid_from AND v_del_row.valid_until) THEN
      RAISE EXCEPTION 'FORBIDDEN: Delegasi sudah dicabut atau kedaluwarsa.';
    END IF;
  END IF;

  -- REJECTED
  IF v_action = 'rejected' THEN
    INSERT INTO public.approval_step_decisions (
      company_id, instance_id, step_order, step_id, step_name, approver_type,
      actor_profile_id, actor_employee_id, acted_via_delegation_id, on_behalf_of_profile_id,
      action, previous_status, new_status, note, idempotency_key
    )
    VALUES (
      v_inst.company_id, v_inst.id, v_inst.current_step_order, (v_matched_step->>'id')::uuid,
      v_matched_step->>'step_name', v_matched_step->>'approver_type', v_uid, v_actor_emp_id, v_via_del_id, v_on_behalf,
      'rejected', v_prev_status, 'rejected',
      CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END, v_idem
    )
    RETURNING id INTO v_dec_id;

    UPDATE public.approval_instances SET overall_status = 'rejected', completed_at = pg_catalog.now()
    WHERE id = v_inst.id RETURNING * INTO v_updated;

    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET status = 'rejected', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = pg_catalog.now(), review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
      INSERT INTO public.leave_approval_logs (leave_request_id, actor_profile_id, actor_role_label, action, note)
      VALUES (v_inst.entity_id, v_uid, CASE WHEN v_matched_step->>'approver_type' IN ('solid_manager', 'department_head', 'specific_employee') THEN 'manager' ELSE 'hr' END, 'rejected', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET status = 'rejected', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = pg_catalog.now(), review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
      INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
      VALUES (v_inst.entity_id, v_uid, CASE WHEN v_matched_step->>'approver_type' IN ('solid_manager', 'department_head', 'specific_employee') THEN 'manager' ELSE 'hr' END, 'rejected', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET status = 'rejected', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = pg_catalog.now(), review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
      INSERT INTO public.attendance_correction_logs (correction_request_id, actor_profile_id, actor_role_label, action, note)
      VALUES (v_inst.entity_id, v_uid, CASE WHEN v_matched_step->>'approver_type' IN ('solid_manager', 'department_head', 'specific_employee') THEN 'manager' ELSE 'hr' END, 'rejected', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
    END IF;

    PERFORM public.emit_notification(
      v_inst.company_id, v_inst.requester_profile_id, v_uid, 'approval_rejected',
      v_inst.module_type, v_inst.entity_id, v_inst.id,
      'Pengajuan Ditolak', 'Pengajuan modul ' || v_inst.module_type || ' ditolak. Catatan: ' || COALESCE(v_note, '-'),
      jsonb_build_object('decision_id', v_dec_id, 'via_delegation_id', v_via_del_id), 'dec:' || v_dec_id::text || ':req'
    );
    RETURN v_updated;
  END IF;

  -- RETURNED
  IF v_action = 'returned' THEN
    INSERT INTO public.approval_step_decisions (
      company_id, instance_id, step_order, step_id, step_name, approver_type,
      actor_profile_id, actor_employee_id, acted_via_delegation_id, on_behalf_of_profile_id,
      action, previous_status, new_status, note, idempotency_key
    )
    VALUES (
      v_inst.company_id, v_inst.id, v_inst.current_step_order, (v_matched_step->>'id')::uuid,
      v_matched_step->>'step_name', v_matched_step->>'approver_type', v_uid, v_actor_emp_id, v_via_del_id, v_on_behalf,
      'returned', v_prev_status, 'returned',
      CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END, v_idem
    )
    RETURNING id INTO v_dec_id;

    UPDATE public.approval_instances SET overall_status = 'returned' WHERE id = v_inst.id RETURNING * INTO v_updated;

    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
      INSERT INTO public.leave_approval_logs (leave_request_id, actor_profile_id, actor_role_label, action, note)
      VALUES (v_inst.entity_id, v_uid, CASE WHEN v_matched_step->>'approver_type' IN ('solid_manager', 'department_head', 'specific_employee') THEN 'manager' ELSE 'hr' END, 'returned', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
      INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
      VALUES (v_inst.entity_id, v_uid, CASE WHEN v_matched_step->>'approver_type' IN ('solid_manager', 'department_head', 'specific_employee') THEN 'manager' ELSE 'hr' END, 'returned', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
      INSERT INTO public.attendance_correction_logs (correction_request_id, actor_profile_id, actor_role_label, action, note)
      VALUES (v_inst.entity_id, v_uid, CASE WHEN v_matched_step->>'approver_type' IN ('solid_manager', 'department_head', 'specific_employee') THEN 'manager' ELSE 'hr' END, 'returned', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
    END IF;

    PERFORM public.emit_notification(
      v_inst.company_id, v_inst.requester_profile_id, v_uid, 'approval_returned',
      v_inst.module_type, v_inst.entity_id, v_inst.id,
      'Pengajuan Dikembalikan untuk Revisi', 'Mohon perbaiki pengajuan ' || v_inst.module_type || '. Catatan: ' || COALESCE(v_note, '-'),
      jsonb_build_object('decision_id', v_dec_id, 'via_delegation_id', v_via_del_id), 'dec:' || v_dec_id::text || ':req'
    );
    RETURN v_updated;
  END IF;

  -- APPROVED
  v_group_mode := COALESCE(v_matched_step->>'approval_mode', 'all');
  SELECT count(DISTINCT d.step_id)::integer INTO v_group_approved
  FROM public.approval_step_decisions d
  WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order
    AND d.action = 'approved' AND d.created_at >= v_inst.current_step_started_at;

  SELECT MIN((s->>'step_order')::integer) INTO v_next_order
  FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
  WHERE (s->>'step_order')::integer > v_inst.current_step_order;

  IF NOT (v_group_mode = 'all' AND (v_group_approved + 1) < v_group_total) AND v_next_order IS NULL THEN
    INSERT INTO public.approval_step_decisions (
      company_id, instance_id, step_order, step_id, step_name, approver_type,
      actor_profile_id, actor_employee_id, acted_via_delegation_id, on_behalf_of_profile_id,
      action, previous_status, new_status, note, idempotency_key
    )
    VALUES (
      v_inst.company_id, v_inst.id, v_inst.current_step_order, (v_matched_step->>'id')::uuid,
      v_matched_step->>'step_name', v_matched_step->>'approver_type', v_uid, v_actor_emp_id, v_via_del_id, v_on_behalf,
      'approved', v_prev_status, 'approved',
      CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END, v_idem
    )
    RETURNING id INTO v_dec_id;

    UPDATE public.approval_instances SET overall_status = 'approved', completed_at = pg_catalog.now()
    WHERE id = v_inst.id RETURNING * INTO v_updated;

    IF v_inst.module_type = 'leave' THEN
      SELECT * INTO v_lr FROM public.leave_requests WHERE id = v_inst.entity_id FOR UPDATE;
      IF v_lr.id IS NOT NULL AND v_lr.status = 'pending' THEN
        FOR v_month_start IN
          SELECT DISTINCT date_trunc('month', gs)::date AS m_start
          FROM generate_series(v_lr.start_date, v_lr.end_date, interval '1 day') AS gs
          ORDER BY m_start ASC
        LOOP
          PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_inst.company_id::text || ':' || v_month_start::text));
        END LOOP;

        SELECT EXISTS(
          SELECT 1 FROM public.payroll_periods pp
          WHERE pp.company_id = v_inst.company_id AND pp.status = 'finalized'
            AND pp.period_start <= v_lr.end_date AND pp.period_end >= v_lr.start_date
        ) INTO v_period_finalized;
        IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

        SELECT * INTO v_lt FROM public.leave_types WHERE id = v_lr.leave_type_id;
        v_working_days := public.count_leave_working_days(v_lr.start_date, v_lr.end_date);

        IF v_lt.id IS NOT NULL AND v_lt.deducts_balance AND v_lr.policy_id IS NOT NULL THEN
          SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_lr.policy_id;
          IF v_pol.id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.leave_balance_ledger WHERE idempotency_key = 'deduct:' || v_lr.id::text
          ) THEN
            INSERT INTO public.leave_balance_ledger (
              company_id, employee_id, leave_type_id, policy_id, leave_request_id, entry_type,
              delta_days, effective_date, idempotency_key, payload_hash, note, created_by
            )
            VALUES (
              v_inst.company_id, v_lr.employee_id, v_lt.id, v_pol.id, v_lr.id, 'approved_deduction',
              -v_working_days, v_lr.start_date, 'deduct:' || v_lr.id::text,
              md5(v_lr.id::text || '|' || v_lr.employee_id::text || '|' || v_lt.id::text || '|' || v_working_days::text),
              'Potongan cuti disetujui via Approval Engine (' || v_working_days::text || ' hari kerja)', v_uid
            )
            RETURNING * INTO v_debit_row;

            FOR v_d IN SELECT ld FROM public.leave_working_dates(v_lr.start_date, v_lr.end_date) AS ld LOOP
              v_need := 1.00;
              FOR v_lot IN
                SELECT c.id, public.get_lot_remaining_days(c.id) AS rem
                FROM public.leave_balance_ledger c
                WHERE c.employee_id = v_lr.employee_id AND c.leave_type_id = v_lt.id
                  AND c.delta_days > 0 AND c.entry_type <> 'reversal'
                  AND c.effective_date <= v_d AND (c.expires_at IS NULL OR c.expires_at >= v_d)
                ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
              LOOP
                EXIT WHEN v_need <= 0;
                IF v_lot.rem > 0 THEN
                  v_take := LEAST(v_need, v_lot.rem);
                  INSERT INTO public.leave_balance_allocations (
                    employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
                  ) VALUES (v_lr.employee_id, v_lt.id, v_debit_row.id, v_lot.id, v_d, v_take);
                  v_need := v_need - v_take;
                END IF;
              END LOOP;
              IF v_need > 0 THEN RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE'; END IF;
            END LOOP;
          END IF;
        END IF;

        UPDATE public.leave_requests
        SET status = 'approved', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = pg_catalog.now(),
            review_note = COALESCE(v_note, review_note),
            deducted_working_days = CASE WHEN COALESCE(v_lt.deducts_balance, false) THEN v_working_days ELSE NULL END
        WHERE id = v_lr.id;

        INSERT INTO public.leave_approval_logs (leave_request_id, actor_profile_id, actor_role_label, action, note)
        VALUES (v_lr.id, v_uid, 'hr', 'approved', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
      END IF;

    ELSIF v_inst.module_type = 'overtime' THEN
      SELECT * INTO v_ot FROM public.overtime_requests WHERE id = v_inst.entity_id FOR UPDATE;
      IF v_ot.id IS NOT NULL AND v_ot.status = 'pending' THEN
        v_month_start := date_trunc('month', v_ot.work_date)::date;
        PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_inst.company_id::text || ':' || v_month_start::text));
        SELECT EXISTS(
          SELECT 1 FROM public.payroll_periods pp
          WHERE pp.company_id = v_inst.company_id AND pp.status = 'finalized'
            AND v_ot.work_date BETWEEN pp.period_start AND pp.period_end
        ) INTO v_period_finalized;
        IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

        SELECT * INTO v_ot_pol FROM public.overtime_policies
        WHERE company_id = v_inst.company_id AND is_active = true ORDER BY created_at DESC LIMIT 1;

        IF v_ot_pol.id IS NOT NULL THEN
          SELECT * INTO v_ot_calc FROM public.compute_verified_overtime(v_ot, v_ot_pol);
        END IF;

        UPDATE public.overtime_requests
        SET status = 'approved', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = pg_catalog.now(),
            review_note = COALESCE(v_note, review_note),
            policy_id = COALESCE(v_ot_pol.id, policy_id),
            attendance_id = COALESCE(v_ot_calc.attendance_id, attendance_id),
            is_holiday_rate = COALESCE(v_ot_calc.is_holiday_rate, is_holiday_rate),
            actual_verified_minutes = CASE WHEN v_ot_calc.approved_minutes > 0 THEN v_ot_calc.raw_verified_minutes ELSE actual_verified_minutes END,
            approved_minutes = CASE WHEN v_ot_calc.approved_minutes > 0 THEN v_ot_calc.approved_minutes ELSE COALESCE(approved_minutes, estimated_minutes) END,
            hourly_rate_snapshot = COALESCE(v_ot_calc.hourly_rate_snapshot, hourly_rate_snapshot),
            calculated_amount = CASE WHEN v_ot_calc.approved_minutes > 0 THEN v_ot_calc.calculated_amount ELSE COALESCE(calculated_amount, 0) END
        WHERE id = v_ot.id;

        INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
        VALUES (v_ot.id, v_uid, 'hr', 'approved', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
      END IF;

    ELSIF v_inst.module_type = 'attendance_correction' THEN
      SELECT * INTO v_corr FROM public.attendance_correction_requests WHERE id = v_inst.entity_id FOR UPDATE;
      IF v_corr.id IS NOT NULL AND v_corr.status = 'pending' AND v_corr.applied_at IS NULL THEN
        SELECT * INTO v_emp FROM public.employees WHERE id = v_corr.employee_id;
        v_month_start := date_trunc('month', v_corr.work_date)::date;
        PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_inst.company_id::text || ':' || v_month_start::text));
        SELECT EXISTS(
          SELECT 1 FROM public.payroll_periods pp
          WHERE pp.company_id = v_inst.company_id AND pp.status = 'finalized'
            AND v_corr.work_date BETWEEN pp.period_start AND pp.period_end
        ) INTO v_period_finalized;
        IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

        SELECT * INTO v_office FROM public.office_locations WHERE company_id = v_emp.company_id AND is_active = true LIMIT 1;
        SELECT * INTO v_sched FROM public.employee_schedules es WHERE es.employee_id = v_corr.employee_id AND es.work_date = v_corr.work_date LIMIT 1;
        IF v_sched.id IS NOT NULL THEN
          SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_sched.shift_id;
          v_sched_start := v_shift.start_time; v_sched_end := v_shift.end_time;
          v_sched_start_at := v_sched.scheduled_start_at; v_sched_end_at := v_sched.scheduled_end_at;
          v_grace := v_shift.grace_minutes;
          v_late_threshold := v_sched_start_at + make_interval(mins => (v_shift.flex_window_minutes + v_grace));
        ELSIF v_office.id IS NOT NULL THEN
          v_sched_start := v_office.work_start; v_sched_end := v_office.work_end;
          SELECT w.start_at, w.end_at INTO v_sched_start_at, v_sched_end_at
          FROM public.compute_shift_window_wita(v_corr.work_date, v_office.work_start, v_office.work_end, v_office.work_end <= v_office.work_start) w;
          v_grace := v_office.late_grace_minutes;
          v_late_threshold := v_sched_start_at + make_interval(mins => v_grace);
        END IF;

        SELECT * INTO v_att FROM public.attendances a WHERE a.employee_id = v_corr.employee_id AND a.work_date = v_corr.work_date FOR UPDATE;
        v_new_in := COALESCE(v_corr.proposed_check_in_at, v_att.check_in_at);
        v_new_out := COALESCE(v_corr.proposed_check_out_at, v_att.check_out_at);

        IF v_new_in IS NOT NULL AND v_office.id IS NOT NULL THEN
          IF v_late_threshold IS NOT NULL THEN
            v_late_secs := EXTRACT(EPOCH FROM (v_new_in - v_late_threshold));
            IF v_late_secs > 0 THEN v_late_mins := CEIL(v_late_secs / 60.0)::integer; END IF;
          END IF;
          IF v_new_out IS NOT NULL AND v_new_out >= v_new_in THEN
            v_raw_mins := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_new_out - v_new_in)) / 60.0)::integer);
            IF v_shift.id IS NOT NULL AND NOT v_shift.break_is_paid AND v_raw_mins >= v_shift.break_minutes THEN v_break_ded := v_shift.break_minutes; END IF;
            v_worked_mins := GREATEST(0, v_raw_mins - v_break_ded);
          END IF;

          IF v_att.id IS NULL THEN
            INSERT INTO public.attendances (
              company_id, employee_id, work_date, office_id, department_id,
              check_in_at, check_out_at, scheduled_start, scheduled_end, grace_minutes, late_minutes,
              schedule_id, shift_id, scheduled_start_at, scheduled_end_at, worked_minutes, is_corrected, last_correction_id
            ) VALUES (
              v_emp.company_id, v_corr.employee_id, v_corr.work_date, v_office.id, v_emp.department_id,
              v_new_in, v_new_out, v_sched_start, v_sched_end, v_grace, v_late_mins,
              v_sched.id, v_shift.id, v_sched_start_at, v_sched_end_at, v_worked_mins, true, v_corr.id
            ) RETURNING * INTO v_att;
          ELSE
            UPDATE public.attendances
            SET check_in_at = v_new_in, check_out_at = v_new_out, late_minutes = v_late_mins,
                worked_minutes = v_worked_mins, is_corrected = true, last_correction_id = v_corr.id
            WHERE id = v_att.id;
          END IF;
        END IF;

        UPDATE public.attendance_correction_requests
        SET attendance_id = COALESCE(v_att.id, attendance_id), status = 'approved', approval_stage = 'completed',
            reviewed_by = v_uid, reviewed_at = pg_catalog.now(), review_note = COALESCE(v_note, review_note), applied_at = pg_catalog.now()
        WHERE id = v_corr.id;

        INSERT INTO public.attendance_correction_logs (
          correction_request_id, actor_profile_id, actor_role_label, action,
          before_check_in_at, before_check_out_at, after_check_in_at, after_check_out_at, note
        ) VALUES (
          v_corr.id, v_uid, 'hr', 'applied',
          v_corr.original_check_in_at, v_corr.original_check_out_at, v_new_in, v_new_out,
          CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END
        );
      END IF;

    ELSIF v_inst.module_type = 'payroll' THEN
      PERFORM public.finalize_payroll(v_inst.entity_id);
    END IF;

    PERFORM public.emit_notification(
      v_inst.company_id, v_inst.requester_profile_id, v_uid, 'approval_approved',
      v_inst.module_type, v_inst.entity_id, v_inst.id,
      'Pengajuan Disetujui Final', 'Pengajuan modul ' || v_inst.module_type || ' telah disetujui penuh.',
      jsonb_build_object('decision_id', v_dec_id, 'via_delegation_id', v_via_del_id), 'dec:' || v_dec_id::text || ':req'
    );
    RETURN v_updated;
  END IF;

  -- INTERMEDIATE APPROVAL
  INSERT INTO public.approval_step_decisions (
    company_id, instance_id, step_order, step_id, step_name, approver_type,
    actor_profile_id, actor_employee_id, acted_via_delegation_id, on_behalf_of_profile_id,
    action, previous_status, new_status, note, idempotency_key
  )
  VALUES (
    v_inst.company_id, v_inst.id, v_inst.current_step_order, (v_matched_step->>'id')::uuid,
    v_matched_step->>'step_name', v_matched_step->>'approver_type', v_uid, v_actor_emp_id, v_via_del_id, v_on_behalf,
    'approved', v_prev_status, 'pending',
    CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END, v_idem
  )
  RETURNING id INTO v_dec_id;

  IF v_group_mode = 'all' AND (v_group_approved + 1) < v_group_total THEN
    PERFORM public.emit_notification(
      v_inst.company_id, v_inst.requester_profile_id, v_uid, 'approval_approved',
      v_inst.module_type, v_inst.entity_id, v_inst.id,
      'Persetujuan Parsial Tahap ' || v_inst.current_step_order::text,
      'Satu cabang paralel telah disetujui; menunggu persetujuan cabang lainnya.',
      jsonb_build_object('decision_id', v_dec_id, 'step_order', v_inst.current_step_order), 'dec:' || v_dec_id::text || ':req'
    );
    RETURN v_inst;
  END IF;

  SELECT COALESCE((s->>'sla_hours')::integer, 24) INTO v_next_sla
  FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
  WHERE (s->>'step_order')::integer = v_next_order LIMIT 1;

  UPDATE public.approval_instances
  SET current_step_order = v_next_order, current_step_started_at = pg_catalog.now(),
      current_step_due_at = pg_catalog.now() + make_interval(hours => v_next_sla)
  WHERE id = v_inst.id RETURNING * INTO v_updated;

  IF v_inst.module_type = 'leave' THEN UPDATE public.leave_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'overtime' THEN UPDATE public.overtime_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'attendance_correction' THEN UPDATE public.attendance_correction_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
  END IF;

  PERFORM public.emit_notification(
    v_inst.company_id, v_inst.requester_profile_id, v_uid, 'approval_approved',
    v_inst.module_type, v_inst.entity_id, v_inst.id,
    'Tahap ' || v_inst.current_step_order::text || ' Disetujui',
    'Pengajuan modul ' || v_inst.module_type || ' berlanjut ke tahap ' || v_next_order::text || '.',
    jsonb_build_object('decision_id', v_dec_id, 'next_step_order', v_next_order), 'dec:' || v_dec_id::text || ':req'
  );
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.process_approval_action(uuid, text, text, uuid, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_approval_action(uuid, text, text, uuid, text, timestamptz) TO authenticated;

-- 6b. review_leave_request + manager_review_leave_request
DROP FUNCTION IF EXISTS public.review_leave_request(uuid, text, text);
CREATE OR REPLACE FUNCTION public.review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_note text DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(pg_catalog.btrim(COALESCE(p_decision, '')));
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_existing public.leave_requests;
  v_emp_company_id uuid;
  v_lt public.leave_types;
  v_pol public.leave_policies;
  v_assign public.employee_leave_policies;
  v_row public.leave_requests;
  v_period_finalized boolean := false;
  v_month_start date;
  v_working_days integer := 0;
  v_debit_row public.leave_balance_ledger;
  v_idem text;
  v_hash text;
  v_d date;
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_lot record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    IF NOT public.has_any_operational_permission('leave.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_existing.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Self-approval dilarang.';
  END IF;
  IF NOT (
    public.has_employee_permission('leave.approve', v_existing.employee_id)
    AND public.has_employee_permission('leave.manage', v_existing.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;

  IF p_expected_updated_at IS NOT NULL THEN
    IF ABS(EXTRACT(EPOCH FROM (v_existing.updated_at - p_expected_updated_at))) > 0.001
       OR v_existing.status <> 'pending'
       OR v_existing.approval_stage <> 'hr' THEN
      RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
    END IF;
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN
    RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
  END IF;

  SELECT e.company_id INTO v_emp_company_id
  FROM public.employees e
  WHERE e.id = v_existing.employee_id;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  IF v_decision = 'approved' THEN
    FOR v_month_start IN
      SELECT DISTINCT date_trunc('month', d)::date AS m_start
      FROM generate_series(v_existing.start_date, v_existing.end_date, interval '1 day') AS d
      ORDER BY m_start ASC
    LOOP
      PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp_company_id::text || ':' || v_month_start::text));
    END LOOP;

    IF EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.employee_id = v_existing.employee_id
        AND lr.id <> v_existing.id
        AND lr.status = 'approved'
        AND lr.start_date <= v_existing.end_date
        AND lr.end_date >= v_existing.start_date
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.attendances a
      WHERE a.employee_id = v_existing.employee_id
        AND a.work_date IN (SELECT public.leave_working_dates(v_existing.start_date, v_existing.end_date))
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    IF to_regclass('public.payroll_periods') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE company_id = $1 AND status = ''finalized'' AND period_start <= $2 AND period_end >= $3)'
      INTO v_period_finalized
      USING v_emp_company_id, v_existing.end_date, v_existing.start_date;

      IF v_period_finalized THEN
        RAISE EXCEPTION 'PERIOD_FINALIZED';
      END IF;
    END IF;

    SELECT * INTO v_lt FROM public.leave_types WHERE id = v_existing.leave_type_id;
    v_working_days := public.count_leave_working_days(v_existing.start_date, v_existing.end_date);

    IF v_lt.deducts_balance THEN
      IF v_existing.policy_id IS NULL THEN
        RAISE EXCEPTION 'POLICY_SNAPSHOT_REQUIRED: Pengajuan legacy belum memiliki snapshot kebijakan cuti.';
      END IF;

      SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_existing.policy_id;
      IF v_pol.id IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Snapshot kebijakan cuti tidak ditemukan.';
      END IF;

      IF v_existing.start_date < v_pol.effective_from
         OR (v_pol.effective_to IS NOT NULL AND v_existing.end_date > v_pol.effective_to) THEN
        RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku kebijakan.';
      END IF;

      IF v_existing.employee_leave_policy_id IS NOT NULL THEN
        SELECT * INTO v_assign FROM public.employee_leave_policies WHERE id = v_existing.employee_leave_policy_id;
        IF v_assign.id IS NULL
           OR v_existing.start_date < v_assign.effective_from
           OR (v_assign.effective_to IS NOT NULL AND v_existing.end_date > v_assign.effective_to) THEN
          RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan kebijakan.';
        END IF;
      END IF;

      v_idem := 'deduct:' || v_existing.id::text;
      v_hash := md5(v_existing.id::text || '|' || v_existing.employee_id::text || '|' || v_lt.id::text || '|' || v_working_days::text);

      IF NOT EXISTS (SELECT 1 FROM public.leave_balance_ledger WHERE idempotency_key = v_idem) THEN
        INSERT INTO public.leave_balance_ledger (
          company_id, employee_id, leave_type_id, policy_id, leave_request_id, entry_type,
          delta_days, effective_date, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_emp_company_id, v_existing.employee_id, v_lt.id, v_pol.id, v_existing.id, 'approved_deduction',
          -v_working_days, v_existing.start_date, v_idem, v_hash,
          'Potongan cuti disetujui HR (' || v_working_days::text || ' hari kerja)', v_uid
        )
        RETURNING * INTO v_debit_row;

        FOR v_d IN
          SELECT d FROM public.leave_working_dates(v_existing.start_date, v_existing.end_date) AS d
        LOOP
          v_need := 1.00;
          FOR v_lot IN
            SELECT c.id, public.get_lot_remaining_days(c.id) AS rem
            FROM public.leave_balance_ledger c
            WHERE c.employee_id = v_existing.employee_id
              AND c.leave_type_id = v_lt.id
              AND c.delta_days > 0
              AND c.entry_type <> 'reversal'
              AND c.effective_date <= v_d
              AND (c.expires_at IS NULL OR c.expires_at >= v_d)
            ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
          LOOP
            EXIT WHEN v_need <= 0;
            IF v_lot.rem > 0 THEN
              v_take := LEAST(v_need, v_lot.rem);
              INSERT INTO public.leave_balance_allocations (
                employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
              )
              VALUES (
                v_existing.employee_id, v_lt.id, v_debit_row.id, v_lot.id, v_d, v_take
              );
              v_need := v_need - v_take;
            END IF;
          END LOOP;

          IF v_need > 0 THEN
            RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
          END IF;
        END LOOP;
      END IF;
    END IF;
  END IF;

  UPDATE public.leave_requests
  SET
    status = v_decision,
    approval_stage = 'completed',
    reviewed_by = v_uid,
    reviewed_at = pg_catalog.now(),
    review_note = v_note,
    deducted_working_days = CASE WHEN v_decision = 'approved' AND v_lt.deducts_balance THEN v_working_days ELSE NULL END
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'hr', v_decision, v_note
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.review_leave_request(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_leave_request(uuid, text, text, timestamptz) TO authenticated;

DROP FUNCTION IF EXISTS public.manager_review_leave_request(uuid, text, text);
CREATE OR REPLACE FUNCTION public.manager_review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_note text DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_emp_id uuid;
  v_decision text := lower(pg_catalog.btrim(COALESCE(p_decision, '')));
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_log_note text;
  v_existing public.leave_requests;
  v_next_status text;
  v_next_stage text;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_actor_emp_id := public.current_employee_id();
  IF v_actor_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_decision NOT IN ('approved', 'rejected', 'returned') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan atasan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('rejected', 'returned') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter saat menolak atau mengembalikan.';
  END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;

  IF v_existing.employee_id = v_actor_emp_id
     OR NOT public.can_act_as_assigned_manager('leave.approve', v_existing.assigned_manager_id, v_existing.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_expected_updated_at IS NOT NULL THEN
    IF ABS(EXTRACT(EPOCH FROM (v_existing.updated_at - p_expected_updated_at))) > 0.001
       OR v_existing.status <> 'pending'
       OR v_existing.approval_stage <> 'manager' THEN
      RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
    END IF;
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN
    RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  IF v_decision = 'approved' THEN
    v_next_status := 'pending';
    v_next_stage := 'hr';
  ELSIF v_decision = 'returned' THEN
    v_next_status := 'pending';
    v_next_stage := 'returned';
  ELSE
    v_next_status := 'rejected';
    v_next_stage := 'completed';
  END IF;

  UPDATE public.leave_requests
  SET
    status = v_next_status,
    approval_stage = v_next_stage,
    manager_reviewed_by = v_uid,
    manager_reviewed_at = pg_catalog.now(),
    manager_note = v_note
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  v_log_note := CASE
    WHEN v_actor_emp_id IS DISTINCT FROM v_existing.assigned_manager_id THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]')
    ELSE v_note
  END;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'manager', v_decision, v_log_note
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.manager_review_leave_request(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_review_leave_request(uuid, text, text, timestamptz) TO authenticated;

-- 6c. review_overtime_request + manager_review_overtime_request
DROP FUNCTION IF EXISTS public.review_overtime_request(uuid, text, text);
CREATE OR REPLACE FUNCTION public.review_overtime_request(
  p_overtime_id uuid,
  p_decision text,
  p_note text DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(pg_catalog.btrim(COALESCE(p_decision, '')));
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_existing public.overtime_requests;
  v_emp_company_id uuid;
  v_pol public.overtime_policies;
  v_calc record;
  v_month_start date;
  v_period_finalized boolean := false;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    IF NOT public.has_any_operational_permission('overtime.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_existing.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Self-approval dilarang.';
  END IF;

  IF NOT (
    public.has_employee_permission('overtime.approve', v_existing.employee_id)
    AND (
      public.has_employee_permission('attendance.manage', v_existing.employee_id)
      OR public.has_employee_permission('payroll.manage', v_existing.employee_id)
      OR public.has_employee_permission('payroll.approve', v_existing.employee_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;

  IF p_expected_updated_at IS NOT NULL THEN
    IF ABS(EXTRACT(EPOCH FROM (v_existing.updated_at - p_expected_updated_at))) > 0.001
       OR v_existing.status <> 'pending'
       OR v_existing.approval_stage <> 'hr' THEN
      RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
    END IF;
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN
    RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
  END IF;

  SELECT e.company_id INTO v_emp_company_id
  FROM public.employees e
  WHERE e.id = v_existing.employee_id;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));
  v_month_start := date_trunc('month', v_existing.work_date)::date;
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp_company_id::text || ':' || v_month_start::text));

  IF v_decision = 'approved' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.company_id = v_emp_company_id
        AND pp.status = 'finalized'
        AND v_existing.work_date BETWEEN pp.period_start AND pp.period_end
    ) INTO v_period_finalized;
    IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

    SELECT * INTO v_pol
    FROM public.overtime_policies
    WHERE company_id = v_emp_company_id
      AND is_active = true
    ORDER BY created_at DESC
    LIMIT 1;
    IF v_pol.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan lembur aktif belum tersedia.'; END IF;

    SELECT * INTO v_calc FROM public.compute_verified_overtime(v_existing, v_pol);
    IF v_calc.approved_minutes <= 0 THEN
      RAISE EXCEPTION 'OVERTIME_UNVERIFIED: Durasi lembur terverifikasi 0 menit (tidak memenuhi durasi minimum atau tidak ada jam lembur aktual).';
    END IF;

    UPDATE public.overtime_requests
    SET
      status = 'approved',
      approval_stage = 'completed',
      reviewed_by = v_uid,
      reviewed_at = pg_catalog.now(),
      review_note = v_note,
      policy_id = v_pol.id,
      attendance_id = v_calc.attendance_id,
      is_holiday_rate = v_calc.is_holiday_rate,
      actual_verified_minutes = v_calc.raw_verified_minutes,
      approved_minutes = v_calc.approved_minutes,
      hourly_rate_snapshot = v_calc.hourly_rate_snapshot,
      calculated_amount = v_calc.calculated_amount
    WHERE id = p_overtime_id
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.overtime_requests
    SET
      status = 'rejected',
      approval_stage = 'completed',
      reviewed_by = v_uid,
      reviewed_at = pg_catalog.now(),
      review_note = v_note
    WHERE id = p_overtime_id
    RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'hr', v_decision, v_note);

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.review_overtime_request(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_overtime_request(uuid, text, text, timestamptz) TO authenticated;

DROP FUNCTION IF EXISTS public.manager_review_overtime_request(uuid, text, text);
CREATE OR REPLACE FUNCTION public.manager_review_overtime_request(
  p_overtime_id uuid,
  p_decision text,
  p_note text DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_emp_id uuid;
  v_decision text := lower(pg_catalog.btrim(COALESCE(p_decision, '')));
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_log_note text;
  v_existing public.overtime_requests;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_actor_emp_id := public.current_employee_id();

  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.'; END IF;
  IF v_existing.employee_id = v_actor_emp_id THEN RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menyetujui pengajuan sendiri.'; END IF;
  IF NOT public.can_act_as_assigned_manager('overtime.approve', v_existing.assigned_manager_id, v_existing.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_expected_updated_at IS NOT NULL THEN
    IF ABS(EXTRACT(EPOCH FROM (v_existing.updated_at - p_expected_updated_at))) > 0.001
       OR v_existing.status <> 'pending'
       OR v_existing.approval_stage <> 'manager' THEN
      RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
    END IF;
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN
    RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  UPDATE public.overtime_requests
  SET
    status = CASE WHEN v_decision = 'rejected' THEN 'rejected' ELSE 'pending' END,
    approval_stage = CASE v_decision
      WHEN 'approved' THEN 'hr'
      WHEN 'returned' THEN 'returned'
      ELSE 'completed'
    END,
    manager_reviewed_by = v_uid,
    manager_reviewed_at = pg_catalog.now(),
    manager_note = v_note
  WHERE id = p_overtime_id
  RETURNING * INTO v_row;

  v_log_note := CASE
    WHEN v_actor_emp_id IS DISTINCT FROM v_existing.assigned_manager_id THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]')
    ELSE v_note
  END;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'manager', v_decision, v_log_note);

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.manager_review_overtime_request(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_review_overtime_request(uuid, text, text, timestamptz) TO authenticated;

-- 6d. review_attendance_correction + manager_review_attendance_correction
DROP FUNCTION IF EXISTS public.review_attendance_correction(uuid, text, text);
CREATE OR REPLACE FUNCTION public.review_attendance_correction(
  p_correction_id uuid,
  p_decision text,
  p_note text DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(pg_catalog.btrim(COALESCE(p_decision, '')));
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_existing public.attendance_correction_requests;
  v_emp public.employees;
  v_office public.office_locations;
  v_sched public.employee_schedules;
  v_shift public.shifts;
  v_att public.attendances;
  v_period_finalized boolean := false;
  v_month_start date;
  v_new_in timestamptz;
  v_new_out timestamptz;
  v_sched_start time;
  v_sched_end time;
  v_sched_start_at timestamptz;
  v_sched_end_at timestamptz;
  v_grace integer;
  v_late_threshold timestamptz;
  v_late_secs double precision;
  v_late_mins integer := 0;
  v_raw_mins integer;
  v_break_ded integer := 0;
  v_worked_mins integer := NULL;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    IF NOT public.has_any_operational_permission('attendance.manage') THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.';
  END IF;

  IF public.current_employee_id() IS NOT NULL AND v_existing.employee_id = public.current_employee_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: Self-approval dilarang.';
  END IF;
  IF NOT public.has_employee_permission('attendance.manage', v_existing.employee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan wajib diisi minimal 3 karakter.';
  END IF;

  IF p_expected_updated_at IS NOT NULL THEN
    IF ABS(EXTRACT(EPOCH FROM (v_existing.updated_at - p_expected_updated_at))) > 0.001
       OR v_existing.status <> 'pending'
       OR v_existing.approval_stage <> 'hr'
       OR v_existing.applied_at IS NOT NULL THEN
      RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
    END IF;
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' OR v_existing.applied_at IS NOT NULL THEN
    RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_existing.employee_id;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));
  v_month_start := date_trunc('month', v_existing.work_date)::date;
  PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_emp.company_id::text || ':' || v_month_start::text));

  IF v_decision = 'approved' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.company_id = v_emp.company_id
        AND pp.status = 'finalized'
        AND v_existing.work_date BETWEEN pp.period_start AND pp.period_end
    ) INTO v_period_finalized;
    IF v_period_finalized THEN RAISE EXCEPTION 'PERIOD_FINALIZED'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.employee_id = v_existing.employee_id AND lr.status = 'approved'
        AND v_existing.work_date BETWEEN lr.start_date AND lr.end_date
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    SELECT * INTO v_office
    FROM public.office_locations
    WHERE company_id = v_emp.company_id
      AND is_active = true
    LIMIT 1;
    IF v_office.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Lokasi kantor aktif belum ada.'; END IF;

    SELECT * INTO v_sched FROM public.employee_schedules es
    WHERE es.employee_id = v_existing.employee_id AND es.work_date = v_existing.work_date LIMIT 1;
    IF v_sched.id IS NOT NULL THEN
      IF v_sched.is_day_off THEN RAISE EXCEPTION 'DAY_OFF_SCHEDULED'; END IF;
      SELECT * INTO v_shift FROM public.shifts s WHERE s.id = v_sched.shift_id;
      v_sched_start := v_shift.start_time;
      v_sched_end := v_shift.end_time;
      v_sched_start_at := v_sched.scheduled_start_at;
      v_sched_end_at := v_sched.scheduled_end_at;
      v_grace := v_shift.grace_minutes;
      v_late_threshold := v_sched_start_at + make_interval(mins => (v_shift.flex_window_minutes + v_grace));
    ELSE
      IF EXTRACT(ISODOW FROM v_existing.work_date) NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'NOT_WORKDAY';
      END IF;
      v_sched_start := v_office.work_start;
      v_sched_end := v_office.work_end;
      SELECT w.start_at, w.end_at INTO v_sched_start_at, v_sched_end_at
      FROM public.compute_shift_window_wita(v_existing.work_date, v_office.work_start, v_office.work_end, v_office.work_end <= v_office.work_start) w;
      v_grace := v_office.late_grace_minutes;
      v_late_threshold := v_sched_start_at + make_interval(mins => v_grace);
    END IF;

    SELECT * INTO v_att FROM public.attendances a
    WHERE a.employee_id = v_existing.employee_id AND a.work_date = v_existing.work_date
    FOR UPDATE;

    v_new_in := COALESCE(v_existing.proposed_check_in_at, v_att.check_in_at);
    v_new_out := COALESCE(v_existing.proposed_check_out_at, v_att.check_out_at);

    IF v_new_in IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Waktu check-in hasil koreksi tidak tersedia.';
    END IF;
    IF v_new_out IS NOT NULL AND v_new_out < v_new_in THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jam pulang lebih awal dari jam masuk.';
    END IF;

    v_late_secs := EXTRACT(EPOCH FROM (v_new_in - v_late_threshold));
    IF v_late_secs > 0 THEN
      v_late_mins := CEIL(v_late_secs / 60.0)::integer;
    END IF;

    IF v_new_out IS NOT NULL THEN
      v_raw_mins := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_new_out - v_new_in)) / 60.0)::integer);
      IF v_shift.id IS NOT NULL AND NOT v_shift.break_is_paid AND v_raw_mins >= v_shift.break_minutes THEN
        v_break_ded := v_shift.break_minutes;
      END IF;
      v_worked_mins := GREATEST(0, v_raw_mins - v_break_ded);
    END IF;

    IF v_att.id IS NULL THEN
      INSERT INTO public.attendances (
        company_id, employee_id, work_date, office_id, department_id,
        check_in_at, check_out_at,
        scheduled_start, scheduled_end, grace_minutes, late_minutes,
        schedule_id, shift_id, scheduled_start_at, scheduled_end_at,
        worked_minutes, is_corrected, last_correction_id
      )
      VALUES (
        v_emp.company_id, v_existing.employee_id, v_existing.work_date, v_office.id, v_emp.department_id,
        v_new_in, v_new_out,
        v_sched_start, v_sched_end, v_grace, v_late_mins,
        v_sched.id, v_shift.id, v_sched_start_at, v_sched_end_at,
        v_worked_mins, true, v_existing.id
      )
      RETURNING * INTO v_att;
    ELSE
      UPDATE public.attendances
      SET
        check_in_at = v_new_in,
        check_out_at = v_new_out,
        late_minutes = v_late_mins,
        worked_minutes = v_worked_mins,
        is_corrected = true,
        last_correction_id = v_existing.id
      WHERE id = v_att.id;
    END IF;

    UPDATE public.attendance_correction_requests
    SET
      attendance_id = v_att.id,
      status = 'approved',
      approval_stage = 'completed',
      reviewed_by = v_uid,
      reviewed_at = pg_catalog.now(),
      review_note = v_note,
      applied_at = pg_catalog.now()
    WHERE id = p_correction_id
    RETURNING * INTO v_row;

    INSERT INTO public.attendance_correction_logs (
      correction_request_id, actor_profile_id, actor_role_label, action,
      before_check_in_at, before_check_out_at, after_check_in_at, after_check_out_at, note
    )
    VALUES (
      v_row.id, v_uid, 'hr', 'applied',
      v_existing.original_check_in_at, v_existing.original_check_out_at,
      v_new_in, v_new_out, v_note
    );
  ELSE
    UPDATE public.attendance_correction_requests
    SET
      status = CASE WHEN v_decision = 'rejected' THEN 'rejected' ELSE 'pending' END,
      approval_stage = CASE WHEN v_decision = 'returned' THEN 'returned' ELSE 'completed' END,
      reviewed_by = v_uid,
      reviewed_at = pg_catalog.now(),
      review_note = v_note
    WHERE id = p_correction_id
    RETURNING * INTO v_row;

    INSERT INTO public.attendance_correction_logs (
      correction_request_id, actor_profile_id, actor_role_label, action, note
    )
    VALUES (v_row.id, v_uid, 'hr', v_decision, v_note);
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.review_attendance_correction(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_attendance_correction(uuid, text, text, timestamptz) TO authenticated;

DROP FUNCTION IF EXISTS public.manager_review_attendance_correction(uuid, text, text);
CREATE OR REPLACE FUNCTION public.manager_review_attendance_correction(
  p_correction_id uuid,
  p_decision text,
  p_note text DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_emp_id uuid;
  v_decision text := lower(pg_catalog.btrim(COALESCE(p_decision, '')));
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_log_note text;
  v_existing public.attendance_correction_requests;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_actor_emp_id := public.current_employee_id();

  IF v_decision NOT IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved, returned, atau rejected.';
  END IF;
  IF v_decision IN ('returned', 'rejected') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.'; END IF;
  IF v_existing.employee_id = v_actor_emp_id THEN RAISE EXCEPTION 'FORBIDDEN: Tidak dapat menyetujui pengajuan sendiri.'; END IF;

  IF NOT (
    public.can_act_as_assigned_manager('attendance.approve', v_existing.assigned_manager_id, v_existing.employee_id)
    OR public.can_act_as_assigned_manager('attendance.manage', v_existing.assigned_manager_id, v_existing.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_expected_updated_at IS NOT NULL THEN
    IF ABS(EXTRACT(EPOCH FROM (v_existing.updated_at - p_expected_updated_at))) > 0.001
       OR v_existing.status <> 'pending'
       OR v_existing.approval_stage <> 'manager' THEN
      RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
    END IF;
  END IF;

  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'manager' THEN
    RAISE EXCEPTION 'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  UPDATE public.attendance_correction_requests
  SET
    status = CASE WHEN v_decision = 'rejected' THEN 'rejected' ELSE 'pending' END,
    approval_stage = CASE v_decision
      WHEN 'approved' THEN 'hr'
      WHEN 'returned' THEN 'returned'
      ELSE 'completed'
    END,
    manager_reviewed_by = v_uid,
    manager_reviewed_at = pg_catalog.now(),
    manager_note = v_note
  WHERE id = p_correction_id
  RETURNING * INTO v_row;

  v_log_note := CASE
    WHEN v_actor_emp_id IS DISTINCT FROM v_existing.assigned_manager_id THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]')
    ELSE v_note
  END;

  INSERT INTO public.attendance_correction_logs (
    correction_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (v_row.id, v_uid, 'manager', v_decision, v_log_note);

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.manager_review_attendance_correction(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_review_attendance_correction(uuid, text, text, timestamptz) TO authenticated;

NOTIFY pgrst, 'reload schema';
