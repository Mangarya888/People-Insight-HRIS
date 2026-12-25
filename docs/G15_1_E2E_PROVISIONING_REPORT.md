# PeopleInsight Enterprise HRIS — G15.1 Local E2E Provisioning Report

> **Tanggal Eksekusi:** 20 Desember 2026  
> **Lingkungan Target:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL Lokal `17.12` (`127.0.0.1:54322`) · Docker Context `desktop-linux` · Migrasi `0001`–`0024`  
> **Prasyarat Phase C:** **`PASS LIVE`** ([G15_0_PHASE_C_CONCURRENCY_REPORT.md](G15_0_PHASE_C_CONCURRENCY_REPORT.md))  
> **Keamanan & Batasan:** Nol sentuhan produksi, nol pembacaan `.env.local`, nol migrasi baru, nol `db reset`, nol penghapusan volume Docker, nol kredensial/password dicatat di dokumen/Git/log, 100% data sintetis & `SAMPLE`, **Anggaran Rp0**.

---

## 1. Ringkasan Status Provisioning G15.1

| Komponen G15.1 | Status Aktual | Jenis Bukti |
|---|---|---|
| **1. Seed Historis `PI-HQ` (`supabase/seed_historical_demo.sql`, 2× run)** | **`PASS`** | PostgreSQL Live (`127.0.0.1:54322`) |
| **2. Provisioning 5 Akun Utama PRD (`scripts/provision_demo_users.mjs`, 2× run)** | **`PASS`** | Supabase Auth + PostgreSQL Live (`127.0.0.1:54321`/`54322`) |
| **3. Provisioning 4 Akun Ekstensi Lokal (`P0`, `P7`, `P8`, `P9`)** | **`PASS`** | Supabase Auth + PostgreSQL Live |
| **4. Pembuatan Grup `GRP-E2E` & Perusahaan `PI-SG` + Auto-Seed Leave Types (`0024`)** | **`PASS`** | PostgreSQL Live (`admin_upsert_company` sebagai `P0`) |
| **5. Data Karyawan Sintetis, Hierarki Manajer, Gaji & Role RBAC** | **`PASS`** | PostgreSQL Live (`admin_assign_user_role` sebagai `P0`) |
| **6. Generasi Aset `SAMPLE` (PDF, PNG, JPEG) & Upload ke 4 Bucket Storage Privat + Uji RLS** | **`PASS`** | Supabase Storage HTTP Live + PostgreSQL Live (`storage.objects`) |

---

## 2. Bukti PostgreSQL & Supabase Live

### A. Seed Historis `PI-HQ` & Rekonsiliasi Manual Baseline Payroll November 2026
`supabase/seed_historical_demo.sql` dieksekusi **2× berturut-turut** (terbukti 100% idempoten):
- `office_locations` (`PI-HQ` aktif): **`1`** (`Kantor Pusat Demo (Makassar)`, radius `100 m`, `08:00–17:00` WITA)
- `salary_components` (`PI-HQ` Nov-eligible): **`4`** (`effective_from = 2026-01-01`) + `1` (`PI-DUAL`, `effective_from = 2026-12-01`)
- `attendances` (`PI-HQ` Nov 2026): **`80`** baris, dengan **`80/80`** kolom G8 (`scheduled_start_at`, `scheduled_end_at`) terisi.

Rekonsiliasi live dari database terhadap tabel manual [G15_TEST_DATA_STRATEGY.md](G15_TEST_DATA_STRATEGY.md):

| Kode | Hari Hadir Nov 2026 | Gaji Pokok (IDR) | Tunjangan Tetap (IDR) | Uang Makan/Hari (IDR) | Expected Gross/Net (IDR) | Cocok Manual? |
|---|---:|---:|---:|---:|---:|---|
| `PI-001` | 20 | 7.500.000 | 750.000 | 35.000 | **8.950.000** | **100% COCOK** |
| `PI-002` | 21 | 6.500.000 | 600.000 | 35.000 | **7.835.000** | **100% COCOK** |
| `PI-003` | 18 | 6.000.000 | 500.000 | 30.000 | **7.040.000** | **100% COCOK** |
| `PI-004` | 21 | 3.500.000 | 250.000 | 25.000 | **4.275.000** | **100% COCOK** |
| **Total** | **80** | **23.500.000** | **2.100.000** | — | **28.100.000** | **100% COCOK** |

