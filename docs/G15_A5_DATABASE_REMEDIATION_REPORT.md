# PeopleInsight Enterprise HRIS — G15-A.5 Database Remediation Report (`DEF-G15A-07`)

> **Tanggal Eksekusi:** 20 Desember 2026 (~21:48–21:52 WITA)  
> **Lingkungan:** PostgreSQL `17.12` Lokal (`127.0.0.1:54322`) · Supabase Lokal (`http://127.0.0.1:54321`) · Docker Context `desktop-linux` · `linked_project = null` · Rp0  
> **Status Subtask:** **`CLOSED — PASS LIVE DATABASE, PASS AUTHENTICATED & PASS BROWSER E2E`**

---

## 1. Akar Masalah (`DEF-G15A-07`, P1)

Pada definisi `public.get_group_dashboard(p_group_id uuid DEFAULT NULL, p_company_id uuid DEFAULT NULL)` dari `0017_g14_1_tenant_isolation_hardening.sql`, blok agregasi `payroll_by_currency` menjalankan:

```sql
FROM public.companies c
LEFT JOIN public.payroll_records pr ON pr.company_id = c.id
LEFT JOIN public.payroll_periods pp ON pp.id = pr.period_id AND pp.status = 'finalized'
WHERE ...
  AND (pr.id IS NULL OR pp.id IS NOT NULL)
GROUP BY c.currency
```

Ketika suatu perusahaan (`PI-HQ`, `IDR`) memiliki baris `payroll_records` pada periode berstatus `'draft'` (`pr.id IS NOT NULL`) dan belum memiliki periode berstatus `'finalized'` (`pp.id IS NULL`), predikat `AND (pr.id IS NULL OR pp.id IS NOT NULL)` mengevaluasi menjadi `FALSE` dan **mengeliminasi seluruh perusahaan tersebut dari `GROUP BY c.currency`**, sehingga kartu mata uang `IDR` menghilang di `/admin/group-dashboard` dan `g14_multi_company_acceptance.sql` baris `156` gagal.

---

## 2. Perbaikan Aditif — Migrasi `0026`

- **File:** `supabase/migrations/0026_g15a_fix_group_dashboard_draft_payroll_currency.sql`
- **Kepatuhan Aturan:** `CREATE OR REPLACE FUNCTION` tanpa `DROP FUNCTION`; migrasi `0001`–`0025` tidak disentuh; tidak ada migrasi `0027`; signature, return `jsonb`, `STABLE SECURITY DEFINER`, `SET search_path = ''`, dan `GRANT`/`REVOKE` 100% dipertahankan.

```diff
   FROM (
-    SELECT c.currency, count(DISTINCT c.id)::integer AS company_count, COALESCE(SUM(pr.net), 0)::bigint AS total_net
+    SELECT
+      c.currency,
+      count(DISTINCT c.id)::integer AS company_count,
+      COALESCE(SUM(pay_agg.total_net), 0)::bigint AS total_net
     FROM public.companies c
-    LEFT JOIN public.payroll_records pr ON pr.company_id = c.id
-    LEFT JOIN public.payroll_periods pp ON pp.id = pr.period_id AND pp.status = 'finalized'
+    LEFT JOIN LATERAL (
+      SELECT COALESCE(SUM(pr.net), 0)::bigint AS total_net
+      FROM public.payroll_periods pp
+      JOIN public.payroll_records pr
+        ON pr.period_id = pp.id
+       AND pr.company_id = c.id
+      WHERE pp.company_id = c.id
+        AND pp.status = 'finalized'
+    ) pay_agg ON true
     WHERE public.can_access_company(c.id)
       AND (
         public.has_operational_permission('payroll.view', 'company', c.id)
         OR public.has_operational_permission('payroll.approve', 'company', c.id)
       )
       AND (p_group_id IS NULL OR c.group_id = p_group_id)
       AND (p_company_id IS NULL OR c.id = p_company_id)
-      AND (pr.id IS NULL OR pp.id IS NOT NULL)
     GROUP BY c.currency
   ) sub;
```

