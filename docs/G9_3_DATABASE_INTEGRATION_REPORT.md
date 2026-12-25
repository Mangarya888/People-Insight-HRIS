# G9.3 / G9.3F — Local Database Integration Report

> **Pembaruan Terakhir:** 20 Desember 2026 (G9.3F — **`23/23` Migrasi Lulus Live & Terverifikasi Penuh**)  
> **Lingkungan Eksekusi:** Windows 11 · Docker Desktop `4.103.0` (`desktop-linux`, Engine `29.10.2`) · Supabase CLI `3.7.0` · PostgreSQL `17.12.0.009` (`127.0.0.1:54322`) · `psql 19.0`

---

## 1. Status Migrasi Live (`23/23 PASS`)

| Rentang Migrasi | Status Akhir (G9.3F) | Ringkasan |
|---|---|---|
| `0001`–`0015` (15 migrasi) | **`PASS` (`15/15`)** | Core HRIS G1–G6, Advanced Leave G7, Workforce G8, Organization G13B, RBAC G13C, Approval Engine G13D |
| `0016_g14_multi_company_management.sql` | **`PASS`** | Multi-Company & Group Management (`DEF-G9.3-01` selesai) |
| `0017_g14_1_tenant_isolation_hardening.sql` | **`PASS`** | Hardening Isolasi Multi-Tenant G14.1 (`DEF-G9.3-03` selesai) |
| `0018_g9_3d_runtime_trigger_and_company_scope_fixes.sql` | **`PASS`** | Trigger per tabel & company-scoped master-data RPC (`DEF-G9.3-05`, `06`, `07`) |
| `0019`–`0021` (`g9_3e_*`) | **`PASS` (`3/3`)** | Zero-oracle `is_current_user_super_admin()`, fail-closed membership sync, perbaikan SQL PG 17 (`DEF-G9.3-08` s.d. `12`) |
| `0022_g9_3e_salary_rls_and_trigger_order_fix.sql` | **`PASS`** | Pengetatan RLS `salary_components` (`payroll.manage` saja) & urutan trigger `trg_01_*_sync_company` (`DEF-G9.3-13`, `14`) |
| `0023_g9_3f_company_scoped_payroll_guards_and_locks.sql` | **`PASS`** | Company-scoped `PERIOD_FINALIZED` pada 6 RPC & kunci advisory kanonik `payroll:<company_id>:<month_start>` (`DEF-G9.3-15`, `16`) |
| `supabase/seed.sql` | **`PASS` + Idempoten** | Re-run menghasilkan `INSERT 0 0` (`DEF-G9.3-02` selesai) |

---

## 2. Verifikasi Infrastruktur, Skema & Keamanan Katalog (`PASS`)

- **Container Aktif (9/9 Healthy):** `supabase_db_PeopleInsight`, `supabase_kong_PeopleInsight`, `supabase_auth_PeopleInsight`, `supabase_rest_PeopleInsight`, `supabase_storage_PeopleInsight`, `supabase_realtime_PeopleInsight`, `supabase_studio_PeopleInsight`, `supabase_pg_meta_PeopleInsight`, `supabase_inbucket_PeopleInsight`.
- **Endpoint Lokal:** `DB_URL = postgresql://postgres:postgres@127.0.0.1:54322/postgres`, `API_URL = http://127.0.0.1:54321`, `STUDIO_URL = http://127.0.0.1:54323`, `MAILPIT_URL = http://127.0.0.1:54324`, `linked_project = null`.
- **Skema Terverifikasi Live:**
  - `schema_migrations`: **`23`** (`0001`–`0023`)
  - Tabel & RLS: **`52 / 52`** tabel `public.*` mengaktifkan RLS (**0** tanpa RLS)
  - Fungsi `SECURITY DEFINER`: **`142 / 142` (`100%`)** memiliki `search_path=""` (`0` bermasalah)
  - Policy RLS memanggil fungsi tercabut: **`0`**
  - Constraint / Foreign Key tidak valid: **`0`**
  - Bucket Storage: **`4 / 4`** private (`attendance-photos`, `correction-evidence`, `employee-documents`, `leave-evidence`)
  - Grant helper: `is_current_user_super_admin()` = `authenticated: t, anon: f`; `is_explicit_global_super_admin(uuid)` = `authenticated: f, anon: f`; seluruh fungsi trigger & helper internal (`enforce_same_company_*`, `handle_new_user`, `sync_*_company_membership`, `internal_upsert_employee_schedule`, `profile_has_operational_direct_permission`) = `authenticated: f, anon: f`.

---

## 3. Regresi Frontend (`PASS` Mocked / Local Build)

- `npm run lint`: **`PASS`** (`exit 0`)
- `npm run typecheck`: **`PASS`** (`exit 0`)
- `npm run test`: **`PASS` (Mocked)** — **21/21 file tes, 101/101 tes lulus** (23,95 detik)
- `npm run build`: **`PASS`** (`exit 0`, 2.553 modul dalam 12,44 detik)

---
## Pembaruan G9.3H Package B (2026-12-20)
Migrasi `0024_g9_3h_multi_company_master_data_hardening.sql` diterapkan lokal (24/24). DEF-G9.3-20, -21, -22 CLOSED. Hasil: 18/18 SQL PASS, 9/9 blok keamanan PASS, 5/5 konkurensi PASS, 101/101 unit test, build OK. Detail: [G9_3H_PACKAGE_B_REPORT.md](G9_3H_PACKAGE_B_REPORT.md).
