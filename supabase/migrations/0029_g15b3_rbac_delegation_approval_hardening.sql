-- =============================================================================
-- PeopleInsight HRIS 2.0 — Migration 0029
-- G15-B.3: Enterprise RBAC, Delegation, Approval Engine, Notifications & Concurrency Hardening
--
-- Strictly additive migration preserving 0001-0028 and G1-G15-B.2 compatibility.
-- Remediates verified defects DEF-G15B3-01 through DEF-G15B3-12:
--   - DEF-G15B3-01: Cross-company URA update hijack, no-permission-expansion guard, company_id on rbac_audit_logs
--   - DEF-G15B3-02: Delegator membership/status checks, delegated approvers on hr/finance/specific_role + scope check, update_permission_delegation RPC
--   - DEF-G15B3-03: Seamless resubmit/cancel sync with approval_instances & final approval balance/attendance/log parity
--   - DEF-G15B3-04: Canonical advisory lock ordering across escalation, submit-vs-cancel, workflow-vs-submit, revoke-vs-approve
--   - DEF-G15B3-05: Deduplicated public.notifications table (RLS) + emit/read RPCs + AFTER INSERT request_created trigger
--   - DEF-G15B3-06: previous_status & new_status audit trail columns on approval_step_decisions + rich history payload
--   - DEF-G15B3-07: Multi-approver parallel ALL distinct-actor guard, department_head skip_if_unassigned, workflow validation
--   - DEF-G15B3-08: Human-readable scope_label & accurate active_assignments/active_delegations in admin_list_rbac_overview
--   - DEF-G15B3-09: Current-step approver/delegate history access, get_approval_monitoring_v2 (dept filter), get_my_approval_history
--   - DEF-G15B3-10: Company-scoped admin visibility on role_permissions RLS
--   - DEF-G15B3-11: Composite performance indexes for inbox, monitoring, delegations, notifications
--   - DEF-G15B3-12: Fix SQLSTATE 42703 crash (hr_reviewed_by/hr_note -> reviewed_by/reviewed_at/review_note) in process_approval_action
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ADDITIVE AUDIT TRAIL COLUMNS ON approval_step_decisions (DEF-G15B3-06)
-- -----------------------------------------------------------------------------
ALTER TABLE public.approval_step_decisions
  ADD COLUMN IF NOT EXISTS previous_status text,
  ADD COLUMN IF NOT EXISTS new_status text;

ALTER TABLE public.rbac_audit_logs
  DROP CONSTRAINT IF EXISTS rbac_audit_logs_action_check;
ALTER TABLE public.rbac_audit_logs
  ADD CONSTRAINT rbac_audit_logs_action_check CHECK (
    action IN (
      'role_upserted',
      'permission_updated',
      'role_assigned',
      'role_assignment_updated',
      'scope_changed',
      'delegation_created',
      'delegation_updated',
      'delegation_revoked'
    )
  );

-- -----------------------------------------------------------------------------
-- 2. DEDUPLICATED NOTIFICATIONS TABLE WITH STRICT RLS (DEF-G15B3-05)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  recipient_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (
    event_type IN (
      'request_created',
      'approval_submitted',
      'approval_approved',
      'approval_rejected',
      'approval_returned',
      'approval_resubmitted',
      'approval_cancelled',
      'delegation_created',
      'delegation_updated',
      'delegation_revoked',
      'sla_overdue',
      'approval_escalated'
    )
  ),
  module_type text,
  entity_id uuid,
  approval_instance_id uuid REFERENCES public.approval_instances(id) ON DELETE SET NULL,
  title text NOT NULL,
  body text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key text UNIQUE,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;

DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (
    recipient_profile_id = auth.uid()
    AND public.can_access_company(company_id)
  );

-- -----------------------------------------------------------------------------
-- 3. EVIDENCE-BACKED PERFORMANCE INDEXES (DEF-G15B3-11)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_approval_instances_co_status_due
  ON public.approval_instances (company_id, overall_status, current_step_due_at);

CREATE INDEX IF NOT EXISTS idx_approval_step_decisions_inst_step_created
  ON public.approval_step_decisions (instance_id, step_order, created_at);

CREATE INDEX IF NOT EXISTS idx_permission_delegations_delegate_co_active
  ON public.permission_delegations (delegate_profile_id, company_id, valid_until)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_co_read_created
  ON public.notifications (recipient_profile_id, company_id, is_read, created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. FIX role_permissions RLS FOR COMPANY-SCOPED ADMINS (DEF-G15B3-10)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS role_permissions_select_auth ON public.role_permissions;
CREATE POLICY role_permissions_select_auth ON public.role_permissions
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('access_control.view', 'global', NULL)
    OR public.has_any_operational_permission('access_control.view')
    OR EXISTS (
      SELECT 1 FROM public.user_role_assignments ura
      WHERE ura.profile_id = auth.uid()
        AND ura.role_id = role_permissions.role_id
        AND ura.is_active = true
    )
  );

