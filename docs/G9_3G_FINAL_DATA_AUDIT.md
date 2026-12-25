# G9.3G — Final Data, Seed & Fixture Cleanup Audit Report

> **Tanggal Audit:** 20 Desember 2026  
> **Mode Eksekusi:** **100% Read-Only Static Audit** (Nol eksekusi SQL, nol modifikasi migrasi `0001`–`0023`, nol modifikasi data demo, nol koneksi produksi, nol pembacaan `.env*`, anggaran Rp0)  
> **Baseline Terverifikasi Sebelumnya (G9.3F):** `23/23` migrasi · `18/18` SQL acceptance · `9/9` blok keamanan `authenticated` · `5/5` konkurensi 2-sesi + `pg_locks` · `101/101` frontend unit tests

---

## 1. Ringkasan Eksekutif

Audit statis menyeluruh terhadap seluruh skrip seed (`supabase/seed.sql`, `supabase/seed_historical_demo.sql`), blok seed tertanam di migrasi `0001`–`0023`, skrip provisioning & verifikasi lokal (`scripts/provision_demo_users.mjs`, `scripts/dev-db-verify.ps1`), pipeline data/CSV (`scripts/generate_demo_data.py`, `scripts/validate_csv.py`, `scripts/sample_data/*.csv`), serta 18 fixture SQL (`supabase/tests/*.sql`) menghasilkan temuan berikut:

- **0 cacat P0** pada baseline keamanan RLS/RBAC yang telah lulus di G9.3F.
- **`DEF-G9.3-04` pada `supabase/seed_historical_demo.sql` perlu dinaikkan dari P3 menjadi P2** untuk lingkungan multi-company: ketiadaan filter `company_id = PI-HQ` bukan sekadar kosmetik, melainkan dapat memilih `office_locations` milik Company B (`LIMIT 1` tanpa filter) lalu menyisipkan baris `attendances` lintas perusahaan (`attendances.company_id = Co B` namun `attendances.office_id = Co A`).
- **5 temuan tambahan (`1 × P1` multi-company leave, `3 × P2` E2E tooling/uniqueness, `1 × P3` defense-in-depth)** teridentifikasi sebelum masuk ke **G15 End-to-End (E2E) Browser Testing**, terutama:
  1. **`DEF-G9.3-17` (P2 — Blocker Alur Provisioning G15 E2E):** `scripts/provision_demo_users.mjs` belum membuat `user_company_memberships` pada `PI-HQ` untuk 4 akun `employee` demo, sehingga pasca-hardening fail-closed `0018`–`0020`, dropdown *"Tautkan Akun Login"* pada `/admin/employees` (`admin_list_provisioned_profiles()`) akan kosong (`0` akun), serta skrip belum idempoten jika dijalankan ulang.
  2. **`DEF-G9.3-20` (P1 — Multi-Company Leave Lookup & Global Unique Code):** `create_leave_request` dan `resubmit_leave_request` (`0007`) mencari `public.leave_types` berdasarkan `code` **tanpa filter `company_id = v_emp.company_id`**, sementara `leave_types.code` masih memiliki constraint `UNIQUE` global (bukan per `company_id`) dan `admin_upsert_company` belum men-seed tipe cuti sistem untuk perusahaan baru.

---

## 2. Audit Mendalam Per Area Fokus (Fakta Terverifikasi vs Asumsi)

### Fokus 1 — Analisis Lengkap `DEF-G9.3-04` pada `supabase/seed_historical_demo.sql`

**Fakta Terverifikasi (`supabase/seed_historical_demo.sql` baris 1–95):**
1. **Lookup `office_locations` Tanpa Filter Perusahaan (Baris 19–23):**
   ```sql
   SELECT id, latitude, longitude, radius_m
   INTO v_office_id, v_office_lat, v_office_lng, v_office_rad
   FROM public.office_locations
   WHERE is_active = true
   LIMIT 1;
   ```
   Sejak migrasi `0016` mengganti `idx_office_locations_singleton_active` menjadi `idx_office_locations_company_active ON public.office_locations(company_id) WHERE is_active = true`, beberapa perusahaan dapat memiliki kantor aktif secara bersamaan. Tanpa `WHERE company_id = '00000000-0000-4000-8000-000000000010'::uuid`, `LIMIT 1` bersifat non-deterministik dan dapat mengambil kantor milik Company B. Jika itu terjadi, blok `IF v_office_id IS NULL` (baris 25–29) terlewati sehingga `PI-HQ` bahkan tidak mendapatkan kantor demo.
