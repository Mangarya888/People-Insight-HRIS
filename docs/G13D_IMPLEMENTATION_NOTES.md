# G13D Implementation Notes — Configurable Enterprise Approval Engine

> **Milestone:** HRIS 2.0 — Task G13D (Configurable Enterprise Approval Engine)
> **Status:** Code, Static Security Scan & Mocked Vitest Complete; Live PostgreSQL Execution Deferred (`BLOCKED`)
> **Migration:** `supabase/migrations/0015_g13d_enterprise_approval_engine.sql`

---

## 1. Architecture & Database Summary

Migration `0015_g13d_enterprise_approval_engine.sql` introduces a centralized, versioned, multi-level enterprise approval engine across **Leave Management**, **Overtime Management**, **Attendance Correction**, and **Payroll Approval**:

- **Core Tables:**
  1. `public.approval_workflows` — Versioned workflow headers (`UNIQUE (workflow_code, version)`), scope (`global`/`business_unit`/`department`/`branch`), effective dates, and `is_locked` flag that prevents historical tampering once an instance references that version.
  2. `public.approval_workflow_steps` — Configurable approval stages supporting all 6 approver types (`solid_manager`, `department_head`, `hr`, `finance`, `specific_role`, `specific_employee`), sequential (`step_order` 1, 2, 3...) and explicit parallel groups (multiple rows sharing `step_order` with `approval_mode IN ('all', 'any')`), `allow_delegation`, `skip_if_unassigned`, `sla_hours`, and `escalation_target`.
  3. `public.approval_instances` — Immutable `workflow_snapshot` captured at submission, active `current_step_order`, SLA tracking (`current_step_started_at`, `current_step_due_at`, `escalated_count`, `last_escalated_at`), partial unique index `uq_approval_instances_active_entity`, and `idempotency_key`.
  4. `public.approval_step_decisions` — Append-only audit trail protected by trigger `trg_approval_step_decisions_immutable` blocking `UPDATE`/`DELETE`, recording actor, delegation ID, on-behalf-of profile, action, note, and idempotency key.
- **Additive Legacy Compatibility:**
  - Added nullable `approval_instance_id` to `leave_requests`, `overtime_requests`, `attendance_correction_requests`, and `payroll_periods`.
  - All existing legacy pending requests (`approval_instance_id IS NULL`) continue working through G6–G8 RPCs without disruption.

---

## 2. Security, Concurrency & Zero-Budget Design

- **RBAC & Delegation Enforcement:** Internal helper `public.can_profile_act_on_approval_step` (`SECURITY DEFINER`, `SET search_path = ''`, `REVOKE EXECUTE FROM PUBLIC, anon, authenticated`) enforces strict anti-self-approval (`SELF_APPROVAL_FORBIDDEN`), non-transitive active delegations (`revoked_at IS NULL` and `now() BETWEEN valid_from AND valid_until`), separation of duties (`payroll.manage` submits payroll approval; `finance` / `payroll.approve` approves), and Finance PII isolation (`get_approval_monitoring` restricts finance-only users to `payroll` & `overtime` without unnecessary employee PII).
- **Deterministic Locking & Idempotency:** `process_approval_action` acquires advisory locks in deterministic order (`approval_instance:<id>` -> `att_leave:<employee_id>` -> `payroll_periods FOR UPDATE`), guards finalized payroll (`PERIOD_FINALIZED`), and safely returns existing state on identical idempotency retries.
- **Zero-Budget SLA Escalation:** Controlled escalation via `admin_escalate_overdue_approvals()` triggered from `/admin/approval-monitoring` (no external worker daemon or paid cron required).

---

## 3. Frontend Modules Implemented

- **`/admin/approval-workflows`** (`AdminApprovalWorkflowsPage.tsx`): Versioned workflow builder with sequential & parallel step configuration, clone-to-new-version flow, and locked-version badges.
- **`/admin/approval-monitoring`** (`AdminApprovalMonitoringPage.tsx`): Role-aware SLA KPI cards, module/status/overdue filters, controlled one-click SLA escalation, and append-only timeline dialog.
- **`/employee/approvals`** (`DelegatedApprovalsPage.tsx`): Added the **Enterprise Inbox** tab (`getMyApprovalInbox`, `processApprovalAction`, `getApprovalInstanceHistory`) alongside legacy G6–G8 manager queues, with SLA overdue badges and active delegation context.
