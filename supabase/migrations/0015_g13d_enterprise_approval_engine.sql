-- PeopleInsight HRIS 2.0 — Migration 0015: G13D Configurable Enterprise Approval Engine
-- Scope:
--   1. Core tables: approval_workflows, approval_workflow_steps, approval_instances, approval_step_decisions
--   2. Additive approval_instance_id links on leave_requests, overtime_requests, attendance_correction_requests, payroll_periods
--   3. Versioned workflow immutability & immutable submission snapshot
--   4. Sequential & explicit parallel approval groups (all / any)
--   5. 6 configurable approver types: solid_manager, department_head, hr, finance, specific_role, specific_employee
--   6. RBAC & non-transitive delegation integration, anti-self-approval, SoD, Finance PII isolation
--   7. Deterministic advisory locks, idempotency protection, SLA monitoring & controlled escalation
--   8. 100% backward compatibility with pending legacy requests (approval_instance_id IS NULL)

-- ============================================================================
-- 1. CORE TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.approval_workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_code text NOT NULL CHECK (workflow_code ~ '^[a-z][a-z0-9_]{1,59}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  module_type text NOT NULL CHECK (module_type IN ('leave', 'overtime', 'attendance_correction', 'payroll')),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  description text,
  scope_type text NOT NULL DEFAULT 'global' CHECK (scope_type IN ('global', 'business_unit', 'department', 'branch')),
  scope_id uuid,
  effective_from date NOT NULL DEFAULT public.today_wita(),
  effective_to date,
  is_active boolean NOT NULL DEFAULT true,
  is_locked boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_approval_workflows_code_ver UNIQUE (workflow_code, version),
  CONSTRAINT chk_approval_workflows_scope CHECK (
    (scope_type = 'global' AND scope_id IS NULL)
    OR (scope_type <> 'global' AND scope_id IS NOT NULL)
  ),
  CONSTRAINT chk_approval_workflows_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE TABLE IF NOT EXISTS public.approval_workflow_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL REFERENCES public.approval_workflows(id) ON DELETE RESTRICT,
  step_order integer NOT NULL CHECK (step_order >= 1 AND step_order <= 20),
  parallel_group_key text NOT NULL DEFAULT 'seq' CHECK (char_length(trim(parallel_group_key)) BETWEEN 1 AND 40),
  approval_mode text NOT NULL DEFAULT 'all' CHECK (approval_mode IN ('all', 'any')),
  step_name text NOT NULL CHECK (char_length(trim(step_name)) BETWEEN 2 AND 120),
  approver_type text NOT NULL CHECK (
    approver_type IN ('solid_manager', 'department_head', 'hr', 'finance', 'specific_role', 'specific_employee')
  ),
  target_role_code text REFERENCES public.roles(code) ON DELETE RESTRICT,
  target_employee_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  allow_delegation boolean NOT NULL DEFAULT true,
  skip_if_unassigned boolean NOT NULL DEFAULT false,
  sla_hours integer NOT NULL DEFAULT 24 CHECK (sla_hours BETWEEN 1 AND 720),
  escalation_target text NOT NULL DEFAULT 'hr' CHECK (escalation_target IN ('hr', 'finance', 'company_admin', 'super_admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_aws_target_role CHECK (
    (approver_type = 'specific_role' AND target_role_code IS NOT NULL)
    OR (approver_type <> 'specific_role' AND target_role_code IS NULL)
  ),
  CONSTRAINT chk_aws_target_employee CHECK (
    (approver_type = 'specific_employee' AND target_employee_id IS NOT NULL)
    OR (approver_type <> 'specific_employee' AND target_employee_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.approval_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_type text NOT NULL CHECK (module_type IN ('leave', 'overtime', 'attendance_correction', 'payroll')),
  entity_id uuid NOT NULL,
  requester_employee_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  requester_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  department_id uuid REFERENCES public.departments(id) ON DELETE RESTRICT,
  workflow_id uuid NOT NULL REFERENCES public.approval_workflows(id) ON DELETE RESTRICT,
  workflow_version integer NOT NULL CHECK (workflow_version >= 1),
  workflow_snapshot jsonb NOT NULL,
  overall_status text NOT NULL DEFAULT 'pending' CHECK (
    overall_status IN ('pending', 'approved', 'rejected', 'returned', 'cancelled')
  ),
  current_step_order integer NOT NULL DEFAULT 1 CHECK (current_step_order >= 1),
  current_step_started_at timestamptz NOT NULL DEFAULT now(),
  current_step_due_at timestamptz,
  escalated_count integer NOT NULL DEFAULT 0 CHECK (escalated_count >= 0),
  last_escalated_at timestamptz,
  completed_at timestamptz,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.approval_step_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.approval_instances(id) ON DELETE RESTRICT,
  step_order integer NOT NULL CHECK (step_order >= 1),
  step_id uuid REFERENCES public.approval_workflow_steps(id) ON DELETE RESTRICT,
  step_name text NOT NULL,
  approver_type text NOT NULL,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_employee_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  acted_via_delegation_id uuid REFERENCES public.permission_delegations(id) ON DELETE RESTRICT,
  on_behalf_of_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (
    action IN ('submitted', 'approved', 'rejected', 'returned', 'resubmitted', 'cancelled', 'escalated')
  ),
  note text,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_approval_workflows_module_active
  ON public.approval_workflows(module_type, is_active, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_approval_workflow_steps_wf_order
  ON public.approval_workflow_steps(workflow_id, step_order);
CREATE UNIQUE INDEX IF NOT EXISTS uq_approval_instances_active_entity
  ON public.approval_instances(module_type, entity_id)
  WHERE overall_status IN ('pending', 'returned');
CREATE INDEX IF NOT EXISTS idx_approval_instances_status_due
  ON public.approval_instances(overall_status, current_step_due_at);
CREATE INDEX IF NOT EXISTS idx_approval_instances_module_entity
  ON public.approval_instances(module_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_approval_step_decisions_instance
  ON public.approval_step_decisions(instance_id, created_at ASC);

-- Updated_at triggers
DROP TRIGGER IF EXISTS trg_approval_workflows_updated_at ON public.approval_workflows;
CREATE TRIGGER trg_approval_workflows_updated_at
  BEFORE UPDATE ON public.approval_workflows
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_approval_instances_updated_at ON public.approval_instances;
CREATE TRIGGER trg_approval_instances_updated_at
  BEFORE UPDATE ON public.approval_instances
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Append-only enforcement on approval_step_decisions
CREATE OR REPLACE FUNCTION public.prevent_approval_decision_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'FORBIDDEN: Riwayat keputusan persetujuan bersifat append-only dan tidak dapat diubah atau dihapus.';
END;
$$;

DROP TRIGGER IF EXISTS trg_approval_step_decisions_immutable ON public.approval_step_decisions;
CREATE TRIGGER trg_approval_step_decisions_immutable
  BEFORE UPDATE OR DELETE ON public.approval_step_decisions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_approval_decision_mutation();

-- Prevent historical step modification on locked workflows
CREATE OR REPLACE FUNCTION public.prevent_locked_workflow_step_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_wf_id uuid := COALESCE(NEW.workflow_id, OLD.workflow_id);
  v_locked boolean;
BEGIN
  SELECT is_locked INTO v_locked FROM public.approval_workflows WHERE id = v_wf_id;
  IF COALESCE(v_locked, false) THEN
    RAISE EXCEPTION 'WORKFLOW_LOCKED: Versi workflow yang sudah digunakan tidak dapat diubah. Buat versi baru.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_approval_workflow_steps_locked ON public.approval_workflow_steps;
CREATE TRIGGER trg_approval_workflow_steps_locked
  BEFORE INSERT OR UPDATE OR DELETE ON public.approval_workflow_steps
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_workflow_step_mutation();

-- ============================================================================
-- 2. ADDITIVE MODULE LINKS (ZERO BREAKING CHANGES FOR LEGACY REQUESTS)
-- ============================================================================

ALTER TABLE public.leave_requests
  ADD COLUMN IF NOT EXISTS approval_instance_id uuid REFERENCES public.approval_instances(id) ON DELETE RESTRICT;

ALTER TABLE public.overtime_requests
  ADD COLUMN IF NOT EXISTS approval_instance_id uuid REFERENCES public.approval_instances(id) ON DELETE RESTRICT;

ALTER TABLE public.attendance_correction_requests
  ADD COLUMN IF NOT EXISTS approval_instance_id uuid REFERENCES public.approval_instances(id) ON DELETE RESTRICT;

ALTER TABLE public.payroll_periods
  ADD COLUMN IF NOT EXISTS approval_instance_id uuid REFERENCES public.approval_instances(id) ON DELETE RESTRICT;

-- ============================================================================
-- 3. IDEMPOTENT DEFAULT WORKFLOW SEEDS (V1)
-- ============================================================================

DO $$
DECLARE
  v_wf_id uuid;
BEGIN
  -- Leave Default v1: Solid Manager (skip if unassigned, 24h) -> HR (48h)
  INSERT INTO public.approval_workflows (
    workflow_code, version, module_type, name, description, scope_type, scope_id, is_active
  )
  VALUES (
    'leave_default', 1, 'leave', 'Persetujuan Izin & Cuti Standar',
    'Alur standar 2 tahap: Atasan Langsung lalu HR.', 'global', NULL, true
  )
  ON CONFLICT (workflow_code, version) DO NOTHING;

  SELECT id INTO v_wf_id FROM public.approval_workflows WHERE workflow_code = 'leave_default' AND version = 1;
  IF v_wf_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.approval_workflow_steps WHERE workflow_id = v_wf_id) THEN
    INSERT INTO public.approval_workflow_steps (
      workflow_id, step_order, parallel_group_key, approval_mode, step_name, approver_type,
      allow_delegation, skip_if_unassigned, sla_hours, escalation_target
    )
    VALUES
      (v_wf_id, 1, 'seq_1', 'all', 'Persetujuan Atasan Langsung', 'solid_manager', true, true, 24, 'hr'),
      (v_wf_id, 2, 'seq_2', 'all', 'Persetujuan Akhir HR', 'hr', true, false, 48, 'super_admin');
  END IF;

  -- Overtime Default v1: Solid Manager -> HR
  INSERT INTO public.approval_workflows (
    workflow_code, version, module_type, name, description, scope_type, scope_id, is_active
  )
  VALUES (
    'overtime_default', 1, 'overtime', 'Persetujuan Lembur Standar',
    'Alur standar lembur: Atasan Langsung lalu Verifikasi HR/Keuangan.', 'global', NULL, true
  )
  ON CONFLICT (workflow_code, version) DO NOTHING;

  SELECT id INTO v_wf_id FROM public.approval_workflows WHERE workflow_code = 'overtime_default' AND version = 1;
  IF v_wf_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.approval_workflow_steps WHERE workflow_id = v_wf_id) THEN
    INSERT INTO public.approval_workflow_steps (
      workflow_id, step_order, parallel_group_key, approval_mode, step_name, approver_type,
      allow_delegation, skip_if_unassigned, sla_hours, escalation_target
    )
    VALUES
      (v_wf_id, 1, 'seq_1', 'all', 'Persetujuan Atasan Langsung', 'solid_manager', true, true, 24, 'hr'),
      (v_wf_id, 2, 'seq_2', 'all', 'Verifikasi HR & Keuangan', 'hr', true, false, 48, 'finance');
  END IF;

  -- Attendance Correction Default v1: Solid Manager -> HR
  INSERT INTO public.approval_workflows (
    workflow_code, version, module_type, name, description, scope_type, scope_id, is_active
  )
  VALUES (
    'correction_default', 1, 'attendance_correction', 'Persetujuan Koreksi Absensi Standar',
    'Alur standar koreksi absensi: Atasan Langsung lalu HR.', 'global', NULL, true
  )
  ON CONFLICT (workflow_code, version) DO NOTHING;

  SELECT id INTO v_wf_id FROM public.approval_workflows WHERE workflow_code = 'correction_default' AND version = 1;
  IF v_wf_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.approval_workflow_steps WHERE workflow_id = v_wf_id) THEN
    INSERT INTO public.approval_workflow_steps (
      workflow_id, step_order, parallel_group_key, approval_mode, step_name, approver_type,
      allow_delegation, skip_if_unassigned, sla_hours, escalation_target
    )
    VALUES
      (v_wf_id, 1, 'seq_1', 'all', 'Persetujuan Atasan Langsung', 'solid_manager', true, true, 24, 'hr'),
      (v_wf_id, 2, 'seq_2', 'all', 'Persetujuan Akhir HR', 'hr', true, false, 48, 'super_admin');
  END IF;

  -- Payroll Approval Default v1: Finance Approver (SoD)
  INSERT INTO public.approval_workflows (
    workflow_code, version, module_type, name, description, scope_type, scope_id, is_active
  )
  VALUES (
    'payroll_default', 1, 'payroll', 'Persetujuan Finalisasi Payroll',
    'Alur pemisahan tugas payroll: Finalisasi oleh Finance Approver.', 'global', NULL, true
  )
  ON CONFLICT (workflow_code, version) DO NOTHING;

  SELECT id INTO v_wf_id FROM public.approval_workflows WHERE workflow_code = 'payroll_default' AND version = 1;
  IF v_wf_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.approval_workflow_steps WHERE workflow_id = v_wf_id) THEN
    INSERT INTO public.approval_workflow_steps (
      workflow_id, step_order, parallel_group_key, approval_mode, step_name, approver_type,
      allow_delegation, skip_if_unassigned, sla_hours, escalation_target
    )
    VALUES
      (v_wf_id, 1, 'seq_1', 'all', 'Persetujuan Finance Approver', 'finance', true, false, 48, 'super_admin');
  END IF;
END;
$$;

-- ============================================================================
-- 4. PRIVILEGES & RLS
-- ============================================================================

REVOKE ALL ON TABLE
  public.approval_workflows,
  public.approval_workflow_steps,
  public.approval_instances,
  public.approval_step_decisions
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.approval_workflows,
  public.approval_workflow_steps,
  public.approval_instances,
  public.approval_step_decisions
TO authenticated;

ALTER TABLE public.approval_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_workflow_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_step_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS approval_workflows_select_auth ON public.approval_workflows;
CREATE POLICY approval_workflows_select_auth ON public.approval_workflows
  FOR SELECT TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      is_active = true
      OR public.has_any_operational_permission('access_control.view')
      OR public.has_any_operational_permission('organization.manage')
    )
  );