2. **Insert `office_locations` Mengandalkan Default Implisit (Baris 25–28):**
   Tidak menyertakan kolom `company_id` secara eksplisit. Saat dijalankan sebagai `postgres` (`auth.uid() IS NULL`), trigger `trg_office_locations_sync_active_company` tidak mengubah `NEW.company_id` dan bergantung penuh pada `DEFAULT '00000000-0000-4000-8000-000000000010'::uuid`.
3. **Loop Karyawan Tanpa Filter `company_id` → Potensi Korupsi FK Lintas Perusahaan (Baris 32–91):**
   ```sql
   FOR v_emp IN
     SELECT e.id, e.employee_code, e.department_id
     FROM public.employees e
     LEFT JOIN public.profiles p ON p.id = e.profile_id
     WHERE COALESCE(p.role, 'employee') = 'employee'
       AND e.status = 'active'
   ```
   Jika database lokal/staging memiliki karyawan aktif di Company B, loop ini ikut men-seed absensi November 2026 ke karyawan Company B. Trigger `trg_attendances_sync_emp_company` (`0017`) akan mengisi `attendances.company_id = Company B`, tetapi `office_id` diisi `v_office_id` (milik `PI-HQ` atau perusahaan lain), menghasilkan **inkonsistensi FK lintas perusahaan (`attendances.company_id <> office_locations.company_id`)**.
4. **Kelengkapan Kolom G8 & Prasyarat Demo G4 Payroll:**
   - Baris `INSERT INTO public.attendances` (baris 64–90) belum mengisi kolom G8 `scheduled_start_at`, `scheduled_end_at`, dan `worked_minutes`. Fungsi `refresh_attendance_facts` (`0017` baris 2658) dan `get_workforce_analytics` (`0019` baris 814) memiliki fallback `COALESCE` sehingga tidak crash, namun mengisinya secara eksplisit membuat metrik jam kerja G8 akurat sejak awal.
   - Meskipun komentar header menyebutkan tujuan *"untuk pengujian Payroll (G4) & Analytics (G5)"*, belum ada seed `salary_components` untuk `PI-001`–`PI-004` (maupun contoh `leave_requests`). Akibatnya, eksekusi langsung `generate_payroll('2026-11-01')` pada DB baru akan langsung ditolak `MISSING_SALARY` sampai HR menginput 4 komponen gaji satu per satu.

---

### Fokus 2 & 3 — Konsistensi Multi-Company & Kepemilikan `company_id` Seluruh Data Seed