*(Catatan: `PI-DUAL` milik persona `P9` diset `hire_date = 2026-12-01`, sehingga tidak mengganggu jumlah 4 karyawan eligible pada periode payroll November 2026 `PI-HQ`.)*

### B. Ringkasan Multi-Company (`PI-HQ` vs `PI-SG`) & Auto-Seed Leave Types (`0024`)

| Kode | Display Name | Mata Uang | Zona Waktu | Default | Depts | Karyawan | Kantor Aktif | System Leave Types | Komponen Gaji | Absensi Nov 2026 |
|---|---|---|---|---|---:|---:|---:|---:|---:|---:|
| **`PI-HQ`** | PeopleInsight HQ | `IDR` | `Asia/Makassar` | `true` | 3 (`ENG`, `FIN`, `OPS`) | 5 (`PI-001`–`004`, `PI-DUAL`) | 1 | **3** | 5 | 80 |
| **`PI-SG`** | PeopleInsight SG | `SGD` | `Asia/Singapore` | `false` | 1 (`ENG-SG`) | 2 (`SG-ADM`, `SG-001`) | 1 | **3** *(auto-seed `0024`)* | 2 | 0 |

Verifikasi langsung isolasi UUID `leave_types` antara `PI-HQ` dan `PI-SG` (seluruh 6 UUID berbeda, membuktikan `DEF-G9.3-20` aktif secara live):
- `PI-HQ`: `annual_leave` (`87c305ed-...`), `permission` (`3db6eb79-...`), `sick` (`a23045f0-...`)
- `PI-SG`: `annual_leave` (`ede8257a-...`), `permission` (`1c931219-...`), `sick` (`18635cd2-...`)

### C. Matriks 9 Akun Persona Terprovision Lokal (Tanpa Kredensial)

| Persona | Email Lokal | `profiles.role` | Memberships Aktif | Role RBAC (`user_role_assignments`) | Karyawan | Manajer |
|---|---|---|---|---|---|---|
| **P1** *(PRD)* | `admin.e2e@peopleinsight.local` | `admin` | `PI-HQ:company_admin` | Legacy admin fallback | — | — |
| **P5** *(PRD)* | `emp1.e2e@peopleinsight.local` | `employee` | `PI-HQ:member` | `employee_self` | `PI-001` | `PI-003` |
| **P6** *(PRD)* | `emp2.e2e@peopleinsight.local` | `employee` | `PI-HQ:member` | `employee_self` | `PI-002` | — |
| **P4** *(PRD)* | `emp3.e2e@peopleinsight.local` | `employee` | `PI-HQ:member` | `department_manager(department ENG)` | `PI-003` | — |
| **P3** *(PRD)* | `emp4.e2e@peopleinsight.local` | `employee` | `PI-HQ:member` | `finance_approver(company PI-HQ)` | `PI-004` | — |
| **P0** *(Ext)* | `super.e2e@peopleinsight.local` | `admin` | `PI-HQ:group_admin`, `PI-SG:company_admin` | `super_admin(global)` | — | — |
| **P7** *(Ext)* | `admin.sg.e2e@peopleinsight.local` | `employee` | **`PI-SG:company_admin` saja** | `company_admin(company PI-SG)` | `SG-ADM` | — |
| **P8** *(Ext)* | `emp.sg.e2e@peopleinsight.local` | `employee` | **`PI-SG:member` saja** | `employee_self` | `SG-001` | `SG-ADM` |
| **P9** *(Ext)* | `dual.e2e@peopleinsight.local` | `employee` | `PI-HQ:company_admin`, `PI-SG:company_admin` | `company_admin` (`PI-HQ` & `PI-SG`) | `PI-DUAL` | — |

*(Idempotensi `scripts/provision_demo_users.mjs` juga terverifikasi live: run ke-1 membuat 5 akun & menautkan `PI-001`–`PI-004`; run ke-2 mendeteksi `existing` pada seluruh 5 akun tanpa duplikasi.)*

### D. Aset Sintetis `SAMPLE` & Verifikasi Live 4 Bucket Storage Privat

Lima berkas sintetis bertanda **`SAMPLE`** (nol data asli) dibuat di `scripts/sample_data/storage_samples/` dan **6 objek** diunggah langsung melalui **sesi JWT `authenticated` nyata** (`P5` untuk `PI-HQ`, `P8` untuk `PI-SG`) ke API Storage lokal `http://127.0.0.1:54321`:

