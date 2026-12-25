# PeopleInsight Enterprise HRIS — G15 Test Data Strategy

> **Versi:** 1.0 (G15 Preparation) · **Tanggal:** 20 Desember 2026  
> **Prinsip Data:** 100% Data Sintetis & Dokumen `SAMPLE` · 0 PII Nyata · 0 Rahasia di Git/Log · 100% Idempoten · 100% Lokal (`127.0.0.1:54322`)  
> **Budget:** Rp0

---

## 1. Lapisan Data Uji G15 (Layered & Terisolasi)

Untuk memastikan G15 dapat diulang tanpa merusak data kanonik atau mencampur skenario *single-company* dengan *multi-company*, data uji dibagi menjadi **4 lapisan deterministik**:

| Lapisan | Sumber / Mekanisme | Entitas yang Dibentuk | Perusahaan | Idempoten? |
|---|---|---|---|---|
| **L0 — Schema & System Catalog** | Migrasi `0001`–`0024` | `PI-GROUP`, `PI-HQ` (`00000000-0000-4000-8000-000000000010`), `company_configs`, 6 `roles`, 26+ `permissions`, 4 `approval_workflows` v1, 3 `leave_types` standar `PI-HQ`, default `workforce_policies` & `overtime_policies`. | `PI-HQ` + Katalog Global | **YA** (`24/24` terverifikasi) |
| **L1 — Master Demo Dasar** | `supabase/seed.sql` | 3 departemen (`ENG`, `OPS`, `FIN`) dan 4 karyawan sintetis (`PI-001` Andi Pratama, `PI-002` Siti Rahmawati, `PI-003` Budi Santoso, `PI-004` Dewi Lestari). | `PI-HQ` saja | **YA** (`ON CONFLICT DO NOTHING`) |
| **L2 — Data Historis Payroll & Analytics** | `supabase/seed_historical_demo.sql` | 1 `office_locations` aktif (`Kantor Pusat Demo (Makassar)`, radius `100 m`, `08:00–17:00` WITA), 4 `salary_components` efektif `2026-01-01`, dan **80 baris `attendances` Nov 2026** lengkap dengan kolom G8 (`scheduled_start_at`, `scheduled_end_at`, `worked_minutes`) termasuk variasi keterlambatan (`15 mnt`), hari tidak hadir, dan 1 kasus *incomplete checkout* (`PI-002` hari ke-18). | `PI-HQ` saja (`DEF-G9.3-04` CLOSED) | **YA** (terverifikasi 2× run) |
| **L3 — Provisioning Akun Lokal & Sandbox Multi-Company G15** | `scripts/provision_demo_users.mjs` (5 akun inti `PI-HQ`) + fixture lokal ber-prefix `E2E-*` saat fase G15.1/G15.5 | 5 akun inti `PI-HQ` (tanpa password di Git) + perusahaan uji lokal `PI-SG` (di bawah `GRP-E2E`) beserta 3 akun tambahan lokal untuk uji RBAC/Company B (`P7`, `P8`, `P9`) dan berkas dokumen/foto `SAMPLE`. | `PI-HQ` + `PI-SG` (lokal saja) | **YA** (`listUsers` + `ignoreDuplicates`) |

---

## 2. Tabel Rekonsiliasi Manual Baseline Payroll Nov 2026 (`PI-HQ` — L2)

Digunakan sebagai pembanding kebenaran mutlak pada **`TC-M08-02`** dan **`TC-M08-05`** (seluruh nilai dalam **integer IDR**, tanpa pajak/BPJS/proration otomatis sesuai PRD):

| Kode | Nama | Dept | Tipe | Hari Hadir Nov 2026 | Gaji Pokok | Tunjangan Tetap | Uang Makan / Hari | Total Uang Makan | Gross / Net Dasar (Tanpa Lembur) |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| `PI-001` | Andi Pratama | `ENG` | `permanent` | 20 *(1 absen)* | 7.500.000 | 750.000 | 35.000 | 700.000 | **8.950.000** |
| `PI-002` | Siti Rahmawati | `OPS` | `permanent` | 21 *(1 incomplete)* | 6.500.000 | 600.000 | 35.000 | 735.000 | **7.835.000** |
| `PI-003` | Budi Santoso | `ENG` | `contract` | 18 *(3 absen)* | 6.000.000 | 500.000 | 30.000 | 540.000 | **7.040.000** |
| `PI-004` | Dewi Lestari | `FIN` | `intern` | 21 | 3.500.000 | 250.000 | 25.000 | 525.000 | **4.275.000** |
| **Total `PI-HQ`** | **4 Karyawan** | — | — | **80 baris** | **23.500.000** | **2.100.000** | — | **2.500.000** | **28.100.000** |

> **Catatan Uji Lembur (`TC-M06-02` → `TC-M08-02`):** Jika lembur terverifikasi ditambahkan sebelum draft/finalisasi Nov 2026, rumus yang direkonsiliasi adalah `gross_salary = base_salary + fixed_allowance + (present_days * meal_rate) + verified_overtime_amount`, dan `net_salary = gross_salary` (integer IDR).

---

## 3. Strategi Aset File & Sensor Uji (Private Storage & Perangkat)