-- -----------------------------------------------------------------------------
-- 5. INTERNAL NOTIFICATION HELPERS & PUBLIC READ/MARK RPCs (DEF-G15B3-05)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.emit_notification(
  p_company_id uuid,
  p_recipient_profile_id uuid,
  p_actor_profile_id uuid,
  p_event_type text,
  p_module_type text,
  p_entity_id uuid,
  p_approval_instance_id uuid,
  p_title text,
  p_body text,
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_dedupe_key text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_company_id IS NULL OR p_recipient_profile_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.notifications (
    company_id, recipient_profile_id, actor_profile_id, event_type,
    module_type, entity_id, approval_instance_id, title, body, metadata, dedupe_key
  )
  VALUES (
    p_company_id, p_recipient_profile_id, p_actor_profile_id, p_event_type,
    p_module_type, p_entity_id, p_approval_instance_id, p_title, p_body,
    COALESCE(p_metadata, '{}'::jsonb), p_dedupe_key
  )
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.emit_notification(uuid, uuid, uuid, text, text, uuid, uuid, text, text, jsonb, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_request_created_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp public.employees;
  v_mgr_uid uuid;
  v_mod text;
  v_label text;
BEGIN
  SELECT * INTO v_emp FROM public.employees WHERE id = NEW.employee_id;
  IF v_emp.id IS NULL THEN RETURN NEW; END IF;

  IF TG_TABLE_NAME = 'leave_requests' THEN
    v_mod := 'leave'; v_label := 'Izin & Cuti';
  ELSIF TG_TABLE_NAME = 'overtime_requests' THEN
    v_mod := 'overtime'; v_label := 'Lembur';
  ELSE
    v_mod := 'attendance_correction'; v_label := 'Koreksi Absensi';
  END IF;

  IF v_emp.profile_id IS NOT NULL THEN
    PERFORM public.emit_notification(
      v_emp.company_id,
      v_emp.profile_id,
      auth.uid(),
      'request_created',
      v_mod,
      NEW.id,
      NULL,
      'Pengajuan ' || v_label || ' Dibuat',
      'Pengajuan ' || v_label || ' Anda telah tercatat dan menunggu proses persetujuan.',
      jsonb_build_object('employee_code', v_emp.employee_code),
      'request_created:' || v_mod || ':' || NEW.id::text || ':req'
    );
  END IF;

  IF NEW.assigned_manager_id IS NOT NULL THEN
    SELECT e.profile_id INTO v_mgr_uid
    FROM public.employees e
    WHERE e.id = NEW.assigned_manager_id AND e.company_id = v_emp.company_id AND e.status = 'active';

    IF v_mgr_uid IS NOT NULL AND v_mgr_uid IS DISTINCT FROM v_emp.profile_id THEN
      PERFORM public.emit_notification(
        v_emp.company_id,
        v_mgr_uid,
        auth.uid(),
        'request_created',
        v_mod,
        NEW.id,
        NULL,
        'Pengajuan ' || v_label || ' Baru dari Tim',
        v_emp.full_name || ' (' || v_emp.employee_code || ') mengajukan ' || v_label || '.',
        jsonb_build_object('employee_code', v_emp.employee_code),
        'request_created:' || v_mod || ':' || NEW.id::text || ':mgr:' || v_mgr_uid::text
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_request_created_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_leave_created ON public.leave_requests;
CREATE TRIGGER trg_notify_leave_created
  AFTER INSERT ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.notify_request_created_trigger();

DROP TRIGGER IF EXISTS trg_notify_overtime_created ON public.overtime_requests;
CREATE TRIGGER trg_notify_overtime_created
  AFTER INSERT ON public.overtime_requests
  FOR EACH ROW EXECUTE FUNCTION public.notify_request_created_trigger();

DROP TRIGGER IF EXISTS trg_notify_correction_created ON public.attendance_correction_requests;
CREATE TRIGGER trg_notify_correction_created
  AFTER INSERT ON public.attendance_correction_requests
  FOR EACH ROW EXECUTE FUNCTION public.notify_request_created_trigger();

CREATE OR REPLACE FUNCTION public.get_my_notifications(
  p_unread_only boolean DEFAULT false,
  p_limit integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co uuid := public.current_active_company_id();
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100);
  v_rows jsonb;
  v_unread integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_co IS NULL THEN
    RETURN jsonb_build_object('unread_count', 0, 'items', '[]'::jsonb);
  END IF;

  SELECT count(*)::integer INTO v_unread
  FROM public.notifications n
  WHERE n.recipient_profile_id = v_uid
    AND n.company_id = v_co
    AND public.can_access_company(n.company_id)
    AND n.is_read = false;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT n.id, n.company_id, n.event_type, n.module_type, n.entity_id,
           n.approval_instance_id, n.title, n.body, n.metadata,
           n.is_read, n.read_at, n.created_at
    FROM public.notifications n
    WHERE n.recipient_profile_id = v_uid
      AND n.company_id = v_co
      AND public.can_access_company(n.company_id)
      AND (NOT COALESCE(p_unread_only, false) OR n.is_read = false)
    ORDER BY n.created_at DESC
    LIMIT v_lim
  ) t;

  RETURN jsonb_build_object('unread_count', v_unread, 'items', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_notifications(boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_notifications(boolean, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_notification_read(p_notification_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  UPDATE public.notifications
  SET is_read = true, read_at = COALESCE(read_at, now())
  WHERE id = p_notification_id
    AND recipient_profile_id = v_uid
    AND public.can_access_company(company_id);
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN jsonb_build_object('updated', v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notification_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co uuid := public.current_active_company_id();
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_co IS NULL THEN RETURN jsonb_build_object('updated', 0); END IF;
  UPDATE public.notifications
  SET is_read = true, read_at = now()
  WHERE recipient_profile_id = v_uid
    AND company_id = v_co
    AND public.can_access_company(company_id)
    AND is_read = false;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN jsonb_build_object('updated', v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. RBAC CORE HARDENING: COMPANY MEMBERSHIP + ACTIVE EMPLOYEE CHECKS (DEF-G15B3-02)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profile_has_direct_permission(
  p_profile_id uuid,
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_today date := public.today_wita();
  v_has_explicit boolean := false;
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_req_co uuid;
BEGIN
  IF p_profile_id IS NULL OR p_permission_code IS NULL THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = p_profile_id;
  IF v_role IS NULL THEN RETURN false; END IF;

  IF v_req_scope <> 'global' THEN
    v_req_co := public.resolve_scope_company_id(v_req_scope, p_scope_id);
  END IF;

  IF v_role = 'employee' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.profile_id = p_profile_id
        AND e.status = 'active'
        AND (v_req_co IS NULL OR e.company_id = v_req_co OR public.is_explicit_global_super_admin(p_profile_id))
    ) THEN
      -- Allow multi-company dual-admin employees who have active company membership even if employee row is in primary company
      IF v_req_co IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.employees e2 WHERE e2.profile_id = p_profile_id AND e2.status = 'active'
      ) THEN
        RETURN false;
      END IF;
    END IF;
  END IF;

  IF v_role = 'admin' THEN
    SELECT EXISTS (SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = p_profile_id)
    INTO v_has_explicit;

    IF NOT v_has_explicit THEN
      IF v_req_scope = 'global' THEN
        RETURN false;
      END IF;
      IF v_req_co IS DISTINCT FROM v_default_co THEN
        RETURN false;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.user_company_memberships ucm
        JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
        WHERE ucm.profile_id = p_profile_id AND ucm.company_id = v_default_co
          AND ucm.is_active = true AND ucm.revoked_at IS NULL
      ) THEN
        RETURN false;
      END IF;
      RETURN EXISTS (SELECT 1 FROM public.permissions perm WHERE perm.code = trim(p_permission_code));
    END IF;
  END IF;

  -- Tenant membership check for non-global requests (prevents revoked-membership delegators/users)
  IF v_req_scope <> 'global' THEN
    IF v_req_co IS NULL THEN
      RETURN false;
    END IF;
    IF NOT public.is_explicit_global_super_admin(p_profile_id) AND NOT EXISTS (
      SELECT 1
      FROM public.user_company_memberships ucm
      JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
      WHERE ucm.profile_id = p_profile_id
        AND ucm.is_active = true
        AND ucm.revoked_at IS NULL
        AND (
          ucm.company_id = v_req_co
          OR (
            ucm.membership_role = 'group_admin'
            AND c.group_id = (SELECT c2.group_id FROM public.companies c2 WHERE c2.id = v_req_co AND c2.is_active = true)
          )
        )
    ) THEN
      RETURN false;
    END IF;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE ura.profile_id = p_profile_id
      AND ura.is_active = true
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
      AND perm.code = trim(p_permission_code)
      AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, v_req_scope, p_scope_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.has_permission(
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perm text := trim(COALESCE(p_permission_code, ''));
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_role text;
BEGIN
  IF v_uid IS NULL OR v_perm = '' THEN RETURN false; END IF;
  IF v_req_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN RETURN false; END IF;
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

CREATE OR REPLACE FUNCTION public.has_operational_permission(
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perm text := trim(COALESCE(p_permission_code, ''));
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_role text;
BEGIN
  IF v_uid IS NULL OR v_perm = '' THEN RETURN false; END IF;
  IF v_req_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN RETURN false; END IF;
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

-- -----------------------------------------------------------------------------
-- 7. HARDEN admin_assign_user_role (DEF-G15B3-01)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_assign_user_role(
  p_id uuid DEFAULT NULL,
  p_profile_id uuid DEFAULT NULL,
  p_role_code text DEFAULT NULL,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL,
  p_effective_from date DEFAULT NULL,
  p_effective_to date DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.user_role_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_from date := COALESCE(p_effective_from, public.today_wita());
  v_scope_co uuid;
  v_role public.roles;
  v_target_profile_role text;
  v_actor_rank integer;
  v_is_super boolean;
  v_existing public.user_role_assignments;
  v_row public.user_role_assignments;
  v_active boolean := COALESCE(p_is_active, true);
  v_missing_perm text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  PERFORM public.validate_rbac_scope(v_scope, p_scope_id);
  v_scope_co := public.resolve_scope_company_id(v_scope, p_scope_id);

  IF NOT public.has_permission('access_control.manage', v_scope, p_scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hak akses access_control.manage pada scope tersebut diperlukan.';
  END IF;

  IF p_effective_to IS NOT NULL AND p_effective_to < v_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal berakhir tidak boleh sebelum tanggal mulai.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('rbac_user:' || COALESCE(p_profile_id::text, p_id::text)));
  v_actor_rank := public.actor_max_rbac_rank(v_uid);
  v_is_super := public.is_explicit_global_super_admin(v_uid);

  IF p_id IS NULL THEN
    IF p_profile_id IS NULL OR p_role_code IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Pengguna dan role wajib dipilih.';
    END IF;

    IF p_profile_id = v_uid AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Self-elevation dilarang. Anda tidak dapat menetapkan role untuk akun Anda sendiri.';
    END IF;

    SELECT pr.role INTO v_target_profile_role FROM public.profiles pr WHERE pr.id = p_profile_id;
    IF v_target_profile_role IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Profil pengguna tidak ditemukan.';
    END IF;

    SELECT * INTO v_role FROM public.roles r WHERE r.code = lower(trim(p_role_code)) AND r.is_active = true;
    IF v_role.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Role tidak ditemukan atau tidak aktif.';
    END IF;

    IF v_role.hierarchy_rank >= v_actor_rank AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Peringkat Anda tidak cukup untuk menetapkan role tersebut.';
    END IF;
    IF p_profile_id = v_uid AND v_role.hierarchy_rank > v_actor_rank THEN
      RAISE EXCEPTION 'FORBIDDEN: Self-elevation dilarang.';
    END IF;

    -- Prevent non-super_admin from granting permissions they do not directly hold at target scope
    IF NOT v_is_super THEN
      SELECT perm.code INTO v_missing_perm
      FROM public.role_permissions rp
      JOIN public.permissions perm ON perm.id = rp.permission_id
      WHERE rp.role_id = v_role.id
        AND NOT public.profile_has_operational_direct_permission(v_uid, perm.code, v_scope, p_scope_id)
      LIMIT 1;
      IF v_missing_perm IS NOT NULL THEN
        RAISE EXCEPTION 'FORBIDDEN: Anda tidak dapat menetapkan role dengan izin (%) yang tidak Anda miliki.', v_missing_perm;
      END IF;
    END IF;

    INSERT INTO public.user_role_assignments (
      company_id, profile_id, role_id, scope_type, scope_id,
      effective_from, effective_to, assigned_by, note, is_active
    )
    VALUES (
      v_scope_co, p_profile_id, v_role.id, v_scope, p_scope_id,
      v_from, p_effective_to, v_uid, NULLIF(trim(COALESCE(p_note, '')), ''), v_active
    )
    RETURNING * INTO v_row;

    INSERT INTO public.rbac_audit_logs (
      company_id, actor_profile_id, action, target_type, target_id, scope_type, scope_id, details
    )
    VALUES (
      v_row.company_id, v_uid, 'role_assigned', 'user_role_assignment', v_row.id::text, v_scope, p_scope_id,
      jsonb_build_object('profile_id', p_profile_id, 'role_code', v_role.code)
    );
  ELSE
    SELECT * INTO v_existing FROM public.user_role_assignments WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan role tidak ditemukan.';
    END IF;

    -- DEF-G15B3-01: Must also hold authority over EXISTING assignment's company & scope (prevents cross-company hijack)
    IF NOT v_is_super THEN
      IF v_existing.company_id IS NULL OR NOT public.can_access_company(v_existing.company_id) THEN
        RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Penugasan role berada di luar perusahaan Anda.';
      END IF;
      IF NOT public.has_permission('access_control.manage', v_existing.scope_type, v_existing.scope_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: Anda tidak berwenang mengubah penugasan role pada scope asal tersebut.';
      END IF;
    END IF;

    IF v_existing.profile_id = v_uid AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Anda tidak dapat mengubah penugasan role akun sendiri.';
    END IF;

    SELECT * INTO v_role FROM public.roles WHERE id = v_existing.role_id;
    IF p_role_code IS NOT NULL AND lower(trim(p_role_code)) <> v_role.code THEN
      SELECT * INTO v_role FROM public.roles WHERE code = lower(trim(p_role_code)) AND is_active = true;
      IF v_role.id IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Role baru tidak ditemukan.';
      END IF;
    END IF;

    IF v_role.hierarchy_rank >= v_actor_rank AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Peringkat Anda tidak cukup untuk mengubah role ini.';
    END IF;

    IF NOT v_is_super AND v_active THEN
      SELECT perm.code INTO v_missing_perm
      FROM public.role_permissions rp
      JOIN public.permissions perm ON perm.id = rp.permission_id
      WHERE rp.role_id = v_role.id
        AND NOT public.profile_has_operational_direct_permission(v_uid, perm.code, v_scope, p_scope_id)
      LIMIT 1;
      IF v_missing_perm IS NOT NULL THEN
        RAISE EXCEPTION 'FORBIDDEN: Anda tidak dapat memberikan role dengan izin (%) yang tidak Anda miliki.', v_missing_perm;
      END IF;
    END IF;

    UPDATE public.user_role_assignments
    SET
      company_id = v_scope_co,
      role_id = v_role.id,
      scope_type = v_scope,
      scope_id = p_scope_id,
      effective_from = v_from,
      effective_to = p_effective_to,
      note = COALESCE(NULLIF(trim(COALESCE(p_note, '')), ''), note),
      is_active = v_active
    WHERE id = p_id
    RETURNING * INTO v_row;

    INSERT INTO public.rbac_audit_logs (
      company_id, actor_profile_id, action, target_type, target_id, scope_type, scope_id, details
    )
    VALUES (
      v_row.company_id,
      v_uid,
      CASE WHEN v_existing.scope_type IS DISTINCT FROM v_scope OR v_existing.scope_id IS DISTINCT FROM p_scope_id THEN 'scope_changed' ELSE 'role_assignment_updated' END,
      'user_role_assignment',
      v_row.id::text,
      v_scope,
      p_scope_id,
      jsonb_build_object('profile_id', v_row.profile_id, 'role_code', v_role.code, 'is_active', v_row.is_active)
    );
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan role identik bertumpang tindih pada scope dan tanggal yang sama.';
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. DELEGATION HARDENING: CREATE, UPDATE & REVOKE WITH AUDIT + NOTIFICATIONS (DEF-G15B3-01, 02, 05)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_permission_delegation(
  p_delegator_profile_id uuid,
  p_delegate_profile_id uuid,
  p_delegated_permissions text[],
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL,
  p_valid_from timestamptz DEFAULT NULL,
  p_valid_until timestamptz DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_allow_sensitive_delegation boolean DEFAULT false
)
RETURNS public.permission_delegations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_from timestamptz := COALESCE(p_valid_from, now());
  v_reason text := trim(COALESCE(p_reason, ''));
  v_perms text[];
  v_perm text;
  v_is_sensitive boolean;
  v_actor_rank integer;
  v_del_role text;
  v_target_role text;
  v_row public.permission_delegations;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_delegator_profile_id IS NULL OR p_delegate_profile_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pemberi dan penerima delegasi wajib diisi.';
  END IF;
  IF p_delegator_profile_id = p_delegate_profile_id THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Self-delegation tidak diperbolehkan.';
  END IF;

  PERFORM public.validate_rbac_scope(v_scope, p_scope_id);

  IF v_uid <> p_delegator_profile_id
     AND NOT public.has_permission('access_control.manage', v_scope, p_scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda hanya berhak membuat delegasi untuk diri sendiri atau sebagai pengelola akses.';
  END IF;

  IF p_valid_until IS NULL OR p_valid_until <= v_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Waktu berakhir delegasi harus lebih lambat dari waktu mulai.';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 400 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan delegasi wajib diisi (3-400 karakter).';
  END IF;

  SELECT array_agg(DISTINCT trim(x)) INTO v_perms
  FROM unnest(COALESCE(p_delegated_permissions, ARRAY[]::text[])) x
  WHERE trim(x) <> '';

  IF v_perms IS NULL OR cardinality(v_perms) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih minimal satu izin untuk didelegasikan.';
  END IF;

  SELECT pr.role INTO v_del_role FROM public.profiles pr WHERE pr.id = p_delegator_profile_id;
  SELECT pr.role INTO v_target_role FROM public.profiles pr WHERE pr.id = p_delegate_profile_id;
  IF v_del_role IS NULL OR v_target_role IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Profil delegator atau penerima tidak ditemukan.';
  END IF;

  IF v_target_role = 'employee' AND NOT EXISTS (
    SELECT 1 FROM public.employees e WHERE e.profile_id = p_delegate_profile_id AND e.status = 'active'
  ) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penerima delegasi harus karyawan aktif.';
  END IF;

  v_actor_rank := public.actor_max_rbac_rank(v_uid);

  FOREACH v_perm IN ARRAY v_perms LOOP
    SELECT p.is_sensitive_delegation INTO v_is_sensitive
    FROM public.permissions p WHERE p.code = v_perm;

    IF v_is_sensitive IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kode permission "%" tidak dikenali.', v_perm;
    END IF;

    IF (v_is_sensitive OR v_perm = 'access_control.manage') THEN
      IF NOT (COALESCE(p_allow_sensitive_delegation, false) AND v_actor_rank = 100) THEN
        RAISE EXCEPTION 'FORBIDDEN: Izin sensitif atau kontrol akses (%) tidak boleh didelegasikan tanpa otorisasi Super Admin.', v_perm;
      END IF;
    END IF;

    IF NOT public.profile_has_direct_permission(p_delegator_profile_id, v_perm, v_scope, p_scope_id) THEN
      RAISE EXCEPTION 'FORBIDDEN: Delegator tidak memiliki izin langsung (%) pada scope tersebut (ekspansi/re-delegasi ditolak).', v_perm;
    END IF;
  END LOOP;

  INSERT INTO public.permission_delegations (
    delegator_profile_id, delegate_profile_id, delegated_permissions,
    scope_type, scope_id, valid_from, valid_until, reason, created_by
  )
  VALUES (
    p_delegator_profile_id, p_delegate_profile_id, v_perms,
    v_scope, p_scope_id, v_from, p_valid_until, v_reason, v_uid
  )
  RETURNING * INTO v_row;

  INSERT INTO public.rbac_audit_logs (
    company_id, actor_profile_id, action, target_type, target_id, scope_type, scope_id, details
  )
  VALUES (
    v_row.company_id, v_uid, 'delegation_created', 'permission_delegation', v_row.id::text, v_scope, p_scope_id,
    jsonb_build_object(
      'delegator_profile_id', p_delegator_profile_id,
      'delegate_profile_id', p_delegate_profile_id,
      'permissions', v_perms,
      'valid_until', p_valid_until
    )
  );

  IF v_row.company_id IS NOT NULL THEN
    PERFORM public.emit_notification(
      v_row.company_id,
      p_delegate_profile_id,
      v_uid,
      'delegation_created',
      'delegation',
      v_row.id,
      NULL,
      'Delegasi Persetujuan Diterima',
      'Anda menerima delegasi sementara (' || array_to_string(v_perms, ', ') || ') dengan alasan: ' || v_reason,
      jsonb_build_object('delegation_id', v_row.id, 'valid_until', p_valid_until, 'permissions', v_perms),
      'delegation_created:' || v_row.id::text
    );
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_permission_delegation(
  p_delegation_id uuid,
  p_delegated_permissions text[],
  p_scope_type text,
  p_scope_id uuid DEFAULT NULL,
  p_valid_from timestamptz DEFAULT NULL,
  p_valid_until timestamptz DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS public.permission_delegations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_curr public.permission_delegations;
  v_scope text := lower(trim(COALESCE(p_scope_type, '')));
  v_scope_co uuid;
  v_from timestamptz;
  v_until timestamptz;
  v_reason text;
  v_perms text[];
  v_perm text;
  v_is_sensitive boolean;
  v_actor_rank integer;
  v_row public.permission_delegations;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_delegation_id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: ID delegasi wajib diisi.'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('rbac_delegation:' || p_delegation_id::text));
  SELECT * INTO v_curr FROM public.permission_delegations WHERE id = p_delegation_id FOR UPDATE;
  IF v_curr.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Delegasi tidak ditemukan.'; END IF;
  IF v_curr.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'INVALID_STATUS: Delegasi yang sudah dicabut tidak dapat diubah.'; END IF;

  IF v_curr.company_id IS NOT NULL AND NOT public.can_access_company(v_curr.company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Delegasi berada di luar perusahaan Anda.';
  END IF;

  IF v_curr.delegator_profile_id <> v_uid
     AND NOT public.has_permission('access_control.manage', v_curr.scope_type, v_curr.scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak berhak mengubah delegasi ini.';
  END IF;

  IF v_scope = '' THEN v_scope := v_curr.scope_type; END IF;
  PERFORM public.validate_rbac_scope(v_scope, p_scope_id);
  v_scope_co := public.resolve_scope_company_id(v_scope, p_scope_id);
  IF v_curr.company_id IS NOT NULL AND v_scope_co IS DISTINCT FROM v_curr.company_id THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Scope delegasi tidak boleh dipindahkan ke perusahaan lain.';
  END IF;

  v_from := COALESCE(p_valid_from, v_curr.valid_from);
  v_until := COALESCE(p_valid_until, v_curr.valid_until);
  v_reason := trim(COALESCE(p_reason, v_curr.reason));

  IF v_until <= v_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Waktu berakhir delegasi harus lebih lambat dari waktu mulai.';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 400 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan delegasi wajib diisi (3-400 karakter).';
  END IF;

  SELECT array_agg(DISTINCT trim(x)) INTO v_perms
  FROM unnest(COALESCE(p_delegated_permissions, v_curr.delegated_permissions)) x
  WHERE trim(x) <> '';

  IF v_perms IS NULL OR cardinality(v_perms) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih minimal satu izin untuk didelegasikan.';
  END IF;

  v_actor_rank := public.actor_max_rbac_rank(v_uid);
  FOREACH v_perm IN ARRAY v_perms LOOP
    SELECT p.is_sensitive_delegation INTO v_is_sensitive FROM public.permissions p WHERE p.code = v_perm;
    IF v_is_sensitive IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kode permission "%" tidak dikenali.', v_perm;
    END IF;
    IF (v_is_sensitive OR v_perm = 'access_control.manage') AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Izin sensitif (%) tidak boleh didelegasikan tanpa otorisasi Super Admin.', v_perm;
    END IF;
    IF NOT public.profile_has_direct_permission(v_curr.delegator_profile_id, v_perm, v_scope, p_scope_id) THEN
      RAISE EXCEPTION 'FORBIDDEN: Delegator tidak memiliki izin langsung (%) pada scope tersebut.', v_perm;
    END IF;
  END LOOP;

  UPDATE public.permission_delegations
  SET
    delegated_permissions = v_perms,
    scope_type = v_scope,
    scope_id = CASE WHEN v_scope = 'global' THEN NULL ELSE p_scope_id END,
    valid_from = v_from,
    valid_until = v_until,
    reason = v_reason
  WHERE id = p_delegation_id
  RETURNING * INTO v_row;

  INSERT INTO public.rbac_audit_logs (
    company_id, actor_profile_id, action, target_type, target_id, scope_type, scope_id, details
  )
  VALUES (
    v_row.company_id, v_uid, 'delegation_updated', 'permission_delegation', v_row.id::text, v_row.scope_type, v_row.scope_id,
    jsonb_build_object('permissions', v_perms, 'valid_from', v_from, 'valid_until', v_until, 'reason', v_reason)
  );

  IF v_row.company_id IS NOT NULL THEN
    PERFORM public.emit_notification(
      v_row.company_id,
      v_row.delegate_profile_id,
      v_uid,
      'delegation_updated',
      'delegation',
      v_row.id,
      NULL,
      'Delegasi Persetujuan Diperbarui',
      'Cakupan atau masa berlaku delegasi Anda diperbarui (' || array_to_string(v_perms, ', ') || ').',
      jsonb_build_object('delegation_id', v_row.id, 'valid_until', v_until),
      'delegation_updated:' || v_row.id::text || ':' || extract(epoch FROM v_row.updated_at)::text
    );
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.update_permission_delegation(uuid, text[], text, uuid, timestamptz, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_permission_delegation(uuid, text[], text, uuid, timestamptz, timestamptz, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_permission_delegation(
  p_delegation_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS public.permission_delegations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_curr public.permission_delegations;
  v_row public.permission_delegations;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_delegation_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID delegasi wajib diisi.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('rbac_delegation:' || p_delegation_id::text));
  SELECT * INTO v_curr FROM public.permission_delegations WHERE id = p_delegation_id FOR UPDATE;
  IF v_curr.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Delegasi tidak ditemukan.';
  END IF;

  IF v_curr.company_id IS NOT NULL AND NOT public.can_access_company(v_curr.company_id) THEN
    RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Delegasi berada di luar perusahaan Anda.';
  END IF;

  IF v_curr.delegator_profile_id <> v_uid
     AND NOT public.has_permission('access_control.manage', v_curr.scope_type, v_curr.scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak berhak mencabut delegasi ini.';
  END IF;

  IF v_curr.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID_STATUS: Delegasi sudah dicabut sebelumnya.';
  END IF;

  UPDATE public.permission_delegations
  SET
    revoked_at = now(),
    revoked_by = v_uid,
    revoke_reason = NULLIF(trim(COALESCE(p_reason, '')), '')
  WHERE id = p_delegation_id
  RETURNING * INTO v_row;

  INSERT INTO public.rbac_audit_logs (
    company_id, actor_profile_id, action, target_type, target_id, scope_type, scope_id, details
  )
  VALUES (
    v_row.company_id, v_uid, 'delegation_revoked', 'permission_delegation', v_row.id::text, v_row.scope_type, v_row.scope_id,
    jsonb_build_object('reason', v_row.revoke_reason)
  );

  IF v_row.company_id IS NOT NULL THEN
    PERFORM public.emit_notification(
      v_row.company_id,
      v_row.delegate_profile_id,
      v_uid,
      'delegation_revoked',
      'delegation',
      v_row.id,
      NULL,
      'Delegasi Persetujuan Dicabut',
      'Delegasi Anda telah dicabut dan hak akses terkait dinonaktifkan secara otomatis.',
      jsonb_build_object('delegation_id', v_row.id, 'reason', v_row.revoke_reason),
      'delegation_revoked:' || v_row.id::text
    );
  END IF;

  RETURN v_row;
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. IMPROVED admin_list_rbac_overview (DEF-G15B3-08 & DEF-G15B3-10)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_rbac_overview(p_limit_logs integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co uuid := public.current_active_company_id();
  v_is_super boolean := public.is_explicit_global_super_admin(v_uid);
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit_logs, 100), 10), 250);
  v_today date := public.today_wita();
  v_roles jsonb;
  v_perms jsonb;
  v_users jsonb;
  v_assigns jsonb;
  v_dels jsonb;
  v_logs jsonb;
  v_active_assigns integer := 0;
  v_active_dels integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (v_is_super OR (v_co IS NOT NULL AND public.has_operational_permission('access_control.view', 'company', v_co))) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', r.id, 'code', r.code, 'name', r.name, 'hierarchy_rank', r.hierarchy_rank,
    'is_system', r.is_system, 'description', r.description, 'is_active', r.is_active,
    'permission_codes', COALESCE((
      SELECT jsonb_agg(p.code ORDER BY p.code) FROM public.role_permissions rp
      JOIN public.permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id
    ), '[]'::jsonb)
  ) ORDER BY r.hierarchy_rank DESC), '[]'::jsonb) INTO v_roles FROM public.roles r;

  SELECT COALESCE(jsonb_agg(row_to_json(p) ORDER BY p.category, p.code), '[]'::jsonb) INTO v_perms FROM public.permissions p;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'profile_id', pr.id, 'base_role', pr.role, 'employee_code', e.employee_code,
    'display_name', COALESCE(e.full_name, 'Admin (' || left(pr.id::text, 8) || ')'),
    'employee_status', e.status
  ) ORDER BY COALESCE(e.full_name, pr.id::text)), '[]'::jsonb) INTO v_users
  FROM public.profiles pr
  JOIN public.user_company_memberships ucm ON ucm.profile_id = pr.id AND ucm.company_id = v_co AND ucm.is_active = true AND ucm.revoked_at IS NULL
  LEFT JOIN public.employees e ON e.profile_id = pr.id AND e.company_id = v_co;

  SELECT
    COALESCE(jsonb_agg(jsonb_build_object(
      'id', ura.id, 'profile_id', ura.profile_id, 'base_role', pr.role, 'employee_code', e.employee_code,
      'display_name', COALESCE(e.full_name, 'Admin'), 'role_id', r.id, 'role_code', r.code, 'role_name', r.name,
      'hierarchy_rank', r.hierarchy_rank, 'scope_type', ura.scope_type, 'scope_id', ura.scope_id,
      'scope_label', CASE
        WHEN ura.scope_type = 'global' THEN 'Global'
        WHEN ura.scope_type = 'company' THEN 'Perusahaan: ' || COALESCE(co.code, left(ura.scope_id::text, 8))
        WHEN ura.scope_type = 'department' THEN 'Departemen: ' || COALESCE(d.name, left(ura.scope_id::text, 8))
        WHEN ura.scope_type = 'branch' THEN 'Cabang: ' || COALESCE(br.name, left(ura.scope_id::text, 8))
        WHEN ura.scope_type = 'business_unit' THEN 'Unit Bisnis: ' || COALESCE(bu.name, left(ura.scope_id::text, 8))
        ELSE ura.scope_type
      END,
      'effective_from', ura.effective_from, 'effective_to', ura.effective_to,
      'note', ura.note, 'is_active', ura.is_active, 'created_at', ura.created_at
    ) ORDER BY ura.created_at DESC), '[]'::jsonb),
    count(*) FILTER (WHERE ura.is_active = true AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date))::integer
  INTO v_assigns, v_active_assigns
  FROM public.user_role_assignments ura
  JOIN public.profiles pr ON pr.id = ura.profile_id
  JOIN public.roles r ON r.id = ura.role_id
  LEFT JOIN public.employees e ON e.profile_id = pr.id AND e.company_id = COALESCE(ura.company_id, v_co)
  LEFT JOIN public.companies co ON ura.scope_type = 'company' AND co.id = ura.scope_id
  LEFT JOIN public.departments d ON ura.scope_type = 'department' AND d.id = ura.scope_id
  LEFT JOIN public.branches br ON ura.scope_type = 'branch' AND br.id = ura.scope_id
  LEFT JOIN public.business_units bu ON ura.scope_type = 'business_unit' AND bu.id = ura.scope_id
  WHERE ura.company_id = v_co OR (v_is_super AND ura.company_id IS NULL);

  SELECT
    COALESCE(jsonb_agg(jsonb_build_object(
      'id', pd.id, 'delegator_profile_id', pd.delegator_profile_id,
      'delegator_name', COALESCE(e1.full_name, left(pd.delegator_profile_id::text, 8)),
      'delegate_profile_id', pd.delegate_profile_id,
      'delegate_name', COALESCE(e2.full_name, left(pd.delegate_profile_id::text, 8)),
      'delegated_permissions', pd.delegated_permissions, 'scope_type', pd.scope_type, 'scope_id', pd.scope_id,
      'valid_from', pd.valid_from, 'valid_until', pd.valid_until, 'revoked_at', pd.revoked_at,
      'revoke_reason', pd.revoke_reason, 'reason', pd.reason, 'created_at', pd.created_at
    ) ORDER BY pd.created_at DESC), '[]'::jsonb),
    count(*) FILTER (WHERE pd.revoked_at IS NULL AND now() BETWEEN pd.valid_from AND pd.valid_until)::integer
  INTO v_dels, v_active_dels
  FROM public.permission_delegations pd
  LEFT JOIN public.employees e1 ON e1.profile_id = pd.delegator_profile_id AND e1.company_id = COALESCE(pd.company_id, v_co)
  LEFT JOIN public.employees e2 ON e2.profile_id = pd.delegate_profile_id AND e2.company_id = COALESCE(pd.company_id, v_co)
  WHERE pd.company_id = v_co OR (v_is_super AND pd.company_id IS NULL);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', l.id, 'actor_profile_id', l.actor_profile_id,
    'actor_name', COALESCE(e.full_name, 'Admin'), 'action', l.action, 'target_type', l.target_type,
    'target_id', l.target_id, 'scope_type', l.scope_type, 'scope_id', l.scope_id,
    'details', l.details, 'created_at', l.created_at
  ) ORDER BY l.created_at DESC), '[]'::jsonb) INTO v_logs
  FROM (
    SELECT * FROM public.rbac_audit_logs
    WHERE company_id = v_co OR (v_is_super AND company_id IS NULL)
    ORDER BY created_at DESC LIMIT v_lim
  ) l
  LEFT JOIN public.employees e ON e.profile_id = l.actor_profile_id AND e.company_id = COALESCE(l.company_id, v_co);

  RETURN jsonb_build_object(
    'summary', jsonb_build_object(
      'total_roles', jsonb_array_length(v_roles),
      'total_permissions', jsonb_array_length(v_perms),
      'active_assignments', v_active_assigns,
      'active_delegations', v_active_dels
    ),
    'roles', v_roles, 'permissions', v_perms, 'users', v_users,
    'assignments', v_assigns, 'delegations', v_dels, 'audit_logs', v_logs
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. HARDEN APPROVAL ENGINE AUTHORIZATION: SCOPE & ALL DELEGATABLE TYPES (DEF-G15B3-02)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_profile_act_on_approval_step(
  p_actor_uid uuid,
  p_instance public.approval_instances,
  p_step jsonb
)
RETURNS TABLE(is_allowed boolean, via_delegation_id uuid, on_behalf_of_profile_id uuid)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_emp public.employees;
  v_actor_role text;
  v_approver_type text := p_step->>'approver_type';
  v_allow_delegation boolean := COALESCE((p_step->>'allow_delegation')::boolean, true);
  v_target_role text := NULLIF(p_step->>'target_role_code', '');
  v_target_emp_id uuid := NULLIF(p_step->>'target_employee_id', '')::uuid;
  v_req_emp public.employees;
  v_dept public.departments;
  v_designated_emp_id uuid;
  v_designated_profile_id uuid;
  v_perm_code text;
  v_del_id uuid;
  v_del_owner uuid;
  v_today date := public.today_wita();
  v_req_scope_type text;
  v_req_scope_id uuid;
BEGIN
  is_allowed := false;
  via_delegation_id := NULL;
  on_behalf_of_profile_id := NULL;

  IF p_actor_uid IS NULL OR p_instance.id IS NULL OR p_step IS NULL THEN RETURN NEXT; RETURN; END IF;

  -- Mandatory Tenant Isolation + Anti-Self-Approval
  IF NOT public.can_access_company(p_instance.company_id) THEN RETURN NEXT; RETURN; END IF;
  IF p_actor_uid = p_instance.requester_profile_id THEN RETURN NEXT; RETURN; END IF;

  SELECT pr.role INTO v_actor_role FROM public.profiles pr WHERE pr.id = p_actor_uid;
  IF v_actor_role IS NULL THEN RETURN NEXT; RETURN; END IF;

  -- Active membership check for the actor in instance's company
  IF NOT public.is_explicit_global_super_admin(p_actor_uid) AND NOT EXISTS (
    SELECT 1 FROM public.user_company_memberships ucm
    JOIN public.companies c ON c.id = ucm.company_id AND c.is_active = true
    WHERE ucm.profile_id = p_actor_uid AND ucm.company_id = p_instance.company_id
      AND ucm.is_active = true AND ucm.revoked_at IS NULL
  ) THEN
    RETURN NEXT; RETURN;
  END IF;

  SELECT * INTO v_actor_emp FROM public.employees e
  WHERE e.profile_id = p_actor_uid AND e.company_id = p_instance.company_id AND e.status = 'active' LIMIT 1;

  IF v_actor_role = 'employee' AND v_actor_emp.id IS NULL THEN
    -- Allow multi-company admin who holds an active employee row in another company + active membership here
    IF NOT EXISTS (SELECT 1 FROM public.employees e2 WHERE e2.profile_id = p_actor_uid AND e2.status = 'active') THEN
      RETURN NEXT; RETURN;
    END IF;
  END IF;

  IF p_instance.requester_employee_id IS NOT NULL AND v_actor_emp.id = p_instance.requester_employee_id THEN
    RETURN NEXT; RETURN;
  END IF;

  IF p_instance.requester_employee_id IS NOT NULL THEN
    SELECT * INTO v_req_emp FROM public.employees WHERE id = p_instance.requester_employee_id;
    SELECT * INTO v_dept FROM public.departments WHERE id = v_req_emp.department_id;
  END IF;

  v_req_scope_type := CASE WHEN p_instance.department_id IS NOT NULL THEN 'department' ELSE 'company' END;
  v_req_scope_id := COALESCE(p_instance.department_id, p_instance.company_id);

  IF v_approver_type IN ('solid_manager', 'department_head', 'specific_employee') THEN
    IF v_approver_type = 'solid_manager' THEN
      v_designated_emp_id := COALESCE(NULLIF(p_step->>'resolved_manager_employee_id', '')::uuid, v_req_emp.manager_id);
    ELSIF v_approver_type = 'department_head' THEN
      v_designated_emp_id := COALESCE(NULLIF(p_step->>'resolved_department_head_employee_id', '')::uuid, v_dept.head_employee_id);
    ELSE
      v_designated_emp_id := v_target_emp_id;
    END IF;

    IF v_designated_emp_id IS NULL THEN RETURN NEXT; RETURN; END IF;
    IF v_actor_emp.id IS NOT NULL AND v_actor_emp.id = v_designated_emp_id THEN
      is_allowed := true; RETURN NEXT; RETURN;
    END IF;

    IF v_allow_delegation THEN
      SELECT e.profile_id INTO v_designated_profile_id
      FROM public.employees e
      WHERE e.id = v_designated_emp_id AND e.company_id = p_instance.company_id AND e.status = 'active';
      v_perm_code := public.approval_module_permission_code(p_instance.module_type, 'manager');

      IF v_designated_profile_id IS NOT NULL THEN
        SELECT pd.id INTO v_del_id
        FROM public.permission_delegations pd
        WHERE pd.delegator_profile_id = v_designated_profile_id
          AND pd.delegate_profile_id = p_actor_uid
          AND pd.company_id = p_instance.company_id
          AND pd.revoked_at IS NULL
          AND now() BETWEEN pd.valid_from AND pd.valid_until
          AND v_perm_code = ANY(pd.delegated_permissions)
          AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, v_req_scope_type, v_req_scope_id)
          AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm_code, pd.scope_type, pd.scope_id)
        ORDER BY pd.valid_until DESC LIMIT 1;

        IF v_del_id IS NOT NULL THEN
          is_allowed := true; via_delegation_id := v_del_id; on_behalf_of_profile_id := v_designated_profile_id;
          RETURN NEXT; RETURN;
        END IF;
      END IF;
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  IF v_approver_type = 'hr' THEN
    v_perm_code := public.approval_module_permission_code(p_instance.module_type, 'hr');
    IF public.profile_has_operational_direct_permission(p_actor_uid, v_perm_code, 'company', p_instance.company_id)
       OR (p_instance.department_id IS NOT NULL AND public.profile_has_operational_direct_permission(p_actor_uid, v_perm_code, 'department', p_instance.department_id)) THEN
      is_allowed := true; RETURN NEXT; RETURN;
    END IF;

    IF v_allow_delegation THEN
      SELECT pd.id, pd.delegator_profile_id INTO v_del_id, v_del_owner
      FROM public.permission_delegations pd
      WHERE pd.delegate_profile_id = p_actor_uid
        AND pd.company_id = p_instance.company_id
        AND pd.revoked_at IS NULL
        AND now() BETWEEN pd.valid_from AND pd.valid_until
        AND v_perm_code = ANY(pd.delegated_permissions)
        AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, v_req_scope_type, v_req_scope_id)
        AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm_code, pd.scope_type, pd.scope_id)
      ORDER BY pd.valid_until DESC LIMIT 1;

      IF v_del_id IS NOT NULL THEN
        is_allowed := true; via_delegation_id := v_del_id; on_behalf_of_profile_id := v_del_owner;
        RETURN NEXT; RETURN;
      END IF;
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  IF v_approver_type = 'finance' THEN
    IF public.profile_has_operational_direct_permission(p_actor_uid, 'payroll.approve', 'company', p_instance.company_id) THEN
      is_allowed := true; RETURN NEXT; RETURN;
    END IF;

    IF v_allow_delegation THEN
      SELECT pd.id, pd.delegator_profile_id INTO v_del_id, v_del_owner
      FROM public.permission_delegations pd
      WHERE pd.delegate_profile_id = p_actor_uid
        AND pd.company_id = p_instance.company_id
        AND pd.revoked_at IS NULL
        AND now() BETWEEN pd.valid_from AND pd.valid_until
        AND 'payroll.approve' = ANY(pd.delegated_permissions)
        AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, 'company', p_instance.company_id)
        AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, 'payroll.approve', pd.scope_type, pd.scope_id)
      ORDER BY pd.valid_until DESC LIMIT 1;

      IF v_del_id IS NOT NULL THEN
        is_allowed := true; via_delegation_id := v_del_id; on_behalf_of_profile_id := v_del_owner;
        RETURN NEXT; RETURN;
      END IF;
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  IF v_approver_type = 'specific_role' AND v_target_role IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.user_role_assignments ura
      JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code = v_target_role AND r.code <> 'employee_self'
      WHERE ura.profile_id = p_actor_uid AND ura.is_active = true
        AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
        AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, v_req_scope_type, v_req_scope_id)
    ) THEN
      is_allowed := true; RETURN NEXT; RETURN;
    END IF;

    IF v_allow_delegation THEN
      v_perm_code := public.approval_module_permission_code(p_instance.module_type, 'hr');
      SELECT pd.id, pd.delegator_profile_id INTO v_del_id, v_del_owner
      FROM public.permission_delegations pd
      JOIN public.user_role_assignments ura ON ura.profile_id = pd.delegator_profile_id AND ura.is_active = true
        AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
      JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code = v_target_role AND r.code <> 'employee_self'
      WHERE pd.delegate_profile_id = p_actor_uid
        AND pd.company_id = p_instance.company_id
        AND pd.revoked_at IS NULL
        AND now() BETWEEN pd.valid_from AND pd.valid_until
        AND (v_perm_code = ANY(pd.delegated_permissions) OR public.approval_module_permission_code(p_instance.module_type, 'manager') = ANY(pd.delegated_permissions))
        AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, v_req_scope_type, v_req_scope_id)
        AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, v_req_scope_type, v_req_scope_id)
      ORDER BY pd.valid_until DESC LIMIT 1;

      IF v_del_id IS NOT NULL THEN
        is_allowed := true; via_delegation_id := v_del_id; on_behalf_of_profile_id := v_del_owner;
        RETURN NEXT; RETURN;
      END IF;
    END IF;
  END IF;

  RETURN NEXT;
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. WORKFLOW VALIDATION HARDENING (DEF-G15B3-07)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_upsert_approval_workflow(
  p_workflow_code text,
  p_module_type text,
  p_name text,
  p_description text DEFAULT NULL,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL,
  p_effective_from date DEFAULT NULL,
  p_effective_to date DEFAULT NULL,
  p_is_active boolean DEFAULT true,
  p_steps jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_code text := lower(trim(COALESCE(p_workflow_code, '')));
  v_mod text := lower(trim(COALESCE(p_module_type, '')));
  v_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_scope_id uuid := p_scope_id;
  v_wf_company_id uuid;
  v_eff_from date := COALESCE(p_effective_from, public.today_wita());
  v_latest public.approval_workflows;
  v_wf public.approval_workflows;
  v_next_version integer := 1;
  v_step jsonb;
  v_step_count integer := 0;
  v_target_emp uuid;
  v_approver_type text;
  v_approval_mode text;
  v_inconsistent_order integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Scope workflow tidak valid.';
  END IF;

  IF v_scope = 'global' AND NOT public.is_explicit_global_super_admin(v_uid) THEN
    v_scope := 'company';
    v_scope_id := v_company_id;
  END IF;

  PERFORM public.validate_rbac_scope(v_scope, v_scope_id);

  IF v_scope = 'global' THEN
    v_wf_company_id := NULL;
  ELSE
    v_wf_company_id := public.resolve_scope_company_id(v_scope, v_scope_id);
    IF v_wf_company_id IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Scope workflow berada di luar perusahaan aktif Anda.';
    END IF;
  END IF;

  IF NOT (
    public.has_operational_permission('access_control.manage', v_scope, v_scope_id)
    OR public.has_operational_permission('organization.manage', v_scope, v_scope_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hak akses access_control.manage atau organization.manage diperlukan.';
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,59}$' THEN RAISE EXCEPTION 'VALIDATION_FAILED: Kode workflow tidak valid.'; END IF;
  IF v_mod NOT IN ('leave', 'overtime', 'attendance_correction', 'payroll') THEN RAISE EXCEPTION 'VALIDATION_FAILED: Modul workflow tidak valid.'; END IF;
  IF p_effective_to IS NOT NULL AND p_effective_to < v_eff_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal berakhir workflow tidak boleh sebelum tanggal mulai.';
  END IF;
  IF p_steps IS NULL OR jsonb_typeof(p_steps) <> 'array' OR jsonb_array_length(p_steps) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Workflow wajib memiliki minimal 1 langkah persetujuan.';
  END IF;

  -- Ensure all steps sharing the same step_order use a consistent approval_mode (all vs any)
  SELECT (s->>'step_order')::integer INTO v_inconsistent_order
  FROM jsonb_array_elements(p_steps) s
  GROUP BY (s->>'step_order')::integer
  HAVING count(DISTINCT lower(COALESCE(NULLIF(trim(s->>'approval_mode'), ''), 'all'))) > 1
  LIMIT 1;
  IF v_inconsistent_order IS NOT NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Mode persetujuan (all/any) pada tahap paralel % harus seragam.', v_inconsistent_order;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_wf:' || v_code));

  SELECT * INTO v_latest FROM public.approval_workflows WHERE workflow_code = v_code ORDER BY version DESC LIMIT 1 FOR UPDATE;
  IF v_latest.id IS NOT NULL THEN
    IF v_latest.company_id IS DISTINCT FROM v_wf_company_id THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kode workflow % dimiliki oleh perusahaan lain.', v_code;
    END IF;
    IF v_latest.module_type <> v_mod THEN RAISE EXCEPTION 'VALIDATION_FAILED: Modul workflow tidak dapat diubah untuk kode yang sama.'; END IF;
    v_next_version := v_latest.version + 1;
    IF COALESCE(p_is_active, true) THEN
      UPDATE public.approval_workflows SET is_active = false WHERE workflow_code = v_code AND is_active = true;
    END IF;
  END IF;

  INSERT INTO public.approval_workflows (
    company_id, workflow_code, version, module_type, name, description,
    scope_type, scope_id, effective_from, effective_to, is_active, is_locked, created_by
  )
  VALUES (
    v_wf_company_id, v_code, v_next_version, v_mod, trim(p_name), NULLIF(trim(COALESCE(p_description, '')), ''),
    v_scope, v_scope_id, v_eff_from, p_effective_to, COALESCE(p_is_active, true), false, v_uid
  )
  RETURNING * INTO v_wf;

  FOR v_step IN SELECT * FROM jsonb_array_elements(p_steps) LOOP
    v_step_count := v_step_count + 1;
    v_approver_type := lower(trim(COALESCE(v_step->>'approver_type', '')));
    v_approval_mode := lower(COALESCE(NULLIF(trim(v_step->>'approval_mode'), ''), 'all'));
    IF v_approver_type NOT IN ('solid_manager', 'department_head', 'hr', 'finance', 'specific_role', 'specific_employee') THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Tipe approver "%" tidak valid.', v_approver_type;
    END IF;
    IF v_approval_mode NOT IN ('all', 'any') THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Mode persetujuan "%" tidak valid (harus all atau any).', v_approval_mode;
    END IF;

    v_target_emp := NULLIF(trim(COALESCE(v_step->>'target_employee_id', '')), '')::uuid;
    IF v_approver_type = 'specific_employee' AND v_target_emp IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan target wajib dipilih untuk approver_type specific_employee.';
    END IF;
    IF v_target_emp IS NOT NULL AND v_wf_company_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.employees e WHERE e.id = v_target_emp AND e.company_id = v_wf_company_id
    ) THEN
      RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Approver karyawan spesifik berada di luar perusahaan workflow.';
    END IF;

    INSERT INTO public.approval_workflow_steps (
      workflow_id, step_order, parallel_group_key, approval_mode, step_name, approver_type,
      target_role_code, target_employee_id, allow_delegation, skip_if_unassigned, sla_hours, escalation_target
    )
    VALUES (
      v_wf.id, COALESCE((v_step->>'step_order')::integer, v_step_count),
      COALESCE(NULLIF(trim(v_step->>'parallel_group_key'), ''), 'seq_' || v_step_count::text),
      v_approval_mode,
      trim(COALESCE(v_step->>'step_name', 'Langkah ' || v_step_count::text)),
      v_approver_type,
      NULLIF(trim(COALESCE(v_step->>'target_role_code', '')), ''),
      v_target_emp,
      COALESCE((v_step->>'allow_delegation')::boolean, true),
      COALESCE((v_step->>'skip_if_unassigned')::boolean, false),
      COALESCE((v_step->>'sla_hours')::integer, 24),
      COALESCE(NULLIF(lower(trim(v_step->>'escalation_target')), ''), 'hr')
    );
  END LOOP;

  RETURN jsonb_build_object('workflow_id', v_wf.id, 'workflow_code', v_wf.workflow_code, 'version', v_wf.version, 'step_count', v_step_count);
