# G13C.2A Implementation Notes — Operational RBAC Database Enforcement

> **Milestone:** HRIS 2.0 — Task G13C.2A (Database-Level Operational RBAC Enforcement)
> **Status:** Code & Static Verification Complete (`0014_g13c_operational_enforcement.sql` + `g13c2_operational_enforcement_acceptance.sql`); Live PostgreSQL Execution Deferred (`BLOCKED` — production-only DB)
> **Prerequisite Audit:** `docs/G13C1_RBAC_ENFORCEMENT_AUDIT.md`

---

## 1. Architectural Summary

Migration `0014_g13c_operational_enforcement.sql` connects the G13C permission engine (`0013_g13c_advanced_rbac.sql`) to all 8 existing operational modules (`G1`–`G8` and `G13B`) at the PostgreSQL RPC, RLS, and Storage layers **without** breaking:

1. **Legacy Admin Compatibility:** Existing `profiles.role = 'admin'` accounts with `0` rows in `public.user_role_assignments` continue to pass all global and scoped operational checks via the `super_admin` legacy fallback.
2. **Self-Service Ownership:** 100% of employee self-service RPCs (`update_my_profile`, `register_document`, `check_in_attendance`, `check_out_attendance`, `create_leave_request`, `resubmit_leave_request`, `cancel_leave_request`, `get_my_leave_balances`, `create_overtime_request`, `resubmit_overtime_request`, `cancel_overtime_request`, `create_attendance_correction_request`, `resubmit_attendance_correction_request`, `cancel_attendance_correction_request`, `get_my_payslips`, `get_my_workforce_summary`) remain governed strictly by `is_active_employee()` and `current_employee_id()`.
3. **Zero `profiles.role = 'admin'` Escalation:** Scoped operational personas (`hr_manager`, `finance_approver`, `department_manager`, `company_admin`) keep `profiles.role = 'employee'` and never receive unrestricted `is_admin()` bypasses.
4. **RPC Signature Preservation:** Zero existing RPC signatures or return types were dropped or altered; all frontend callers remain wire-compatible.

---

## 2. Operational Evaluation Helpers & Anti-Escalation Guards

### 2.1 Why `r.code <> 'employee_self'` Is Enforced in Operational Helpers
In `0013_g13c_advanced_rbac.sql`, the seeded `employee_self` role includes baseline domain codes (`organization.view`, `attendance.view`, `leave.view`, `overtime.view`, `payroll.view`), and `g13c_rbac_acceptance.sql` verifies `has_permission('leave.view', 'business_unit', ...)` when `employee_self` is assigned.

To guarantee that assigning `employee_self` at any scope **never** grants cross-employee read, analytics, or administrative access—while preserving 100% backward compatibility with `has_permission()`—migration `0014` introduces dedicated operational helpers:

- `public.profile_has_operational_direct_permission(p_profile_id, p_permission_code, p_scope_type, p_scope_id)`: Evaluates direct non-`employee_self` active role assignments (plus legacy `admin` fallback when `0` assignments exist) and rejects inactive employees.
- `public.has_operational_permission(p_permission_code, p_scope_type, p_scope_id)`: Evaluates direct operational permission OR an active, unrevoked (`revoked_at IS NULL`), non-expired (`now() BETWEEN valid_from AND valid_until`) delegation in `public.permission_delegations` whose delegator still holds direct operational permission on the delegated scope (`non-transitive`).
- `public.has_any_operational_permission(p_permission_code)`: Checks whether the caller holds an operational permission at `global` or any active organizational scope (used to distinguish `FORBIDDEN` from `NOT_FOUND` without leaking record existence).
- `public.has_employee_permission(p_permission_code, p_employee_id)`: Resolves the target employee's `department_id` (inheriting from `global`, parent `business_unit`, or ancestor `departments`) OR `home_branch_id` (isolated `branch` scope; branch permissions never grant unrelated department access, and department permissions never grant unrelated branch access).

