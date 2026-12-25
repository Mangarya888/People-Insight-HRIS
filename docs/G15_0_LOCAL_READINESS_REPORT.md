# PeopleInsight Enterprise HRIS — G15.0 Local Readiness & Database Audit Report

> **Tanggal Eksekusi:** 20 Desember 2026  
> **Lingkungan Uji:** Windows 11 · WSL 2 (`docker-desktop`) · Docker Engine `29.10.2` (`desktop-linux`) · Supabase CLI `3.7.0` · PostgreSQL `17.12` (`127.0.0.1:54322`) · `psql 19.0`  
> **Mode Database:** **100% Read-Only (`SET default_transaction_read_only = on`)** — `0` baris diubah, `0` migrasi baru, `0` reset/truncate/drop, `0` koneksi produksi, `0` pembacaan `.env.local`, **Anggaran Rp0**.

---

## 1. Executive Summary

| Fase / Dimensi Audit | Status Aktual | Ringkasan Bukti |
|---|---|---|
| **Phase A — Environment Preflight** | **`PASS`** | Docker context `desktop-linux`, Engine `29.10.2`, WSL 2, Supabase CLI `3.7.0`, `psql 19.0`, `config.jsonc` localhost-only, `linked_project = null`, 9 container lokal sehat, port `54321`–`54324` aktif, 2 volume lokal utuh. |
| **Phase B — Database Integrity Audit (Read-Only)** | **`PASS`** | **`24/24`** migrasi (`0001`–`0024`), **`52/52`** tabel RLS aktif + punya policy, **`145/145`** `SECURITY DEFINER` (`search_path=""`), **`184/184`** FK valid, **`485/485`** constraint valid, **`19`** indeks unik per company, **`0`** constraint global lama, **`42`** trigger lintas perusahaan, **`4/4`** bucket Storage privat (`public = false`), **`0`** policy RLS memanggil helper tercabut. |
| **Phase C — Controlled Concurrency Rerun (Scenario 5)** | **`BLOCKED`** | **Gerbang Stop Terpenuhi:** DB lokal bersih pasca-G9.3H berisi **`0` `auth.users`**, **`0` `payroll_periods`**, dan **`0` `attendance_correction_requests`**. Uji 2-sesi paralel (`S1` Finance vs `S2` HR) membutuhkan baris fixture *committed* (MVCC), sehingga **tidak dijalankan** tanpa persetujuan eksplisit pembuatan data uji lokal. |
| **Phase D — Frontend Regression & Artifact Readiness** | **`PASS` (Frontend Mocked) / `PARTIAL` (Assets)** | `lint=0`, `typecheck=0`, Vitest **`21/21` file / `101/101` tes** *(mocked frontend, bukan integrasi PostgreSQL)*, `build=0`. `18/18` skrip SQL lengkap (`BEGIN...ROLLBACK`, `NOT TESTED` ulang pada G15.0 read-only), 4 dokumen G15 lengkap; **aset fisik `SAMPLE` PDF/PNG/JPEG untuk Storage belum tersedia di disk (`BLOCKED` untuk uji upload G15.2 hingga dibuat di G15.1)**. |
| **Phase E — Security & Multi-Tenant Read-Only Audit** | **`PASS` (Schema/Policy) / `NOT TESTED` (Live Runtime Co B)** | Seluruh policy RLS tabel bisnis, 12 policy Storage, 4 FK komposit, dan 18 RPC kunci terverifikasi aktif & aman (`auth_exec = t`, `anon_exec = f`). Uji perilaku runtime lintas tenant Company A vs Company B belum dapat dijalankan (`NOT TESTED`) karena DB lokal hanya berisi `PI-HQ` (`0` user Auth, `0` Company B). |

**Keputusan Kesiapan:** Infrastruktur lokal dan skema PostgreSQL (`0001`–`0024`) **SIAP SECARA TEKNIS**, namun eksekusi **Phase C (Scenario 5 Rerun)** dan **G15.1 (Provisioning Data Uji & Aset `SAMPLE`)** memerlukan **persetujuan eksplisit pemilik** untuk menuliskan data uji sintetis terisolasi ke database lokal `127.0.0.1:54322`.

---

## 2. Environment Verification (Phase A — `PASS`)