| Bucket Privat (`public = f`) | Path Objek (`storage.objects`) | MIME | Ukuran | Upload + Owner Signed URL (`60s`) |
|---|---|---|---:|---|
| `employee-documents` | `9e4f1ef2-.../sample-ktp-v1.pdf` (`P5`) | `application/pdf` | `768 B` | **PASS LIVE** |
| `employee-documents` | `9e4f1ef2-.../sample-ktp-v2.pdf` (`P5`) | `application/pdf` | `768 B` | **PASS LIVE** |
| `attendance-photos` | `9e4f1ef2-.../sample-selfie-checkin.jpg` (`P5`) | `image/jpeg` | `24.344 B` | **PASS LIVE** (`< 300 KB`) |
| `leave-evidence` | `9e4f1ef2-.../sample-surat-dokter.pdf` (`P5`) | `application/pdf` | `775 B` | **PASS LIVE** |
| `correction-evidence` | `9e4f1ef2-.../sample-koreksi-bukti.png` (`P5`) | `image/png` | `8.315 B` | **PASS LIVE** |
| `leave-evidence` | `68e7d55b-.../sample-surat-dokter-sg.pdf` (`P8`, `PI-SG`) | `application/pdf` | `775 B` | **PASS LIVE** |

Verifikasi negatif live Storage RLS (`createSignedUrl` melalui Supabase JS Client terautentikasi pada `http://127.0.0.1:54321`):

| Skenario Uji Negatif Storage RLS | Hasil Aktual Live | Status |
|---|---|---|
| `P6` (`PI-002`) coba baca `employee-documents` milik `P5` (`PI-001`) | Ditolak (`Object not found`) | **PASS LIVE** |
| `P3` (`finance_approver`) coba baca `employee-documents` milik `P5` | Ditolak (`Object not found`) | **PASS LIVE** |
| `P3` (`finance_approver`) coba baca `attendance-photos` milik `P5` | Ditolak (`Object not found`) | **PASS LIVE** |
| `P5` (`PI-HQ`) coba baca `leave-evidence` milik `P8` (`PI-SG`) | Ditolak (`Object not found`) | **PASS LIVE** |
| `P8` (`PI-SG`) coba baca `leave-evidence` milik `P5` (`PI-HQ`) | Ditolak (`Object not found`) | **PASS LIVE** |

---

## 3. Pemisahan Jenis Bukti

| Kategori Bukti | Cakupan pada Laporan Ini |
|---|---|
| **Bukti PostgreSQL & Supabase Live** | 100% hasil seed `seed_historical_demo.sql` 2×, provisioning 9 akun (`provision_demo_users.mjs` 2× + Auth Admin API), pembuatan `GRP-E2E` & `PI-SG` via `admin_upsert_company`, auto-seed 3 `leave_types` `PI-SG`, penetapan RBAC via `admin_assign_user_role`, upload 6 objek ke 4 bucket privat, 6 owner signed URL, dan 5 penolakan Storage RLS lintas user/Finance/perusahaan. |
| **Mocked Frontend Tests** | Tidak dijalankan ulang pada G15.1 (terakhir `21/21` file / `101/101` tes lulus di G15.0; belum mencakup uji browser nyata yang akan dilaksanakan mulai G15.2). |
| **Pemeriksaan Statis** | Verifikasi `docker context = desktop-linux`, ketiadaan `supabase/.temp/project-ref`, serta ketiadaan modifikasi migrasi `0001`–`0024`. |

---

## 4. Status Gerbang & Kesiapan G15.2

- **Defect P0/P1 Baru:** **`0`**.
- **Catatan Akses Login Lokal untuk G15.2:** Password akun lokal pada G15.1 dibuat sementara di memori tanpa ditulis ke file atau Git. Sebelum sesi browser E2E G15.2 dimulai, password sesi lokal akan disinkronkan secara aman di memori/lingkungan uji lokal saja (tanpa menyentuh `.env.local` remote).
- **Status:** **G15.1 SELESAI (`PASS`)**. Eksekusi berhenti di sini menunggu review dan persetujuan pemilik sebelum memulai **G15.2 (Browser E2E Core HRIS & Organization)**.
