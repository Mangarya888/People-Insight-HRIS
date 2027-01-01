-- =============================================================================
-- Migration 0045: v3.2.0 Custom Payroll Amount Strict Guard (QA-HIGH-01)
-- Enforces strictly positive amounts (> 0) and currency-aware defensive caps
-- (IDR <= 10,000,000,000; SGD <= 1,000,000) in admin_bulk_assign_custom_payroll_component
-- with SECURITY DEFINER + SET search_path = ''.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_bulk_assign_custom_payroll_component(
  p_component_definition_id uuid,
  p_employee_ids uuid[],
  p_department_id uuid,
  p_amount bigint,
  p_effective_from date,
  p_effective_to date,
  p_target_period_start date,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid := public.current_active_company_id();
  v_caller_emp_id uuid := public.current_employee_id();
  v_currency text := 'IDR';
  v_max_amount bigint := 10000000000;
  v_def public.payroll_component_definitions;
  v_emp record;
  v_existing_id uuid;
  v_assigned integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_clean_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL
     OR NOT public.can_access_company(v_company_id)
     OR NOT (
       public.is_current_user_super_admin()
       OR public.has_operational_permission('payroll.manage', 'company', v_company_id)
       OR public.has_any_operational_permission('payroll.manage')
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(upper(c.currency), 'IDR')
  INTO v_currency
  FROM public.companies c
  WHERE c.id = v_company_id;

  v_max_amount := CASE
    WHEN v_currency = 'SGD' THEN 1000000::bigint
    ELSE 10000000000::bigint
  END;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nominal harus lebih dari 0. Gunakan komponen bertipe Potongan untuk pengurangan.';
  END IF;

  IF p_amount > v_max_amount THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nominal komponen melebihi batas maksimal untuk mata uang % (%).', v_currency, v_max_amount;
  END IF;

  IF (p_employee_ids IS NULL OR cardinality(p_employee_ids) = 0) AND p_department_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih daftar karyawan atau departemen target.';
  END IF;

  SELECT * INTO v_def
  FROM public.payroll_component_definitions
  WHERE id = p_component_definition_id;

  IF v_def.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Definisi komponen tidak ditemukan.';
  END IF;
  IF v_def.company_id IS DISTINCT FROM v_company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Definisi komponen berada di perusahaan berbeda.';
  END IF;
  IF NOT v_def.is_active THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Definisi komponen tidak aktif.';
  END IF;

  IF p_department_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.departments d WHERE d.id = p_department_id AND d.company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Departemen tidak ditemukan pada perusahaan aktif.';
    END IF;
  END IF;

  IF v_def.calc_mode = 'one_time' THEN
    IF p_target_period_start IS NULL OR EXTRACT(DAY FROM p_target_period_start) <> 1 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Komponen one_time wajib memiliki target_period_start tanggal 1 awal bulan.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.payroll_periods pp
      WHERE pp.company_id = v_company_id
        AND pp.period_start = p_target_period_start
        AND pp.status IN ('finalized', 'paid')
    ) THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED: Periode target sudah final; gunakan Revisi Terkontrol untuk koreksi pasca-finalisasi.';
    END IF;
  ELSE
    IF p_effective_from IS NULL OR (p_effective_to IS NOT NULL AND p_effective_to < p_effective_from) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Komponen recurring wajib memiliki rentang effective_from/effective_to yang valid.';
    END IF;
  END IF;

  FOR v_emp IN
    SELECT e.id
    FROM public.employees e
    LEFT JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.company_id = v_company_id
      AND e.status = 'active'
      AND COALESCE(p.role, 'employee') = 'employee'
      AND (p_employee_ids IS NULL OR cardinality(p_employee_ids) = 0 OR e.id = ANY(p_employee_ids))
      AND (p_department_id IS NULL OR e.department_id = p_department_id)
    ORDER BY e.id ASC
  LOOP
    IF v_caller_emp_id IS NOT NULL AND v_emp.id = v_caller_emp_id THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    IF NOT (
      public.is_current_user_super_admin()
      OR public.has_employee_permission('payroll.manage', v_emp.id)
    ) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    IF v_def.calc_mode = 'one_time' THEN
      SELECT ecpc.id INTO v_existing_id
      FROM public.employee_custom_payroll_components ecpc
      WHERE ecpc.company_id = v_company_id
        AND ecpc.employee_id = v_emp.id
        AND ecpc.component_definition_id = v_def.id
        AND ecpc.target_period_start = p_target_period_start
      FOR UPDATE;

      IF v_existing_id IS NULL THEN
        INSERT INTO public.employee_custom_payroll_components (
          company_id, employee_id, component_definition_id, amount,
          effective_from, effective_to, target_period_start, note
        ) VALUES (
          v_company_id, v_emp.id, v_def.id, p_amount,
          NULL, NULL, p_target_period_start, v_clean_note
        );
        v_assigned := v_assigned + 1;
      ELSE
        UPDATE public.employee_custom_payroll_components
        SET amount = p_amount, note = COALESCE(v_clean_note, note)
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    ELSE
      SELECT ecpc.id INTO v_existing_id
      FROM public.employee_custom_payroll_components ecpc
      WHERE ecpc.company_id = v_company_id
        AND ecpc.employee_id = v_emp.id
        AND ecpc.component_definition_id = v_def.id
        AND ecpc.effective_from = p_effective_from
      FOR UPDATE;

      UPDATE public.employee_custom_payroll_components
      SET effective_to = (p_effective_from - 1)
      WHERE company_id = v_company_id
        AND employee_id = v_emp.id
        AND component_definition_id = v_def.id
        AND effective_from < p_effective_from
        AND (effective_to IS NULL OR effective_to >= p_effective_from);

      IF v_existing_id IS NULL THEN
        INSERT INTO public.employee_custom_payroll_components (
          company_id, employee_id, component_definition_id, amount,
          effective_from, effective_to, target_period_start, note
        ) VALUES (
          v_company_id, v_emp.id, v_def.id, p_amount,
          p_effective_from, p_effective_to, NULL, v_clean_note
        );
        v_assigned := v_assigned + 1;
      ELSE
        UPDATE public.employee_custom_payroll_components
        SET amount = p_amount,
            effective_to = p_effective_to,
            note = COALESCE(v_clean_note, note)
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'assigned', v_assigned,
    'updated', v_updated,
    'skipped', v_skipped
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_bulk_assign_custom_payroll_component(uuid, uuid[], uuid, bigint, date, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_bulk_assign_custom_payroll_component(uuid, uuid[], uuid, bigint, date, date, date, text) TO authenticated;
