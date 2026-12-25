# G9.3H — Phase 1 (Package A) Remediation & Verification Report

> **Tanggal Eksekusi:** 20 Desember 2026  
> **Lingkungan:** PostgreSQL `17.12.0.009` Lokal (`127.0.0.1:54322`) · Supabase CLI `3.7.0` · Docker Engine `29.10.2` (`desktop-linux`) · `psql 19.0`  
> **Biaya Infrastruktur:** Rp0 · **Produksi / Secret / Volume Docker:** Tidak tersentuh (`0` migrasi diubah; migrasi `0024` belum dibuat — berhenti di gerbang Phase 1)

---

## 1. Ringkasan Remediasi Package A (`4/4` Cacat Tertutup & Terverifikasi Live)

| ID | File / Target | Perubahan yang Diterapkan | Status |
|---|---|---|---|
| **DEF-G9.3-04** | `supabase/seed_historical_demo.sql` | Mengunci seluruh query & `INSERT` ke perusahaan default `PI-HQ` (`00000000-0000-4000-8000-000000000010`), menambahkan filter `company_id = PI-HQ` + `ON CONFLICT (company_id) WHERE is_active = true DO NOTHING` pada `office_locations`, mengisi kolom G8 (`scheduled_start_at`, `scheduled_end_at`, `worked_minutes`) pada 80 baris `attendances` Nov 2026, serta menambahkan seed `salary_components` sintetis idempoten (`ON CONFLICT DO NOTHING`) khusus `PI-001`–`PI-004`. | **`CLOSED & VERIFIED LIVE`** |
| **DEF-G9.3-17** | `scripts/provision_demo_users.mjs` | Membuat provisioning 5 akun demo idempoten (`auth.admin.listUsers` lookup sebelum `createUser`), memverifikasi keberadaan `PI-HQ`, menyinkronkan `profiles.role` & `active_company_id = PI-HQ` (bila `NULL`), melakukan upsert `user_company_memberships` pada `PI-HQ` (`ignoreDuplicates: true` agar revokasi manual tetap terjaga), serta mendukung flag opsional `DEMO_AUTO_LINK_EMPLOYEES=true` untuk penautan idempoten `PI-001`–`PI-004`. | **`CLOSED & VERIFIED`** |
| **DEF-G9.3-18** | `scripts/dev-db-verify.ps1` | Mendukung `supabase/config.jsonc` (fallback `config.toml`), menambahkan PATH Windows Docker/Scoop/psql otomatis, mengganti default ke `supabase migration up` non-destruktif (reset hanya dengan `-ResetLocalDb`), memverifikasi idempotensi `supabase/seed.sql` (2× run), mengeksekusi dinamis seluruh `18/18` file `supabase/tests/*.sql` dengan `ON_ERROR_STOP=1`, dan memperbaiki penanganan stderr native PowerShell 5.1. | **`CLOSED & VERIFIED LIVE`** |
| **DEF-G9.3-19** | Local DB `127.0.0.1:54322` | Setelah audit pra-pembersihan mengonfirmasi bahwa 100% baris di luar `supabase/seed.sql` (22 `auth.users` `conc*`, 3 grup `CG*`/`CGF*`, 6 perusahaan `CA*`/`CB*`/`CAF*`/`CBF*`, 19 karyawan `CONC*`/`CA*`/`CB*`, 6 kantor `Office Conc*`, dan seluruh baris transaksi terkait) adalah residu sandbox uji konkurensi G9.3C–G9.3F tanpa data sah tambahan, dilakukan `supabase db reset` lokal bersih (tanpa menghapus volume Docker) yang membangun ulang `0001`–`0023` + `seed.sql` secara utuh tanpa melemahkan trigger append-only. | **`CLOSED & VERIFIED LIVE`** |

---

## 2. Bukti Eksekusi & Pengujian Aktual Phase 1

| Pengujian | Perintah / Metode | Hasil Aktual | Status |
|---|---|---|---|
| **Replay Bersih `0001`–`0023` + `seed.sql` (`DEF-G9.3-19`)** | `supabase db reset` (lokal `127.0.0.1:54322`, durasi `29s`) | `migrations=23`, `company_groups=1 (PI-GROUP)`, `companies=1 (PI-HQ)`, `departments=3 (ENG, FIN, OPS)`, `employees=4 (PI-001..PI-004)`, `auth_users=0`, `payroll_periods=0`, `approval_instances=0`, `leave_types=3` (`0` residu sandbox). | **PASS** |
| **Isolasi Multi-Company & Idempotensi `seed_historical_demo.sql` (`DEF-G9.3-04`)** | Transaksi `BEGIN ... ROLLBACK` dengan Company B aktif (`Office Singapore B` + `SG-001`), eksekusi `seed_historical_demo.sql` **2× berturut-turut** | `hq_off=1`, `hq_sc=4`, `hq_att=80` (`20+21+18+21`), `hq_g8=80/80` kolom G8 terisi, **`cb_sc=0`**, **`cb_att=0`**, **`cross_fk=0`**, dan `generate_payroll('2026-11-01')` langsung lulus (`status = draft`). | **PASS** |
| **Alur Provisioning `PI-HQ` + `admin_list_provisioned_profiles()` (`DEF-G9.3-17`)** | `node --check scripts/provision_demo_users.mjs` + uji transaksi `BEGIN ... ROLLBACK` sebagai `authenticated` Admin | `node --check` `exit 0`; `admin_list_provisioned_profiles()` menampilkan **`4/4` akun employee unlinked** pada `PI-HQ` (sebelumnya `0`). | **PASS** |
| **Helper `scripts/dev-db-verify.ps1` (`DEF-G9.3-18`)** | `powershell -ExecutionPolicy Bypass -File scripts/dev-db-verify.ps1 -RunLocalSuite -ConfirmLocalOnly` (`1m31s`) | `config.jsonc` terdeteksi, `supabase migration up` `exit 0`, `seed.sql` 2× run idempoten (`INSERT 0 0`), **`18/18` skrip SQL acceptance/regression PASS**, `npm run lint` (`0`), `npm run typecheck` (`0`), Vitest **`21/21` file / `101/101` tes** (`29,38s`, mocked), `vite build` (`0`, `13,91s`). | **PASS** |

---

## 3. Gerbang Berhenti Phase 1 (Siap Masuk Phase 2 — Package B)

- **Tidak ada cacat P0/P1 baru yang ditemukan** selama Phase 1.
- Migrasi `0001`–`0023` tidak disentuh sama sekali.
- Sesuai instruksi gerbang (*"STOP and report Phase 1 results before Phase 2"*), eksekusi berhenti di sini menunggu konfirmasi Anda untuk memulai **Phase 2 — Package B (`0024_g9_3h_multi_company_master_data_hardening.sql` untuk `DEF-G9.3-20`, `DEF-G9.3-21`, `DEF-G9.3-22`)**.