### 2.2 Validated Manager Delegation Bridge (`can_act_as_assigned_manager`)
- Migration `0014` idempotently seeds `'attendance.approve'` into `public.permissions` and assigns it to `super_admin`, `company_admin`, `hr_manager`, and `department_manager` so Stage-1 attendance correction reviews have symmetric delegation granularity alongside `leave.approve` and `overtime.approve`.
- `public.can_act_as_assigned_manager(p_permission_code, p_assigned_manager_emp_id, p_requester_emp_id)` returns `true` **only** when:
  1. Caller is an active employee (`public.is_active_employee()`),
  2. Caller is **not** the requester (`v_actor_emp_id <> p_requester_emp_id` — blocks self-approval even when holding an active delegation from one's own manager), and
  3. Either `v_actor_emp_id = p_assigned_manager_emp_id` (preserving 100% of G6/G8 direct manager workflows without requiring RBAC rows) **OR** caller holds a live, unrevoked delegation **specifically from `p_assigned_manager_emp_id`'s active profile** for `p_permission_code` whose scope covers the requester's `department_id` or `home_branch_id`.
- Delegated manager decisions automatically prefix audit notes with `[Delegasi]` in `leave_approval_logs`, `overtime_approval_logs`, and `attendance_correction_logs` while recording `actor_profile_id = auth.uid()`.

---

## 3. Module-by-Module Enforcement Matrix

| Module | Enforced RPCs | Required Operational Permission & Scope | Key Security Invariants |
|---|---|---|---|
| **1. Employee Management** | `admin_list_provisioned_profiles`, `admin_upsert_department`, `admin_upsert_employee`, `review_document` | `employee.create` / `employee.manage` (`global` for provisioning & create; target `department_id` / `home_branch_id` for update & `review_document`); `organization.manage` (`global`) for legacy flat department upsert | Blocks self-mutation (`v_existing_emp.id = current_employee_id()`); department transfers require permission on **both** old and new scopes. |
| **2. Organization Structure** | `admin_upsert_business_unit`, `admin_upsert_branch`, `admin_upsert_department_hierarchy`, `admin_upsert_job_grade`, `admin_upsert_job_position`, `admin_upsert_employee_assignment`, `admin_end_employee_assignment`, `admin_upsert_reporting_line`, `get_organization_hierarchy_snapshot`, `get_employee_assignment_history` | `organization.manage` (`global` for BU/branch/grade; `business_unit`/`department` for dept hierarchy & position); `employee.manage` OR `organization.manage` on target employee + target scope for assignments & reporting lines; `organization.view` / `organization.manage` for hierarchy snapshot | Preserves G13B `PERIOD_FINALIZED` guard, `btree_gist` primary overlap exclusion, solid/dotted cycle prevention, and blocks self-assignment edits. |
| **3. Attendance & Corrections** | `admin_upsert_office_location`, `admin_upsert_workforce_policy`, `admin_upsert_shift`, `admin_upsert_shift_template`, `admin_assign_employee_schedule`, `admin_bulk_generate_schedules`, `manager_review_attendance_correction`, `review_attendance_correction`, `get_manager_attendance_corrections`, `get_attendance_correction_logs` | `attendance.manage` (`global` for office/policy/shift/template; per-employee scope for schedule & Stage-2 correction review); `can_act_as_assigned_manager('attendance.approve', ...)` for Stage-1 manager review & queue | Blocks self-approval at Stage-1 and Stage-2; preserves `att_leave:<emp_id>` -> `payroll:<month_start>` lock ordering. |
| **4. Leave Management** | `admin_upsert_leave_type`, `admin_create_leave_policy_version`, `admin_assign_employee_leave_policy`, `admin_attach_leave_policy_snapshot`, `admin_adjust_leave_balance`, `admin_reverse_leave_deduction`, `admin_run_leave_accrual`, `admin_run_leave_carry_forward`, `admin_run_leave_expiry`, `get_employee_leave_ledger`, `manager_review_leave_request`, `review_leave_request`, `admin_escalate_leave_to_hr`, `get_manager_leave_requests`, `get_leave_approval_logs` | `leave.manage` (`global` for policy/type/batch engines; per-employee scope for policy assignment, ledger adjustment/reversal, escalation); `can_act_as_assigned_manager('leave.approve', ...)` for Stage-1; **both** `leave.approve` AND `leave.manage` for Stage-2 `review_leave_request` | Prevents Stage-1 `department_manager` or delegates from bypassing Stage-2 HR final approval; preserves FEFO deductions and reversal lot integrity. |
| **5. Overtime Management** | `admin_upsert_overtime_policy`, `manager_review_overtime_request`, `review_overtime_request`, `get_manager_overtime_requests`, `get_overtime_approval_logs` | `payroll.manage` (`global`) for overtime rate policy; `can_act_as_assigned_manager('overtime.approve', ...)` for Stage-1; `overtime.approve` AND (`attendance.manage` OR `payroll.manage` OR `payroll.approve`) for Stage-2 `review_overtime_request` | Allows HR and Finance Approver to complete Stage-2 overtime verification while preventing Stage-1 managers from skipping Stage-2; blocks self-approval. |
| **6. Payroll** | `admin_set_salary_component`, `generate_payroll`, `update_payroll_draft`, `finalize_payroll`, `mark_payroll_paid` | **Separation of Duties:** `payroll.manage` for `admin_set_salary_component` (employee scope, blocks self-edit), `generate_payroll` (`global`), and `update_payroll_draft` (employee scope, blocks self-edit); `payroll.approve` for `finalize_payroll` (`global`) and `mark_payroll_paid` (employee/dept scope) | HR (`payroll.manage`) prepares drafts but cannot finalize; Finance (`payroll.approve`) finalizes and marks paid but cannot alter salary components or regenerate drafts. |
| **7 & 8. Analytics, ETL & Reports** | `import_employee_rows`, `refresh_attendance_facts`, `get_hr_analytics`, `get_workforce_analytics`, `get_hr_report` | `employee.create` + `employee.manage` (`global`) for CSV import; `attendance.manage` (`global`) for ETL refresh; `reports.view` (`global` when `p_department_id IS NULL`, or `'department'` when `p_department_id` set) for analytics; `reports.export` + domain permission per `p_report_type` for `get_hr_report` | `get_hr_analytics` masks `monthly_payroll` (`[]`) when caller lacks `payroll.view`; `get_workforce_analytics` masks `correction_patterns` (`[]`) when caller lacks `attendance.view`/`attendance.manage`; `get_hr_report` blocks Finance from `'employees'`, `'attendance_summary'`, and `'leave_summary'`. |

---

## 4. RLS & Private Storage Hardening (Finance & Manager PII Isolation)

- **`public.employees`:** Visible only to `profile_id = auth.uid()` OR callers with `employee.manage` / `employee.update` on that employee (`super_admin`, `company_admin`, scoped `hr_manager`). `finance_approver` and `department_manager` receive **0 rows** when querying other employees' PII (`nik_demo`, `phone`, `address`, `birth_date`, `emergency_contact`).
- **`public.employee_documents` & Bucket `employee-documents`:** Visible only to document owner (`auth.uid()`) OR callers with `employee.manage` on that employee. Excluded for `finance_approver` and `department_manager`.
- **`public.attendances` & Bucket `attendance-photos`:** Visible only to record owner OR callers with `attendance.view` / `attendance.manage` on that employee. Excluded for `finance_approver` (who holds neither `attendance.view` nor `attendance.manage`).
- **`public.leave_requests`, `public.leave_approval_logs` & Bucket `leave-evidence`:** Visible only to request owner, active assigned manager / valid delegate (`can_act_as_assigned_manager('leave.approve', ...)`), or HR with `leave.manage` on that employee. Excluded for `finance_approver` (protecting medical/sick-leave attachments).
- **`public.attendance_correction_requests`, `public.attendance_correction_logs` & Bucket `correction-evidence`:** Visible only to request owner, active assigned manager / valid delegate (`can_act_as_assigned_manager('attendance.approve', ...)`), or HR with `attendance.manage` on that employee. Excluded for `finance_approver`.
- **`public.salary_components`:** Visible only to callers with `payroll.manage` on that employee (`finance_approver` sees finalized/draft `payroll_periods` and `payroll_records` via `payroll.view`/`payroll.approve`, not raw master `salary_components`).

---

## 5. Remaining Frontend Alignment (Deferred to G13C.2B)

Because G13C.2A is strictly scoped to database enforcement, tests, and documentation:
- Frontend `ProtectedRoute.tsx` and `AppShell.tsx` still gate `/admin/*` routes by `profile.role === 'admin'`. Scoped operational users with `profiles.role = 'employee'` (such as `finance_approver`, scoped `hr_manager`, and delegated approvers) will receive aligned UI navigation, route guards, and button-level `usePermission` gating in **Task G13C.2B**.
- Migrations `0007`–`0014` and `supabase/tests/g13c2_operational_enforcement_acceptance.sql` have **not** been executed against a live PostgreSQL instance because the workstation currently lacks `wsl`/`docker`/`supabase`/`psql` and only the production Supabase project exists.
