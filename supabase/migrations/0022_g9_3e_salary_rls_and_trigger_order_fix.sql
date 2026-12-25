-- PeopleInsight HRIS 2.0 — Migration 0022 (G9.3E Final Security & Multi-Tenant Remediation)
-- Strictly additive migration preserving 0001-0021.
-- Fixes:
--   1. DEF-G9.3-13 (P1): Restore strict salary_components RLS requiring current_active_company_id(),
--      can_access_company(company_id), and has_employee_permission('payroll.manage', employee_id) ONLY.
--      Prevents finance_approver from reading master salary_components while preserving Finance
--      approval capabilities on payroll_periods and payroll_records.
--   2. DEF-G9.3-14 (P1): Rename BEFORE INSERT/UPDATE company_id synchronization triggers to
--      trg_01_*_sync_company on 6 tables so company_id synchronization always executes
--      alphabetically BEFORE same-company validation triggers.

BEGIN;

-- ============================================================================
-- 1. DEF-G9.3-13: STRICT salary_components RLS (payroll.manage ONLY)
-- ============================================================================
DROP POLICY IF EXISTS salary_components_admin_select ON public.salary_components;
CREATE POLICY salary_components_admin_select ON public.salary_components
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_active_company_id()
    AND public.can_access_company(company_id)
    AND public.has_employee_permission('payroll.manage', employee_id)
  );

-- ============================================================================
-- 2. DEF-G9.3-14: DETERMINISTIC TRIGGER EXECUTION ORDER (trg_01_*_sync_company)
-- ============================================================================

-- 2a. branches
DROP TRIGGER IF EXISTS trg_branches_sync_active_company ON public.branches;
DROP TRIGGER IF EXISTS trg_01_branches_sync_company ON public.branches;
CREATE TRIGGER trg_01_branches_sync_company
  BEFORE INSERT ON public.branches
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_company_id_from_active_context();

-- 2b. business_units
DROP TRIGGER IF EXISTS trg_business_units_sync_active_company ON public.business_units;
DROP TRIGGER IF EXISTS trg_01_business_units_sync_company ON public.business_units;
CREATE TRIGGER trg_01_business_units_sync_company
  BEFORE INSERT ON public.business_units
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_company_id_from_active_context();

-- 2c. departments
DROP TRIGGER IF EXISTS trg_departments_sync_active_company ON public.departments;
DROP TRIGGER IF EXISTS trg_01_departments_sync_company ON public.departments;
CREATE TRIGGER trg_01_departments_sync_company
  BEFORE INSERT ON public.departments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_company_id_from_active_context();

-- 2d. employee_assignments
DROP TRIGGER IF EXISTS trg_employee_assignments_sync_emp_company ON public.employee_assignments;
DROP TRIGGER IF EXISTS trg_01_employee_assignments_sync_company ON public.employee_assignments;
CREATE TRIGGER trg_01_employee_assignments_sync_company
  BEFORE INSERT OR UPDATE OF company_id, employee_id ON public.employee_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_company_id_from_employee();

-- 2e. employee_leave_policies
DROP TRIGGER IF EXISTS trg_employee_leave_policies_sync_emp_company ON public.employee_leave_policies;
DROP TRIGGER IF EXISTS trg_01_employee_leave_policies_sync_company ON public.employee_leave_policies;
CREATE TRIGGER trg_01_employee_leave_policies_sync_company
  BEFORE INSERT OR UPDATE OF company_id, employee_id ON public.employee_leave_policies
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_company_id_from_employee();

-- 2f. job_positions
DROP TRIGGER IF EXISTS trg_job_positions_sync_active_company ON public.job_positions;
DROP TRIGGER IF EXISTS trg_01_job_positions_sync_company ON public.job_positions;
CREATE TRIGGER trg_01_job_positions_sync_company
  BEFORE INSERT ON public.job_positions
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_company_id_from_active_context();

COMMIT;