DROP POLICY IF EXISTS approval_workflow_steps_select_auth ON public.approval_workflow_steps;
CREATE POLICY approval_workflow_steps_select_auth ON public.approval_workflow_steps
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.approval_workflows w
      WHERE w.id = workflow_id
        AND (
          w.is_active = true
          OR public.has_any_operational_permission('access_control.view')
          OR public.has_any_operational_permission('organization.manage')
        )
    )
  );

-- ============================================================================
-- 5. INTERNAL AUTHORIZATION & STEP EVALUATION HELPER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.approval_module_permission_code(p_module_type text, p_stage text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_module_type = 'leave' AND p_stage = 'manager' THEN 'leave.approve'
    WHEN p_module_type = 'leave' THEN 'leave.manage'
    WHEN p_module_type = 'overtime' AND p_stage = 'finance' THEN 'payroll.approve'
    WHEN p_module_type = 'overtime' THEN 'overtime.approve'
    WHEN p_module_type = 'attendance_correction' AND p_stage = 'manager' THEN 'attendance.approve'
    WHEN p_module_type = 'attendance_correction' THEN 'attendance.manage'
    WHEN p_module_type = 'payroll' THEN 'payroll.approve'
    ELSE 'access_control.manage'
  END;
$$;

CREATE OR REPLACE FUNCTION public.can_profile_act_on_approval_step(
  p_actor_uid uuid,
  p_instance public.approval_instances,
  p_step jsonb
)
RETURNS TABLE (
  is_allowed boolean,
  via_delegation_id uuid,
  on_behalf_of_profile_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_emp_id uuid;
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
  v_today date := public.today_wita();
BEGIN
  is_allowed := false;
  via_delegation_id := NULL;
  on_behalf_of_profile_id := NULL;

  IF p_actor_uid IS NULL OR p_instance.id IS NULL OR p_step IS NULL THEN
    RETURN NEXT;
    RETURN;
  END IF;

  -- Strict Anti-Self-Approval (including delegated approval)
  IF p_actor_uid = p_instance.requester_profile_id THEN
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT pr.role INTO v_actor_role FROM public.profiles pr WHERE pr.id = p_actor_uid;
  IF v_actor_role IS NULL THEN
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT e.id INTO v_actor_emp_id
  FROM public.employees e
  WHERE e.profile_id = p_actor_uid AND e.status = 'active'
  LIMIT 1;

  IF v_actor_role = 'employee' AND v_actor_emp_id IS NULL THEN
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_instance.requester_employee_id IS NOT NULL AND v_actor_emp_id = p_instance.requester_employee_id THEN
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_instance.requester_employee_id IS NOT NULL THEN
    SELECT * INTO v_req_emp FROM public.employees WHERE id = p_instance.requester_employee_id;
    SELECT * INTO v_dept FROM public.departments WHERE id = v_req_emp.department_id;
  END IF;

  -- Resolve designated single-person approver for solid_manager / department_head / specific_employee
  IF v_approver_type IN ('solid_manager', 'department_head', 'specific_employee') THEN
    IF v_approver_type = 'solid_manager' THEN
      v_designated_emp_id := COALESCE(
        NULLIF(p_step->>'resolved_manager_employee_id', '')::uuid,
        v_req_emp.manager_id
      );
    ELSIF v_approver_type = 'department_head' THEN
      v_designated_emp_id := v_dept.head_employee_id;
      IF v_designated_emp_id = p_instance.requester_employee_id AND v_dept.parent_department_id IS NOT NULL THEN
        SELECT d2.head_employee_id INTO v_designated_emp_id
        FROM public.departments d2 WHERE d2.id = v_dept.parent_department_id;
      END IF;
    ELSE
      v_designated_emp_id := v_target_emp_id;
    END IF;

    IF v_designated_emp_id IS NULL THEN
      RETURN NEXT;
      RETURN;
    END IF;

    -- Direct designated approver match
    IF v_actor_emp_id IS NOT NULL AND v_actor_emp_id = v_designated_emp_id THEN
      is_allowed := true;
      RETURN NEXT;
      RETURN;
    END IF;

    -- Non-transitive active delegation from designated approver (if allowed)
    IF v_allow_delegation THEN
      SELECT e.profile_id INTO v_designated_profile_id
      FROM public.employees e
      WHERE e.id = v_designated_emp_id AND e.status = 'active';

      v_perm_code := public.approval_module_permission_code(p_instance.module_type, 'manager');

      IF v_designated_profile_id IS NOT NULL THEN
        SELECT pd.id INTO v_del_id
        FROM public.permission_delegations pd
        WHERE pd.delegator_profile_id = v_designated_profile_id
          AND pd.delegate_profile_id = p_actor_uid
          AND pd.revoked_at IS NULL
          AND now() BETWEEN pd.valid_from AND pd.valid_until
          AND v_perm_code = ANY(pd.delegated_permissions)
          AND (
            p_instance.department_id IS NULL
            OR public.rbac_scope_covers(pd.scope_type, pd.scope_id, 'department', p_instance.department_id)
            OR (
              v_req_emp.home_branch_id IS NOT NULL
              AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, 'branch', v_req_emp.home_branch_id)
            )
          )
          AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm_code, pd.scope_type, pd.scope_id)
        ORDER BY pd.valid_until DESC
        LIMIT 1;

        IF v_del_id IS NOT NULL THEN
          is_allowed := true;
          via_delegation_id := v_del_id;
          on_behalf_of_profile_id := v_designated_profile_id;
          RETURN NEXT;
          RETURN;
        END IF;
      END IF;
    END IF;

    RETURN NEXT;
    RETURN;
  END IF;

  -- HR Stage
  IF v_approver_type = 'hr' THEN
    v_perm_code := public.approval_module_permission_code(p_instance.module_type, 'hr');
    IF p_instance.requester_employee_id IS NOT NULL THEN
      IF public.profile_has_operational_direct_permission(p_actor_uid, v_perm_code, 'department', v_req_emp.department_id)
         OR (
           v_req_emp.home_branch_id IS NOT NULL
           AND public.profile_has_operational_direct_permission(p_actor_uid, v_perm_code, 'branch', v_req_emp.home_branch_id)
         ) THEN
        is_allowed := true;
        RETURN NEXT;
        RETURN;
      END IF;
    ELSE
      IF public.profile_has_operational_direct_permission(p_actor_uid, v_perm_code, 'global', NULL) THEN
        is_allowed := true;
        RETURN NEXT;
        RETURN;
      END IF;
    END IF;

    IF v_allow_delegation THEN
      SELECT pd.id, pd.delegator_profile_id INTO v_del_id, on_behalf_of_profile_id
      FROM public.permission_delegations pd
      WHERE pd.delegate_profile_id = p_actor_uid
        AND pd.revoked_at IS NULL
        AND now() BETWEEN pd.valid_from AND pd.valid_until
        AND v_perm_code = ANY(pd.delegated_permissions)
        AND (
          p_instance.department_id IS NULL
          OR public.rbac_scope_covers(pd.scope_type, pd.scope_id, 'department', p_instance.department_id)
        )
        AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, v_perm_code, pd.scope_type, pd.scope_id)
      ORDER BY pd.valid_until DESC
      LIMIT 1;

      IF v_del_id IS NOT NULL THEN
        is_allowed := true;
        via_delegation_id := v_del_id;
        RETURN NEXT;
        RETURN;
      END IF;
    END IF;

    RETURN NEXT;
    RETURN;
  END IF;

  -- Finance Stage (Separation of Duties: requires payroll.approve)
  IF v_approver_type = 'finance' THEN
    IF public.profile_has_operational_direct_permission(p_actor_uid, 'payroll.approve', 'global', NULL)
       OR (
         p_instance.department_id IS NOT NULL
         AND public.profile_has_operational_direct_permission(p_actor_uid, 'payroll.approve', 'department', p_instance.department_id)
       ) THEN
      is_allowed := true;
      RETURN NEXT;
      RETURN;
    END IF;

    IF v_allow_delegation THEN
      SELECT pd.id, pd.delegator_profile_id INTO v_del_id, on_behalf_of_profile_id
      FROM public.permission_delegations pd
      WHERE pd.delegate_profile_id = p_actor_uid
        AND pd.revoked_at IS NULL
        AND now() BETWEEN pd.valid_from AND pd.valid_until
        AND 'payroll.approve' = ANY(pd.delegated_permissions)
        AND public.profile_has_operational_direct_permission(pd.delegator_profile_id, 'payroll.approve', pd.scope_type, pd.scope_id)
      ORDER BY pd.valid_until DESC
      LIMIT 1;

      IF v_del_id IS NOT NULL THEN
        is_allowed := true;
        via_delegation_id := v_del_id;
        RETURN NEXT;
        RETURN;
      END IF;
    END IF;

    RETURN NEXT;
    RETURN;
  END IF;

  -- Specific Role Stage
  IF v_approver_type = 'specific_role' AND v_target_role IS NOT NULL THEN
    -- Legacy admin fallback matches super_admin / company_admin
    IF v_actor_role = 'admin'
       AND NOT EXISTS (SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = p_actor_uid)
       AND v_target_role IN ('super_admin', 'company_admin') THEN
      is_allowed := true;
      RETURN NEXT;
      RETURN;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.user_role_assignments ura
      JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true AND r.code = v_target_role AND r.code <> 'employee_self'
      WHERE ura.profile_id = p_actor_uid
        AND ura.is_active = true
        AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
        AND (
          p_instance.department_id IS NULL
          OR public.rbac_scope_covers(ura.scope_type, ura.scope_id, 'department', p_instance.department_id)
          OR (
            v_req_emp.home_branch_id IS NOT NULL
            AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, 'branch', v_req_emp.home_branch_id)
          )
        )
    ) THEN
      is_allowed := true;
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  RETURN NEXT;
END;
$$;