| Sumber Data / Skrip | Entitas yang Di-seed | Kepemilikan `company_id` | Kompatibilitas `0001`–`0023` | Status |
|---|---|---|---|---|
| `0016_g14_multi_company_management.sql` (baris 120–224) | `PI-GROUP`, `PI-HQ`, `company_configs`, backfill 31 tabel | Eksplisit `PI-HQ` (`00000000-0000-4000-8000-000000000010`) | 100% kompatibel & deterministik | **PASS** |
| `0007`, `0008`, `0009` (embedded seed) | `leave_types` (3), `workforce_policies` (1), `overtime_policies` (1) | Di-backfill ke `PI-HQ` oleh `0016`; **perusahaan baru belum otomatis mendapat seed ini** | Aman untuk `PI-HQ`; perusahaan baru perlu seed/company-scoped code (`DEF-G9.3-20`) | **PARTIAL** |
| `0013_g13c_advanced_rbac.sql` (baris 162–265) | `roles` (6), `permissions` (26+), `role_permissions` | Katalog sistem global (tanpa `company_id` sesuai desain; scope ada di `user_role_assignments`) | 100% kompatibel | **PASS** |
| `0015_g13d_enterprise_approval_engine.sql` (baris 200–285) | `approval_workflows` v1 (4 modul) + `approval_workflow_steps` | `scope_type = 'global'`, `company_id = NULL` (baseline global; override per perusahaan didukung) | 100% kompatibel | **PASS** |
| `supabase/seed.sql` (baris 1–68) | `departments` (`ENG`, `OPS`, `FIN`), `employees` (`PI-001`–`PI-004`) | Eksplisit `PI-HQ` pada seluruh baris & subquery | 100% kompatibel (`uq_departments_company_code`, `uq_employees_company_code`) | **PASS** |
| `supabase/seed_historical_demo.sql` (baris 1–95) | `office_locations` (1), `attendances` Nov 2026 (~82 baris) | Implisit / **tanpa filter `company_id`** | Rentan salah pilih kantor & bocor ke karyawan Company B (`DEF-G9.3-04`) | **NEEDS FIX** |
| `scripts/provision_demo_users.mjs` (baris 1–91) | 5 akun `auth.users` + `profiles.role='admin'` | Admin mendapat `PI-HQ` via trigger `0020`; **4 akun `employee` memiliki `0` `user_company_memberships`** | Akun `employee` tidak muncul di `admin_list_provisioned_profiles()` (`DEF-G9.3-17`) | **NEEDS FIX** |
| `scripts/sample_data/*.csv` + `import_employee_rows` | `employees_import_fixture.csv` (6 baris), `kpi_fixture.csv` (10 baris) | Saat diimpor via RPC `import_employee_rows` (`0017` baris 2785), otomatis distamp `current_active_company_id()` | 100% kompatibel & terisolasi per perusahaan aktif | **PASS** |

> **Catatan Arsitektural Terverifikasi (`employee_company_memberships`):** Tabel `public.employee_company_memberships` (`0016` baris 74) hanya diisi saat backfill migrasi `0016` (baris 212) dan tidak dibaca oleh policy RLS maupun RPC operasional mana pun (sumber kebenaran kepemilikan karyawan adalah `employees.company_id` dan `user_company_memberships`). Untuk kerapian data master, `seed.sql` atau trigger opsional dapat menyelaraskannya, namun bukan penghambat fungsional.

---

### Fokus 4 — Konsistensi Foreign Key & Uniqueness Lintas Perusahaan (`0001`–`0023`)

1. **Tabel yang Sudah Dilindungi Trigger Lintas Perusahaan + Urutan `trg_01_*_sync_company` (`0016`–`0022`):**
   - `employees`, `departments`, `business_units`, `branches`, `job_positions`, `employee_assignments`, `reporting_lines`, `employee_schedules`, `employee_leave_policies`, `payroll_records`, `user_role_assignments`, dan `permission_delegations` telah terverifikasi menjaga konsistensi `company_id` secara ketat.
