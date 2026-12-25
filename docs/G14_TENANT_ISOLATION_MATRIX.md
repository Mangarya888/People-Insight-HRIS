# G14 Tenant Isolation Matrix

> **Principle:** Shared PostgreSQL database with mandatory server-side company isolation (`public.can_access_company(company_id)`). Client-supplied `company_id` is never trusted without PostgreSQL authorization.

| Persona / Actor | Default Co (`PI-HQ`) | Other Co (`PI-SG`) | Inactive Co | Revoked Membership | Cross-Co FK / Switch / Forged `company_id` |
|---|---|---|---|---|---|
| **Global `super_admin`** (explicit `user_role_assignments`) | Full access | Full access | Blocked (`can_access_company = false`) | N/A | Cross-Co FK blocked by `trg_employees_same_company` |
| **Legacy `admin`** (`profiles.role = 'admin'`, 0 RBAC rows) | `company_admin` (via deterministic backfill) | **BLOCKED (`0 rows`, `FORBIDDEN`)** | **BLOCKED** | **BLOCKED** | **BLOCKED** (legacy fallback never bypasses tenant isolation) |
| **`group_admin`** (on Group 1) | Authorized companies in Group 1 only | **BLOCKED** if in Group 2 | **BLOCKED** | **BLOCKED** | Forged `p_company_id` raises `FORBIDDEN` |
| **`company_admin`** (on Co A) | Full Co A management | **BLOCKED (`0 rows`, `FORBIDDEN`)** | **BLOCKED** | **BLOCKED** | Cannot read/write Co B or switch to Co B |
| **`finance_approver`** (on Co A) | Co A payroll & overtime only (`0 rows` PII/docs/photos) | **BLOCKED (`0 rows`, `FORBIDDEN`)** | **BLOCKED** | **BLOCKED** | Group Dashboard segregates currencies; no Co B leakage |
| **Employee Self-Service** (on Co A) | Own active employment records only | **BLOCKED (`0 rows`, `FORBIDDEN`)** | **BLOCKED** | **BLOCKED** | Cannot switch to Co B or submit cross-company requests |