-- RLS on approval_instances & approval_step_decisions (Finance PII-safe & scoped)
DROP POLICY IF EXISTS approval_instances_select_authorized ON public.approval_instances;
CREATE POLICY approval_instances_select_authorized ON public.approval_instances
  FOR SELECT TO authenticated
  USING (
    requester_profile_id = auth.uid()
    OR (
      module_type IN ('payroll', 'overtime')
      AND public.has_any_operational_permission('payroll.approve')
    )
    OR (
      module_type = 'leave'
      AND requester_employee_id IS NOT NULL
      AND public.has_employee_permission('leave.manage', requester_employee_id)
    )
    OR (
      module_type = 'overtime'
      AND requester_employee_id IS NOT NULL
      AND public.has_employee_permission('overtime.view', requester_employee_id)
    )
    OR (
      module_type = 'attendance_correction'
      AND requester_employee_id IS NOT NULL
      AND public.has_employee_permission('attendance.manage', requester_employee_id)
    )
    OR public.has_operational_permission('access_control.view', 'global', NULL)
  );

DROP POLICY IF EXISTS approval_step_decisions_select_authorized ON public.approval_step_decisions;
CREATE POLICY approval_step_decisions_select_authorized ON public.approval_step_decisions
  FOR SELECT TO authenticated
  USING (
    actor_profile_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.approval_instances ai
      WHERE ai.id = instance_id
    )
  );

