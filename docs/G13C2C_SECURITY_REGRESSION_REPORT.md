# G13C.2C Security Regression & Permission Validation Report

> **Date:** 19 Desember 2026
> **Scope:** Migration `0013_g13c_advanced_rbac.sql`, Migration `0014_g13c_operational_enforcement.sql`, Frontend Permission Alignment (`G13C.2B`), Delegated Approval Workflows, and Legacy `G1`–`G8` / `G13B` Compatibility.
> **Environment:** Static SQL & Security Audit + Mocked Vitest Regression + Production Build (`psql`/`supabase`/`docker` unavailable locally; production DB untouched).

---

## 1. Database Security Audit Findings

| Audit Check | Status | Evidence |
|---|---|---|
| `SECURITY DEFINER` + `SET search_path = ''` | **PASS (Static)** | `0013`: 12/12 functions; `0014`: 60/60 functions pin `SET search_path = ''` with explicit `public.*` qualification. |
| RLS Enabled on Sensitive Tables | **PASS (Static)** | All 6 RBAC tables (`0013`) and all business tables (`0001`–`0012`) enforce RLS; verified in `g13c2_security_regression.sql` Section A2. |
| `EXECUTE` Grants & Revokes | **PASS (Fixed P1)** | Revoked `authenticated` `EXECUTE` on internal helper `public.profile_has_operational_direct_permission` so callers cannot probe arbitrary `profile_id` permissions. |
| No Unauthorized Direct Writes | **PASS (Static)** | `0` direct `.insert()`/`.update()`/`.delete()`/`.upsert()` calls in `src/`; `0` `service_role` exposures. |
| Scope Isolation (`global`/`BU`/`dept`/`branch`) | **PASS (Static/Unit)** | Department scope inherits child departments only; branch scope isolated from unrelated branches & department-wide analytics; `company` scope rejected as reserved. |
| Anti-Escalation (`employee_self`) | **PASS (Static/Unit)** | Backend `0014` enforces `r.code <> 'employee_self'`; frontend `usePermission.ts` mirrors via `isEmployeeSelfOnly()`. |
| Finance PII & Storage Isolation | **PASS (Static/Unit)** | `employees`, `employee_documents`, `attendances`, `leave_requests`, `salary_components`, and all 4 private Storage buckets return `0 rows` to `finance_approver`. |

---

## 2. Defect Log & Remediations

| ID | Severity | Location | Description | Resolution |
|---|---|---|---|---|
| **G13C2C-01** | **P1** | `supabase/migrations/0014_g13c_operational_enforcement.sql` | Internal helper `profile_has_operational_direct_permission(uuid, text, text, uuid)` had `REVOKE ALL ... FROM PUBLIC, anon` but should also explicitly revoke `EXECUTE` from `authenticated` to prevent probing other users' permissions. | **FIXED** — Updated `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated` and omitted it from `GRANT EXECUTE ... TO authenticated`. Added assertion `Hardening A3` in `g13c2_security_regression.sql`. |
| **G13C2C-02** | **P2** | `src/features/dashboard/AdminDashboardPage.tsx` | Dashboard unconditionally invoked `listEmployees()`, `listAdminAttendances()`, `listAdminLeaves()`, and `getHrAnalytics()` and rendered `Buka analitik` / ETL refresh regardless of scoped permissions (e.g., `finance_approver`). | **FIXED** — Gated data fetches and UI actions with `usePermission('employee.view' | 'attendance.view' | 'attendance.manage' | 'leave.view' | 'reports.view', 'any')`. Added regression test in `g13c2c-security-regression.test.tsx`. |

No unresolved P0 or P1 source-code defects remain.

---

## 3. 8-Role Permission Matrix Summary

| Role / Persona | Scope Tested | Operational Access | Restrictions Verified | Test Status |
|---|---|---|---|---|
| `super_admin` | `global` | Full operational + `access_control.manage` | Anti-self-approval preserved | Unit `PASS` / SQL `BLOCKED` |
| `company_admin` | `global` | Employee, Org, Attendance, Leave, Payroll | Blocked from `access_control.manage` | Unit `PASS` / SQL `BLOCKED` |
| `hr_manager` | `business_unit`, `department`, `branch` | Scoped HR + `payroll.manage` | Blocked from unrelated scopes & `payroll.approve` (SoD) | Unit `PASS` / SQL `BLOCKED` |
| `finance_approver` | `global` | `payroll.view`/`approve`, `overtime.view`/`approve`, `payroll_final` CSV | `0 rows` PII/docs/photos/medical evidence; blocked from `payroll.manage` | Unit `PASS` / SQL `BLOCKED` |
| `department_manager` | `department` | Stage-1 `leave.approve`/`overtime.approve`/`attendance.approve` | Blocked from Stage-2 HR review, `payroll`, unrelated dept/branch | Unit `PASS` / SQL `BLOCKED` |
| `employee_self` | `global`, `business_unit` | ESS self-service only (`/employee/*`) | Zero operational `/admin/*` or cross-employee access | Unit `PASS` / SQL `BLOCKED` |
| Legacy `admin` | `global` (0 RBAC rows) | Full `super_admin` legacy fallback | Preserves 100% G1–G8 compatibility | Unit `PASS` / SQL `BLOCKED` |
| Delegated Manager | `department` | Stage-1 review for delegator's subordinates | Blocked on expiration, revocation, self-approval, re-delegation, scope expansion | Unit `PASS` / SQL `BLOCKED` |

---

## 4. Production Readiness Assessment

- **Source-Code & Frontend Regression Readiness:** **READY** (0 lint errors, 0 typecheck errors, 18/18 Vitest suites passing, production bundle built cleanly).
- **Live Database Production Deployment Readiness:** **NOT READY (`BLOCKED`)** until migrations `0007`–`0014` and SQL acceptance/regression suites (`g7`–`g13c2_security_regression.sql`, including 2-session concurrency verification) are executed and verified on an isolated local PostgreSQL/Supabase instance (`G9`).
