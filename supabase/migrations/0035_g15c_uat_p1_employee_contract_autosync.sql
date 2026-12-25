-- =============================================================================
-- Migration 0035: G15-C UAT P1 Bugfix (DEF-G15C-01) — Auto-Provision Person &
--                 Initial Effective-Dated Contract on New Employee Onboarding
-- =============================================================================
-- Root Cause (found during G15-C UAT-01 / UAT-04):
--   Migration 0030 backfilled persons & employee_contracts for pre-existing
--   employees, but newly created employees via admin_upsert_employee remained
--   with person_id = NULL and 0 employee_contracts rows, causing omission from
--   get_group_workforce_headcount() and closed_contracts_count = 0 on offboard.
--
-- Fix (strictly bugfix, no new tables/features, 0001-0034 untouched):
--   Add AFTER INSERT trigger on public.employees (SECURITY DEFINER,
--   SET search_path = '') to ensure a person row and initial effective-dated
--   employee_contracts row are atomically provisioned when an employee is
--   onboarded.
--
-- Rollback notes:
--   1. DROP TRIGGER IF EXISTS trg_employees_auto_person_contract ON public.employees;
--   2. DROP FUNCTION IF EXISTS public.auto_provision_employee_person_contract();
-- =============================================================================

CREATE OR REPLACE FUNCTION public.auto_provision_employee_person_contract()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_group_id uuid;
  v_person_id uuid := NEW.person_id;
  v_contract_type text;
  v_valid_to date;
BEGIN
  SELECT c.group_id INTO v_group_id
  FROM public.companies c
  WHERE c.id = NEW.company_id;

  IF v_group_id IS NULL OR v_person_id IS NOT NULL THEN
    -- Explicit person_id callers (e.g., rehire/custom contract flows) manage their own contract rows
    RETURN NEW;
  END IF;

  -- Reuse existing person by profile_id or synthetic person_code if present
  SELECT p.id INTO v_person_id
  FROM public.persons p
  WHERE p.company_id = NEW.company_id
    AND (
      (NEW.profile_id IS NOT NULL AND p.profile_id = NEW.profile_id)
      OR upper(p.person_code) = upper('PER-' || NEW.employee_code)
    )
  LIMIT 1;

  IF v_person_id IS NULL THEN
    INSERT INTO public.persons (
      company_id, group_id, person_code, full_name, profile_id, is_active
    ) VALUES (
      NEW.company_id,
      v_group_id,
      'PER-' || NEW.employee_code,
      NEW.full_name,
      NEW.profile_id,
      (NEW.status = 'active')
    )
    RETURNING id INTO v_person_id;
  END IF;

  UPDATE public.employees
  SET person_id = v_person_id
  WHERE id = NEW.id AND person_id IS NULL;

  IF NOT EXISTS (
    SELECT 1 FROM public.employee_contracts ec WHERE ec.employee_id = NEW.id
  ) THEN
    v_contract_type := CASE
      WHEN NEW.employment_type IN ('permanent', 'contract', 'intern', 'probation') THEN NEW.employment_type
      ELSE 'contract'
    END;
    v_valid_to := CASE
      WHEN NEW.end_date IS NOT NULL AND NEW.end_date > NEW.hire_date THEN NEW.end_date
      ELSE NULL
    END;

    INSERT INTO public.employee_contracts (
      company_id, person_id, employee_id, contract_number, contract_type,
      status, valid_from, valid_to, is_rehire, note, created_by
    ) VALUES (
      NEW.company_id,
      v_person_id,
      NEW.id,
      'CTR-' || NEW.employee_code || '-01',
      v_contract_type,
      CASE WHEN NEW.status = 'active' THEN 'active' ELSE 'terminated' END,
      NEW.hire_date,
      v_valid_to,
      false,
      'Auto-provisioned initial contract on employee onboarding (0035)',
      auth.uid()
    )
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employees_auto_person_contract ON public.employees;
CREATE TRIGGER trg_employees_auto_person_contract
  AFTER INSERT ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.auto_provision_employee_person_contract();
