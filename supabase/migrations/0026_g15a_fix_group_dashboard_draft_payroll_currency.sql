-- ============================================================================
-- Migration 0026: G15-A.5 Fix Group Dashboard Draft Payroll Currency Aggregation
-- ============================================================================
-- Defect: DEF-G15A-07 (P1)
-- Target: public.get_group_dashboard(p_group_id uuid DEFAULT NULL, p_company_id uuid DEFAULT NULL)
--
-- Root Cause (0017_g14_1_tenant_isolation_hardening.sql):
--   The payroll_by_currency query performed:
--     FROM public.companies c
--     LEFT JOIN public.payroll_records pr ON pr.company_id = c.id
--     LEFT JOIN public.payroll_periods pp ON pp.id = pr.period_id AND pp.status = 'finalized'
--     WHERE ... AND (pr.id IS NULL OR pp.id IS NOT NULL)
--   When a company had payroll_records in a 'draft' period and zero 'finalized' periods,
--   pr.id IS NOT NULL AND pp.id IS NULL caused the WHERE predicate to evaluate FALSE,
--   silently dropping the entire company from GROUP BY c.currency.
--
-- Fix:
--   Replace the broken multi-table LEFT JOIN + WHERE filter with a company-scoped
--   LEFT JOIN LATERAL aggregating ONLY finalized payroll periods/records per company.
--   - Companies with no payroll, draft-only payroll, finalized (unpaid), paid, or mixed
--     draft+finalized payroll are all preserved accurately per ISO currency.
--   - Draft payroll amounts are never prematurely included in total_finalized_net.
--   - Finalized (unpaid & paid) payroll amounts are summed strictly per currency (never mixing IDR/SGD).
--   - All group/company authorization, payroll.view/payroll.approve masking, SECURITY DEFINER,
--     SET search_path = '', and GRANT/REVOKE controls remain intact without weakening.
--
-- Rules Compliance:
--   - Additive migration only; migrations 0001-0025 untouched.
--   - CREATE OR REPLACE FUNCTION only (no DROP FUNCTION).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_group_dashboard(
  p_group_id uuid DEFAULT NULL::uuid,
  p_company_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_total_companies integer := 0;
  v_total_active_employees integer := 0;
  v_pending_approvals integer := 0;
  v_company_breakdown jsonb;
  v_payroll_by_currency jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.has_any_operational_permission('reports.view')
    OR public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('payroll.approve')
    OR public.has_any_operational_permission('access_control.view')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_company_id IS NOT NULL AND NOT public.can_access_company(p_company_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Perusahaan yang diminta berada di luar otorisasi Anda.';
  END IF;

  IF p_group_id IS NOT NULL AND NOT (
    public.is_explicit_global_super_admin(v_uid)
    OR EXISTS (
      SELECT 1 FROM public.companies c WHERE c.group_id = p_group_id AND public.can_access_company(c.id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Grup perusahaan yang diminta berada di luar otorisasi Anda.';
  END IF;

  SELECT
    count(DISTINCT c.id)::integer,
    COALESCE(SUM(emp_stats.active_count), 0)::integer,
    COALESCE(SUM(app_stats.pending_count), 0)::integer,
    COALESCE(jsonb_agg(jsonb_build_object(
      'company_id', c.id,
      'company_code', c.code,
      'display_name', c.display_name,
      'currency', c.currency,
      'timezone', c.timezone,
      'active_employees', COALESCE(emp_stats.active_count, 0),
      'present_days_30d', COALESCE(att_stats.present_days, 0),
      'late_days_30d', COALESCE(att_stats.late_days, 0),
      'approved_leave_days_30d', COALESCE(lv_stats.leave_days, 0),
      'approved_overtime_hours_30d', COALESCE(ot_stats.overtime_hours, 0),
      'pending_approvals', COALESCE(app_stats.pending_count, 0),
      'finalized_payroll_net', CASE
        WHEN public.has_operational_permission('payroll.view', 'company', c.id)
          OR public.has_operational_permission('payroll.approve', 'company', c.id)
        THEN COALESCE(pay_stats.total_net, 0)
        ELSE NULL
      END
    ) ORDER BY c.display_name ASC), '[]'::jsonb)
  INTO v_total_companies, v_total_active_employees, v_pending_approvals, v_company_breakdown
  FROM public.companies c
  LEFT JOIN LATERAL (SELECT count(*)::integer AS active_count FROM public.employees e WHERE e.company_id = c.id AND e.status = 'active') emp_stats ON true
  LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE f.status = 'present')::integer AS present_days,
           count(*) FILTER (WHERE f.status = 'present' AND f.is_late)::integer AS late_days
    FROM public.attendance_daily_facts f WHERE f.company_id = c.id AND f.work_date >= public.today_wita() - 30
  ) att_stats ON true
  LEFT JOIN LATERAL (SELECT count(*)::integer AS leave_days FROM public.leave_requests lr WHERE lr.company_id = c.id AND lr.status = 'approved' AND lr.start_date >= public.today_wita() - 30) lv_stats ON true
  LEFT JOIN LATERAL (SELECT ROUND(COALESCE(SUM(o.approved_minutes), 0) / 60.0, 2) AS overtime_hours FROM public.overtime_requests o WHERE o.company_id = c.id AND o.status = 'approved' AND o.work_date >= public.today_wita() - 30) ot_stats ON true
  LEFT JOIN LATERAL (SELECT count(*)::integer AS pending_count FROM public.approval_instances ai WHERE ai.company_id = c.id AND ai.overall_status = 'pending') app_stats ON true
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(pr.net), 0)::bigint AS total_net
    FROM public.payroll_periods pp
    JOIN public.payroll_records pr
      ON pr.period_id = pp.id
     AND pr.company_id = c.id
    WHERE pp.company_id = c.id
      AND pp.status = 'finalized'
  ) pay_stats ON true
  WHERE public.can_access_company(c.id)
    AND (p_group_id IS NULL OR c.group_id = p_group_id)
    AND (p_company_id IS NULL OR c.id = p_company_id);

  -- Only aggregate payroll costs for companies where caller actually holds payroll.view or payroll.approve.
  -- Companies with draft-only payroll remain represented per ISO currency with total_finalized_net = 0.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'currency', sub.currency,
    'company_count', sub.company_count,
    'total_finalized_net', sub.total_net
  ) ORDER BY sub.currency ASC), '[]'::jsonb)
  INTO v_payroll_by_currency
  FROM (
    SELECT
      c.currency,
      count(DISTINCT c.id)::integer AS company_count,
      COALESCE(SUM(pay_agg.total_net), 0)::bigint AS total_net
    FROM public.companies c
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(pr.net), 0)::bigint AS total_net
      FROM public.payroll_periods pp
      JOIN public.payroll_records pr
        ON pr.period_id = pp.id
       AND pr.company_id = c.id
      WHERE pp.company_id = c.id
        AND pp.status = 'finalized'
    ) pay_agg ON true
    WHERE public.can_access_company(c.id)
      AND (
        public.has_operational_permission('payroll.view', 'company', c.id)
        OR public.has_operational_permission('payroll.approve', 'company', c.id)
      )
      AND (p_group_id IS NULL OR c.group_id = p_group_id)
      AND (p_company_id IS NULL OR c.id = p_company_id)
    GROUP BY c.currency
  ) sub;

  RETURN jsonb_build_object(
    'total_companies', v_total_companies,
    'total_active_employees', v_total_active_employees,
    'pending_approvals', v_pending_approvals,
    'payroll_by_currency', v_payroll_by_currency,
    'companies', v_company_breakdown
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_group_dashboard(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_dashboard(uuid, uuid) TO authenticated;