END;
$$;

-- -----------------------------------------------------------------------------
-- 12. SUBMIT APPROVAL INSTANCE WITH LOCKED ENTITY/WORKFLOW + NOTIFICATIONS (DEF-G15B3-04, 05, 06, 07)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_approval_instance(
  p_module_type text,
  p_entity_id uuid,
  p_idempotency_key text DEFAULT NULL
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
  v_entity_status text := NULL;
  v_dept_id uuid := NULL;
  v_dept_head_emp_id uuid := NULL;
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

  -- Canonical root lock for entity submission vs cancel
  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:' || v_mod || ':' || p_entity_id::text));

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
    SELECT lr.company_id, lr.assigned_manager_id, lr.status INTO v_entity_company_id, v_manager_emp_id, v_entity_status
    FROM public.leave_requests lr WHERE lr.id = p_entity_id FOR UPDATE;
    IF v_entity_company_id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.'; END IF;
    IF v_entity_status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS: Pengajuan izin berstatus % tidak dapat dikirim ke persetujuan.', v_entity_status; END IF;
    SELECT e.* INTO v_emp FROM public.leave_requests lr JOIN public.employees e ON e.id = lr.employee_id WHERE lr.id = p_entity_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('leave.manage', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSIF v_mod = 'overtime' THEN
    SELECT o.assigned_manager_id, o.status INTO v_manager_emp_id, v_entity_status
    FROM public.overtime_requests o WHERE o.id = p_entity_id FOR UPDATE;
    SELECT e.* INTO v_emp FROM public.overtime_requests o JOIN public.employees e ON e.id = o.employee_id WHERE o.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.'; END IF;
    IF v_entity_status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS: Pengajuan lembur berstatus % tidak dapat dikirim ke persetujuan.', v_entity_status; END IF;
    v_entity_company_id := v_emp.company_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('overtime.approve', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSIF v_mod = 'attendance_correction' THEN
    SELECT c.assigned_manager_id, c.status INTO v_manager_emp_id, v_entity_status
    FROM public.attendance_correction_requests c WHERE c.id = p_entity_id FOR UPDATE;
    SELECT e.* INTO v_emp FROM public.attendance_correction_requests c JOIN public.employees e ON e.id = c.employee_id WHERE c.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.'; END IF;
    IF v_entity_status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS: Pengajuan koreksi berstatus % tidak dapat dikirim ke persetujuan.', v_entity_status; END IF;
    v_entity_company_id := v_emp.company_id;
    IF NOT public.can_access_company(v_entity_company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('attendance.manage', v_emp.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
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
    SELECT d.business_unit_id, d.head_employee_id INTO v_bu_id, v_dept_head_emp_id FROM public.departments d WHERE d.id = v_dept_id;
    v_manager_emp_id := COALESCE(v_manager_emp_id, v_emp.manager_id);
  END IF;

  -- Lock chosen active workflow FOR UPDATE to prevent torn snapshots during concurrent workflow update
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
    COALESCE(w.company_id = v_entity_company_id, false) DESC,
    CASE w.scope_type WHEN 'department' THEN 1 WHEN 'branch' THEN 2 WHEN 'business_unit' THEN 3 WHEN 'company' THEN 4 ELSE 5 END ASC,
    w.version DESC
  LIMIT 1
  FOR UPDATE;

  IF v_wf.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Tidak ada workflow persetujuan aktif untuk modul %.', v_mod; END IF;

  UPDATE public.approval_workflows SET is_locked = true WHERE id = v_wf.id AND is_locked = false;

  FOR v_step IN SELECT * FROM public.approval_workflow_steps WHERE workflow_id = v_wf.id ORDER BY step_order ASC, created_at ASC LOOP
    IF v_step.approver_type = 'solid_manager' AND v_manager_emp_id IS NULL AND v_step.skip_if_unassigned THEN CONTINUE; END IF;
    IF v_step.approver_type = 'department_head' AND v_dept_head_emp_id IS NULL AND v_step.skip_if_unassigned THEN CONTINUE; END IF;

    v_steps_json := v_steps_json || jsonb_build_array(jsonb_build_object(
      'id', v_step.id, 'step_order', v_step.step_order, 'parallel_group_key', v_step.parallel_group_key,
      'approval_mode', v_step.approval_mode, 'step_name', v_step.step_name, 'approver_type', v_step.approver_type,
      'target_role_code', v_step.target_role_code, 'target_employee_id', v_step.target_employee_id,
      'resolved_manager_employee_id', CASE WHEN v_step.approver_type = 'solid_manager' THEN v_manager_emp_id ELSE NULL END,
      'resolved_department_head_employee_id', CASE WHEN v_step.approver_type = 'department_head' THEN v_dept_head_emp_id ELSE NULL END,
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
    company_id, instance_id, step_order, step_name, approver_type,
    actor_profile_id, actor_employee_id, action, previous_status, new_status, note
  )
  VALUES (
    v_entity_company_id, v_inst.id, v_first_order, 'Pengajuan Awal', 'requester',
    v_uid, v_emp.id, 'submitted', 'draft', 'pending', 'Workflow ' || v_wf.workflow_code || ' v' || v_wf.version::text
  );

  -- Deduplicated submission notification
  PERFORM public.emit_notification(
    v_entity_company_id,
    v_uid,
    v_uid,
    'approval_submitted',
    v_mod,
    p_entity_id,
    v_inst.id,
    'Pengajuan Dikirim ke Workflow Persetujuan',
    'Pengajuan modul ' || v_mod || ' masuk ke alur ' || v_wf.name || ' (v' || v_wf.version::text || ').',
    jsonb_build_object('workflow_code', v_wf.workflow_code, 'version', v_wf.version),
    'approval_submitted:' || v_inst.id::text || ':req'
  );

  RETURN v_inst;
END;
$$;

-- -----------------------------------------------------------------------------
-- 13. PROCESS APPROVAL ACTION — FIX 42703 CRASH, LOCK DELEGATION, AUDIT TRAIL, BALANCE/ATTENDANCE SYNC & NOTIFICATIONS (DEF-G15B3-03, 04, 05, 06, 07, 12)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_approval_action(
  p_instance_id uuid,
  p_action text,
  p_note text DEFAULT NULL,
  p_step_id uuid DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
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

    UPDATE public.approval_instances SET overall_status = 'cancelled', completed_at = now()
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
        current_step_started_at = now(), current_step_due_at = now() + make_interval(hours => v_first_sla)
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

    -- Keep underlying module stage aligned when resubmitted directly via engine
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
  IF v_inst.overall_status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  IF v_action IN ('rejected', 'returned') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan wajib minimal 3 karakter.';
  END IF;
  IF v_uid = v_inst.requester_profile_id OR (v_inst.requester_employee_id IS NOT NULL AND v_actor_emp_id = v_inst.requester_employee_id) THEN
    RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN';
  END IF;

  SELECT count(*)::integer INTO v_group_total
  FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
  WHERE (s->>'step_order')::integer = v_inst.current_step_order;

  -- Prevent same actor from approving multiple parallel ALL branches on the same step_order (DEF-G15B3-07)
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

  -- DEF-G15B3-04: Serialize delegated approval against concurrent delegation revocation
  IF v_via_del_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('rbac_delegation:' || v_via_del_id::text));
    SELECT * INTO v_del_row FROM public.permission_delegations WHERE id = v_via_del_id FOR SHARE;
    IF v_del_row.id IS NULL OR v_del_row.revoked_at IS NOT NULL OR NOT (now() BETWEEN v_del_row.valid_from AND v_del_row.valid_until) THEN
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

    UPDATE public.approval_instances SET overall_status = 'rejected', completed_at = now()
    WHERE id = v_inst.id RETURNING * INTO v_updated;

    -- DEF-G15B3-12: Use REAL reviewed_by/reviewed_at/review_note columns on all 3 tables!
    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET status = 'rejected', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = now(), review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
      INSERT INTO public.leave_approval_logs (leave_request_id, actor_profile_id, actor_role_label, action, note)
      VALUES (v_inst.entity_id, v_uid, CASE WHEN v_matched_step->>'approver_type' IN ('solid_manager', 'department_head', 'specific_employee') THEN 'manager' ELSE 'hr' END, 'rejected', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET status = 'rejected', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = now(), review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
      INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
      VALUES (v_inst.entity_id, v_uid, CASE WHEN v_matched_step->>'approver_type' IN ('solid_manager', 'department_head', 'specific_employee') THEN 'manager' ELSE 'hr' END, 'rejected', CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END);
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET status = 'rejected', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = now(), review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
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

  -- APPROVED: determine whether this decision completes current step group and/or entire workflow
  v_group_mode := COALESCE(v_matched_step->>'approval_mode', 'all');
  SELECT count(DISTINCT d.step_id)::integer INTO v_group_approved
  FROM public.approval_step_decisions d
  WHERE d.instance_id = v_inst.id AND d.step_order = v_inst.current_step_order
    AND d.action = 'approved' AND d.created_at >= v_inst.current_step_started_at;

  SELECT MIN((s->>'step_order')::integer) INTO v_next_order
  FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
  WHERE (s->>'step_order')::integer > v_inst.current_step_order;

  -- Does this approval finish the entire instance?
  IF NOT (v_group_mode = 'all' AND (v_group_approved + 1) < v_group_total) AND v_next_order IS NULL THEN
    -- TERMINAL APPROVAL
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

    UPDATE public.approval_instances SET overall_status = 'approved', completed_at = now()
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
        SET status = 'approved', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = now(),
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
        SET status = 'approved', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = now(),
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
            reviewed_by = v_uid, reviewed_at = now(), review_note = COALESCE(v_note, review_note), applied_at = now()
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

  -- INTERMEDIATE APPROVAL (still pending on same parallel group OR advancing to next step)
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
  SET current_step_order = v_next_order, current_step_started_at = now(),
      current_step_due_at = now() + make_interval(hours => v_next_sla)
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

-- -----------------------------------------------------------------------------
-- 14. HARDEN admin_escalate_overdue_approvals WITH CANONICAL ADVISORY LOCK + NOTIFICATIONS (DEF-G15B3-04, 05, 06)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_escalate_overdue_approvals(
  p_instance_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_note text := COALESCE(NULLIF(trim(COALESCE(p_note, '')), ''), 'Eskalasi SLA terkontrol');
  v_candidate_id uuid;
  v_inst public.approval_instances;
  v_new_steps jsonb;
  v_esc_target text;
  v_dec_id uuid;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL OR NOT (
    public.has_operational_permission('access_control.manage', 'company', v_company_id)
    OR public.has_operational_permission('leave.manage', 'company', v_company_id)
    OR public.has_operational_permission('attendance.manage', 'company', v_company_id)
    OR public.has_operational_permission('payroll.approve', 'company', v_company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  FOR v_candidate_id IN
    SELECT id FROM public.approval_instances
    WHERE company_id = v_company_id
      AND overall_status = 'pending'
      AND (
        (p_instance_id IS NOT NULL AND id = p_instance_id)
        OR (p_instance_id IS NULL AND current_step_due_at IS NOT NULL AND current_step_due_at < now())
      )
    ORDER BY created_at ASC
  LOOP
    -- Canonical lock identical to process_approval_action -> prevents escalation-vs-approval race!
    PERFORM pg_advisory_xact_lock(hashtext('approval_instance:' || v_candidate_id::text));

    SELECT * INTO v_inst FROM public.approval_instances
    WHERE id = v_candidate_id AND company_id = v_company_id AND overall_status = 'pending'
    FOR UPDATE;

    IF v_inst.id IS NULL THEN CONTINUE; END IF;
    IF p_instance_id IS NULL AND NOT (v_inst.current_step_due_at IS NOT NULL AND v_inst.current_step_due_at < now()) THEN
      CONTINUE;
    END IF;

    SELECT COALESCE(s->>'escalation_target', 'hr') INTO v_esc_target
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_inst.current_step_order LIMIT 1;

    SELECT jsonb_agg(
      CASE WHEN (s->>'step_order')::integer = v_inst.current_step_order THEN
        jsonb_set(
          jsonb_set(s, '{approver_type}', to_jsonb(CASE WHEN v_esc_target IN ('hr', 'finance') THEN v_esc_target ELSE 'specific_role' END)),
          '{target_role_code}', CASE WHEN v_esc_target IN ('company_admin', 'super_admin') THEN to_jsonb(v_esc_target) ELSE 'null'::jsonb END
        )
      ELSE s END
    ) INTO v_new_steps FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s;

    UPDATE public.approval_instances
    SET workflow_snapshot = jsonb_set(workflow_snapshot, '{steps}', v_new_steps),
        escalated_count = escalated_count + 1,
        last_escalated_at = now(),
        current_step_due_at = now() + interval '24 hours'
    WHERE id = v_inst.id;

    INSERT INTO public.approval_step_decisions (
      company_id, instance_id, step_order, step_name, approver_type,
      actor_profile_id, action, previous_status, new_status, note
    )
    VALUES (
      v_company_id, v_inst.id, v_inst.current_step_order, 'Eskalasi SLA -> ' || v_esc_target,
      v_esc_target, v_uid, 'escalated', 'pending', 'pending', v_note
    )
    RETURNING id INTO v_dec_id;

    IF v_inst.current_step_due_at IS NOT NULL AND v_inst.current_step_due_at < now() THEN
      PERFORM public.emit_notification(
        v_company_id, v_inst.requester_profile_id, v_uid, 'sla_overdue',
        v_inst.module_type, v_inst.entity_id, v_inst.id,
        'Batas SLA Persetujuan Terlewati',
        'Tahap ' || v_inst.current_step_order::text || ' melewati batas SLA dan telah dieskalasi ke ' || v_esc_target || '.',
        jsonb_build_object('decision_id', v_dec_id, 'target', v_esc_target),
        'sla_overdue:' || v_inst.id::text || ':' || (v_inst.escalated_count + 1)::text
      );
    END IF;

    PERFORM public.emit_notification(
      v_company_id, v_inst.requester_profile_id, v_uid, 'approval_escalated',
      v_inst.module_type, v_inst.entity_id, v_inst.id,
      'Pengajuan Dieskalasi ke ' || v_esc_target,
      'Pengajuan modul ' || v_inst.module_type || ' dieskalasi ke ' || v_esc_target || '. Catatan: ' || v_note,
      jsonb_build_object('decision_id', v_dec_id, 'target', v_esc_target),
      'approval_escalated:' || v_dec_id::text
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('escalated_count', v_count);
END;
$$;

-- -----------------------------------------------------------------------------
-- 15. CANCEL & RESUBMIT SYNCHRONIZATION WITH ENTERPRISE APPROVAL ENGINE (DEF-G15B3-03, 04)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_leave_request(p_leave_id uuid)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.leave_requests;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:leave:' || p_leave_id::text));

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM public.process_approval_action(v_existing.approval_instance_id, 'cancelled', 'Dibatalkan oleh pemohon', NULL, NULL);
    SELECT * INTO v_row FROM public.leave_requests WHERE id = p_leave_id;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));
    UPDATE public.leave_requests SET status = 'cancelled', approval_stage = 'completed'
    WHERE id = p_leave_id RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.leave_approval_logs (leave_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'cancelled', NULL);

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_overtime_request(p_overtime_id uuid)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.overtime_requests;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:overtime:' || p_overtime_id::text));

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM public.process_approval_action(v_existing.approval_instance_id, 'cancelled', 'Dibatalkan oleh pemohon', NULL, NULL);
    SELECT * INTO v_row FROM public.overtime_requests WHERE id = p_overtime_id;
  ELSE
    UPDATE public.overtime_requests SET status = 'cancelled', approval_stage = 'completed'
    WHERE id = p_overtime_id RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'cancelled', NULL);

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_attendance_correction_request(p_correction_id uuid)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.attendance_correction_requests;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:attendance_correction:' || p_correction_id::text));

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM public.process_approval_action(v_existing.approval_instance_id, 'cancelled', 'Dibatalkan oleh pemohon', NULL, NULL);
    SELECT * INTO v_row FROM public.attendance_correction_requests WHERE id = p_correction_id;
  ELSE
    UPDATE public.attendance_correction_requests SET status = 'cancelled', approval_stage = 'completed'
    WHERE id = p_correction_id RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.attendance_correction_logs (correction_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'cancelled', NULL);

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.resubmit_leave_request(
  p_leave_id uuid,
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_evidence_path text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_existing public.leave_requests;
  v_lt public.leave_types;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_working_days integer;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_policy_id uuid;
  v_assign_id uuid;
  v_avail numeric(6,2);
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

  SELECT * INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF NOT public.can_access_company(v_emp.company_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:leave:' || p_leave_id::text));

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp.id OR v_existing.company_id IS DISTINCT FROM v_emp.company_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  SELECT * INTO v_lt FROM public.leave_types WHERE company_id = v_emp.company_id AND lower(code) = v_type AND is_active = true;
  IF v_lt.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid atau tidak aktif pada perusahaan Anda.'; END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date < v_today OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid (mulai minimal hari ini WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > v_lt.max_days_per_request THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin melebihi batas maksimal (%) hari.', v_lt.max_days_per_request;
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  v_working_days := public.count_leave_working_days(p_start_date, p_end_date);
  IF v_working_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
  END IF;

  IF (v_lt.requires_evidence OR (v_lt.evidence_required_after_days IS NOT NULL AND v_working_days >= v_lt.evidence_required_after_days))
     AND v_path IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin ini mewajibkan lampiran bukti.';
  END IF;

  IF v_path IS NOT NULL AND v_path IS DISTINCT FROM v_existing.evidence_path THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN RAISE EXCEPTION 'FORBIDDEN: Path bukti bukan milik Anda.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'leave-evidence' AND o.name = v_path) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID: File bukti izin tidak ditemukan.';
    END IF;
  END IF;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('approval_instance:' || v_existing.approval_instance_id::text));
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  IF v_lt.deducts_balance THEN
    IF v_existing.leave_type_id = v_lt.id AND v_existing.start_date = p_start_date AND v_existing.end_date = p_end_date AND v_existing.policy_id IS NOT NULL THEN
      v_policy_id := v_existing.policy_id; v_assign_id := v_existing.employee_leave_policy_id;
    ELSE
      SELECT a.* INTO v_assign FROM public.employee_leave_policies a
      WHERE a.employee_id = v_emp.id AND a.company_id = v_emp.company_id AND a.leave_type_id = v_lt.id
        AND a.effective_from <= p_end_date AND (a.effective_to IS NULL OR a.effective_to >= p_start_date)
      ORDER BY a.effective_from ASC LIMIT 1;
      IF v_assign.id IS NULL THEN RAISE EXCEPTION 'POLICY_NOT_ASSIGNED: Anda belum memiliki kebijakan cuti aktif untuk tanggal/jenis cuti baru.'; END IF;
      SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_assign.policy_id AND company_id = v_emp.company_id;
      IF v_pol.id IS NULL THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN: Kebijakan cuti tidak sesuai dengan perusahaan karyawan.'; END IF;
      IF p_start_date < v_assign.effective_from OR (v_assign.effective_to IS NOT NULL AND p_end_date > v_assign.effective_to)
         OR p_start_date < v_pol.effective_from OR (v_pol.effective_to IS NOT NULL AND p_end_date > v_pol.effective_to) THEN
        RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
      END IF;
      v_policy_id := v_assign.policy_id; v_assign_id := v_assign.id;
    END IF;

    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0) INTO v_avail
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = v_emp.id AND c.company_id = v_emp.company_id AND c.leave_type_id = v_lt.id
      AND c.delta_days > 0 AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_end_date AND (c.expires_at IS NULL OR c.expires_at >= p_start_date);
    IF v_avail < v_working_days THEN RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE'; END IF;
  ELSE
    v_policy_id := NULL; v_assign_id := NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id AND lr.id <> v_existing.id
      AND lr.status IN ('pending', 'approved') AND lr.start_date <= p_end_date AND lr.end_date >= p_start_date
  ) THEN RAISE EXCEPTION 'LEAVE_CONFLICT'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp.id AND a.work_date IN (SELECT public.leave_working_dates(p_start_date, p_end_date))
  ) THEN RAISE EXCEPTION 'LEAVE_CONFLICT'; END IF;

  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM set_config('peopleinsight.approval_engine_ctx', 'active', true);
  END IF;

  UPDATE public.leave_requests
  SET leave_type = v_lt.code, leave_type_id = v_lt.id, policy_id = v_policy_id, employee_leave_policy_id = v_assign_id,
      start_date = p_start_date, end_date = p_end_date, reason = v_reason, evidence_path = v_path, approval_stage = v_next_stage
  WHERE id = p_leave_id RETURNING * INTO v_row;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM public.process_approval_action(v_existing.approval_instance_id, 'resubmitted', 'Revisi pengajuan izin', NULL, NULL);
    SELECT * INTO v_row FROM public.leave_requests WHERE id = p_leave_id;
  END IF;

  INSERT INTO public.leave_approval_logs (leave_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'resubmitted', NULL);

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.resubmit_overtime_request(
  p_overtime_id uuid,
  p_work_date date,
  p_requested_start_at timestamptz,
  p_requested_end_at timestamptz,
  p_reason text
)
RETURNS public.overtime_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.overtime_requests;
  v_reason text := trim(COALESCE(p_reason, ''));
  v_est integer;
  v_next_stage text;
  v_row public.overtime_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:overtime:' || p_overtime_id::text));

  SELECT * INTO v_existing FROM public.overtime_requests WHERE id = p_overtime_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  IF p_work_date IS NULL OR p_requested_start_at IS NULL OR p_requested_end_at IS NULL OR p_requested_end_at <= p_requested_start_at THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang waktu lembur tidak valid.';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan lembur harus 5-500 karakter.';
  END IF;

  v_est := FLOOR(EXTRACT(EPOCH FROM (p_requested_end_at - p_requested_start_at)) / 60.0)::integer;
  IF v_est < 15 OR v_est > 720 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Durasi pengajuan lembur harus antara 15 dan 720 menit.';
  END IF;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('approval_instance:' || v_existing.approval_instance_id::text));
    PERFORM set_config('peopleinsight.approval_engine_ctx', 'active', true);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));
  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  UPDATE public.overtime_requests
  SET work_date = p_work_date, requested_start_at = p_requested_start_at, requested_end_at = p_requested_end_at,
      estimated_minutes = v_est, reason = v_reason, approval_stage = v_next_stage
  WHERE id = p_overtime_id RETURNING * INTO v_row;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM public.process_approval_action(v_existing.approval_instance_id, 'resubmitted', 'Revisi pengajuan lembur', NULL, NULL);
    SELECT * INTO v_row FROM public.overtime_requests WHERE id = p_overtime_id;
  END IF;

  INSERT INTO public.overtime_approval_logs (overtime_request_id, actor_profile_id, actor_role_label, action, note)
  VALUES (v_row.id, v_uid, 'employee', 'resubmitted', NULL);

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'OVERTIME_OVERLAP: Waktu lembur bertumpang tindih dengan pengajuan lain.';
END;
$$;

CREATE OR REPLACE FUNCTION public.resubmit_attendance_correction_request(
  p_correction_id uuid,
  p_correction_type text,
  p_proposed_check_in_at timestamptz,
  p_proposed_check_out_at timestamptz,
  p_reason text,
  p_evidence_path text DEFAULT NULL
)
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.attendance_correction_requests;
  v_type text := lower(trim(COALESCE(p_correction_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_next_stage text;
  v_row public.attendance_correction_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:attendance_correction:' || p_correction_id::text));

  SELECT * INTO v_existing FROM public.attendance_correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  IF v_type NOT IN ('missing_checkin', 'missing_checkout', 'incorrect_checkin', 'incorrect_checkout', 'both_times') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis koreksi tidak valid.';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan koreksi wajib 5-500 karakter.';
  END IF;

  IF v_path IS NOT NULL AND v_path IS DISTINCT FROM v_existing.evidence_path THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'correction-evidence' AND o.name = v_path) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID';
    END IF;
  END IF;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('approval_instance:' || v_existing.approval_instance_id::text));
    PERFORM set_config('peopleinsight.approval_engine_ctx', 'active', true);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));
  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  UPDATE public.attendance_correction_requests
  SET correction_type = v_type, proposed_check_in_at = p_proposed_check_in_at, proposed_check_out_at = p_proposed_check_out_at,
      reason = v_reason, evidence_path = v_path, approval_stage = v_next_stage
  WHERE id = p_correction_id RETURNING * INTO v_row;

  IF v_existing.approval_instance_id IS NOT NULL THEN
    PERFORM public.process_approval_action(v_existing.approval_instance_id, 'resubmitted', 'Revisi koreksi absensi', NULL, NULL);
    SELECT * INTO v_row FROM public.attendance_correction_requests WHERE id = p_correction_id;
  END IF;

  INSERT INTO public.attendance_correction_logs (
    correction_request_id, actor_profile_id, actor_role_label, action,
    before_check_in_at, before_check_out_at, after_check_in_at, after_check_out_at, note
  ) VALUES (
    v_row.id, v_uid, 'employee', 'resubmitted',
    v_existing.original_check_in_at, v_existing.original_check_out_at,
    v_row.proposed_check_in_at, v_row.proposed_check_out_at, NULL
  );

  RETURN v_row;
END;
$$;

-- -----------------------------------------------------------------------------
-- 16. HISTORY, MONITORING V2 (DEPT FILTER) & PERSONAL APPROVAL HISTORY (DEF-G15B3-06, 09)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_approval_instance_history(p_instance_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inst public.approval_instances;
  v_can_act_current boolean := false;
  v_step jsonb;
  v_check record;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_inst FROM public.approval_instances WHERE id = p_instance_id;
  IF v_inst.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Instance persetujuan tidak ditemukan.'; END IF;
  IF NOT public.can_access_company(v_inst.company_id) THEN RAISE EXCEPTION 'CROSS_COMPANY_FORBIDDEN'; END IF;

  -- Also allow active current-step approvers & delegates to view timeline before deciding (DEF-G15B3-09)
  IF v_inst.overall_status = 'pending' THEN
    FOR v_step IN
      SELECT s FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
      WHERE (s->>'step_order')::integer = v_inst.current_step_order
    LOOP
      SELECT * INTO v_check FROM public.can_profile_act_on_approval_step(v_uid, v_inst, v_step);
      IF v_check.is_allowed THEN v_can_act_current := true; EXIT; END IF;
    END LOOP;
  END IF;

  IF NOT (
    v_inst.requester_profile_id = v_uid
    OR v_can_act_current
    OR EXISTS (SELECT 1 FROM public.approval_step_decisions d WHERE d.instance_id = p_instance_id AND d.actor_profile_id = v_uid)
    OR public.has_operational_permission('access_control.view', 'company', v_inst.company_id)
    OR public.has_operational_permission('leave.manage', 'company', v_inst.company_id)
    OR public.has_operational_permission('attendance.manage', 'company', v_inst.company_id)
    OR public.has_operational_permission('payroll.approve', 'company', v_inst.company_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'instance_id', d.instance_id,
    'company_id', d.company_id,
    'step_order', d.step_order,
    'step_name', d.step_name,
    'approver_type', d.approver_type,
    'actor_profile_id', d.actor_profile_id,
    'actor_name', COALESCE(ea.full_name, 'Admin (' || left(d.actor_profile_id::text, 8) || ')'),
    'acted_via_delegation_id', d.acted_via_delegation_id,
    'on_behalf_of_profile_id', d.on_behalf_of_profile_id,
    'on_behalf_of_name', CASE WHEN d.on_behalf_of_profile_id IS NOT NULL THEN COALESCE(eb.full_name, left(d.on_behalf_of_profile_id::text, 8)) ELSE NULL END,
    'action', d.action,
    'previous_status', d.previous_status,
    'new_status', d.new_status,
    'note', d.note,
    'created_at', d.created_at
  ) ORDER BY d.created_at ASC), '[]'::jsonb) INTO v_rows
  FROM public.approval_step_decisions d
  LEFT JOIN public.employees ea ON ea.profile_id = d.actor_profile_id AND ea.company_id = d.company_id
  LEFT JOIN public.employees eb ON eb.profile_id = d.on_behalf_of_profile_id AND eb.company_id = d.company_id
  WHERE d.instance_id = p_instance_id;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_approval_monitoring_v2(
  p_module_type text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_only_overdue boolean DEFAULT false,
  p_department_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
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
           (ai.overall_status = 'pending' AND ai.current_step_due_at IS NOT NULL AND ai.current_step_due_at < now()) AS is_overdue,
           ai.escalated_count, ai.last_escalated_at, ai.completed_at, ai.created_at,
           CASE WHEN v_is_finance_only AND ai.module_type = 'payroll' THEN 'Periode Payroll' ELSE COALESCE(e.full_name, 'Admin') END AS requester_name,
           CASE WHEN v_is_finance_only AND ai.module_type = 'payroll' THEN 'PAYROLL' ELSE COALESCE(e.employee_code, '-') END AS requester_code
    FROM public.approval_instances ai
    LEFT JOIN public.employees e ON e.id = ai.requester_employee_id
    LEFT JOIN public.departments dept ON dept.id = ai.department_id
    WHERE ai.company_id = v_company_id
      AND (p_module_type IS NULL OR ai.module_type = lower(trim(p_module_type)))
      AND (p_status IS NULL OR ai.overall_status = lower(trim(p_status)))
      AND (p_department_id IS NULL OR ai.department_id = p_department_id)
      AND (NOT COALESCE(p_only_overdue, false) OR (ai.overall_status = 'pending' AND ai.current_step_due_at < now()))
      AND (NOT v_is_finance_only OR ai.module_type IN ('payroll', 'overtime'))
    ORDER BY (ai.overall_status = 'pending' AND ai.current_step_due_at < now()) DESC, ai.created_at DESC LIMIT 200
  ) t;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_approval_monitoring_v2(text, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_approval_monitoring_v2(text, text, boolean, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_approval_monitoring(
  p_module_type text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_only_overdue boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.get_approval_monitoring_v2(p_module_type, p_status, p_only_overdue, NULL);
$$;

CREATE OR REPLACE FUNCTION public.get_my_approval_history(p_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company_id uuid := public.current_active_company_id();
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_company_id IS NULL THEN RETURN '[]'::jsonb; END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows FROM (
    SELECT d.id AS decision_id, d.instance_id, d.company_id, ai.module_type, ai.entity_id,
           ai.workflow_snapshot->>'workflow_name' AS workflow_name, ai.workflow_version,
           d.step_order, d.step_name, d.approver_type, d.action, d.previous_status, d.new_status,
           d.acted_via_delegation_id, d.on_behalf_of_profile_id, d.note, d.created_at,
           ai.overall_status AS current_overall_status,
           COALESCE(e.full_name, 'Periode Payroll') AS requester_name,
           COALESCE(e.employee_code, 'PAYROLL') AS requester_code
    FROM public.approval_step_decisions d
    JOIN public.approval_instances ai ON ai.id = d.instance_id
    LEFT JOIN public.employees e ON e.id = ai.requester_employee_id
    WHERE d.company_id = v_company_id
      AND public.can_access_company(d.company_id)
      AND (d.actor_profile_id = v_uid OR d.on_behalf_of_profile_id = v_uid)
      AND d.action IN ('approved', 'rejected', 'returned', 'escalated')
    ORDER BY d.created_at DESC
    LIMIT v_lim
  ) t;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_approval_history(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_approval_history(integer) TO authenticated;

-- -----------------------------------------------------------------------------
-- 17. INBOX PARITY WITH PARALLEL ALL GUARD + DEPARTMENT & DELEGATION METADATA (DEF-G15B3-07, 09)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_approval_inbox()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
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
          'is_overdue', (v_inst.current_step_due_at IS NOT NULL AND v_inst.current_step_due_at < now()),
          'escalated_count', v_inst.escalated_count,
          'via_delegation_id', v_check.via_delegation_id,
          'on_behalf_of_profile_id', v_check.on_behalf_of_profile_id,
          'created_at', v_inst.created_at
        ));
        EXIT;
      END IF;
    END LOOP;
  END LOOP;

  RETURN v_items;
END;
$$;
