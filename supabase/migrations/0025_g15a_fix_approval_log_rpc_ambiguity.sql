-- ============================================================================
-- Migration 0025: G15-A.1 Fix Approval Log RPC Ambiguity (DEF-G15A-03 & DEF-G15A-04)
-- ============================================================================
-- Scope:
--   1. DEF-G15A-03: public.get_attendance_correction_logs(uuid)
--      Fix SQLSTATE 42702 (column reference "id" is ambiguous against RETURNS TABLE OUT id)
--      by explicitly aliasing public.attendance_correction_requests AS acr (WHERE acr.id = p_correction_id)
--      and explicitly enforcing public.can_access_company(v_req.company_id).
--   2. DEF-G15A-04: public.get_overtime_approval_logs(uuid)
--      Fix SQLSTATE 42702 (column reference "id" is ambiguous against RETURNS TABLE OUT id)
--      by explicitly aliasing public.overtime_requests AS o (WHERE o.id = p_overtime_id)
--      and explicitly enforcing public.can_access_company(v_req.company_id).
--
-- Security & Compatibility Guarantees:
--   - Additive migration only; migrations 0001-0024 untouched.
--   - CREATE OR REPLACE FUNCTION only (no DROP FUNCTION).
--   - Exact same signatures, parameter names, RETURNS TABLE shapes, STABLE SECURITY DEFINER,
--     SET search_path = '', and EXECUTE grants preserved.
--   - Zero weakening of RLS, RBAC, delegation, or multi-company isolation.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_attendance_correction_logs(p_correction_id uuid)
RETURNS TABLE (
  id uuid,
  correction_request_id uuid,
  actor_role_label text,
  action text,
  before_check_in_at timestamptz,
  before_check_out_at timestamptz,
  after_check_in_at timestamptz,
  after_check_out_at timestamptz,
  note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid := public.current_employee_id();
  v_req public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_req
  FROM public.attendance_correction_requests acr
  WHERE acr.id = p_correction_id;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_req.company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF NOT (
    (public.is_active_employee() AND v_req.employee_id = v_emp_id)
    OR public.can_act_as_assigned_manager('attendance.approve', v_req.assigned_manager_id, v_req.employee_id)
    OR public.can_act_as_assigned_manager('attendance.manage', v_req.assigned_manager_id, v_req.employee_id)
    OR public.has_employee_permission('attendance.manage', v_req.employee_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT
    l.id, l.correction_request_id, l.actor_role_label, l.action,
    l.before_check_in_at, l.before_check_out_at,
    l.after_check_in_at, l.after_check_out_at,
    l.note, l.created_at
  FROM public.attendance_correction_logs l
  WHERE l.correction_request_id = p_correction_id
  ORDER BY l.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_attendance_correction_logs(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_attendance_correction_logs(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_overtime_approval_logs(p_overtime_id uuid)
RETURNS TABLE (
  id uuid,
  overtime_request_id uuid,
  actor_role_label text,
  action text,
  note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid := public.current_employee_id();
  v_req public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_req
  FROM public.overtime_requests o
  WHERE o.id = p_overtime_id;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.';
  END IF;

  IF NOT public.can_access_company(v_req.company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF NOT (
    (public.is_active_employee() AND v_req.employee_id = v_emp_id)
    OR public.can_act_as_assigned_manager('overtime.approve', v_req.assigned_manager_id, v_req.employee_id)
    OR (
      public.has_employee_permission('overtime.view', v_req.employee_id)
      AND (
        public.has_employee_permission('attendance.manage', v_req.employee_id)
        OR public.has_employee_permission('payroll.view', v_req.employee_id)
      )
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT l.id, l.overtime_request_id, l.actor_role_label, l.action, l.note, l.created_at
  FROM public.overtime_approval_logs l
  WHERE l.overtime_request_id = p_overtime_id
  ORDER BY l.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_overtime_approval_logs(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_overtime_approval_logs(uuid) TO authenticated;