-- ============================================================================
-- 6. WORKFLOW CONFIGURATION RPCs (VERSIONED & IMMUTABLE)
-- ============================================================================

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
  v_code text := lower(trim(COALESCE(p_workflow_code, '')));
  v_mod text := lower(trim(COALESCE(p_module_type, '')));
  v_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_eff_from date := COALESCE(p_effective_from, public.today_wita());
  v_latest public.approval_workflows;
  v_wf public.approval_workflows;
  v_next_version integer := 1;
  v_step jsonb;
  v_step_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF v_scope NOT IN ('global', 'business_unit', 'department', 'branch') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Scope workflow harus global, business_unit, department, atau branch.';
  END IF;
  PERFORM public.validate_rbac_scope(v_scope, p_scope_id);

  IF NOT (
    public.has_operational_permission('access_control.manage', v_scope, p_scope_id)
    OR public.has_operational_permission('organization.manage', v_scope, p_scope_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hak akses access_control.manage atau organization.manage diperlukan.';
  END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,59}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode workflow harus huruf kecil, angka, atau underscore (2-60 karakter).';
  END IF;
  IF v_mod NOT IN ('leave', 'overtime', 'attendance_correction', 'payroll') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Modul workflow tidak valid.';
  END IF;
  IF p_steps IS NULL OR jsonb_typeof(p_steps) <> 'array' OR jsonb_array_length(p_steps) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Workflow wajib memiliki minimal 1 langkah persetujuan.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_wf:' || v_code));

  SELECT * INTO v_latest
  FROM public.approval_workflows
  WHERE workflow_code = v_code
  ORDER BY version DESC
  LIMIT 1
  FOR UPDATE;

  IF v_latest.id IS NOT NULL THEN
    IF v_latest.module_type <> v_mod THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Modul workflow tidak dapat diubah untuk kode yang sama.';
    END IF;
    v_next_version := v_latest.version + 1;
    -- Deactivate previous active version when creating a new active version
    IF COALESCE(p_is_active, true) THEN
      UPDATE public.approval_workflows
      SET is_active = false
      WHERE workflow_code = v_code AND is_active = true;
    END IF;
  END IF;

  INSERT INTO public.approval_workflows (
    workflow_code, version, module_type, name, description,
    scope_type, scope_id, effective_from, effective_to, is_active, is_locked, created_by
  )
  VALUES (
    v_code, v_next_version, v_mod, trim(p_name), NULLIF(trim(COALESCE(p_description, '')), ''),
    v_scope, p_scope_id, v_eff_from, p_effective_to, COALESCE(p_is_active, true), false, v_uid
  )
  RETURNING * INTO v_wf;

  FOR v_step IN SELECT * FROM jsonb_array_elements(p_steps) LOOP
    v_step_count := v_step_count + 1;
    INSERT INTO public.approval_workflow_steps (
      workflow_id,
      step_order,
      parallel_group_key,
      approval_mode,
      step_name,
      approver_type,
      target_role_code,
      target_employee_id,
      allow_delegation,
      skip_if_unassigned,
      sla_hours,
      escalation_target
    )
    VALUES (
      v_wf.id,
      COALESCE((v_step->>'step_order')::integer, v_step_count),
      COALESCE(NULLIF(trim(v_step->>'parallel_group_key'), ''), 'seq_' || v_step_count::text),
      COALESCE(NULLIF(trim(v_step->>'approval_mode'), ''), 'all'),
      trim(COALESCE(v_step->>'step_name', 'Langkah ' || v_step_count::text)),
      lower(trim(v_step->>'approver_type')),
      NULLIF(trim(COALESCE(v_step->>'target_role_code', '')), ''),
      NULLIF(trim(COALESCE(v_step->>'target_employee_id', '')), '')::uuid,
      COALESCE((v_step->>'allow_delegation')::boolean, true),
      COALESCE((v_step->>'skip_if_unassigned')::boolean, false),
      COALESCE((v_step->>'sla_hours')::integer, 24),
      COALESCE(NULLIF(lower(trim(v_step->>'escalation_target')), ''), 'hr')
    );
  END LOOP;

  RETURN jsonb_build_object(
    'workflow_id', v_wf.id,
    'workflow_code', v_wf.workflow_code,
    'version', v_wf.version,
    'step_count', v_step_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_approval_workflows(
  p_module_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.has_any_operational_permission('access_control.view')
    OR public.has_any_operational_permission('organization.view')
    OR public.has_any_operational_permission('leave.manage')
    OR public.has_any_operational_permission('attendance.manage')
    OR public.has_any_operational_permission('payroll.approve')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      w.id,
      w.workflow_code,
      w.version,
      w.module_type,
      w.name,
      w.description,
      w.scope_type,
      w.scope_id,
      w.effective_from,
      w.effective_to,
      w.is_active,
      w.is_locked,
      w.created_at,
      (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', s.id,
          'step_order', s.step_order,
          'parallel_group_key', s.parallel_group_key,
          'approval_mode', s.approval_mode,
          'step_name', s.step_name,
          'approver_type', s.approver_type,
          'target_role_code', s.target_role_code,
          'target_employee_id', s.target_employee_id,
          'allow_delegation', s.allow_delegation,
          'skip_if_unassigned', s.skip_if_unassigned,
          'sla_hours', s.sla_hours,
          'escalation_target', s.escalation_target
        ) ORDER BY s.step_order ASC, s.created_at ASC), '[]'::jsonb)
        FROM public.approval_workflow_steps s
        WHERE s.workflow_id = w.id
      ) AS steps
    FROM public.approval_workflows w
    WHERE p_module_type IS NULL OR w.module_type = lower(trim(p_module_type))
    ORDER BY w.module_type ASC, w.workflow_code ASC, w.version DESC
  ) t;

  RETURN v_rows;
