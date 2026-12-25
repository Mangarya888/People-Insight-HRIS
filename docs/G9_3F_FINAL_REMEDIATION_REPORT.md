# G9.3F — Final Remediation & Complete Local Database Verification Report

> **Tanggal Penyelesaian:** 20 Desember 2026  
> **Lingkungan Uji:** Windows 11 · Docker Desktop `4.103.0` (`desktop-linux`, Engine `29.10.2`) · Supabase CLI `3.7.0` · PostgreSQL `17.12.0.009` (`127.0.0.1:54322`) · `psql 19.0`  
> **Biaya Infrastruktur:** Rp0 · **Koneksi Produksi:** Tidak pernah tersentuh (`linked_project = null`) · **Volume Docker:** Tidak ada yang dihapus

---

## 1. Ringkasan Eksekutif

Rangkaian remediasi **G9.3D → G9.3E → G9.3F** telah menuntaskan seluruh **15 cacat P0/P1** (`DEF-G9.3-01` s.d. `DEF-G9.3-03` dan `DEF-G9.3-05` s.d. `DEF-G9.3-16`) yang ditemukan melalui eksekusi live pada PostgreSQL `17.12.0.009` lokal tanpa mengubah satu pun migrasi yang telah diterapkan (`0001`–`0022`), tanpa melemahkan RLS/RBAC, dan tanpa menyentuh database produksi.

| Dimensi Verifikasi | Target | Hasil Aktual (Live) | Status |
|---|---|---|---|
| **Migrasi Berurutan (`0001`–`0023`)** | 23/23 | **23/23 diterapkan non-destruktif** (`supabase migration up`) | **PASS** |
| **Hardening Katalog PostgreSQL** | 100% | **`52/52` tabel RLS aktif**, **`142/142` `SECURITY DEFINER` (`search_path=""`)**, **`0` policy RLS memanggil fungsi tercabut**, **`0` constraint tidak valid** | **PASS** |
| **Seed Idempotensi (`supabase/seed.sql`)** | Idempoten | Re-run menghasilkan **`INSERT 0 0`** | **PASS** |
| **SQL Acceptance & Regression Suite** | 18/18 | **`18/18` PASS (`0` gagal)** dengan `ON_ERROR_STOP=1` | **PASS** |
| **Blok Keamanan `authenticated` RLS** | 9/9 | **`9/9` PASS (`SET LOCAL ROLE authenticated`)**, termasuk Finance `salary_components = 0`, penugasan kebijakan cuti Co B, dan independensi payroll Co A vs Co B | **PASS** |
| **Uji Konkurensi 2-Sesi Paralel** | 5/5 | **`5/5` PASS** dengan 2 aktor berbeda pada Scenario 5 + bukti kernel `pg_locks` (`objid = 1563043282`) | **PASS** |
| **Regresi Frontend (Mocked / Build)** | 4/4 | `lint=0`, `typecheck=0`, Vitest **`21/21` file / `101/101` tes** (`23,95s`), `vite build=0` (`12,44s`) | **PASS (Mocked)** |

---

## 2. Rantai Migrasi Aditif yang Diterapkan (`0018`–`0023`)

| Migrasi | Scope Disetujui | Cacat yang Diselesaikan |
|---|---|---|
| `0018_g9_3d_runtime_trigger_and_company_scope_fixes.sql` | G9.3D | Memecah trigger multi-tabel `0017` menjadi 10 fungsi trigger per tabel (`DEF-G9.3-05`), memperbarui 13 RPC master data `0014` ke scope `('company', current_active_company_id())` + guard `UPDATE` lintas perusahaan (`DEF-G9.3-06` + `RR-03`), serta pembaruan awal `handle_new_user()` (`DEF-G9.3-07`). |
| `0019_g9_3e_rls_tenant_and_sql_runtime_fixes.sql` | G9.3D Follow-Up | Helper anti-oracle `is_current_user_super_admin()` untuk 6 policy RLS (`DEF-G9.3-08`), mencabut auto-membership diam-diam `PI-HQ` dari `handle_new_user()` + menambah `sync_employee_company_membership()` & `admin_upsert_employee` company stamping (`DEF-G9.3-09`), memperbaiki `42803` pada `get_my_leave_balances(date)` (`DEF-G9.3-10`), memperbaiki `55000` unassigned `v_win` pada `internal_upsert_employee_schedule` (`DEF-G9.3-11`), dan memperbaiki `42803` nested aggregate pada `get_workforce_analytics` (`DEF-G9.3-12`). |
| `0020_g9_3e_legacy_admin_membership_sync.sql` | G9.3D Follow-Up | Mencabut `EXECUTE` `anon` pada `is_current_user_super_admin()` (`DEF-G9.3-08`) dan menambahkan trigger `trg_profiles_sync_legacy_admin_membership` khusus `profiles.role = 'admin'` (`ON CONFLICT DO NOTHING`) agar legacy admin tetap kompatibel tanpa pernah memberi membership `PI-HQ` ke akun `employee` Company B (`DEF-G9.3-09`). |
| `0021_g9_3e_schedule_log_column_fix.sql` | G9.3D Follow-Up | Menghapus kolom `company_id` yang tidak ada pada `INSERT INTO public.schedule_change_logs` di dalam `internal_upsert_employee_schedule` (`DEF-G9.3-11`). |
| `0022_g9_3e_salary_rls_and_trigger_order_fix.sql` | G9.3E | Mengembalikan policy `salary_components_admin_select` agar mensyaratkan `payroll.manage` saja (`DEF-G9.3-13`) dan mengganti nama 6 trigger sinkronisasi menjadi `trg_01_*_sync_company` pada `branches`, `business_units`, `departments`, `employee_assignments`, `employee_leave_policies`, dan `job_positions` agar sinkronisasi selalu berjalan sebelum validasi lintas perusahaan (`DEF-G9.3-14`). |
| `0023_g9_3f_company_scoped_payroll_guards_and_locks.sql` | G9.3F | Menambahkan filter `company_id` berbasis record karyawan tervalidasi pada pengecekan `payroll_periods (status = 'finalized')` di 6 RPC (`admin_set_salary_component`, `create_overtime_request`, `review_overtime_request`, `create_attendance_correction_request`, `review_attendance_correction`, `review_leave_request`) + explicit `company_id` stamping (`DEF-G9.3-15`), serta menyeragamkan kunci advisory lock ke format kanonik `payroll:<company_id>:<month_start>` pada 4 RPC operasional + `admin_set_salary_component` (`DEF-G9.3-16`). |

