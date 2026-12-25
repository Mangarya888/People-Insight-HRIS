# G9.3C — Final Local Database Verification Report

> **Tanggal Eksekusi:** 20 Desember 2026  
> **Lingkungan Eksekusi Live:** Windows 11 · Docker Desktop `4.103.0` (Engine `29.10.2`, konteks lokal `desktop-linux`) · Supabase CLI `3.7.0` · PostgreSQL `17.12.0.009` (`postgresql://postgres:postgres@127.0.0.1:54322/postgres`) · `psql 19.0`  
> **Kepatuhan Keamanan Ketat:** Rp0 budget, 100% lokal (`127.0.0.1`), `linked_project: null`, 0 koneksi produksi, 0 pembacaan secret produksi, 0 penghapusan volume Docker, 0 deployment, 0 perubahan migrasi tanpa izin (hanya perbaikan 1 baris `DEF-G9.3-03` yang telah disetujui).

---

## 1. Ringkasan Eksekutif

| Area Verifikasi | Jenis Bukti | Status Aktual | Ringkasan |
|---|---|---|---|
| **Remediasi `DEF-G9.3-03` (`0017` baris 1523)** | Live PG 17.12 | **`PASS`** | `WHERE a.id = allocation_id` → `WHERE a.id = original_allocation_id`; diverifikasi terhadap DDL `0007` baris 219. |
| **Migrasi `0001`–`0017` (Target `17/17`)** | **Live PG 17.12** | **`PASS` (`17/17`)** | Seluruh 17 migrasi lulus 100% tanpa error (`exit 0`, 9 container sehat, API `54321` & Studio `54323` `HTTP 200`). |
| **Skema, RLS, Fungsi, Storage & Seed (`seed.sql`)** | **Live PG 17.12** | **`PASS`** | `52/52` tabel RLS aktif, `129/129` `SECURITY DEFINER` berset `search_path=""`, `64` policy, `95` trigger, `4/4` bucket private, `5/5` helper internal dicabut dari `authenticated`, `seed.sql` idempoten (`INSERT 0 0` saat ulang), keunikan per perusahaan lulus (`23505` duplikat sama perusahaan & izin kode identik beda perusahaan). |
| **18 Skrip SQL Acceptance/Regression (Target `18/18`)** | **Live PG 17.12** | **`FAIL` (`0/18` — 3 Cacat Implementasi + 10 Fixture Usang)** | Mengungkap **3 cacat runtime nyata (`DEF-G9.3-05`, `DEF-G9.3-06`, `DEF-G9.3-07`)** yang wajib diperbaiki lewat migrasi aditif `0018`, plus 10 skrip fixture uji yang usang (dipisahkan tegas). |
| **Keamanan `authenticated` RLS & Isolasi Tenant** | **Live PG 17.12 (`SET LOCAL ROLE authenticated`)** | **`PASS` (`9/9` blok skenario teruji)** | Seluruh 9 blok isolasi tenant, legacy admin `PI-HQ` rank 80, Storage `employee-documents`, dual-admin switch, batas Group 1 vs Group 2, isolasi PII Finance & masking payroll Group Dashboard, G13D Approval Engine + `USE_APPROVAL_ENGINE`, deaktivasi/reaktivasi, dan anti-tampering lulus 100% sebagai `authenticated`. |
| **Konkurensi 2 Sesi `psql` (Target `5/5`)** | **Live PG 17.12 (2 Proses `psql`)** | **`PARTIAL` (`1/5 PASS`, `4/5 BLOCKED by DEF-G9.3-05`)** | Skenario 3 (Parallel Approval) **LULUS 100%** (`S1` commit `1078ms`, `S2` menunggu lock `855ms` → `P0001: INVALID_STATUS`, retry idempoten `1` keputusan). Skenario 1, 2, 4, 5 terkonfirmasi live terblokir `DEF-G9.3-05` (`42703: record "new" has no field "shift_id"`). |
| **Regresi Frontend (`lint`/`typecheck`/`test`/`build`)** | Mocked Frontend / Local Build | **`PASS` (Mocked)** | `eslint` exit 0, `tsc` exit 0, Vitest **21/21 file / 101/101 tes lulus** (16,86 detik), `vite build` exit 0 (7,58 detik). |

