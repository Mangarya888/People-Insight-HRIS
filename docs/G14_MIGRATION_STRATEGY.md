# G14 Migration & Rollback Strategy (`0016_g14_multi_company_management.sql`)

> **Status:** Prepared as reproducible SQL migration file. **NOT EXECUTED** against any database yet (deferred until G9 isolated database verification).

---

## 1. Deterministic Backfill Strategy (Zero Data Loss)

1. **Idempotent Default Entities:** Seeds deterministic Group UUID `00000000-0000-4000-8000-000000000001` (`PI-GROUP`) and default Company UUID `00000000-0000-4000-8000-000000000010` (`PI-HQ`, `Asia/Makassar`, `IDR`, `is_default = true`), plus its `company_configs` record.
2. **Additive Column Expansion:** Adds `company_id` with `DEFAULT '00000000-0000-4000-8000-000000000010'::uuid` and `ON DELETE RESTRICT` across all 31 operational/organization/approval tables, backfills `WHERE company_id IS NULL`, then enforces `SET NOT NULL` and creates `idx_<table>_company_id` indexes.
3. **Preservation Guarantees:**
   - Zero existing primary key UUIDs or foreign key relationships are altered.
   - All historical attendances, leave balance ledger lots, and finalized `payroll_periods` / `payroll_records` remain immutable and intact under `PI-HQ`.
   - All existing `profiles` receive `user_company_memberships` on `PI-HQ` (`company_admin` for legacy `admin`, `member` for `employee`) so legacy admins remain functional on `PI-HQ` without bypassing isolation on future companies.
4. **Constraint Transition:** Replaces global unique constraints (`departments.code`, `employees.employee_code`, `payroll_periods.period_start`, `office_locations` active singleton) with company-scoped unique indexes.

---

## 2. Safe Rollback Strategy (Pre-Production / Isolated Dev)

If migration `0016` must be rolled back in an isolated dev/staging environment **before** any secondary company records are created:
1. Take a full `pg_dump` snapshot prior to applying `0016`.
2. Verify zero rows exist with `company_id <> '00000000-0000-4000-8000-000000000010'::uuid`.
3. Restore the pre-`0016` snapshot (recommended for atomic constraint/RLS reversal), or drop the G14 triggers/functions/indexes, drop `company_id` columns, drop the 5 G14 tables (`employee_company_memberships`, `user_company_memberships`, `company_configs`, `companies`, `company_groups`), and re-apply the `0014` RLS definitions.
4. **Production Rule:** Never run destructive `DROP` statements against production once multiple companies hold live records; use forward-only corrective migrations instead.