2. **Celah FK & Uniqueness Lintas Perusahaan yang Ditemukan melalui Audit Statis:**
   - **`DEF-G9.3-20` (P1 — Multi-Company Leave Type Resolution & Uniqueness):**
     - Pada `0007_advanced_leave_management.sql` baris 1904 (`create_leave_request`) dan baris 2069 (`resubmit_leave_request`):
       ```sql
       SELECT * INTO v_lt FROM public.leave_types WHERE code = v_type AND is_active = true;
       ```
       Karena kedua fungsi berstatus `SECURITY DEFINER` (melewati RLS) dan tidak memfilter `AND company_id = v_emp.company_id`, pemanggilan RPC oleh karyawan Company B dengan kode `'permission'` atau `'annual_leave'` akan mengambil baris `leave_types` milik `PI-HQ` lalu menyimpannya ke `leave_requests` milik Company B (menciptakan FK lintas perusahaan `leave_requests.company_id <> leave_types.company_id`).
     - Bersamaan dengan itu, `public.leave_types` (`0007` baris 15) masih memakai `code text NOT NULL UNIQUE` global (belum diubah ke `(company_id, code)` oleh `0016`), sehingga Company B tidak dapat membuat kode standar `annual_leave`, `sick`, atau `permission`.
   - **`DEF-G9.3-21` (P2 — Constraint `UNIQUE` Global pada 9 Tabel Master/Kebijakan Lainnya):**
     - Berbeda dengan `departments`, `employees`, `payroll_periods`, dan `office_locations` yang sudah diubah `0016` menjadi indeks unik per `company_id`, 9 tabel berikut masih memiliki constraint `UNIQUE` global pra-G14:
       1. `leave_policies`: `UNIQUE (policy_code, version)` (`0007` baris 62) + penomoran `MAX(version) + 1` lintas perusahaan di `0018` baris 1274.
       2. `workforce_policies`: `UNIQUE (code)` (`0008` baris 13).
       3. `shifts`: `UNIQUE (code)` (`0008` baris 40).
       4. `shift_templates`: `UNIQUE (code)` (`0008` baris 67).
       5. `overtime_policies`: `UNIQUE (code)` (`0009` baris 14).
       6. `business_units`: `UNIQUE (code)` (`0012` baris 14).
       7. `branches`: `UNIQUE (code)` (`0012` baris 26).
       8. `job_grades`: `UNIQUE (code)` (`0012` baris 39).
       9. `job_positions`: `UNIQUE (code)` (`0012` baris 50).
     - *Dampak:* Dua perusahaan dalam satu grup tidak dapat memakai kode standar yang sama (misal cabang `HQ`, grade `G1`, shift `PAGI`) dan pesan duplikat kode menjadi sinyal keberadaan kode di tenant lain.
   - **`DEF-G9.3-22` (P3 — Defense-in-Depth Trigger FK pada `attendances.office_id` & `leave_requests.leave_type_id`):**
     - Jalur RPC `record_check_in` (`0017` baris 653) dan `review_attendance_correction` (`0023` baris 556) sudah memfilter `office_locations.company_id = v_emp.company_id`. Namun penambahan trigger `BEFORE INSERT OR UPDATE` pada `attendances` (memastikan `office_locations.company_id = NEW.company_id` dan `departments.company_id = NEW.company_id`) serta `leave_requests` (memastikan `leave_types.company_id = NEW.company_id`) akan menutup kemungkinan kesalahan skrip SQL langsung seperti `seed_historical_demo.sql`.

---

### Fokus 5 — Audit Idempotensi Seluruh Skrip Seed & Tooling

| File | Idempoten Saat Ini? | Bukti Statis |
|---|---|---|
| `supabase/seed.sql` | **YA (`PASS`)** | `ON CONFLICT (company_id, upper(code)) DO NOTHING` & `ON CONFLICT (company_id, upper(employee_code)) DO NOTHING`. |
| Embedded seeds di `0007`–`0016` | **YA (`PASS`)** | Seluruh `INSERT` menggunakan `ON CONFLICT DO NOTHING` atau guard `IF NOT EXISTS`. |
| `supabase/seed_historical_demo.sql` | **PARSIAL (`NEEDS FIX`)** | `attendances` memakai `ON CONFLICT (employee_id, work_date) DO NOTHING`, tetapi `office_locations` memakai `WHERE is_active = true LIMIT 1` tanpa `company_id` (`DEF-G9.3-04`). |
| `scripts/provision_demo_users.mjs` | **TIDAK (`FAIL`)** | `supabase.auth.admin.createUser` gagal bila email sudah terdaftar lalu `continue`, melewati sinkronisasi role & company membership (`DEF-G9.3-17`). |
| `scripts/dev-db-verify.ps1` | **USANG (`FAIL`)** | Memeriksa `supabase\config.toml` (padahal file aktual `supabase\config.jsonc`), hanya menjalankan 11 dari 18 skrip uji, dan memakai `--no-seed` (`DEF-G9.3-18`). |
| `scripts/generate_demo_data.py` & `validate_csv.py` | **YA (`PASS`)** | Menulis ulang file CSV lokal secara deterministik tanpa state eksternal. |

---

## 3. Inventaris Lengkap Cacat Tersisa (Pasca-G9.3F)