END;
$$;

-- ============================================================================
-- 7. INSTANCE SUBMISSION & SNAPSHOT ENGINE
-- ============================================================================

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
  v_dept_id uuid := NULL;
  v_branch_id uuid := NULL;
  v_bu_id uuid := NULL;
  v_manager_emp_id uuid := NULL;
  v_wf public.approval_workflows;
  v_steps_json jsonb := '[]'::jsonb;
  v_step record;
  v_first_order integer := NULL;
  v_first_sla integer := 24;
  v_period public.payroll_periods;
  v_inst public.approval_instances;
  v_today date := public.today_wita();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_mod NOT IN ('leave', 'overtime', 'attendance_correction', 'payroll') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Modul persetujuan tidak valid.';
  END IF;
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID entitas wajib diisi.';
  END IF;

  -- Idempotency check
  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.approval_instances WHERE idempotency_key = v_idem;
    IF v_existing.id IS NOT NULL THEN
      IF v_existing.module_type <> v_mod OR v_existing.entity_id <> p_entity_id THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Kunci idempotency sudah dipakai untuk entitas berbeda.';
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('approval_submit:' || v_mod || ':' || p_entity_id::text));

  IF EXISTS (
    SELECT 1 FROM public.approval_instances
    WHERE module_type = v_mod AND entity_id = p_entity_id AND overall_status IN ('pending', 'returned')
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_APPROVAL_INSTANCE: Pengajuan ini sudah memiliki proses persetujuan aktif.';
  END IF;

  -- Resolve entity & requester ownership
  IF v_mod = 'leave' THEN
    SELECT e.* INTO v_emp
    FROM public.leave_requests lr
    JOIN public.employees e ON e.id = lr.employee_id
    WHERE lr.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('leave.manage', v_emp.id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT lr.assigned_manager_id INTO v_manager_emp_id FROM public.leave_requests lr WHERE lr.id = p_entity_id;
  ELSIF v_mod = 'overtime' THEN
    SELECT e.* INTO v_emp
    FROM public.overtime_requests o
    JOIN public.employees e ON e.id = o.employee_id
    WHERE o.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('overtime.approve', v_emp.id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT o.assigned_manager_id INTO v_manager_emp_id FROM public.overtime_requests o WHERE o.id = p_entity_id;
  ELSIF v_mod = 'attendance_correction' THEN
    SELECT e.* INTO v_emp
    FROM public.attendance_correction_requests c
    JOIN public.employees e ON e.id = c.employee_id
    WHERE c.id = p_entity_id;
    IF v_emp.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.'; END IF;
    IF v_emp.profile_id <> v_uid AND NOT public.has_employee_permission('attendance.manage', v_emp.id) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT c.assigned_manager_id INTO v_manager_emp_id FROM public.attendance_correction_requests c WHERE c.id = p_entity_id;
  ELSIF v_mod = 'payroll' THEN
    IF NOT public.has_operational_permission('payroll.manage', 'global', NULL) THEN
      RAISE EXCEPTION 'FORBIDDEN: Hanya pengelola payroll (payroll.manage) yang dapat mengajukan persetujuan periode.';
    END IF;
    SELECT * INTO v_period FROM public.payroll_periods WHERE id = p_entity_id FOR UPDATE;
    IF v_period.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode payroll tidak ditemukan.'; END IF;
    IF v_period.status = 'finalized' THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED: Periode payroll sudah final dan terkunci.';
    END IF;
    SELECT e.* INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid LIMIT 1;
  END IF;

  IF v_emp.id IS NOT NULL THEN
    v_dept_id := v_emp.department_id;
    v_branch_id := v_emp.home_branch_id;
    SELECT d.business_unit_id INTO v_bu_id FROM public.departments d WHERE d.id = v_dept_id;
    v_manager_emp_id := COALESCE(v_manager_emp_id, v_emp.manager_id);
  END IF;

  -- Select most specific active workflow (department > branch > business_unit > global)
  SELECT w.* INTO v_wf
  FROM public.approval_workflows w
  WHERE w.module_type = v_mod
    AND w.is_active = true
    AND v_today BETWEEN w.effective_from AND COALESCE(w.effective_to, '9999-12-31'::date)
    AND (
      w.scope_type = 'global'
      OR (w.scope_type = 'department' AND v_dept_id IS NOT NULL AND public.rbac_scope_covers('department', w.scope_id, 'department', v_dept_id))
      OR (w.scope_type = 'branch' AND v_branch_id IS NOT NULL AND w.scope_id = v_branch_id)
      OR (w.scope_type = 'business_unit' AND v_bu_id IS NOT NULL AND w.scope_id = v_bu_id)
    )
  ORDER BY
    CASE w.scope_type
      WHEN 'department' THEN 1
      WHEN 'branch' THEN 2
      WHEN 'business_unit' THEN 3
      ELSE 4
    END ASC,
    w.version DESC
  LIMIT 1;

  IF v_wf.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tidak ada workflow persetujuan aktif untuk modul %.', v_mod;
  END IF;

  -- Lock workflow version so historical configuration remains immutable
  UPDATE public.approval_workflows SET is_locked = true WHERE id = v_wf.id AND is_locked = false;

  -- Build immutable step snapshot (skipping unassigned solid_manager / department_head when configured)
  FOR v_step IN
    SELECT * FROM public.approval_workflow_steps
    WHERE workflow_id = v_wf.id
    ORDER BY step_order ASC, created_at ASC
  LOOP
    IF v_step.approver_type = 'solid_manager' AND v_manager_emp_id IS NULL AND v_step.skip_if_unassigned THEN
      CONTINUE;
    END IF;

    v_steps_json := v_steps_json || jsonb_build_array(jsonb_build_object(
      'id', v_step.id,
      'step_order', v_step.step_order,
      'parallel_group_key', v_step.parallel_group_key,
      'approval_mode', v_step.approval_mode,
      'step_name', v_step.step_name,
      'approver_type', v_step.approver_type,
      'target_role_code', v_step.target_role_code,
      'target_employee_id', v_step.target_employee_id,
      'resolved_manager_employee_id', CASE WHEN v_step.approver_type = 'solid_manager' THEN v_manager_emp_id ELSE NULL END,
      'allow_delegation', v_step.allow_delegation,
      'skip_if_unassigned', v_step.skip_if_unassigned,
      'sla_hours', v_step.sla_hours,
      'escalation_target', v_step.escalation_target
    ));

    IF v_first_order IS NULL THEN
      v_first_order := v_step.step_order;
      v_first_sla := v_step.sla_hours;
    END IF;
  END LOOP;

  IF v_first_order IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Workflow tidak menghasilkan langkah persetujuan yang valid.';
  END IF;

  INSERT INTO public.approval_instances (
    module_type, entity_id, requester_employee_id, requester_profile_id, department_id,
    workflow_id, workflow_version, workflow_snapshot,
    overall_status, current_step_order, current_step_started_at, current_step_due_at,
    idempotency_key
  )
  VALUES (
    v_mod, p_entity_id, v_emp.id, v_uid, v_dept_id,
    v_wf.id, v_wf.version,
    jsonb_build_object(
      'workflow_code', v_wf.workflow_code,
      'workflow_name', v_wf.name,
      'version', v_wf.version,
      'steps', v_steps_json
    ),
    'pending', v_first_order, now(), now() + make_interval(hours => v_first_sla),
    v_idem
  )
  RETURNING * INTO v_inst;

  -- Link entity to approval instance
  IF v_mod = 'leave' THEN
    UPDATE public.leave_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'overtime' THEN
    UPDATE public.overtime_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'attendance_correction' THEN
    UPDATE public.attendance_correction_requests SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  ELSIF v_mod = 'payroll' THEN
    UPDATE public.payroll_periods SET approval_instance_id = v_inst.id WHERE id = p_entity_id;
  END IF;

  INSERT INTO public.approval_step_decisions (
    instance_id, step_order, step_name, approver_type,
    actor_profile_id, actor_employee_id, action, note
  )
  VALUES (
    v_inst.id, v_first_order, 'Pengajuan Awal', 'requester',
    v_uid, v_emp.id, 'submitted', 'Workflow ' || v_wf.workflow_code || ' v' || v_wf.version::text
  );

  RETURN v_inst;
END;
$$;

-- ============================================================================
-- 8. ATOMIC APPROVAL TRANSITION RPC (SEQUENTIAL, PARALLEL, RETURN, CANCEL)
-- ============================================================================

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
  v_period_status text;
  v_updated public.approval_instances;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF v_action NOT IN ('approved', 'rejected', 'returned', 'resubmitted', 'cancelled') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Aksi tidak valid (approved, rejected, returned, resubmitted, cancelled).';
  END IF;

  -- Idempotency check on decision key
  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_dec FROM public.approval_step_decisions WHERE idempotency_key = v_idem;
    IF v_existing_dec.id IS NOT NULL THEN
      IF v_existing_dec.instance_id <> p_instance_id OR v_existing_dec.action <> v_action THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Kunci idempotency sudah digunakan untuk aksi berbeda.';
      END IF;
      SELECT * INTO v_updated FROM public.approval_instances WHERE id = p_instance_id;
      RETURN v_updated;
    END IF;
  END IF;

  -- Deterministic lock order: approval_instance -> att_leave:<emp> -> payroll:<period>
  PERFORM pg_advisory_xact_lock(hashtext('approval_instance:' || p_instance_id::text));

  SELECT * INTO v_inst FROM public.approval_instances WHERE id = p_instance_id FOR UPDATE;
  IF v_inst.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Instance persetujuan tidak ditemukan.';
  END IF;

  IF v_inst.requester_employee_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_inst.requester_employee_id::text));
  END IF;

  IF v_inst.module_type = 'payroll' THEN
    SELECT status INTO v_period_status FROM public.payroll_periods WHERE id = v_inst.entity_id FOR UPDATE;
    IF v_period_status = 'finalized' THEN
      RAISE EXCEPTION 'PERIOD_FINALIZED: Periode payroll sudah final dan tidak dapat diubah.';
    END IF;
  END IF;

  SELECT e.id INTO v_actor_emp_id FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'active' LIMIT 1;

  -- CANCEL (Requester only, non-terminal only)
  IF v_action = 'cancelled' THEN
    IF v_inst.requester_profile_id <> v_uid THEN
      RAISE EXCEPTION 'FORBIDDEN: Hanya pemohon yang dapat membatalkan pengajuan.';
    END IF;
    IF v_inst.overall_status NOT IN ('pending', 'returned') THEN
      RAISE EXCEPTION 'INVALID_STATUS: Pengajuan yang sudah terminal tidak dapat dibatalkan.';
    END IF;

    UPDATE public.approval_instances
    SET overall_status = 'cancelled', completed_at = now()
    WHERE id = v_inst.id
    RETURNING * INTO v_updated;

    INSERT INTO public.approval_step_decisions (
      instance_id, step_order, step_name, approver_type, actor_profile_id, actor_employee_id, action, note, idempotency_key
    )
    VALUES (
      v_inst.id, v_inst.current_step_order, 'Pembatalan Pemohon', 'requester', v_uid, v_actor_emp_id, 'cancelled', v_note, v_idem
    );

    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET status = 'cancelled', approval_stage = 'completed' WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;

    RETURN v_updated;
  END IF;

  -- RESUBMIT (Requester only, returned state only; preserves snapshot & history)
  IF v_action = 'resubmitted' THEN
    IF v_inst.requester_profile_id <> v_uid THEN
      RAISE EXCEPTION 'FORBIDDEN: Hanya pemohon yang dapat mengirim ulang revisi.';
    END IF;
    IF v_inst.overall_status <> 'returned' THEN
      RAISE EXCEPTION 'INVALID_STATUS: Hanya pengajuan berstatus returned yang dapat dikirim ulang.';
    END IF;

    SELECT MIN((s->>'step_order')::integer) INTO v_first_order
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s;

    SELECT COALESCE((s->>'sla_hours')::integer, 24) INTO v_first_sla
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_first_order
    LIMIT 1;

    UPDATE public.approval_instances
    SET
      overall_status = 'pending',
      current_step_order = v_first_order,
      current_step_started_at = now(),
      current_step_due_at = now() + make_interval(hours => v_first_sla)
    WHERE id = v_inst.id
    RETURNING * INTO v_updated;

    INSERT INTO public.approval_step_decisions (
      instance_id, step_order, step_name, approver_type, actor_profile_id, actor_employee_id, action, note, idempotency_key
    )
    VALUES (
      v_inst.id, v_first_order, 'Pengiriman Ulang Revisi', 'requester', v_uid, v_actor_emp_id, 'resubmitted', v_note, v_idem
    );

    RETURN v_updated;
  END IF;

  -- APPROVE / REJECT / RETURN require pending state
  IF v_inst.overall_status <> 'pending' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Instance persetujuan tidak dalam status pending.';
  END IF;

  IF v_action IN ('rejected', 'returned') AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan wajib diisi minimal 3 karakter untuk penolakan atau pengembalian.';
  END IF;

  -- Strict Anti-Self-Approval guard
  IF v_uid = v_inst.requester_profile_id
     OR (v_inst.requester_employee_id IS NOT NULL AND v_actor_emp_id = v_inst.requester_employee_id) THEN
    RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN: Tidak dapat menyetujui atau memproses pengajuan sendiri.';
  END IF;

  -- Find matching active step in current_step_order that caller is authorized to decide and has not yet approved
  FOR v_step IN
    SELECT s FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_inst.current_step_order
      AND (p_step_id IS NULL OR (s->>'id')::uuid = p_step_id)
  LOOP
    -- Skip step already approved in current cycle (after last resubmit/submit)
    IF EXISTS (
      SELECT 1 FROM public.approval_step_decisions d
      WHERE d.instance_id = v_inst.id
        AND d.step_order = v_inst.current_step_order
        AND d.step_id = (v_step->>'id')::uuid
        AND d.action = 'approved'
        AND d.created_at >= v_inst.current_step_started_at
    ) THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_check FROM public.can_profile_act_on_approval_step(v_uid, v_inst, v_step);
    IF v_check.is_allowed THEN
      v_matched_step := v_step;
      v_via_del_id := v_check.via_delegation_id;
      v_on_behalf := v_check.on_behalf_of_profile_id;
      EXIT;
    END IF;
  END LOOP;

  IF v_matched_step IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak berwenang memproses langkah persetujuan aktif ini.';
  END IF;

  -- Append immutable decision record
  INSERT INTO public.approval_step_decisions (
    instance_id, step_order, step_id, step_name, approver_type,
    actor_profile_id, actor_employee_id, acted_via_delegation_id, on_behalf_of_profile_id,
    action, note, idempotency_key
  )
  VALUES (
    v_inst.id,
    v_inst.current_step_order,
    (v_matched_step->>'id')::uuid,
    v_matched_step->>'step_name',
    v_matched_step->>'approver_type',
    v_uid,
    v_actor_emp_id,
    v_via_del_id,
    v_on_behalf,
    v_action,
    CASE WHEN v_via_del_id IS NOT NULL THEN COALESCE('[Delegasi] ' || v_note, '[Delegasi]') ELSE v_note END,
    v_idem
  );

  -- REJECT -> Terminal
  IF v_action = 'rejected' THEN
    UPDATE public.approval_instances
    SET overall_status = 'rejected', completed_at = now()
    WHERE id = v_inst.id
    RETURNING * INTO v_updated;

    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET status = 'rejected', approval_stage = 'completed', review_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET status = 'rejected', approval_stage = 'completed', hr_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET status = 'rejected', approval_stage = 'completed', hr_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;

    RETURN v_updated;
  END IF;

  -- RETURN -> Non-terminal returned
  IF v_action = 'returned' THEN
    UPDATE public.approval_instances
    SET overall_status = 'returned'
    WHERE id = v_inst.id
    RETURNING * INTO v_updated;

    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET status = 'pending', approval_stage = 'returned', manager_note = v_note WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;

    RETURN v_updated;
  END IF;

  -- APPROVE -> Evaluate parallel group completion ('all' vs 'any')
  v_group_mode := COALESCE(v_matched_step->>'approval_mode', 'all');

  SELECT count(*)::integer INTO v_group_total
  FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
  WHERE (s->>'step_order')::integer = v_inst.current_step_order;

  SELECT count(DISTINCT d.step_id)::integer INTO v_group_approved
  FROM public.approval_step_decisions d
  WHERE d.instance_id = v_inst.id
    AND d.step_order = v_inst.current_step_order
    AND d.action = 'approved'
    AND d.created_at >= v_inst.current_step_started_at;

  IF v_group_mode = 'all' AND v_group_approved < v_group_total THEN
    -- Parallel group waiting for remaining approvers in same step_order
    RETURN v_inst;
  END IF;

  -- Find next step_order in snapshot
  SELECT MIN((s->>'step_order')::integer) INTO v_next_order
  FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
  WHERE (s->>'step_order')::integer > v_inst.current_step_order;

  IF v_next_order IS NOT NULL THEN
    SELECT COALESCE((s->>'sla_hours')::integer, 24) INTO v_next_sla
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_next_order
    LIMIT 1;

    UPDATE public.approval_instances
    SET
      current_step_order = v_next_order,
      current_step_started_at = now(),
      current_step_due_at = now() + make_interval(hours => v_next_sla)
    WHERE id = v_inst.id
    RETURNING * INTO v_updated;

    -- Keep legacy approval_stage synchronized for G6-G8 dashboards
    IF v_inst.module_type = 'leave' THEN
      UPDATE public.leave_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'overtime' THEN
      UPDATE public.overtime_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    ELSIF v_inst.module_type = 'attendance_correction' THEN
      UPDATE public.attendance_correction_requests SET approval_stage = 'hr' WHERE id = v_inst.entity_id AND status = 'pending';
    END IF;

    RETURN v_updated;
  END IF;

  -- FINAL STEP COMPLETED -> Terminal Approved!
  UPDATE public.approval_instances
  SET overall_status = 'approved', completed_at = now()
  WHERE id = v_inst.id
  RETURNING * INTO v_updated;

  IF v_inst.module_type = 'leave' THEN
    UPDATE public.leave_requests
    SET status = 'approved', approval_stage = 'completed', reviewed_by = v_uid, reviewed_at = now(), review_note = COALESCE(v_note, review_note)
    WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'overtime' THEN
    UPDATE public.overtime_requests
    SET status = 'approved', approval_stage = 'completed', hr_reviewed_by = v_uid, hr_reviewed_at = now(), hr_note = COALESCE(v_note, hr_note)
    WHERE id = v_inst.entity_id AND status = 'pending';
  ELSIF v_inst.module_type = 'attendance_correction' THEN
    UPDATE public.attendance_correction_requests
    SET status = 'approved', approval_stage = 'completed', hr_reviewed_by = v_uid, hr_reviewed_at = now(), hr_note = COALESCE(v_note, hr_note)
    WHERE id = v_inst.entity_id AND status = 'pending';
  END IF;

  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 9. SLA ESCALATION, INBOX, MONITORING & HISTORY RPCs
-- ============================================================================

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
  v_note text := COALESCE(NULLIF(trim(COALESCE(p_note, '')), ''), 'Eskalasi SLA otomatis/terkontrol oleh pengelola');
  v_inst public.approval_instances;
  v_new_steps jsonb;
  v_esc_target text;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT (
    public.has_any_operational_permission('access_control.manage')
    OR public.has_any_operational_permission('leave.manage')
    OR public.has_any_operational_permission('attendance.manage')
    OR public.has_any_operational_permission('payroll.approve')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  FOR v_inst IN
    SELECT * FROM public.approval_instances
    WHERE overall_status = 'pending'
      AND (
        (p_instance_id IS NOT NULL AND id = p_instance_id)
        OR (p_instance_id IS NULL AND current_step_due_at IS NOT NULL AND current_step_due_at < now())
      )
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    SELECT COALESCE(s->>'escalation_target', 'hr') INTO v_esc_target
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
    WHERE (s->>'step_order')::integer = v_inst.current_step_order
    LIMIT 1;

    -- Redirect active step_order in snapshot to escalation_target (hr/finance/specific_role)
    SELECT jsonb_agg(
      CASE
        WHEN (s->>'step_order')::integer = v_inst.current_step_order THEN
          jsonb_set(
            jsonb_set(
              s,
              '{approver_type}',
              to_jsonb(CASE WHEN v_esc_target IN ('hr', 'finance') THEN v_esc_target ELSE 'specific_role' END)
            ),
            '{target_role_code}',
            CASE WHEN v_esc_target IN ('company_admin', 'super_admin') THEN to_jsonb(v_esc_target) ELSE 'null'::jsonb END
          )
        ELSE s
      END
    ) INTO v_new_steps
    FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s;

    UPDATE public.approval_instances
    SET
      workflow_snapshot = jsonb_set(workflow_snapshot, '{steps}', v_new_steps),
      escalated_count = escalated_count + 1,
      last_escalated_at = now(),
      current_step_due_at = now() + interval '24 hours'
    WHERE id = v_inst.id;

    INSERT INTO public.approval_step_decisions (
      instance_id, step_order, step_name, approver_type,
      actor_profile_id, action, note
    )
    VALUES (
      v_inst.id, v_inst.current_step_order, 'Eskalasi SLA -> ' || v_esc_target, v_esc_target,
      v_uid, 'escalated', v_note
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('escalated_count', v_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_approval_inbox()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inst public.approval_instances;
  v_step jsonb;
  v_check record;
  v_req_name text;
  v_req_code text;
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  FOR v_inst IN
    SELECT * FROM public.approval_instances
    WHERE overall_status = 'pending'
      AND requester_profile_id <> v_uid
    ORDER BY current_step_due_at ASC NULLS LAST, created_at ASC
  LOOP
    FOR v_step IN
      SELECT s FROM jsonb_array_elements(v_inst.workflow_snapshot->'steps') s
      WHERE (s->>'step_order')::integer = v_inst.current_step_order
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.approval_step_decisions d
        WHERE d.instance_id = v_inst.id
          AND d.step_order = v_inst.current_step_order
          AND d.step_id = (v_step->>'id')::uuid
          AND d.action = 'approved'
          AND d.created_at >= v_inst.current_step_started_at
      ) THEN
        CONTINUE;
      END IF;

      SELECT * INTO v_check FROM public.can_profile_act_on_approval_step(v_uid, v_inst, v_step);
      IF v_check.is_allowed THEN
        -- Finance PII isolation: only expose employee_code/full_name when non-payroll or authorized
        IF v_inst.requester_employee_id IS NOT NULL THEN
          SELECT e.full_name, e.employee_code INTO v_req_name, v_req_code
          FROM public.employees e WHERE e.id = v_inst.requester_employee_id;
        ELSE
          v_req_name := 'Periode Payroll';
          v_req_code := 'PAYROLL';
        END IF;

        v_items := v_items || jsonb_build_array(jsonb_build_object(
          'instance_id', v_inst.id,
          'module_type', v_inst.module_type,
          'entity_id', v_inst.entity_id,
          'workflow_code', v_inst.workflow_snapshot->>'workflow_code',
          'workflow_name', v_inst.workflow_snapshot->>'workflow_name',
          'workflow_version', v_inst.workflow_version,
          'step_id', v_step->>'id',
          'step_order', v_inst.current_step_order,
          'step_name', v_step->>'step_name',
          'approver_type', v_step->>'approver_type',
          'approval_mode', v_step->>'approval_mode',
          'requester_name', COALESCE(v_req_name, 'Pemohon'),
          'requester_code', COALESCE(v_req_code, '-'),
          'overall_status', v_inst.overall_status,
          'current_step_due_at', v_inst.current_step_due_at,
          'is_overdue', (v_inst.current_step_due_at IS NOT NULL AND v_inst.current_step_due_at < now()),
          'escalated_count', v_inst.escalated_count,
          'via_delegation_id', v_check.via_delegation_id,
          'created_at', v_inst.created_at
        ));
        EXIT;
      END IF;
    END LOOP;
  END LOOP;

  RETURN v_items;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_approval_monitoring(
  p_module_type text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_only_overdue boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_finance_only boolean;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF NOT (
    public.has_any_operational_permission('access_control.view')
    OR public.has_any_operational_permission('leave.manage')
    OR public.has_any_operational_permission('attendance.manage')
    OR public.has_any_operational_permission('payroll.approve')
    OR public.has_any_operational_permission('reports.view')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_is_finance_only :=
    public.has_any_operational_permission('payroll.approve')
    AND NOT public.has_any_operational_permission('employee.view')
    AND NOT public.has_any_operational_permission('leave.manage')
    AND NOT public.has_any_operational_permission('attendance.manage');

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      ai.id AS instance_id,
      ai.module_type,
      ai.entity_id,
      ai.workflow_snapshot->>'workflow_code' AS workflow_code,
      ai.workflow_snapshot->>'workflow_name' AS workflow_name,
      ai.workflow_version,
      ai.overall_status,
      ai.current_step_order,
      ai.current_step_started_at,
      ai.current_step_due_at,
      (ai.overall_status = 'pending' AND ai.current_step_due_at IS NOT NULL AND ai.current_step_due_at < now()) AS is_overdue,
      ai.escalated_count,
      ai.last_escalated_at,
      ai.completed_at,
      ai.created_at,
      CASE WHEN v_is_finance_only AND ai.module_type = 'payroll' THEN 'Periode Payroll' ELSE COALESCE(e.full_name, 'Admin') END AS requester_name,
      CASE WHEN v_is_finance_only AND ai.module_type = 'payroll' THEN 'PAYROLL' ELSE COALESCE(e.employee_code, '-') END AS requester_code
    FROM public.approval_instances ai
    LEFT JOIN public.employees e ON e.id = ai.requester_employee_id
    WHERE (p_module_type IS NULL OR ai.module_type = lower(trim(p_module_type)))
      AND (p_status IS NULL OR ai.overall_status = lower(trim(p_status)))
      AND (NOT COALESCE(p_only_overdue, false) OR (ai.overall_status = 'pending' AND ai.current_step_due_at < now()))
      AND (NOT v_is_finance_only OR ai.module_type IN ('payroll', 'overtime'))
    ORDER BY (ai.overall_status = 'pending' AND ai.current_step_due_at < now()) DESC, ai.created_at DESC
    LIMIT 200
  ) t;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_approval_instance_history(p_instance_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inst public.approval_instances;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_inst FROM public.approval_instances WHERE id = p_instance_id;
  IF v_inst.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Instance persetujuan tidak ditemukan.';
  END IF;

  IF NOT (
    v_inst.requester_profile_id = v_uid
    OR EXISTS (SELECT 1 FROM public.approval_step_decisions d WHERE d.instance_id = p_instance_id AND d.actor_profile_id = v_uid)
    OR public.has_any_operational_permission('access_control.view')
    OR public.has_any_operational_permission('leave.manage')
    OR public.has_any_operational_permission('attendance.manage')
    OR public.has_any_operational_permission('payroll.approve')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'step_order', d.step_order,
    'step_name', d.step_name,
    'approver_type', d.approver_type,
    'actor_profile_id', d.actor_profile_id,
    'acted_via_delegation_id', d.acted_via_delegation_id,
    'action', d.action,
    'note', d.note,
    'created_at', d.created_at
  ) ORDER BY d.created_at ASC), '[]'::jsonb)
  INTO v_rows
  FROM public.approval_step_decisions d
  WHERE d.instance_id = p_instance_id;

  RETURN v_rows;
END;
$$;

-- ============================================================================
-- 10. FUNCTION EXECUTION GRANTS
-- ============================================================================

REVOKE ALL ON FUNCTION
  public.prevent_approval_decision_mutation(),
  public.prevent_locked_workflow_step_mutation(),
  public.approval_module_permission_code(text, text),
  public.can_profile_act_on_approval_step(uuid, public.approval_instances, jsonb),
  public.admin_upsert_approval_workflow(text, text, text, text, text, uuid, date, date, boolean, jsonb),
  public.admin_list_approval_workflows(text),
  public.submit_approval_instance(text, uuid, text),
  public.process_approval_action(uuid, text, text, uuid, text),
  public.admin_escalate_overdue_approvals(uuid, text),
  public.get_my_approval_inbox(),
  public.get_approval_monitoring(text, text, boolean),
  public.get_approval_instance_history(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.admin_upsert_approval_workflow(text, text, text, text, text, uuid, date, date, boolean, jsonb),
  public.admin_list_approval_workflows(text),
  public.submit_approval_instance(text, uuid, text),
  public.process_approval_action(uuid, text, text, uuid, text),
  public.admin_escalate_overdue_approvals(uuid, text),
  public.get_my_approval_inbox(),
  public.get_approval_monitoring(text, text, boolean),
  public.get_approval_instance_history(uuid)
TO authenticated;