---

## 3. Bukti Verifikasi Kunci G9.3F

1. **Independensi Payroll Lintas Perusahaan (`DEF-G9.3-15`):**
   - Setelah Company B memfinalisasi payroll bulan `2026-11` (dan perusahaan sandbox memfinalisasi `2026-09`), Company A (`PI-HQ`) tetap berhasil menjalankan `admin_set_salary_component`, `create_overtime_request`, dan seluruh `g8_overtime_acceptance.sql` tanpa false `PERIOD_FINALIZED`.
2. **Bukti Kernel `pg_locks` pada Scenario 5 (`DEF-G9.3-16` — 2 Aktor Berbeda):**
   - **Aktor 1 (`g93f_s1_finance_finalize` — Finance Approver):** memegang `ExclusiveLock (granted = t)` pada `advisory objid = 1563043282`, yang terverifikasi tepat sama dengan `hashtext('payroll:57cdd1b1-1112-408e-8192-d3e7cbe7e17f:2026-09-01') = 1563043282` (`matches_live_pg_locks = t`).
   - **Aktor 2 (`g93f_s2_hr_correction` — HR Manager, `profile_id` berbeda):** memegang `att_leave` (`objid = 1394583250`, `granted = t`), lalu terblokir langsung oleh kernel PostgreSQL (`granted = f`, `wait_event_type = 'Lock'`, `wait_event = 'advisory'`) pada **`objid = 1563043282`** yang identik.
   - **Hasil Akhir:** `S1` commit `finalized` pada `1632ms`; `S2` terbuka setelah `1272ms` dan langsung ditolak bersih dengan **`ERROR: PERIOD_FINALIZED`** (`period_status = finalized`, `corr_status = pending`, `att_rows = 0`).
   - **Urutan Kunci Asiklik Anti-Deadlock:** `att_leave:<emp_id>` → `payroll:<company_id>:<month_start>` (menaik berdasarkan bulan untuk cuti lintas bulan); `finalize_payroll`/`generate_payroll` hanya mengambil `payroll:<company_id>:<month_start>`.

---

## 4. Penilaian Kesiapan Produksi (Jujur & Berbasis Bukti)

- **Status Database Lokal (`127.0.0.1:54322`):** **LOCAL INTEGRATION VERIFIED (`23/23` migrasi, `18/18` SQL, `9/9` security, `5/5` concurrency, `101/101` frontend unit test).**
- **Status Produksi Cloud (Supabase Remote & Vercel):** **BELUM DIDEPLOY / BELUM PRODUKSI-SIAP** sampai gerbang operasional cloud berikut dieksekusi oleh pemilik:
  1. Backup penuh / snapshot database produksi Supabase sebelum migrasi `0007`–`0023`.
  2. Eksekusi migrasi `0007`–`0023` pada environment staging / cloud target dengan verifikasi smoke test & RLS langsung.
  3. UAT browser end-to-end dengan 5 akun uji nyata pada backend terhubung (bukan mocked Vitest) termasuk verifikasi kamera, GPS perangkat, dan PDF payslip.
  4. Opsional non-blocker: penyelarasan minor `DEF-G9.3-04` (`supabase/seed_historical_demo.sql`, P3).