| ID | Severity | Lokasi | Deskripsi Singkat | Kategori Perubahan |
|---|---|---|---|---|
| **DEF-G9.3-04** | **P2** *(dinaikkan dari P3)* | `supabase/seed_historical_demo.sql` | Tidak memfilter `company_id = PI-HQ` pada `office_locations` dan `employees` (berisiko membuat `attendances` dengan `office_id` lintas perusahaan), belum mengisi `scheduled_start_at`/`scheduled_end_at`/`worked_minutes`, dan belum menyertakan seed `salary_components` demo G4. | **Seed Script Only** |
| **DEF-G9.3-17** | **P2 (G15 E2E Blocker)** | `scripts/provision_demo_users.mjs` | Tidak idempoten saat re-run dan belum mendaftarkan `user_company_memberships` (`PI-HQ`) untuk 4 akun `employee` demo, sehingga akun tidak muncul di dropdown `/admin/employees` (`admin_list_provisioned_profiles()`). | **Local Script Only** |
| **DEF-G9.3-18** | **P2** | `scripts/dev-db-verify.ps1` | Memeriksa `config.toml` (bukan `config.jsonc`) dan hanya memuat 11 skrip SQL (`0001`–`0011`), belum mencakup migrasi `0012`–`0023` & 18 skrip SQL. | **Local Script Only** |
| **DEF-G9.3-19** | **P2 (Local State)** | Local DB `127.0.0.1:54322` | Terdapat baris residu uji konkurensi G9.3C–G9.3F (`CONC-APP`, `CONC-REQ`, perusahaan sandbox `CA-*`/`CB-*`/`CAF-*`/`CBF-*`, dan `payroll_periods` sandbox) yang perlu dibersihkan sebelum G15 E2E. | **Local DB Reset / Cleanup** |
| **DEF-G9.3-20** | **P1 (Multi-Company Leave)** | `0007` (`leave_types`, `create_leave_request`, `resubmit_leave_request`) & `0017` (`admin_upsert_company`) | `create_leave_request` & `resubmit_leave_request` belum memfilter `leave_types.company_id = v_emp.company_id`; `leave_types.code` masih `UNIQUE` global; perusahaan baru belum otomatis memiliki tipe cuti standar (`annual_leave`, `sick`, `permission`). | **Additive Migration (jika disetujui)** |
| **DEF-G9.3-21** | **P2 (Multi-Company Parity)** | `0007`–`0012`, `0018` | 9 tabel master/kebijakan (`leave_policies`, `workforce_policies`, `shifts`, `shift_templates`, `overtime_policies`, `business_units`, `branches`, `job_grades`, `job_positions`) masih menggunakan constraint `UNIQUE` kode global, belum per `company_id`. | **Additive Migration (opsional/G15)** |
| **DEF-G9.3-22** | **P3 (Defense-in-Depth)** | `attendances`, `leave_requests` | Belum ada trigger DB-level yang memvalidasi `attendances.office_id` dan `leave_requests.leave_type_id` memiliki `company_id` yang sama saat disisipkan langsung lewat SQL `postgres`. | **Additive Migration (opsional)** |

---

## 4. Rekomendasi Remediasi Eksak (Menunggu Persetujuan Pemilik)

### Paket A — Pembersihan Seed, Provisioning & Tooling Lokal (Tanpa Migrasi Baru)
1. **Perbaiki `supabase/seed_historical_demo.sql` (`DEF-G9.3-04`):**
   - Kunci konstanta `v_company_id uuid := '00000000-0000-4000-8000-000000000010'::uuid;` (`PI-HQ`).
   - Filter `SELECT ... FROM public.office_locations WHERE company_id = v_company_id AND is_active = true LIMIT 1;` dan sertakan `company_id` eksplisit pada `INSERT INTO public.office_locations (...) ON CONFLICT (company_id) WHERE is_active = true DO UPDATE ...` (100% idempoten!).
   - Filter loop karyawan dengan `WHERE e.company_id = v_company_id AND COALESCE(p.role, 'employee') = 'employee' AND e.status = 'active'`.
   - Sertakan `company_id`, `scheduled_start_at`, `scheduled_end_at`, dan `worked_minutes` pada `INSERT INTO public.attendances`.
   - Tambahkan blok idempoten `INSERT INTO public.salary_components (company_id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate) ... ON CONFLICT (employee_id, effective_from) DO NOTHING` untuk `PI-001`–`PI-004` (`effective_from = '2026-01-01'`) agar simulasi Payroll G4 November 2026 siap diuji langsung di G15 E2E.