Selain itu, `pay_stats` pada blok breakdown per perusahaan juga diselaraskan dengan predikat eksplisit `pp.company_id = c.id AND pp.status = 'finalized'` (konsisten anti-cross-company).

---

## 3. Verifikasi Katalog, SQL Acceptance & Keamanan Live

### A. Katalog PostgreSQL (`PASS LIVE DATABASE`)
- Eksekusi `0026` **2× berturut-turut** sukses tanpa error (**100% idempoten**).
- `migrations_applied = 26` (`0001`–`0026`).
- `public_tables = 52`, `rls_enabled = 52` (`52/52`).
- `secdef_total = 145`, `secdef_empty_sp = 145` (`145/145`).
- `public_invalid_constraints = 0`; `private_buckets = 4`, `public_buckets = 0`.
- `get_group_dashboard(uuid, uuid)`: `prosecdef = t`, `proconfig = {"search_path=\"\""}`, `proacl = {postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}` (`anon_exec = f`, `public_exec = f`, `auth_exec = t`).

### B. SQL Regression Test & `18/18` SQL Acceptance (`PASS LIVE DATABASE`)
Ditambahkan **Test `4c`–`4f`** pada `supabase/tests/g14_multi_company_acceptance.sql` (di dalam `BEGIN ... ROLLBACK` sebagai `SET LOCAL ROLE authenticated`):
- **Test 4c (Draft-only):** Perusahaan dengan periode `draft` (`net = 5000`) tetap hadir pada `payroll_by_currency` (`currency = SGD`, `company_count = 1`, `total_finalized_net = 0`).
- **Test 4d (Finalized unpaid):** Setelah status periode berubah ke `finalized`, `total_finalized_net = 5000` dan `finalized_payroll_net = 5000`.
- **Test 4e (Paid + periode Draft kedua bersamaan):** Setelah `payment_status = 'paid'` dan ditambah periode `draft` kedua (`net = 9000`), `company_count` tetap `1` (nol hitung ganda) dan `total_finalized_net` tetap `5000` (nominal `draft` tidak bocor).
- **Test 4f (Segregasi IDR vs SGD):** Kedua mata uang tetap terpisah dalam objek berbeda dan tidak pernah dijumlahkan.
- **Total Suite SQL Acceptance:** **`18/18 PASS LIVE DATABASE` (`0 FAIL`)**.

### C. Verifikasi Authenticated Multi-Persona (`PASS AUTHENTICATED`)
Dijalankan via real JWT + `ANON_KEY` (nol `service_role` bypass) pada `http://127.0.0.1:54321`:
- **`P0` (`super_admin`):** `companies = 2`, `active_emps = 7`, `currencies = [IDR(co=1,net=0), SGD(co=1,net=0)]`, `0` PII karyawan; filter `PI-HQ` hanya mengembalikan `IDR`, filter `PI-SG` hanya mengembalikan `SGD`.
- **`P1` (`PI-HQ` HR):** hanya melihat `PI-HQ` (`IDR`); akses `PI-SG` ditolak `FORBIDDEN`.
- **`P7` (`PI-SG` Admin):** hanya melihat `PI-SG` (`SGD`); akses `PI-HQ` ditolak `FORBIDDEN`.
- **`P3` (`finance_approver` `PI-HQ`):** hanya melihat `PI-HQ` (`IDR`); akses `PI-SG` ditolak `FORBIDDEN`.
- **`P4` (`department_manager` `ENG` tanpa izin payroll):** `payroll_by_currency = []` dan `finalized_payroll_net = null` (masking payroll `F09` terjaga 100%).
- **`P5` (`employee_self`):** ditolak `FORBIDDEN`.
- **`P9` (Dual-Company Admin):** melihat kedua mata uang `[IDR, SGD]` terpisah bersih.
