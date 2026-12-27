-- =============================================================================
-- Migration 0039: v2.5.2 RBAC Security, Suspended-User Real-Time Revocation &
--                 Multi-Company Scope Isolation Hardening (Wave 1)
-- =============================================================================
-- Resolves server-side root causes from v2.5.1 RBAC & Auth Audit:
--   - AUD-P0-01: Real-time suspended user guard (`is_current_user_suspended()`)
--                checking `auth.users.banned_until > now()` across
--                `get_my_session_context`, `can_access_company`,
--                `current_active_company_id`, `is_active_employee`,
--                `has_operational_permission`, `has_any_operational_permission`,
--                `has_permission`, and `get_my_permissions`, plus service-role
--                session/refresh-token revocation helper
--                `internal_revoke_user_sessions(uuid)`.
--   - AUD-P1-01: Filter non-global `user_role_assignments` in
--                `get_my_permissions()` through `can_access_company(...)` so
--                revoking `user_company_memberships` immediately strips all
--                roles and grants for that company.
--   - AUD-P1-02: Exclude `r.code <> 'employee_self'` when building `v_grants`
--                in `get_my_permissions()` so `employee_self` baseline grants
--                never bleed into `/admin/*` navigation on multi-role or
--                multi-company accounts (aligns 1:1 with
--                `profile_has_operational_direct_permission`).
--   - AUD-P1-04: Add `has_employee_permission('employee.view', id)` to RLS
--                policy `employees_select_own_or_admin` on `public.employees`
--                so `department_manager` can view colleagues within their
--                authorized department scope only.
--   - AUD-P1-06: Include resolved `company_id` on every role, grant, and
--                delegated_grant entry returned by `get_my_permissions()` so
--                the frontend can strictly isolate department/branch/BU scopes
--                per `activeCompanyId`.
--
-- Rollback notes:
--   Restore prior definitions of `get_my_session_context`, `can_access_company`,
--   `current_active_company_id`, `is_active_employee`,
--   `has_operational_permission`, `has_any_operational_permission`,
--   `has_permission`, `get_my_permissions`, and policy
--   `employees_select_own_or_admin` from migrations 0014/0016/0019, and drop
--   `is_current_user_suspended()` and `internal_revoke_user_sessions(uuid)`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Real-time suspended-user helper (`AUD-P0-01`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_current_user_suspended()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = auth.uid()
      AND u.banned_until IS NOT NULL
      AND u.banned_until > now()
  );
$$;