---

## 2. Klasifikasi Lengkap 18 Kegagalan Skrip SQL (Cacat Implementasi vs Fixture Usang)

### A. Cacat Implementasi Database Nyata (3 Temuan Baru — Butuh Persetujuan Migrasi Aditif `0018`)

1. **`DEF-G9.3-05` (P0 — CRITICAL TRIGGER RUNTIME CRASH pada `0017`):**
   - **SQLSTATE:** `42703` (`record "new" has no field "office_location_id"` & `record "new" has no field "shift_id"`).
   - **Lokasi:** [0017_g14_1_tenant_isolation_hardening.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0017_g14_1_tenant_isolation_hardening.sql#L973-L1055): `public.enforce_same_company_org_master_links()` (baris 976, 979) dan `public.enforce_same_company_operational_links()` (baris 1025).
   - **Akar Masalah:** PL/pgSQL mengevaluasi seluruh ekspresi `IF/ELSIF TG_TABLE_NAME = '...' AND NEW.<col> IS NOT NULL` sekaligus terhadap tipe baris tabel pemicu sebelum short-circuit, menyebabkan crash pada `INSERT`/`UPDATE` di `business_units`, `branches`, `job_positions`, `employee_assignments`, `reporting_lines`, `employee_schedules`, `employee_leave_policies`, dan **`payroll_records`**.
   - **Dampak:** Memblokir `g14_1_security_regression.sql` serta 4 dari 5 skenario konkurensi (Skenario 1, 2, 4, 5: payroll & leave policy).
   - **Usulan Perbaikan (`0018`):** Memecah trigger multi-tabel tersebut menjadi 8 fungsi trigger spesifik per tabel (100% bebas kesalahan binding `NEW`).

2. **`DEF-G9.3-06` (P0 — CRITICAL COMPANY-ADMIN / LEGACY-ADMIN LOCKOUT pada 13 RPC `0014`):**
   - **SQLSTATE:** `P0001` (`FORBIDDEN`).
   - **Lokasi:** 13 RPC pada [0014_g13c_operational_enforcement.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0014_g13c_operational_enforcement.sql) yang masih memeriksa `has_operational_permission(..., 'global', NULL)` alih-alih `has_operational_permission(..., 'company', public.current_active_company_id())`:
     `admin_list_provisioned_profiles`, `admin_upsert_department`, `admin_upsert_business_unit`, `admin_upsert_branch`, `admin_upsert_department_hierarchy`, `admin_upsert_job_grade`, `admin_upsert_job_position`, `admin_upsert_workforce_policy`, `admin_upsert_shift`, `admin_upsert_shift_template`, `admin_upsert_leave_type`, `admin_upsert_leave_policy`, dan `admin_upsert_overtime_policy`.
   - **Akar Masalah:** Setelah `0017` (`F01`) dengan benar membatasi legacy admin fallback & `company_admin` agar mengembalikan `false` pada `'global'`, ke-13 RPC master data ini tidak lagi dapat dijalankan oleh `company_admin` maupun legacy admin `PI-HQ`.
   - **Usulan Perbaikan (`0018`):** Perbarui ke-13 RPC tersebut agar mengotorisasi berdasarkan `('company', public.current_active_company_id())` serta memastikan `UPDATE` menolak ID milik perusahaan lain (`CROSS_COMPANY_FORBIDDEN` — sekaligus menutup risiko residual `RR-03`).

3. **`DEF-G9.3-07` (P1 — MISSING DEFAULT MEMBERSHIP ON `handle_new_user()`):**
   - **Lokasi:** [0001_g1_foundation.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0001_g1_foundation.sql#L92-L108).
   - **Akar Masalah:** Pengguna baru yang diprovision lewat `auth.users` mendapat baris `profiles` dengan `active_company_id = NULL` dan tanpa keanggotaan `user_company_memberships` di `PI-HQ`, menyebabkan kegagalan kompatibilitas mundur G1–G6 (`g1`–`g6` test suites & onboarding akun baru).
   - **Usulan Perbaikan (`0018`):** Perbarui `handle_new_user()` agar menyetel `active_company_id = '00000000-0000-4000-8000-000000000010'::uuid` dan menyisipkan baris awal `user_company_memberships` (`member`, `is_default = true`, `is_active = true`) untuk `PI-HQ` (tetap nol akses ke Company B).

### B. Skrip Fixture Uji Usang (10 Skrip di `supabase/tests/` — Bukan Bug Database)

| Skrip | SQLSTATE & Pesan | Akar Masalah Fixture |
|---|---|---|
| `g7_leave_policy_acceptance.sql`, `g8_overtime_acceptance.sql`, `g8_attendance_corrections_acceptance.sql`, `g8_workforce_analytics_acceptance.sql` | `42703`: `column "email" of relation "profiles" does not exist` | `profiles` tidak memiliki kolom `email`; fixture harus insert ke `auth.users (id, email)`. |
| `g8_scheduling_acceptance.sql` | `42601`: `syntax error at or near "."` (baris 89) | Kurang tanda kurung `(public.admin_upsert_shift(...)).id`. |
| `g13b_organization_acceptance.sql`, `g13c_rbac_acceptance.sql` | `42501`: `permission denied for table departments` | Melakukan `INSERT` seed langsung ke `departments` setelah `SET LOCAL ROLE authenticated`. |
| `g13c2_operational_enforcement_acceptance.sql` | `42883`: `function public.admin_upsert_office_location(...) does not exist` | Nama RPC sebenarnya adalah `public.admin_set_office(...)`. |
| `g13c2_security_regression.sql` | `P0004`: `129 SECURITY DEFINER functions missing search_path=''` | PostgreSQL 17 menyimpan `proconfig` sebagai `'search_path=""'` (berkutip ganda), sementara assertion lama mencari `'search_path='`. Verifikasi live membuktikan `129/129` (`100%`) sudah memiliki `search_path=""`. |
| `g14_multi_company_acceptance.sql` | `P0001`: `FORBIDDEN` pada `admin_assign_user_role` (baris 48) | Fixture pra-`0017` mencoba membuat legacy admin mengangkat dirinya ke global `super_admin` (tepat ditolak oleh `0017` `F01`). |

---

## 3. Inspeksi Terpisah `seed_historical_demo.sql` (Read-Only — Tidak Dimodifikasi)
- Menggunakan `ON CONFLICT (employee_id, work_date) DO NOTHING` (kompatibel dengan `attendances`).
- Tetap menyisakan catatan minor `DEF-G9.3-04`: `office_locations WHERE is_active = true LIMIT 1` & loop `employees` belum memfilter `company_id = PI-HQ` secara eksplisit. Tidak dimodifikasi sesuai instruksi.

---

## 4. Penilaian Kesiapan Produksi

- **Kesiapan Skema Migrasi Lokal:** **`17/17 PASS` (`0001`–`0017` berhasil bersih + `9/9` blok `authenticated` RLS lulus + Skenario 3 konkurensi 2 sesi lulus).**
- **Kesiapan Deploy Produksi:** **`HOLD / BELUM SIAP DEPLOY PRODUKSI`** hingga **G9.3D** disetujui pemilik untuk:
  1. Menambahkan migrasi aditif **`0018_g9_3d_runtime_trigger_and_company_scope_fixes.sql`** guna menutup 3 cacat implementasi nyata (`DEF-G9.3-05`, `DEF-G9.3-06`, `DEF-G9.3-07`).
  2. Menyelaraskan 10 skrip fixture uji usang di `supabase/tests/` (tanpa melemahkan satu pun assertion keamanan).
  3. Menjalankan ulang seluruh **18/18 skrip SQL acceptance** dan **5/5 uji konkurensi 2 sesi `psql`** hingga mencapai **100% PASS live**.