| Pemeriksaan | Hasil Aktual Terverifikasi | Status |
|---|---|---|
| **WSL 2** | Default Distribution: `docker-desktop`, Default Version: `2` | **PASS** |
| **Docker CLI & Engine** | `Docker 29.10.2` (build `57d3ebd`), `ServerVersion=29.10.2`, `OSType=linux`, `OS=Docker Desktop` *(dinyalakan secara lokal karena berhenti pasca-restart server)* | **PASS** |
| **Docker Context** | `desktop-linux` | **PASS** |
| **Supabase CLI & `psql`** | Supabase CLI `3.7.0` · `psql (PostgreSQL) 19.0` | **PASS** |
| **Konfigurasi `supabase/config.jsonc`** | `project_id = "PeopleInsight"`, `api.port = 54321`, `db.port = 54322` (`major_version = 17`), `studio.port = 54323` (`http://127.0.0.1`), `local_smtp.port = 54324`, `auth.site_url = "http://127.0.0.1:5173"`, `enable_signup = false`, `enable_anonymous_sign_ins = false` | **PASS** |
| **Remote / Production Reference Check** | `supabase/.temp/project-ref` = **`False`** (isi `.temp`: hanya `cli-latest`; isi `.branches`: hanya `_current_branch`). Nol referensi proyek produksi. | **PASS** |
| **Containers (`9/9` Up)** | `supabase_db_PeopleInsight` (healthy), `supabase_kong_PeopleInsight` (healthy), `supabase_auth_PeopleInsight` (healthy), `supabase_rest_PeopleInsight` (Up), `supabase_storage_PeopleInsight` (healthy), `supabase_realtime_PeopleInsight` (healthy), `supabase_studio_PeopleInsight` (healthy), `supabase_inbucket_PeopleInsight` (healthy), `supabase_pg_meta_PeopleInsight` (healthy) | **PASS** |
| **Docker Volumes (Utuh)** | `supabase_db_PeopleInsight` (`local`), `supabase_storage_PeopleInsight` (`local`) — tidak ada volume dihapus | **PASS** |
| **Ports `54321`–`54329`** | Listening hanya pada `54321` (API), `54322` (PostgreSQL), `54323` (Studio), `54324` (Inbucket); tidak ada konflik port pada `54325`–`54329` | **PASS** |
| **Target Koneksi DB** | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` (PostgreSQL `17.12` pada kontainer lokal `172.18.0.10:5432`) | **PASS** |

---

## 3. Database Migration Verification (Phase B — `PASS`)

| Pemeriksaan | Hasil Aktual (`127.0.0.1:54322`, Read-Only) | Status |
|---|---|---|
| **Jumlah Berkas Migrasi di Repo** | `24` berkas (`0001_g1_foundation.sql` s.d. `0024_g9_3h_multi_company_master_data_hardening.sql`) | **PASS** |
| **Jumlah Migrasi di `supabase_migrations.schema_migrations`** | **`24`** (`first_ver = 0001`, `last_ver = 0024`) | **PASS** |
| **Urutan Lengkap Terverifikasi** | `0001,0002,0003,0004,0005,0006,0007,0008,0009,0010,0011,0012,0013,0014,0015,0016,0017,0018,0019,0020,0021,0022,0023,0024` (tanpa celah, tanpa migrasi `0025`) | **PASS** |

---

## 4. Database Integrity (Phase B — `PASS`)

Seluruh kueri dijalankan dalam sesi `SET default_transaction_read_only = on`:

| Dimensi Integritas | Hasil Aktual Live | Target | Status |
|---|---|---|---|
| **Tabel `public` & RLS** | **`52`** tabel `public`, **`52`** RLS aktif (`0` nonaktif), **`52`** tabel memiliki policy RLS (`0` tabel tanpa policy) | 100% | **PASS** |
| **Fungsi `SECURITY DEFINER`** | **`145`** fungsi `SECURITY DEFINER`, **`145`** memiliki `search_path=""` (`0` tanpa empty `search_path`) | 100% | **PASS** |
| **Foreign Keys** | **`184`** FK tervalidasi, **`0`** FK tidak valid (`convalidated = false`) | 0 invalid | **PASS** |
| **Constraints** | **`485`** constraint tervalidasi, **`0`** constraint tidak valid | 0 invalid | **PASS** |
| **Indeks Unik per Company** | **`19`** indeks unik ber-`company_id` (mencakup 10 tabel master `0024` + `departments`, `employees`, `office_locations`, `payroll_periods`, `company_configs`, `user_company_memberships`); **`0`** constraint global lama tersisa | 0 global legacy | **PASS** |
| **Composite Cross-Company FKs (`0024`)** | **`4/4`** aktif & valid: `attendances_company_office_fkey`, `leave_requests_company_leave_type_fkey`, `leave_requests_company_leave_type_code_fkey`, `attendance_daily_facts_company_leave_type_fkey` | 4/4 | **PASS** |
| **Cross-Company & Sync Triggers** | **`42`** trigger aktif termasuk urutan deterministik `trg_01_*_sync_company` → `trg_02`/`trg_03` pada `attendances`, `leave_requests`, `employees`, `branches`, `business_units`, `departments`, `employee_assignments`, `employee_leave_policies`, `job_positions` | Lengkap | **PASS** |
| **Private Storage Buckets** | **`4/4`** bucket bertipe privat (`public = f`): `attendance-photos` (`300 KB`, `image/jpeg`), `correction-evidence` (`1 MB`), `employee-documents` (`1 MB`), `leave-evidence` (`1 MB`) | 0 public | **PASS** |
| **Internal Helper `EXECUTE` Grants** | Seluruh `19` fungsi trigger `enforce_same_company*`/`sync_company_id*`/`sync_leave_request_type` + `is_explicit_global_super_admin` memiliki `auth_exec = f, anon_exec = f, public_exec = f` | Revoked | **PASS** |
| **Policy RLS vs Fungsi Tercabut** | **`0`** baris policy pada `public` maupun `storage` yang memanggil fungsi tanpa izin `EXECUTE` bagi `authenticated` | 0 | **PASS** |

### Inventaris Data Aktual DB Lokal (Read-Only Snapshot)
| Tabel | Jumlah Baris | Keterangan |
|---|---:|---|
| `company_groups` / `companies` | `1` / `1` | `PI-GROUP` / `PI-HQ` (`IDR`, `Asia/Makassar`, `is_default = true`, `is_active = true`) |
| `departments` / `employees` | `3` / `4` | `ENG`, `FIN`, `OPS` · `PI-001`–`PI-004` (dari `supabase/seed.sql`) |
| `leave_types` | `3` | `annual_leave`, `permission`, `sick` (`is_system = true`, `company_id = PI-HQ`) |
| `roles` / `permissions` / `approval_workflows` | `6` / `25` / `4` | Katalog sistem G13C & G13D lengkap |
| `auth.users` / `profiles` / `user_company_memberships` | `0` / `0` / `0` | Belum diprovision (state bersih pasca-G9.3H) |
| `employee_company_memberships` | `0` | Belum terisi (lihat catatan di Bagian 5 & 10) |
| `office_locations` / `salary_components` / `attendances` | `0` / `0` / `0` | `seed_historical_demo.sql` belum dijalankan |
| `payroll_periods` / `attendance_correction_requests` / `user_role_assignments` / `permission_delegations` | `0` / `0` / `0` / `0` | Nol residu sandbox |

---

## 5. RLS & RBAC Security Audit (Phase E — Read-Only)

| Area Audit | Status | Temuan Aktual Read-Only |
|---|---|---|
| **Company A (`PI-HQ`) & Company B** | `PASS` (Schema) / **`NOT TESTED`** (Runtime Co B) | `PI-HQ` aktif; Company B belum ada di DB lokal (`companies = 1`). |
| **Company Switcher & `active_company_id`** | **`PASS`** (Schema/RPC) | `switch_active_company` & `get_my_companies` aktif (`SECURITY DEFINER`, `auth_exec = t`, `anon_exec = f`). |
| **`user_company_memberships`** | **`PASS`** (Schema/Policy) | Policy `ucm_select_own_or_admin` aktif; `0` baris karena belum ada user Auth. |
| **`employee_company_memberships`** | **`PASS`** *(Info Note)* | Policy `ecm_select_own_or_hr` aktif (`can_access_company(company_id)` + `employee.view`). Saat ini `0` baris karena `seed.sql` hanya mengisi `employees`; RLS & RPC operasional menggunakan `employees.company_id` & `user_company_memberships` sebagai sumber kebenaran. |
| **RBAC & Scope Delegation** | **`PASS`** (Schema/RPC) | `roles (6)`, `permissions (25)`, policy `ura_select_own_or_admin` & `pd_select_involved_or_admin`, RPC `get_my_permissions`, `admin_assign_user_role`, `manage_permission_delegation`, `admin_revoke_permission_delegation` terverifikasi (`SECURITY DEFINER`, `auth_exec = t`, `anon_exec = f`). |
| **RLS Lintas Perusahaan** | **`PASS`** (Policy Audit) | `52/52` tabel menerapkan `can_access_company(company_id)` dan/atau `company_id = current_active_company_id()`. |
| **Storage Lintas Perusahaan** | **`PASS`** (Policy Audit) | Seluruh 4 `SELECT` policy (`attendance_photos`, `correction_evidence`, `employee_documents`, `leave_evidence`) membatasi akses hanya ke folder `<auth.uid()>` atau record perusahaan aktif berizin (`attendance.manage`/`employee.manage`/`leave.manage`/`can_act_as_assigned_manager`); Finance Approver tidak memperoleh izin ke 4 bucket ini. |
| **Payroll Isolation** | **`PASS`** (Policy/RPC Audit) | `salary_components_admin_select` mensyaratkan ketat `has_employee_permission('payroll.manage', employee_id)` (`DEF-G9.3-13` tetap terjaga); `payroll_periods` & `payroll_records` ter-scope `company_id`; 4 RPC payroll (`generate_payroll`, `finalize_payroll`, `mark_payroll_paid`, `admin_set_salary_component`) `SECURITY DEFINER`, `anon_exec = f`. |
| **Leave Type Isolation** | **`PASS`** (Policy/Trigger/FK) | Policy `leave_types_select_authenticated` memfilter `company_id = current_active_company_id()`; `leave_requests` dilindungi FK komposit `(company_id, leave_type_id)` & `(company_id, leave_type)` + trigger `trg_01`→`trg_02`→`trg_03` (`DEF-G9.3-20`/`22`). |
| **Approval Delegation & Engine** | **`PASS`** (Policy/RPC Audit) | `approval_instances_select_authorized` & `process_approval_action` aktif; `trg_leave_no_dual_approval` aktif mencegah bypass G13D. |
| **Legacy Admin Fallback** | **`PASS`** (Helper/Trigger Audit) | `is_admin()` aktif (`auth_exec = t`, `anon_exec = f`) dan `trg_profiles_sync_legacy_admin_membership` (`0020`) tersedia khusus `profiles.role = 'admin'` tanpa memberi membership `PI-HQ` ke akun employee Company B. |

---

## 6. Advisory Lock Concurrency Verification (Phase C — `BLOCKED`)

| Item Verifikasi | Status | Penjelasan Faktual |
|---|---|---|
| **Controlled Rerun Scenario 5 (Pasca-`0024`)** | **`BLOCKED`** | **Berhenti sesuai Aturan Bagian 1 #11, Bagian 4, dan Bagian 8:** DB lokal `127.0.0.1:54322` dalam kondisi bersih pasca-G9.3H (`auth_users = 0`, `payroll_periods = 0`, `attendance_correction_requests = 0`). Karena pengujian dua sesi `psql` paralel (`S1` Finance Approver `finalize_payroll` vs `S2` HR Manager `review_attendance_correction`) membutuhkan baris fixture *committed* agar terlihat di kedua sesi (PostgreSQL MVCC), eksekusi live membutuhkan pembuatan data uji terisolasi di DB lokal — yang **tidak dilakukan tanpa persetujuan eksplisit pemilik**. |
| **Bukti Historis Sebelumnya (G9.3F — `0023`)** | `PASS` *(Referensi Historis)* | Terverifikasi langsung di G9.3F: `company_id = 57cdd1b1-1112-408e-8192-d3e7cbe7e17f`, `month_start = 2026-09-01`, `hashtext = +1563043282`, `pg_locks classid = 0, objid = 1563043282`, `matches = t`. *(Migrasi `0024` tidak mengubah fungsi payroll/advisory lock `0023`, namun kecocokan hash pasca-`0024` tetap tidak diklaim sampai controlled rerun dijalankan.)* |
| **Prasyarat Pembuka Blokir Phase C** | Menunggu Persetujuan | Persetujuan pemilik untuk menyisipkan fixture sandbox terisolasi sementara (`CAF-*` / `CBF-*`) pada `127.0.0.1:54322` guna menjalankan Scenario 5 dengan kueri observer 64-bit `(classid, objid)` (serta opsi pembersihan setelah bukti tercatat). |

---

## 7. Frontend Regression Results (Phase D)

> **Pemisahan Tegas:** Seluruh pengujian `npm run test` di bawah menggunakan **Vitest + mocked Supabase client** — **bukan** bukti integrasi PostgreSQL live.

| Perintah | Hasil Aktual | Durasi / Detail | Status |
|---|---|---|---|
| `npm run lint` | `eslint .` — `0` error, `0` warning | `LINT_EXIT=0` | **PASS** |
| `npm run typecheck` | `tsc --noEmit -p tsconfig.app.json` — `0` error | `TYPECHECK_EXIT=0` | **PASS** |
| `npm run test` | Vitest `v3.2.7` — **`21/21` file lulus, `101/101` tes lulus** *(mocked frontend)* | `35.58s` (`TEST_EXIT=0`) | **PASS (Mocked Only)** |
| `npm run build` | `tsc -b && vite build` (`2553` modul, `dist/assets/index-CbhME6Aa.js`) | `21.75s` (`BUILD_EXIT=0`) | **PASS** |

---

## 8. E2E Readiness (Phase D — Kelengkapan Artefak)

| Artefak / Prasyarat G15 | Status | Bukti Aktual |
|---|---|---|
| **18 SQL Acceptance Scripts** | **`COMPLETE` (`NOT TESTED` di G15.0)** | `18/18` berkas ada di `supabase/tests/*.sql` dan seluruh `18/18` terverifikasi memiliki `BEGIN;` ... `ROLLBACK;`. Tidak dijalankan ulang di G15.0 demi menjaga mode read-only ketat (terakhir `18/18 PASS` live pada G9.3H Package B di skema identik `0001`–`0024`). |
| **50 Skenario G15 E2E & 10 Modul HRIS** | **`PASS`** | Tercatat lengkap di [G15_TEST_CASE_MATRIX.md](G15_TEST_CASE_MATRIX.md) (`30 P0`, `20 P1`, terpetakan ke rute `src/app/router.tsx`) dan [G15_E2E_TEST_PLAN.md](G15_E2E_TEST_PLAN.md). |
| **5 Persona Utama & 4 Persona Ekstensi Lokal** | **`PASS` (Desain) / `NOT PROVISIONED` (DB Lokal)** | Pemetaan lengkap di [G15_UAT_PERSONA_MATRIX.md](G15_UAT_PERSONA_MATRIX.md); `scripts/provision_demo_users.mjs` siap; DB lokal saat ini memiliki `0` `auth.users` (menunggu izin G15.1). |
| **Data Sintetis & Rekonsiliasi Payroll** | **`PASS` (Skrip & Tabel) / `NOT SEEDED` (DB Lokal)** | `supabase/seed_historical_demo.sql` siap (Nov 2026 `PI-HQ`, `Rp28.100.000` di [G15_TEST_DATA_STRATEGY.md](G15_TEST_DATA_STRATEGY.md)), `scripts/sample_data/` memiliki `employees_import_fixture.csv` & `kpi_fixture.csv`; belum dijalankan ke DB lokal (menunggu izin G15.1). |
| **Private Storage Test Assets (`SAMPLE` PDF/PNG/JPEG)** | **`BLOCKED` (Belum Ada di Disk)** | Pencarian seluruh repo (di luar `node_modules`/`dist`/`.git`) menghasilkan **`0` file fisik `SAMPLE` PDF/PNG/JPEG**. Perlu dibuat secara sintetis (bertanda `SAMPLE — BUKAN DOKUMEN ASLI`) pada awal G15.1 sebelum uji upload `TC-M01-04`, `TC-M03-04`, dan `TC-M05-04`. |

---

## 9. Defect Register

- **Cacat P0/P1 Baru Ditemukan pada G15.0:** **`0`**.
- **Status Register Historis G9.3 (`DEF-G9.3-01` s.d. `DEF-G9.3-22`):** **`22/22 CLOSED`** ([G9_3_REMAINING_DEFECTS.md](G9_3_REMAINING_DEFECTS.md)).
- **Blocker Non-Defect (Prasyarat Persetujuan Data/Aset):**
  1. **`BLK-G15.0-01` (Phase C Concurrency Rerun):** Memerlukan persetujuan eksplisit pemilik untuk membuat data uji terisolasi *committed* di `127.0.0.1:54322`.
  2. **`BLK-G15.0-02` (Private Storage Sample Assets):** Belum ada berkas sintetis `SAMPLE` PDF/PNG/JPEG di disk untuk uji upload bucket privat pada G15.2/G15.3.

---

## 10. Remaining Risks

1. **Bukti Hash Kunci Advisory Payroll Pasca-`0024` Belum Tertutup:** Walaupun `0024` tidak mengubah RPC payroll/advisory lock `0023`, kecocokan 64-bit `(classid, objid)` pasca-`0024` wajib dibuktikan melalui controlled rerun sebelum menutup G15.
2. **Isolasi `.env.local` Saat Menjalankan Vite Lokal di G15:** `.env.local` milik pemilik tidak dibaca dan tidak boleh ditimpa. Saat menjalankan `npm run dev` di G15, variabel `VITE_SUPABASE_URL=http://127.0.0.1:54321` dan local anon key wajib diberikan lewat environment sesi shell sementara saja.
3. **Keterbatasan Sensor Kamera & GPS di Browser Lokal:** Pengujian E2E browser otomatis menggunakan sensor simulasi Chromium; keterbatasan non-anti-spoof GPS dan non-biometrik selfie tetap berlaku sesuai PRD.
4. **Ketidaksinkronan Baris `employee_company_memberships` (`0` vs `4` `employees`):** Bersifat informasional (tidak dipakai oleh RLS maupun RPC operasional saat ini), namun perlu dicatat bila suatu saat fitur baru membaca tabel tersebut.
5. **Peringatan `act(...)` di 2 File Unit Test & Chunk > 500 kB pada Vite Build:** Bersifat non-blocker kosmetik pada suite unit test (`g13c2b`, `g14-1`) dan ukuran bundle `index-*.js` (`926 kB`, gzip `221 kB`).

---

## 11. Recommendation for G15.1 (Menunggu Persetujuan Pemilik)

G15.0 dihentikan di sini sesuai gerbang berhenti. Untuk melanjutkan secara aman (100% lokal `127.0.0.1`, Rp0, nol sentuhan produksi), disarankan pemilik memberikan persetujuan eksplisit untuk dua langkah berurutan berikut:

1. **Langkah 1 — Penutupan Phase C (Controlled Local Concurrency Rerun):**
   - Izinkan pembuatan fixture sandbox terisolasi sementara pada `127.0.0.1:54322` untuk menjalankan Scenario 5 (`run_concurrency_5.ps1` dengan kueri observer 64-bit `(classid, objid)`), mencatat bukti lengkap `company_id`, `month_start`, `calc_hash`, `observed_classid/objid`, dan `matches_canonical_payroll_key = t`, lalu membersihkan sandbox sebelum G15.1.
2. **Langkah 2 — Eksekusi G15.1 (Local E2E Data, Persona & Sample Asset Provisioning):**
   - Menjalankan `supabase/seed_historical_demo.sql` ke `127.0.0.1:54322` (`PI-HQ` Nov 2026).
   - Memprovision 5 akun dasar `PI-HQ` + 4 akun ekstensi lokal (`P0`, `P7`–`P9`) dan membuat `PI-SG` pada `127.0.0.1:54321`/`54322` (menggunakan password sintetis runtime lokal saja, tidak pernah ditulis ke Git).
   - Membuat aset uji sintetis bertanda **`SAMPLE`** (PDF/PNG/JPEG `< 200 KB`) di folder lokal (mis. `scripts/sample_data/storage_samples/`) untuk menguji 4 bucket Storage privat pada G15.2–G15.5.
