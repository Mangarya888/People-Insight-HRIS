-- ============================================================================
-- Migration 0042: v2.9.0 Wave 2 — Payroll Statutory & Bulk Attendance Import Hardening
-- Additive & backward-compatible migration (0 mutations to existing finalized
-- payroll records or existing attendance rows):
--   1. public.internal_sync_payroll_record_custom_components:
--      - Upgraded to SET search_path = '' (preserving strict internal-only grants).
--      - Preserves system-generated post-lock adjustment line items
--        (component_definition_id IS NULL) while refreshing user-assigned
--        custom payroll components, and aggregates all line items into totals
--        so finalize_payroll and update_payroll_draft keep adjustments intact.
--   2. public.compute_payroll_period_statutory:
--      - Upgraded to SET search_path = '' (SECURITY DEFINER, anon revoked,
--        authenticated granted).
--      - Fixes mid-month joiner salary_components lookup to
--        sc.effective_from <= v_period.period_end (ORDER BY effective_from DESC LIMIT 1)
--        and stores/uses authoritative unprorated source_base_salary /
--        source_fixed_allowance so re-runs are 100% idempotent and never
--        compound prorata against an already-prorated payroll_records.base_salary.
--      - Computes actual financial delta from post_lock_adjustment_queue
--        (verified columns: adjustment_type, delta_minutes) BEFORE marking
--        queued/approved rows as applied_next_period, and materializes
--        itemized POST_LOCK_ADJ_EARN / POST_LOCK_ADJ_DED line items into
--        payroll_record_line_items & payroll totals (idempotent on replay).
--   3. public.refresh_attendance_facts_for_company & public.refresh_attendance_facts_v2:
--      - Upgraded to SET search_path = '' and company-timezone-aware cutoff
--        ((now() AT TIME ZONE v_tz)::date) with explicit company_id support
--        for authorized cross-company refresh.
--   4. public.admin_import_attendances:
--      - Upgraded to SET search_path = '' (SECURITY DEFINER, anon revoked,
--        authenticated granted).
--      - Explicitly handles scheduled day off (is_day_off = true) without
--        evaluating against default office_locations hours (late_minutes = 0,
--        early_leave_minutes = 0).
--      - Rejects rows overlapping approved leave_requests for (employee_id, work_date)
--        with a clear Indonesian error in errors[].
--      - Removes overly narrow v_company_id = v_active_company_id gate on
--        fact refresh and computes today's cutoff in target company timezone v_tz
--        via (now() AT TIME ZONE v_tz)::date.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Internal Custom Component + System Adjustment Line-Item Aggregator
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.internal_sync_payroll_record_custom_components(
  p_company_id uuid,
  p_period_start date,
  p_period_end date,
  p_payroll_record_id uuid,
  p_employee_id uuid,
  p_present_days integer
)
RETURNS TABLE(
  custom_earning_total bigint,
  custom_deduction_total bigint,
  taxable_custom_earning_total bigint,
  non_taxable_custom_earning_total bigint,
  bpjs_custom_earning_total bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_earn bigint := 0;
  v_ded bigint := 0;
  v_earn_tax bigint := 0;
  v_earn_nontax bigint := 0;
  v_earn_bpjs bigint := 0;
BEGIN
  -- Refresh only definition-backed custom components; preserve system-generated
  -- post-lock adjustment line items (component_definition_id IS NULL).
  DELETE FROM public.payroll_record_line_items
  WHERE payroll_record_id = p_payroll_record_id
    AND company_id = p_company_id
    AND component_definition_id IS NOT NULL;

  WITH eligible AS (
    SELECT DISTINCT ON (pcd.id)
      pcd.id AS def_id,
      pcd.code,
      pcd.name,
      pcd.category,
      pcd.calc_mode,
      CASE WHEN pcd.category = 'earning' THEN pcd.is_taxable ELSE false END AS is_taxable,
      CASE WHEN pcd.category = 'earning' THEN pcd.is_bpjs_basis ELSE false END AS is_bpjs_basis,
      CASE
        WHEN pcd.calc_mode = 'per_attendance' THEN GREATEST(0, COALESCE(p_present_days, 0))::numeric(10,2)
        ELSE 1::numeric(10,2)
      END AS qty,
      ecpc.amount AS unit_amt,
      CASE
        WHEN pcd.calc_mode = 'per_attendance' THEN (GREATEST(0, COALESCE(p_present_days, 0))::bigint * ecpc.amount)
        ELSE ecpc.amount
      END AS total_amt
    FROM public.employee_custom_payroll_components ecpc
    JOIN public.payroll_component_definitions pcd
      ON pcd.id = ecpc.component_definition_id
     AND pcd.company_id = ecpc.company_id
    WHERE ecpc.company_id = p_company_id
      AND ecpc.employee_id = p_employee_id
      AND pcd.is_active = true
      AND (
        (pcd.calc_mode = 'one_time' AND ecpc.target_period_start = p_period_start)
        OR (
          pcd.calc_mode IN ('fixed', 'per_attendance')
          AND ecpc.effective_from <= p_period_end
          AND (ecpc.effective_to IS NULL OR ecpc.effective_to >= p_period_start)
        )
      )
    ORDER BY pcd.id, ecpc.effective_from DESC NULLS LAST, ecpc.created_at DESC
  )
  INSERT INTO public.payroll_record_line_items (
    company_id, payroll_record_id, component_definition_id,
    code, name, category, calc_mode, is_taxable, is_bpjs_basis,
    quantity, unit_amount, total_amount
  )
  SELECT
    p_company_id, p_payroll_record_id, e.def_id,
    e.code, e.name, e.category, e.calc_mode, e.is_taxable, e.is_bpjs_basis,
    e.qty, e.unit_amt, e.total_amt
  FROM eligible e
  ORDER BY e.category ASC, e.code ASC
  ON CONFLICT (payroll_record_id, code) DO UPDATE SET
    component_definition_id = EXCLUDED.component_definition_id,
    name = EXCLUDED.name,
    category = EXCLUDED.category,
    calc_mode = EXCLUDED.calc_mode,
    is_taxable = EXCLUDED.is_taxable,
    is_bpjs_basis = EXCLUDED.is_bpjs_basis,
    quantity = EXCLUDED.quantity,
    unit_amount = EXCLUDED.unit_amount,
    total_amount = EXCLUDED.total_amount;

  SELECT
    COALESCE(SUM(li.total_amount) FILTER (WHERE li.category = 'earning'), 0)::bigint,
    COALESCE(SUM(li.total_amount) FILTER (WHERE li.category = 'deduction'), 0)::bigint,
    COALESCE(SUM(li.total_amount) FILTER (WHERE li.category = 'earning' AND li.is_taxable = true), 0)::bigint,
    COALESCE(SUM(li.total_amount) FILTER (WHERE li.category = 'earning' AND li.is_taxable = false), 0)::bigint,
    COALESCE(SUM(li.total_amount) FILTER (WHERE li.category = 'earning' AND li.is_bpjs_basis = true), 0)::bigint
  INTO v_earn, v_ded, v_earn_tax, v_earn_nontax, v_earn_bpjs
  FROM public.payroll_record_line_items li
  WHERE li.payroll_record_id = p_payroll_record_id
    AND li.company_id = p_company_id;

  RETURN QUERY SELECT v_earn, v_ded, v_earn_tax, v_earn_nontax, v_earn_bpjs;
END;
$$;

REVOKE ALL ON FUNCTION public.internal_sync_payroll_record_custom_components(uuid, date, date, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Hardened compute_payroll_period_statutory (Idempotent Mid-Month Prorata
--    + Financial Impact for post_lock_adjustment_queue)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_payroll_period_statutory(p_period_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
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
BEGIN
  IF auth.uid() IS NULL THEN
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

  -- Active company overtime policy divisor & weekday first-hour multiplier for post-lock deltas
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

    -- Match mid-month joiners whose salary_components.effective_from falls within [period_start, period_end]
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

    -- Idempotent unprorated source resolution: never multiply v_factor twice against
    -- an already-prorated payroll_records.base_salary on re-runs.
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

    -- Compute actual financial impact from post_lock_adjustment_queue BEFORE marking
    -- queued/approved rows as applied_next_period (includes rows already linked to
    -- v_period.id so re-running compute_payroll_period_statutory is 100% idempotent).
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

    -- Materialize itemized post-lock adjustment line items before marking queue consumed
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

    -- Now mark eligible queued/approved adjustment rows as applied to this payroll period
    UPDATE public.post_lock_adjustment_queue q
    SET status = 'applied_next_period',
        applied_payroll_period_id = v_period.id,
        applied_at = now()
    WHERE q.company_id = v_period.company_id
      AND q.employee_id = v_rec.employee_id
      AND q.status IN ('queued', 'approved')
      AND q.applied_payroll_period_id IS NULL
      AND q.work_date <= v_period.period_end;

    -- Refresh custom payroll component line items & aggregate totals (includes POST_LOCK_ADJ_* items)
    SELECT * INTO v_sync
    FROM public.internal_sync_payroll_record_custom_components(
      v_period.company_id,
      v_period.period_start,
      v_period.period_end,
      v_rec.id,
      v_rec.employee_id,
      v_rec.present_days
    );

    -- Idempotent taxable gross & BPJS basis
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

  RETURN jsonb_build_object(
    'period_id', v_period.id,
    'company_id', v_period.company_id,
    'records_computed', v_records_computed,
    'attendance_locked_period_id', v_locked_period_id,
    'total_post_lock_adjustments_applied', v_total_adj,
    'total_post_lock_earning_delta', v_total_adj_earn,
    'total_post_lock_deduction_delta', v_total_adj_ded,
    'total_employee_statutory', v_sum_emp_stat,
    'total_employer_statutory', v_sum_comp_stat
  );
END;
$$;

REVOKE ALL ON FUNCTION public.compute_payroll_period_statutory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_payroll_period_statutory(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Company-Scoped, Timezone-Aware Attendance Facts Refresh
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_attendance_facts_for_company(
  p_company_id uuid,
  p_start_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date,
  p_mode text DEFAULT 'full'::text,
  p_retry_of_run_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := COALESCE(p_company_id, public.current_active_company_id());
  v_tz text;
  v_today date;
  v_now timestamptz := now();
  v_clock_start timestamptz := clock_timestamp();
  v_mode text := lower(trim(COALESCE(p_mode, 'full')));
  v_start date := p_start_date;
  v_end date := p_end_date;
  v_failed_run public.etl_runs;
  v_last_fact_date date;
  v_office_end time := '17:00:00'::time;
  v_rows_written integer := 0;
  v_duration_ms integer := 0;
  v_run_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT public.has_operational_permission('attendance.manage', 'company', v_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_mode NOT IN ('full', 'incremental', 'retry') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Mode ETL harus full, incremental, atau retry.';
  END IF;

  v_tz := public.get_company_timezone(v_company_id);
  v_today := (v_now AT TIME ZONE v_tz)::date;

  IF v_mode = 'retry' THEN
    IF p_retry_of_run_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: ID run yang gagal wajib diisi untuk mode retry.';
    END IF;
    SELECT * INTO v_failed_run
    FROM public.etl_runs er
    WHERE er.id = p_retry_of_run_id;
    IF v_failed_run.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Riwayat ETL tidak ditemukan.';
    END IF;
    IF v_failed_run.company_id <> v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Riwayat ETL berada di luar perusahaan aktif Anda.';
    END IF;
    IF v_failed_run.run_type <> 'attendance_facts' THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Hanya job attendance_facts yang dapat di-retry otomatis.';
    END IF;
    IF v_failed_run.status <> 'failed' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Hanya job berstatus gagal yang perlu di-retry.';
    END IF;
    v_start := COALESCE(v_start, v_failed_run.range_start, date_trunc('month', v_today)::date);
    v_end := LEAST(COALESCE(v_end, v_failed_run.range_end, v_today), v_today);
  ELSIF v_mode = 'incremental' THEN
    SELECT MAX(f.work_date) INTO v_last_fact_date
    FROM public.attendance_daily_facts f
    WHERE f.company_id = v_company_id;
    v_start := COALESCE(v_start, LEAST(COALESCE(v_last_fact_date - 7, date_trunc('month', v_today)::date), date_trunc('month', v_today)::date));
    v_end := LEAST(COALESCE(v_end, v_today), v_today);
  END IF;

  IF v_start IS NULL OR v_end IS NULL OR v_start > v_end OR v_end > v_today OR (v_end - v_start + 1) > 366 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal ETL tidak valid (maks 366 hari s.d. hari ini zona waktu perusahaan).';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('etl:attendance_facts:' || v_company_id::text));

  SELECT COALESCE(o.work_end, '17:00:00'::time) INTO v_office_end
  FROM public.office_locations o WHERE o.company_id = v_company_id AND o.is_active = true LIMIT 1;

  DELETE FROM public.attendance_daily_facts
  WHERE company_id = v_company_id AND work_date BETWEEN v_start AND v_end;

  WITH all_dates AS (
    SELECT d::date AS work_date FROM generate_series(v_start, v_end, interval '1 day') AS d
  ),
  eligible_emp_days AS (
    SELECT
      e.id AS employee_id,
      e.department_id AS current_dept_id,
      ad.work_date,
      es.shift_id,
      (es.id IS NOT NULL) AS has_schedule,
      sh.expected_work_minutes AS shift_expected_minutes,
      es.scheduled_end_at AS sched_end_at
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    CROSS JOIN all_dates ad
    LEFT JOIN public.employee_schedules es
      ON es.employee_id = e.id AND es.work_date = ad.work_date
    LEFT JOIN public.shifts sh ON sh.id = es.shift_id
    WHERE e.company_id = v_company_id
      AND COALESCE(p.role, 'employee') = 'employee'
      AND e.hire_date <= ad.work_date
      AND (e.end_date IS NULL OR e.end_date >= ad.work_date)
      AND (
        (es.id IS NOT NULL AND es.is_day_off = false)
        OR (es.id IS NULL AND EXTRACT(ISODOW FROM ad.work_date) BETWEEN 1 AND 5)
      )
  ),
  ot_daily AS (
    SELECT o.employee_id, o.work_date, COALESCE(SUM(o.approved_minutes), 0)::integer AS approved_mins
    FROM public.overtime_requests o
    WHERE o.company_id = v_company_id
      AND o.status = 'approved'
      AND o.work_date BETWEEN v_start AND v_end
    GROUP BY o.employee_id, o.work_date
  ),
  lv_approved AS (
    SELECT DISTINCT ON (l.employee_id, d.work_date)
      l.employee_id,
      d.work_date,
      l.id AS leave_id,
      l.leave_type
    FROM public.leave_requests l
    JOIN all_dates d ON d.work_date BETWEEN l.start_date AND l.end_date
    WHERE l.company_id = v_company_id
      AND l.status = 'approved'
      AND l.end_date >= v_start
      AND l.start_date <= v_end
    ORDER BY l.employee_id, d.work_date, l.created_at DESC
  )
  INSERT INTO public.attendance_daily_facts (
    company_id, employee_id, work_date, department_id, status, leave_type,
    is_late, late_minutes, is_incomplete, shift_id, is_scheduled_day,
    scheduled_minutes, actual_minutes, overtime_minutes, refreshed_at
  )
  SELECT
    v_company_id,
    eed.employee_id,
    eed.work_date,
    COALESCE(a.department_id, eed.current_dept_id),
    CASE
      WHEN a.id IS NOT NULL THEN 'present'
      WHEN lv.leave_id IS NOT NULL THEN 'leave'
      WHEN eed.work_date = v_today
        AND COALESCE(eed.sched_end_at, (eed.work_date::text || ' ' || v_office_end::text)::timestamp AT TIME ZONE v_tz) >= v_now
        THEN 'pending'
      ELSE 'absent'
    END,
    CASE WHEN a.id IS NULL AND lv.leave_id IS NOT NULL THEN lv.leave_type ELSE NULL END,
    (a.id IS NOT NULL AND a.late_minutes > 0),
    COALESCE(a.late_minutes, 0),
    (
      a.id IS NOT NULL
      AND a.check_out_at IS NULL
      AND v_now > COALESCE(a.scheduled_end_at, eed.sched_end_at, (eed.work_date::text || ' ' || a.scheduled_end::text)::timestamp AT TIME ZONE v_tz)
    ),
    eed.shift_id,
    eed.has_schedule,
    CASE WHEN eed.has_schedule THEN eed.shift_expected_minutes ELSE NULL END,
    CASE
      WHEN a.id IS NULL THEN NULL
      WHEN a.worked_minutes IS NOT NULL THEN a.worked_minutes
      WHEN a.check_out_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a.check_out_at - a.check_in_at)) / 60.0)::integer)
      ELSE NULL
    END,
    COALESCE(ot.approved_mins, 0),
    now()
  FROM eligible_emp_days eed
  LEFT JOIN public.attendances a
    ON a.employee_id = eed.employee_id AND a.work_date = eed.work_date
  LEFT JOIN lv_approved lv
    ON lv.employee_id = eed.employee_id AND lv.work_date = eed.work_date
  LEFT JOIN ot_daily ot
    ON ot.employee_id = eed.employee_id AND ot.work_date = eed.work_date;

  GET DIAGNOSTICS v_rows_written = ROW_COUNT;
  v_duration_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - v_clock_start)) * 1000)::integer);

  INSERT INTO public.etl_runs (
    company_id, run_type, execution_mode, retry_of_run_id,
    range_start, range_end, started_by, started_at, finished_at, duration_ms,
    status, rows_read, rows_written, rows_rejected
  )
  VALUES (
    v_company_id, 'attendance_facts', v_mode, p_retry_of_run_id,
    v_start, v_end, v_uid, v_clock_start, clock_timestamp(), v_duration_ms,
    'success', v_rows_written, v_rows_written, 0
  )
  RETURNING id INTO v_run_id;

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'rows_written', v_rows_written,
    'status', 'success',
    'execution_mode', v_mode,
    'duration_ms', v_duration_ms,
    'range_start', v_start,
    'range_end', v_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_attendance_facts_for_company(uuid, date, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_attendance_facts_for_company(uuid, date, date, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.refresh_attendance_facts_v2(
  p_start_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date,
  p_mode text DEFAULT 'full'::text,
  p_retry_of_run_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN public.refresh_attendance_facts_for_company(
    public.current_active_company_id(),
    p_start_date,
    p_end_date,
    p_mode,
    p_retry_of_run_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_attendance_facts_v2(date, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_attendance_facts_v2(date, date, text, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Hardened admin_import_attendances (Day-Off Handling, Approved Leave
--    Conflict Rejection, Cross-Company Fact Refresh & Company-TZ Cutoff)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_import_attendances(
  p_rows jsonb,
  p_mode text DEFAULT 'skip',
  p_company_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_active_company_id uuid := public.current_active_company_id();
  v_company_id uuid;
  v_mode text := lower(btrim(COALESCE(p_mode, 'skip')));
  v_tz text;
  v_today_local date;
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
  v_is_day_off boolean := false;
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
  v_today_local := (now() AT TIME ZONE v_tz)::date;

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
    v_is_day_off := false;
    v_sched_start_at := NULL;
    v_sched_end_at := NULL;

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

    -- 2. Resolve employee within target company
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

    -- 4. Resolve shift schedule, explicit day-off, or company office hours
    IF v_reason IS NULL THEN
      SELECT * INTO v_sched
      FROM public.employee_schedules es
      WHERE es.company_id = v_company_id
        AND es.employee_id = v_emp.id
        AND es.work_date = v_work_date
      LIMIT 1;

      v_is_day_off := (v_sched.id IS NOT NULL AND COALESCE(v_sched.is_day_off, false));

      IF v_is_day_off THEN
        -- Working on a scheduled day off: do NOT evaluate against default office_locations hours
        v_shift := NULL;
        v_sched_start := v_check_in_time;
        v_sched_end := COALESCE(v_check_out_time, v_check_in_time);
        v_is_overnight := false;
        v_grace := 0;
        v_flex := 0;
        v_sched_start_at := NULL;
        v_sched_end_at := NULL;
      ELSE
        IF v_sched.id IS NOT NULL AND v_sched.shift_id IS NOT NULL THEN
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
      END IF;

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
    IF v_is_day_off THEN
      v_late_minutes := 0;
      v_early_leave_minutes := 0;
      IF v_check_out_at IS NOT NULL THEN
        v_raw_minutes := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_check_out_at - v_check_in_at)) / 60.0)::integer);
        v_worked_minutes := v_raw_minutes;
        v_overtime_minutes := v_raw_minutes;
      END IF;
    ELSE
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
    END IF;

    v_computed_status := CASE
      WHEN v_check_out_at IS NULL THEN 'incomplete'
      WHEN v_late_minutes > 0 THEN 'late'
      ELSE 'present'
    END;

    -- 6. Lock per employee, reject approved leave conflict, then insert/update per p_mode
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

    IF EXISTS (
      SELECT 1
      FROM public.leave_requests lr
      WHERE lr.company_id = v_company_id
        AND lr.employee_id = v_emp.id
        AND lr.status = 'approved'
        AND v_work_date BETWEEN lr.start_date AND lr.end_date
    ) THEN
      v_failed_count := v_failed_count + 1;
      v_errors := v_errors || jsonb_build_object(
        'row_index', v_idx,
        'employee_code', v_emp_code,
        'work_date', v_work_date_str,
        'reason', format('Karyawan %s memiliki izin/cuti disetujui pada tanggal %s.', v_emp_code, v_work_date_str)
      );
      CONTINUE;
    END IF;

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

  -- 7. Synchronize attendance_daily_facts for target company in target company's timezone
  IF (v_inserted_count + v_updated_count) > 0 AND v_min_date IS NOT NULL THEN
    v_refresh_end := LEAST(v_max_date, v_today_local);
    v_refresh_start := GREATEST(v_min_date, v_refresh_end - 365);

    IF v_refresh_start <= v_refresh_end THEN
      PERFORM public.refresh_attendance_facts_for_company(
        v_company_id,
        v_refresh_start,
        v_refresh_end,
        'full',
        NULL
      );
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