2. **Perbaiki `scripts/provision_demo_users.mjs` (`DEF-G9.3-17`):**
   - Buat idempoten: cari user existing via `auth.admin.listUsers()` bila email sudah ada; pastikan `email_confirm: true`.
   - Upsert `public.user_company_memberships` untuk `PI-HQ` (`00000000-0000-4000-8000-000000000010`) dengan `membership_role = 'company_admin'` untuk akun admin dan `'member'` untuk 4 akun employee, serta set `profiles.active_company_id = PI-HQ` bila `NULL`.
   - Opsional idempoten: tautkan `DEMO_EMP1`..`4` ke `PI-001`..`PI-004` jika `employees.profile_id IS NULL`, sehingga 5 akun langsung siap login untuk G15 E2E (sambil tetap bisa dilepas/diubah HR di `/admin/employees`).
3. **Perbaiki `scripts/dev-db-verify.ps1` (`DEF-G9.3-18`):**
   - Dukung `supabase\config.jsonc` (dan fallback `config.toml`), perbarui daftar uji agar mengeksekusi seluruh 18 file `supabase/tests/*.sql` secara dinamis/terurut, dan gunakan prosedur non-destruktif `supabase migration up` secara default (dengan opsi reset eksplisit hanya untuk DB lokal).
4. **Reset Bersih State Lokal Sebelum G15 E2E (`DEF-G9.3-19`):**
   - Setelah Paket A (dan Paket B bila disetujui) selesai, jalankan reset/re-seed lokal terisolasi pada `127.0.0.1:54322` agar residu perusahaan konkurensi `CA-*`/`CAF-*` bersih dan hanya berisi data kanonik `PI-HQ`.

### Paket B — Penyempurnaan Multi-Company Schema Parity (Migrasi Aditif `0024`, Hanya Jika Disetujui Pemilik)
Jika G15 E2E akan menguji alur operasional lengkap pada **Company B** (termasuk pengajuan cuti karyawan Company B dan kode shift/organisasi yang sama antar-perusahaan):
1. **`DEF-G9.3-20`:** Ubah `leave_types` dari `UNIQUE (code)` menjadi `UNIQUE (company_id, code)`, filter `AND company_id = v_emp.company_id` pada `create_leave_request` & `resubmit_leave_request`, dan auto-seed 3 `leave_types` sistem (`annual_leave`, `sick`, `permission`) + default `workforce_policies` & `overtime_policies` di dalam `admin_upsert_company` saat perusahaan baru dibuat.
2. **`DEF-G9.3-21` & `DEF-G9.3-22`:** Ubah 9 constraint `UNIQUE` global tersisa menjadi company-scoped (`(company_id, upper(code))` / `(company_id, policy_code, version)`), filter `MAX(version)` di `admin_upsert_leave_policy` dengan `company_id = v_company_id`, dan tambahkan trigger validasi `company_id` pada `attendances.office_id` serta `leave_requests.leave_type_id`.

---

## 5. Penilaian Kesiapan untuk G15 E2E Testing

| Skenario G15 E2E | Status Kesiapan Saat Ini | Prasyarat Sebelum Memulai G15 |
|---|---|---|
| **G15 Single-Company E2E (`PI-HQ` — G1 s.d. G13D)** | **CONDITIONAL GO (Perlu Paket A)** | Selesaikan **Paket A** (`DEF-G9.3-04`, `DEF-G9.3-17`, `DEF-G9.3-18`, `DEF-G9.3-19`) agar 5 akun demo tertaut ke `PI-HQ`, data historis November 2026 + komponen gaji siap, dan residu uji konkurensi lokal bersih. |
| **G15 Multi-Company E2E (`PI-HQ` + `Company B` Penuh)** | **BLOCKED PADA SUB-ALUR CUTI CO B (`DEF-G9.3-20`)** | Selesaikan **Paket A + Paket B** agar Company B dapat memiliki kode cuti standar (`annual_leave`, `sick`, `permission`), tidak terjadi resolusi `leave_types` lintas perusahaan pada `create_leave_request`, dan kode master data tidak saling bentrok antar-perusahaan. |