REVOKE ALL ON FUNCTION public.is_current_user_suspended() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_user_suspended() TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Service-role-only global session & refresh-token revocation (`AUD-P0-01`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.internal_revoke_user_sessions(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_deleted_sessions integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE auth.refresh_tokens
  SET revoked = true
  WHERE user_id = p_user_id::text
    AND COALESCE(revoked, false) = false;

  DELETE FROM auth.sessions
  WHERE user_id = p_user_id;

  GET DIAGNOSTICS v_deleted_sessions = ROW_COUNT;
  RETURN v_deleted_sessions;
END;
$$;

REVOKE ALL ON FUNCTION public.internal_revoke_user_sessions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.internal_revoke_user_sessions(uuid) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Guard `get_my_session_context()` against suspended users (`AUD-P0-01`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_session_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_emp record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF public.is_current_user_suspended() THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED';
  END IF;

  SELECT p.role INTO v_role
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  SELECT e.id, e.employee_code, e.full_name, e.status, d.name AS department_name
  INTO v_emp
  FROM public.employees e
  LEFT JOIN public.departments d ON d.id = e.department_id
  WHERE e.profile_id = v_uid
  LIMIT 1;

  RETURN jsonb_build_object(
    'user_id', v_uid,
    'role', v_role,
    'employee_id', v_emp.id,
    'employee_code', v_emp.employee_code,
    'full_name', v_emp.full_name,
    'employee_status', v_emp.status,
    'department_name', v_emp.department_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_session_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_session_context() TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Guard `can_access_company()` against suspended users (`AUD-P0-01`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_access_company(p_company_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co public.companies;
  v_today date := public.today_wita();
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
BEGIN
  IF v_uid IS NULL OR p_company_id IS NULL OR public.is_current_user_suspended() THEN
    RETURN false;
  END IF;

  SELECT * INTO v_co FROM public.companies WHERE id = p_company_id;
  IF v_co.id IS NULL OR v_co.is_active = false THEN
    RETURN false;
  END IF;

  -- 1. Explicit active global super_admin role assignment
  IF public.is_explicit_global_super_admin(v_uid) THEN
    RETURN true;
  END IF;

  -- 2. Direct active, non-revoked user_company_membership on target company
  IF EXISTS (
    SELECT 1
    FROM public.user_company_memberships ucm
    WHERE ucm.profile_id = v_uid
      AND ucm.company_id = p_company_id
      AND ucm.is_active = true
      AND ucm.revoked_at IS NULL
  ) THEN
    RETURN true;
  END IF;

  -- 3. Group admin on another active company within the SAME active company_group
  IF EXISTS (
    SELECT 1
    FROM public.user_company_memberships ucm
    JOIN public.companies c2 ON c2.id = ucm.company_id AND c2.is_active = true
    JOIN public.company_groups cg ON cg.id = c2.group_id AND cg.is_active = true
    WHERE ucm.profile_id = v_uid
      AND ucm.membership_role = 'group_admin'
      AND ucm.is_active = true
      AND ucm.revoked_at IS NULL
      AND c2.group_id = v_co.group_id
  ) THEN
    RETURN true;
  END IF;

  -- 4. Legacy single-company admin fallback strictly capped to default PI-HQ
  IF p_company_id = v_default_co
     AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = v_uid AND pr.role = 'admin')
     AND NOT EXISTS (
       SELECT 1 FROM public.user_role_assignments ura
       WHERE ura.profile_id = v_uid
         AND ura.is_active = true
         AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.user_company_memberships ucm
       WHERE ucm.profile_id = v_uid
     ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_company(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_company(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Guard `current_active_company_id()` against suspended users (`AUD-P0-01`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_active_company_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_active uuid;
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
BEGIN
  IF v_uid IS NULL OR public.is_current_user_suspended() THEN
    RETURN NULL;
  END IF;

  SELECT active_company_id INTO v_active FROM public.profiles WHERE id = v_uid;
  IF v_active IS NOT NULL AND public.can_access_company(v_active) THEN
    RETURN v_active;
  END IF;

  SELECT ucm.company_id INTO v_active
  FROM public.user_company_memberships ucm
  JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
  WHERE ucm.profile_id = v_uid
    AND ucm.is_active = true
    AND ucm.revoked_at IS NULL
  ORDER BY ucm.is_default DESC, ucm.created_at ASC
  LIMIT 1;

  IF v_active IS NULL AND public.is_explicit_global_super_admin(v_uid) THEN
    SELECT c.id INTO v_active
    FROM public.companies c
    WHERE c.is_active = true
    ORDER BY c.is_default DESC, c.created_at ASC
    LIMIT 1;
  END IF;

  IF v_active IS NULL AND public.can_access_company(v_default_co) THEN
    v_active := v_default_co;
  END IF;

  RETURN v_active;
END;
$$;

REVOKE ALL ON FUNCTION public.current_active_company_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_active_company_id() TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. Guard `is_active_employee()` against suspended users (`AUD-P0-01`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_employee()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT
    NOT public.is_current_user_suspended()
    AND EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.profiles p ON p.id = e.profile_id
      WHERE e.profile_id = auth.uid()
        AND p.role = 'employee'
        AND e.status = 'active'
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_employee() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_employee() TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. Guard `has_operational_permission()`, `has_any_operational_permission()`,
--    and `has_permission()` against suspended users (`AUD-P0-01`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_operational_permission(
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perm text := trim(COALESCE(p_permission_code, ''));
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_role text;
BEGIN
  IF v_uid IS NULL OR v_perm = '' OR public.is_current_user_suspended() THEN
    RETURN false;
  END IF;
  IF v_req_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN
    RETURN false;
  END IF;
  IF (v_req_scope = 'global' AND p_scope_id IS NOT NULL)
     OR (v_req_scope <> 'global' AND p_scope_id IS NULL) THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RETURN false; END IF;
  IF v_role = 'employee' AND NOT public.is_active_employee() THEN RETURN false; END IF;

  IF public.profile_has_operational_direct_permission(v_uid, v_perm, v_req_scope, p_scope_id) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.permission_delegations pd
    WHERE pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND (pd.company_id IS NULL OR public.can_access_company(pd.company_id))
      AND v_perm = ANY(pd.delegated_permissions)
      AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, v_req_scope, p_scope_id)
      AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm, pd.scope_type, pd.scope_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.has_operational_permission(text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_operational_permission(text, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_any_operational_permission(p_permission_code text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perm text := trim(COALESCE(p_permission_code, ''));
  v_active_co uuid := public.current_active_company_id();
  v_role text;
  v_today date := public.today_wita();
BEGIN
  IF v_uid IS NULL OR v_perm = '' OR public.is_current_user_suspended() THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RETURN false; END IF;
  IF v_role = 'employee' AND NOT public.is_active_employee() THEN RETURN false; END IF;

  IF public.has_operational_permission(v_perm, 'global', NULL) THEN
    RETURN true;
  END IF;

  IF v_active_co IS NOT NULL AND public.has_operational_permission(v_perm, 'company', v_active_co) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code <> 'employee_self'
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE ura.profile_id = v_uid
      AND ura.is_active = true
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
      AND perm.code = v_perm
      AND (
        ura.scope_type = 'global'
        OR (
          v_active_co IS NOT NULL
          AND public.resolve_scope_company_id(ura.scope_type, ura.scope_id) = v_active_co
          AND public.can_access_company(v_active_co)
        )
      )
  ) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.permission_delegations pd
    WHERE pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND v_perm = ANY(pd.delegated_permissions)
      AND (
        pd.company_id IS NULL
        OR (v_active_co IS NOT NULL AND pd.company_id = v_active_co AND public.can_access_company(pd.company_id))
      )
      AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm, pd.scope_type, pd.scope_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.has_any_operational_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_any_operational_permission(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_permission(
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perm text := trim(COALESCE(p_permission_code, ''));
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_role text;
BEGIN
  IF v_uid IS NULL OR v_perm = '' OR public.is_current_user_suspended() THEN
    RETURN false;
  END IF;
  IF v_req_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN
    RETURN false;
  END IF;
  IF (v_req_scope = 'global' AND p_scope_id IS NOT NULL)
     OR (v_req_scope <> 'global' AND p_scope_id IS NULL) THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RETURN false; END IF;
  IF v_role = 'employee' AND NOT public.is_active_employee() THEN RETURN false; END IF;

  IF public.profile_has_direct_permission(v_uid, v_perm, v_req_scope, p_scope_id) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.permission_delegations pd
    WHERE pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND (pd.company_id IS NULL OR public.can_access_company(pd.company_id))
      AND v_perm = ANY(pd.delegated_permissions)
      AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, v_req_scope, p_scope_id)
      AND public.profile_has_direct_permission(pd.delegator_profile_id, v_perm, pd.scope_type, pd.scope_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.has_permission(text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(text, text, uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. Harden `get_my_permissions()` (`AUD-P0-01`, `AUD-P1-01`, `AUD-P1-02`, `AUD-P1-06`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_permissions()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_today date := public.today_wita();
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_is_legacy_fallback boolean := false;
  v_max_rank integer := 0;
  v_roles jsonb := '[]'::jsonb;
  v_grants jsonb := '[]'::jsonb;
  v_delegations jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF public.is_current_user_suspended() THEN
    RETURN jsonb_build_object(
      'is_legacy_admin_fallback', false,
      'is_suspended', true,
      'max_rank', 0,
      'roles', '[]'::jsonb,
      'grants', '[]'::jsonb,
      'delegated_grants', '[]'::jsonb
    );
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF v_role = 'employee' AND NOT public.is_active_employee() THEN
    RETURN jsonb_build_object(
      'is_legacy_admin_fallback', false,
      'is_suspended', false,
      'max_rank', 0,
      'roles', '[]'::jsonb,
      'grants', '[]'::jsonb,
      'delegated_grants', '[]'::jsonb
    );
  END IF;

  IF v_role = 'admin' AND NOT EXISTS (
    SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = v_uid
  ) THEN
    v_is_legacy_fallback := true;
  END IF;

  IF v_is_legacy_fallback THEN
    IF public.can_access_company(v_default_co) THEN
      v_max_rank := 80;
      v_roles := jsonb_build_array(jsonb_build_object(
        'role_code', 'company_admin',
        'role_name', 'Company Admin (Legacy PI-HQ Fallback)',
        'hierarchy_rank', 80,
        'scope_type', 'company',
        'scope_id', v_default_co,
        'company_id', v_default_co
      ));
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'permission_code', p.code,
        'scope_type', 'company',
        'scope_id', v_default_co,
        'company_id', v_default_co,
        'source', 'legacy_admin_fallback'
      ) ORDER BY p.code), '[]'::jsonb)
      INTO v_grants
      FROM public.permissions p;
    END IF;
  ELSE
    -- AUD-P1-01 & AUD-P1-06: Only include roles for global scope or companies
    -- the user still actively accesses (`can_access_company`), and always expose `company_id`.
    SELECT
      COALESCE(jsonb_agg(jsonb_build_object(
        'assignment_id', sub.id,
        'role_code', sub.role_code,
        'role_name', sub.role_name,
        'hierarchy_rank', sub.hierarchy_rank,
        'scope_type', sub.scope_type,
        'scope_id', sub.scope_id,
        'company_id', sub.resolved_company_id,
        'effective_from', sub.effective_from,
        'effective_to', sub.effective_to
      ) ORDER BY sub.hierarchy_rank DESC), '[]'::jsonb),
      COALESCE(MAX(sub.hierarchy_rank), 0)
    INTO v_roles, v_max_rank
    FROM (
      SELECT
        ura.id,
        r.code AS role_code,
        r.name AS role_name,
        r.hierarchy_rank,
        ura.scope_type,
        ura.scope_id,
        COALESCE(ura.company_id, public.resolve_scope_company_id(ura.scope_type, ura.scope_id)) AS resolved_company_id,
        ura.effective_from,
        ura.effective_to
      FROM public.user_role_assignments ura
      JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
      WHERE ura.profile_id = v_uid
        AND ura.is_active = true
        AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
        AND (
          ura.scope_type = 'global'
          OR public.can_access_company(
            COALESCE(ura.company_id, public.resolve_scope_company_id(ura.scope_type, ura.scope_id))
          )
        )
    ) sub;

    -- AUD-P1-01, AUD-P1-02 & AUD-P1-06: Exclude `employee_self` from operational
    -- `v_grants`, enforce active company membership, and expose `company_id` on every grant.
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'permission_code', sub.code,
      'scope_type', sub.scope_type,
      'scope_id', sub.scope_id,
      'company_id', sub.resolved_company_id,
      'source', 'role'
    ) ORDER BY sub.code), '[]'::jsonb)
    INTO v_grants
    FROM (
      SELECT DISTINCT
        perm.code,
        ura.scope_type,
        ura.scope_id,
        COALESCE(ura.company_id, public.resolve_scope_company_id(ura.scope_type, ura.scope_id)) AS resolved_company_id
      FROM public.user_role_assignments ura
      JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code <> 'employee_self'
      JOIN public.role_permissions rp ON rp.role_id = r.id
      JOIN public.permissions perm ON perm.id = rp.permission_id
      WHERE ura.profile_id = v_uid
        AND ura.is_active = true
        AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
        AND (
          ura.scope_type = 'global'
          OR public.can_access_company(
            COALESCE(ura.company_id, public.resolve_scope_company_id(ura.scope_type, ura.scope_id))
          )
        )
    ) sub;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'delegation_id', sub.id,
    'permission_code', sub.perm_code,
    'scope_type', sub.scope_type,
    'scope_id', sub.scope_id,
    'company_id', sub.resolved_company_id,
    'valid_until', sub.valid_until,
    'source', 'delegation'
  )), '[]'::jsonb)
  INTO v_delegations
  FROM (
    SELECT
      pd.id,
      perm_code,
      pd.scope_type,
      pd.scope_id,
      COALESCE(pd.company_id, public.resolve_scope_company_id(pd.scope_type, pd.scope_id)) AS resolved_company_id,
      pd.valid_until
    FROM public.permission_delegations pd
    CROSS JOIN LATERAL unnest(pd.delegated_permissions) AS perm_code
    WHERE pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND (
        pd.scope_type = 'global'
        OR public.can_access_company(
          COALESCE(pd.company_id, public.resolve_scope_company_id(pd.scope_type, pd.scope_id))
        )
      )
      AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, perm_code, pd.scope_type, pd.scope_id)
  ) sub;

  RETURN jsonb_build_object(
    'is_legacy_admin_fallback', v_is_legacy_fallback,
    'is_suspended', false,
    'max_rank', v_max_rank,
    'roles', v_roles,
    'grants', v_grants,
    'delegated_grants', v_delegations
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_permissions() TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. Update RLS `employees_select_own_or_admin` to honor `employee.view` (`AUD-P1-04`)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS employees_select_own_or_admin ON public.employees;
CREATE POLICY employees_select_own_or_admin
  ON public.employees
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_company(company_id)
    AND (
      (NOT public.is_current_user_suspended() AND profile_id = auth.uid())
      OR (
        company_id = public.current_active_company_id()
        AND (
          public.has_employee_permission('employee.view', id)
          OR public.has_employee_permission('employee.update', id)
          OR public.has_employee_permission('employee.manage', id)
        )
      )
    )
  );