| Kategori Aset | Kebijakan & Sumber | Bucket Privat | Aturan Keamanan |
|---|---|---|---|
| **Dokumen Karyawan (`TC-M01-04`)** | PDF/PNG sintetis bertanda jelas **`SAMPLE — BUKAN DOKUMEN ASLI`** berukuran `< 500 KB` (mis. `sample-ktp-v1.pdf`, `sample-ktp-v2.pdf`). | `employee-documents` | Akses hanya via short-lived signed URL; tidak pernah mengunggah KTP/NPWP/rekening asli. |
| **Foto Absensi (`TC-M03-02`)** | Stream kamera uji sintetis (Chromium `--use-fake-device-for-media-stream`) atau foto uji lokal atas izin eksplisit pemilik (`< 200 KB`). | `attendance-photos` | Path wajib diawali `<auth.uid()>/`; satu foto tidak boleh dipakai ulang di transaksi lain. |
| **Bukti Izin / Koreksi (`TC-M03-04`, `TC-M05-04`)** | PDF/PNG sintetis bertanda `SAMPLE-SURAT-DOKTER.pdf` (`< 500 KB`). | `leave-evidence` | Hanya dapat diakses pemilik, manajer/delegate berwenang pada scope, dan HR — **bukan** Finance Approver. |
| **CSV Import & Analytics (`TC-M08-07`)** | `scripts/sample_data/employees_import_fixture.csv` & `kpi_fixture.csv` + 1 baris uji sanitasi formula (`=CMD\|'demo'`). | Tidak masuk storage (RPC `import_employee_rows`) | Ter-stamp `current_active_company_id()`; ekspor CSV men-sanitize prefix formula (`=`, `+`, `-`, `@`). |
| **Koordinat GPS Uji (`TC-M03-02`, `TC-M03-03`)** | Dalam radius: `-5.147665, 119.432731` (`accuracy = 15 m`, jarak `0 m <= 100 m`).<br>Luar radius: `-5.160000, 119.450000` (`accuracy = 15 m`, jarak `> 2.000 m`).<br>Tidak akurat: `-5.147665, 119.432731` (`accuracy = 120 m > 50 m`). | — | Validasi Haversine & batas akurasi terjadi 100% di PostgreSQL (`record_check_in`/`record_check_out`). |

---

## 4. Konvensi Penamaan & Isolasi Data Uji G15

Agar data uji E2E mudah diaudit dan tidak saling bentrok antar skenario:

1. **Tenant Utama:** `PI-HQ` (`00000000-0000-4000-8000-000000000010`) di bawah `PI-GROUP`. Tidak pernah dinonaktifkan (`is_default = true`).
2. **Tenant Kedua (Multi-Company G15):** Grup `GRP-E2E` dan perusahaan `PI-SG` (`PeopleInsight Singapore E2E Pte Ltd`, `Asia/Singapore`, `SGD`), dibuat langsung melalui UI `/admin/companies` (memverifikasi `admin_upsert_company` + auto-seed 3 `leave_types` standar `0024`).
3. **Konvensi Tanggal Deterministik (WITA):**
   - **Payroll & Analytics:** Gunakan bulan selesai **November 2026 (`2026-11-01`)** (terhadap tanggal lokal saat ini Desember 2026).
   - **Pengajuan Cuti & Jadwal Masa Depan:** Selalu gunakan hari kerja (Senin–Jumat) pada minggu mendatang (`today_wita() + 7` s.d. `+28`) agar tidak bentrok dengan absensi historis maupun hari libur akhir pekan.
   - **Uji Konkurensi Terkontrol (Scenario 5):** Menggunakan perusahaan sandbox terisolasi (`CAF-*` / `CBF-*`) dan bulan selesai `2026-09-01` agar tidak mengganggu data `PI-HQ` Nov 2026.
4. **Konvensi Prefix Kode Uji:**
   - Kode master uji paritas lintas perusahaan (`TC-M10-04`): `SH-E2E`, `TPL-E2E`, `BU-E2E`, `BR-E2E`, `JG-E2E`, `JP-E2E`, `wf_e2e`, `ot_e2e`, `pol_e2e`, `study_e2e` — dibuat identik di `PI-HQ` dan `PI-SG`.
5. **Kredensial Uji (Zero-Secret Policy):**
   - Password akun uji lokal **tidak pernah ditulis** di Git, dokumentasi, maupun log terminal. Pemilik atau skrip lokal menyuplai variabel environment sesi (`DEMO_ADMIN_EMAIL/PASSWORD`, `DEMO_EMP1..4_EMAIL/PASSWORD`) hanya saat runtime lokal.

---

## 5. Kebijakan Kebersihan & Pemulihan State DB Lokal

- **Saat Ini (Fase Persiapan G15):** DB lokal (`127.0.0.1:54322`) **tidak disentuh / tidak di-reset** dan Docker/Supabase dibiarkan berhenti sesuai instruksi pemilik.
- **Sebelum Fase G15.1:** Tidak perlu reset jika DB lokal masih berada pada state bersih pasca-G9.3H (`0001`–`0024` + `seed.sql`, `0` residu sandbox).
- **Pasca-G15.0 (Controlled Local Rerun Scenario 5):** Karena `run_concurrency_5.ps1` membuat perusahaan sandbox `CAF-*`/`CBF-*` yang ter-commit, lakukan pembersihan sandbox terkontrol (atau jalankan G15.0 sebelum memuat state E2E browser) atas izin pemilik agar data E2E browser bersih dari baris `CAF-*`.
- **Pasca-G15 Selesai:** Simpan bukti snapshot/log pengujian ke `docs/G15_E2E_EXECUTION_REPORT.md` (tanpa rahasia), lalu tunggu keputusan pemilik apakah state E2E lokal dipertahankan untuk demo akademik atau dikembalikan bersih.
