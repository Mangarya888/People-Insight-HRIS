# G14 Implementation Notes — Enterprise Multi-Company & Group Management

> **Milestone:** HRIS 2.0 — Task G14 (Enterprise Multi-Company & Group Management)
> **Status:** Source-Code Development Complete; Database Environment Verification & Live SQL Execution Intentionally Deferred
> **Migration:** `supabase/migrations/0016_g14_multi_company_management.sql`

---

## 1. Multi-Company Architecture Overview

Migration `0016_g14_multi_company_management.sql` activates shared-database multi-tenancy with strict company-level isolation while preserving 100% of existing `G1`–`G13D` IDs, records, finalized payroll snapshots, and zero-budget Rp0 architecture:

- **New Core Tables:**
  1. `public.company_groups` — Logical holding/group container for multiple companies.
  2. `public.companies` — Company profile, unique code, legal/display name, synthetic registration/tax IDs, address, city, logo URL, ISO timezone, 3-letter ISO currency, and activation flag.
  3. `public.company_configs` — 1:1 per-company HR configuration (employee code prefix, default work hours & grace minutes, cross-department toggle, finance overtime approval requirement, and Enterprise Approval Engine toggle).
  4. `public.user_company_memberships` — Authoritative server-side user-to-company membership (`member`, `company_admin`, `group_admin`) with immediate revocation (`revoked_at`, `revoke_reason`).
  5. `public.employee_company_memberships` — Effective-dated employment-to-company mapping with `btree_gist` exclusion constraint guaranteeing at most one active `is_home_company = true` per employee on any date.
- **Company Ownership (`company_id`):** Added and backfilled deterministically to default company `00000000-0000-4000-8000-000000000010` (`PI-HQ`) across 31 operational/organization/approval tables (NOT NULL) and 4 global-capable RBAC/workflow tables (nullable).
- **Per-Company Independence:** Global unique constraints relaxed to company-scoped unique indexes (`departments(company_id, upper(code))`, `employees(company_id, upper(employee_code))`, `payroll_periods(company_id, period_start)`, and `office_locations(company_id) WHERE is_active = true`).

---

## 2. Frontend Experience & Cache Isolation

- **Company Switcher (`AppShell.tsx` + `AuthContext.tsx`):**
  - Calls server-side `switch_active_company(p_company_id)` (never trusts client-supplied `company_id`).
  - Uses monotonic request sequencing (`switchSeqRef`) to discard stale out-of-order async responses.
  - Increments `companySwitchNonce` and keys `<main key={companySwitchNonce}>` so switching companies immediately unmounts/remounts active pages, clearing previous company state and resetting incompatible filters while preserving the Supabase Auth session and refreshing `get_my_permissions()`.
- **Company Management (`/admin/companies` — `AdminCompaniesPage.tsx`):** Manage companies, company groups, per-company HR configurations, and user-company membership grant/revocation.
- **Group Management Dashboard (`/admin/group-dashboard` — `AdminGroupDashboardPage.tsx`):** Authorized consolidated metrics with group/company filters and **explicit currency-segregated payroll totals** (`payroll_by_currency`) that never sum mixed currencies without an explicit conversion policy.
