# Laporan Audit & Pengujian End-to-End (E2E) Menyeluruh — PeopleInsight HRIS v2.5.0

- **Tanggal Audit:** 27 Desember 2026 (WITA / Asia/Makassar)
- **Target Aplikasi Live:** `https://peopleinsight.vercel.app`
- **Target Database:** Supabase `peopleinsight-hris-v2` (`xucjfatrzsqcbgpzvcen`)
- **Baseline Repository:** branch `main` @ `acaa2f3` (`release(v2.5.0)`)
- **Mode Eksekusi:** Audit-First (`0` edit kode aplikasi, `0` commit/push, `0` DDL)
- **Cakupan Pengujian:** 6 Pilar Penuh · 3 Peran (`super_admin`, `company_admin`, `employee` ESS) · 3 Viewport (`1440×900`, `1280×800`, `390×844`) · 2 Entitas Multi-Currency (`PI-HQ` IDR/`Asia/Makassar` & `PI-E2E-2` SGD/`Asia/Singapore`) · 21 Rute Admin + 9 Rute Mobile ESS · 13 Template Laporan Ekspor

---

## 1. Ringkasan Eksekutif & Skor Kesehatan Aplikasi

| Pilar Audit | Skor | Status | Ringkasan Bukti Aktual |
| :--- | :---: | :---: | :--- |
| **Pilar 1 — Auth, RBAC & Multi-Company Isolation** | **88 / 100** | **PASS w/ P1** | Unauth redirect (`HTTP 200` → `/login`), persistensi sesi (`F5`), isolasi penuh `PI-HQ` (IDR) vs `PI-E2E-2` (SGD/`Asia/Singapore`), RBAC route `/403`, dan direct Supabase REST RLS (`E2E-001` hanya membaca 1 profil diri sendiri, 0 karyawan lain, 0 payroll) seluruhnya **PASS**. Ditemukan 1 cacat P1: akun `company_admin` hasil *provision/promote* mendarat ke `/employee/dashboard` pasca login (`BUG-P1-01`). |
| **Pilar 2 — Core HR, Attendance, Leave, Overtime, Payroll** | **78 / 100** | **BLOCKED (1 P0)** | Live check-in/out + GPS geofencing (`1670 m` ditolak, `0 m` lulus), selfie & bukti koreksi privat, bulk shift & copy schedule + deteksi bentrok cuti, bulk approve/reject, accrual & deduksi buku besar cuti (`12 → 11`), serta kalkulasi Prorata `21/30 (70%)` + PPh 21 TER + BPJS + anti-timpa Kasbon + PDF Admin & ESS **100% akurat hingga satuan Rupiah**. Namun ditemukan **1 blocker P0** saat generate payroll ketika ada karyawan nonaktif di dalam periode (`BUG-P0-01`) dan 2 cacat P1 (`BUG-P1-02`, `BUG-P1-04`). |
| **Pilar 3 — Cross-Page BI Reconciliation, Widgets & 13 Reports** | **84 / 100** | **PASS w/ P1** | Refresh ETL (`60` fakta / `30 ms`), cross-filter grafik + reset chip, MoM deltas, Top 5 Risk, Rasio Lembur/Payroll, Radar Kontrak (`E2E-001` H-16 & `E2E-002` H-29), Group Horizontal Bar Chart + SLA 95%, serta **13/13 template laporan** (0-row + dengan data: Preview, CSV, XLSX, PDF, `report_export_logs`, 0 kebocoran privasi) **PASS**. Ditemukan 2 cacat P1 rekonsiliasi/drill-down di `/admin/dashboard` (`BUG-P1-05`, `BUG-P1-06`). |
| **Pilar 4 — UI/UX, Sidebar, Modal, Responsive (3 Viewport)** | **87 / 100** | **PASS w/ P1** | Persistent sidebar (`sameDomNode: true`, `scrollTop: 250.4 → 250.4`), Mini-Rail (`248px ↔ 72px`), `Ctrl+K` QuickJumpPalette, `<select>` `40px` + chevron + `.sidebar-select`, Settings 3-kolom 1 baris, dan **`0` horizontal overflow pada 21/21 rute Admin (`1440×900` & `1280×800`) + 9/9 rute Mobile ESS (`390×844`)**. Ditemukan 1 cacat P1: 24 overlay `role="dialog"` lama di 16 file belum memakai primitif `<Modal>` portal + `Escape` (`BUG-P1-03`). |
| **Pilar 5 — Edge Cases & Negative Testing** | **86 / 100** | **PASS w/ P1** | Sweep 0-data Clean Slate (21 rute + 13 laporan), nama ekstrem (`104` karakter ditolak Zod, `95` karakter tampil rapi `0` overflow), simulasi Network Abort (`refresh_attendance_facts`) & HTTP 500 (`admin_upsert_department` dengan payload stack internal) seluruhnya tampil ramah & tombol pulih aktif. Ditemukan 1 cacat P1 double-click submit (`BUG-P1-04`) dan 1 cacat P2 input angka desimal/negatif (`BUG-P2-03`). |
| **Pilar 6 — Security, Privacy, Console/Network & Local Gates** | **97 / 100** | **PASS** | `typecheck`, `lint`, `263/263` unit tests, `build` (`364.34 kB`), Hygiene Lock (`HEX=0`, `AK=0`, `ALERT=0`), audit 22 file CSV unduhan (`0` GPS/NIK/PII/password), audit `localStorage`/`sessionStorage` (`0` kebocoran), bucket Storage privat, serta `0` runtime `pageerror`/React warning selama pengujian normal. |

- **Skor Kesehatan Keseluruhan:** **86,7 / 100**
- **Status Rilis Produksi:** **CONDITIONALLY BLOCKED — Direkomendasikan Patch `v2.5.1` Sebelum Go-Live Luas**  
  Fondasi arsitektur, isolasi RLS, presisi matematika payroll/statutory, 13 laporan ekspor, dan tata letak responsif 3 viewport sangat kuat. Namun **1 temuan P0** (`BUG-P0-01`) dan **6 temuan P1** (`BUG-P1-01` s.d. `BUG-P1-06`) berdampak langsung pada operasional harian HR dan konsistensi angka BI.

---

## 2. Matriks Pass / Fail per Pilar & Modul

### 2.1 Ringkasan Matriks 6 Pilar

| Pilar | Modul / Skenario Diuji | Status | Bukti Aktual |
| :---: | :--- | :---: | :--- |
| **1** | Public & Deep-Link Unauth (`/admin/payroll`, `/employee/dashboard`) | **PASS** | HTTP `200`, redirect ke `/login`, `0` overflow `1440×900`. |
| **1** | Login Gagal (kredensial salah) & Persistensi Sesi `F5` | **PASS** | Banner `"Email atau kata sandi tidak valid."`; pasca login `F5` mempertahankan `/admin/dashboard` + badge `Live`. |
| **1** | Multi-Company (`PI-HQ` IDR/`Asia/Makassar` vs `PI-E2E-2` SGD/`Asia/Singapore`) | **PASS** | `0` kebocoran karyawan lintas entitas; `SGD` di payroll & `Asia/Singapore` di analitik; drill-down Group → `PI-HQ` bekerja. |
| **1** | Role `company_admin` — Isolasi Switcher & Akses Admin | **PARTIAL (P1)** | `canSeePiE2e2InSwitcher: false` (isolasi PASS), namun pasca login mendarat ke `/employee/dashboard` (`BUG-P1-01`). |
| **1** | Role `employee` (ESS) — Guard `/403` & Direct Supabase REST RLS | **PASS** | Rute `/admin/*` → `/403`; direct REST JWT `E2E-001` mengembalikan `1` baris (diri sendiri), `0` karyawan lain, `0` payroll. |
| **2** | Core HR — Create, Auto/Manual Provision, Kartu Kredensial Sekali-Lihat | **PASS** | Kartu kredensial tetap tampil pasca reload parent (`v2.4.1` fix utuh), copy button PASS, `0` kebocoran ke storage. |
| **2** | Account Lifecycle `v2.4` — First-Login Banner, Reset, Promote/Demote, Suspend/Reactivate | **PASS** | Banner wajib ganti sandi muncul & hilang pasca ganti sandi; reset memunculkan banner lagi; akun tersuspend ditolak saat login; reaktivasi berhasil. |
| **2** | Impor CSV Karyawan (3 Kasus: Valid, Duplikat, Format Salah) | **PASS** | `"Impor selesai: 1 baris berhasil disimpan, 0 baris ditolak server."` (`E2E-CSV1` tersimpan, `E2E-002` & `E2E-BAD1` tertahan validasi). |
| **2** | Deaktivasi Karyawan (`E2E-003`) & Sinkronisasi Kontrak | **FAIL (P1)** | `employees.status = 'inactive'` tetapi `employee_contracts.status` tetap `'active'` & `valid_to = NULL` (`BUG-P1-02`). |
| **2** | Shift — Bulk Assign (`21` jadwal), Copy Schedule & Bentrok Cuti | **PASS** | `21` jadwal dibuat (`2026-12-27..30`), copy ke `2027-01-04..06` berhasil, `bulkLeaveConflictDetected: true`. |
| **2** | Absensi Live — GPS Geofencing (Out/In Radius) & Check-in/Check-out + Selfie | **PASS** | Luar radius (`1670 m / 100 m`) ditolak; dalam radius (`0 m / 100 m`) + jadwal aktif → check-in (`late=401 mnt`) & check-out sukses; 2 selfie JPG tersimpan di bucket privat `attendance-photos`. |
| **2** | Koreksi Absensi + Bukti PNG Privat + Signed URL + Bulk Approve | **PASS** | Indikator `Ada lampiran`, tombol `Lihat Bukti Lampiran` membuka signed URL bucket `correction-evidence`; bulk approve otomatis mematerialisasi absensi `2026-12-21` (`08:00–17:00`). |
| **2** | Cuti & Buku Besar — Kebijakan, Accrual (`2026-01`), Guard Saldo 0, Deduksi `12 → 11` | **PASS w/ P2** | Saldo 0 ditolak bersih; accrual `+12` → ESS ajukan `Cuti Tahunan` `2026-12-29` → live badge sidebar `0→1→0` → DB `leave_balance_ledger` & CSV tepat `12 − 1 = 11`. Catatan Clean Slate `leave_policy_eligibilities = 0` (`BUG-P2-04`). |
| **2** | Lembur & Monitoring Approval SLA (MTTA, Bottleneck, Export CSV/XLSX) | **PASS** | Bulk approve lembur `2026-12-22` (`2 jam`); `MTTA: 0,0 jam (Dari 3 instance diputuskan)`; unduhan `monitoring-sla-persetujuan-2026-12-27.csv/.xlsx` PASS. |
| **2** | Payroll — Komponen Gaji, Preset Kustom 1-Klik & Bulk Assign (`ENG`) | **PASS w/ P2** | Guard select kosong awal PASS; preset `Tunjangan Jabatan` (`+1.500.000` taxable/BPJS) & `Potongan Kasbon` (`-400.000` 1 bulan) bulk-assigned (`Ditambahkan: 3` masing-masing). |
| **2** | Payroll — Generate Draft `2026-11` dengan Karyawan Nonaktif di Tengah Periode | **FAIL (P0)** | Terblokir HTTP 400 dengan pesan generik `"karyawan aktif"` yang menyembunyikan identitas karyawan nonaktif `E2E-003` (`BUG-P0-01`). |
| **2** | Payroll — Prorata, PPh 21 TER, BPJS, Anti-Timpa, Finalize Lock, Mark Paid, PDF Admin & ESS | **PASS** | Total Gross `Rp25.710.000`, Net `Rp22.888.684`, Statutory `Rp1.621.316`; `E2E-002` prorata tepat `21/30 (70%)`; `Potongan Kasbon` tidak tertimpa; tombol Finalisasi terkunci selama hitung statutory; edit terkunci pasca final; PDF preview (`ESC` + portal) & download PASS di Admin & Mobile ESS `390×844`. |
| **3** | Dashboard — `TodayAttendanceExceptionPanel` (4 Tab, Default, Search) | **PASS** | Default tab `Belum Hadir (2)`, `Terlambat (1)`, `Sedang Izin/Cuti (0)`, `Sudah Hadir (1)`; pencarian `"Budi"` memfilter tepat. |
| **3** | Dashboard — Rekonsiliasi Headcount & Drill-Down 4 KPI `MetricCard` | **FAIL (P1)** | KPI `Individu unik aktif = 4` bertentangan dengan `3` karyawan aktif (`BUG-P1-06`); klik KPI `Hadir hari ini (1)` menuju `?status=present` menghasilkan 0 baris (`BUG-P1-05`). |
| **3** | Analitik & Laporan — ETL Refresh, Cross-Filter, MoM, Top 5 Risk, Rasio Lembur, Radar Kontrak | **PASS** | `60` fakta / `30 ms`; klik batang departemen → chip `Filter departemen: Engineering` → reset bersih; 5/5 tab `0` overflow; Radar Kontrak menampilkan `E2E-001` (H-16 Probation) & `E2E-002` (H-29 Kontrak); Gross/Net payroll final cocok 100% dengan DB. |
| **3** | Dashboard Grup — Horizontal Bar Chart + Target SLA 95% + Multi-Currency | **PASS** | `2` chart aktif, garis SLA `95%`, `PI-HQ` (`IDR`) & `PI-E2E-2` (`SGD`) terpisah tanpa penggabungan kurs, `Total Karyawan Aktif: 4 (Dari 5)`. |
| **3** | Katalog 13 Template Laporan (`/admin/data` — 0-Row & Dengan Data) | **PASS** | **13/13** diuji 0-row (ramah tanpa crash) & dengan data (`2026-11-01..2027-02-28`): **12/13** menghasilkan Preview + CSV + XLSX + PDF + `report_export_logs`; `employee_movements` 0 baris sesuai kondisi uji. `0` kebocoran privasi pada 22 file CSV. |
| **4** | Persistent Sidebar, Mini-Rail, `Ctrl+K`, `<select>` & Settings 3-Kolom | **PASS** | DOM `<aside>` identik, scroll `250.4 → 250.4`, Mini-Rail `248px ↔ 72px`, `Ctrl+K` → `"gaji"` cocok `"Payroll & Pajak"`, `<select>` = `40px` + chevron, 9/9 label Settings 1 baris. |
| **4** | Responsivitas 3 Viewport (`1440×900`, `1280×800`, Mobile ESS `390×844`) | **PASS** | `0` horizontal overflow pada **21/21** rute Admin (`1440×900` & `1280×800`) dan **9/9** rute Mobile ESS (`390×844`). |
| **4** | Modal/Drawer Portal & Aksesibilitas `Escape` | **PARTIAL (P1)** | Primitif `<Modal>` (`EmployeeAccountModal`, `PayrollConfirmation`, `PDF Preview`) PASS; 24 overlay `role="dialog"` di 16 file masih non-portal & gagal ditutup `Escape` (`BUG-P1-03`). |
| **5** | Negative Testing — Teks Ekstrem, Angka Ekstrem, Double-Click, Network 500/Abort | **PARTIAL (P1)** | Teks ekstrem & Network Abort/HTTP 500 PASS (`0` leak pesan internal, tombol pulih); Double-click submit `EmployeeFormModal` memicu 409 (`BUG-P1-04`); input desimal/negatif di komponen gaji terkalikan 100 (`BUG-P2-03`). |
| **6** | Security, Privacy Scan & Local Build/Unit/Hygiene Gates | **PASS** | Seluruh gate lokal `EXIT 0`; `0` kebocoran di `localStorage`/`sessionStorage`/CSV/console. |

### 2.2 Rekonsiliasi Matematika Payroll & Statutory Periode `2026-11` (Terverifikasi Exact ke DB & CSV)

| Karyawan | Prorata | Gaji Pokok + Tunj. Tetap | Uang Makan | Tunj. Jabatan (Taxable/BPJS) | Gross | PPh 21 TER (Cat A) | BPJS Karyawan (Kes+JHT+JP) | Pot. Kasbon (1 Bln) | Total Potongan | Net | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`E2E-001`** | `30/30` (100%) | Rp9.000.000 | Rp1.000.000 (20 hr) | +Rp1.500.000 | **Rp11.500.000** | Rp479.068 (4,00%) | Rp415.423 | Rp400.000 | Rp1.294.491 | **Rp10.205.509** | `unpaid` |
| **`E2E-002`** | `21/30` (70%) | Rp4.550.000 | Rp560.000 (14 hr) | +Rp1.500.000 | **Rp6.610.000** | Rp86.058 (1,25%) | Rp242.000 | Rp400.000 | Rp728.058 | **Rp5.881.942** | `unpaid` |
| **`E2E-CSV1`** | `30/30` (100%) | Rp5.500.000 | Rp600.000 (20 hr) | +Rp1.500.000 | **Rp7.600.000** | Rp118.767 (1,50%) | Rp280.000 | Rp400.000 | Rp798.767 | **Rp6.801.233** | `paid` |
| **TOTAL** | — | Rp19.050.000 | Rp2.160.000 | Rp4.500.000 | **Rp25.710.000** | Rp683.893 | Rp937.423 | Rp1.200.000 | **Rp2.821.316** | **Rp22.888.684** | — |

### 2.3 Matriks Uji 13/13 Template Laporan Ekspor (`/admin/data`)

| # | `report_type` | 0-Row Clean Slate | Dengan Data (`2026-11-01..2027-02-28`) | Format Teruji & Tercatat di `report_export_logs` | Privacy Scan CSV |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `employees` | PASS (alert ramah) | **4 baris** | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 2 | `employee_movements` | PASS (alert ramah) | 0 baris (tanpa mutasi di skenario) | `preview` (alert ramah) | N/A |
| 3 | `contract_expiry` *(v2.5.0)* | PASS (alert ramah) | **2 baris** (`E2E-001` H-16, `E2E-002` H-29) | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 4 | `attendance_daily` | PASS (alert ramah) | **60 baris** | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran *(lihat `BUG-P2-07`)* |
| 5 | `attendance_summary` | PASS (alert ramah) | **3 baris** | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 6 | `daily_attendance_exceptions` *(v2.5.0)* | PASS (alert ramah) | **63 baris** | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 7 | `leave_summary` | PASS (alert ramah) | **3 baris** | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 8 | `leave_balance` | PASS (alert ramah) | **1 baris** (`granted:12, used:1, remaining:11`) | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 9 | `overtime_summary` | PASS (alert ramah) | **1 baris** | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 10 | `payroll_final` | PASS (alert ramah) | **3 baris** (exact match DB) | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 11 | `payroll_by_department` | PASS (alert ramah) | **1 baris** (`Engineering`) | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 12 | `executive_summary` | PASS (5 dept) | **5 baris** | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |
| 13 | `group_performance` | PASS (1 entitas) | **2 baris** (`PI-HQ` IDR + `PI-E2E-2` SGD) | `preview`, `csv`, `xlsx`, `pdf` | `0` kebocoran |

---

## 3. Daftar Temuan Bug & Cacat (Prioritas P0 / P1 / P2)

### Prioritas P0 — Kritis / Blocker Operasional

#### `BUG-P0-01` — Generate Payroll Terblokir Permanen Tanpa Identitas Karyawan Ketika Ada Karyawan Nonaktif di Tengah Periode
- **Severity:** **P0 (Blocker Operasional)**
- **Modul / Rute / File:** `/admin/payroll` · `supabase/migrations/0037_v23_enterprise_ux_and_custom_payroll.sql` (L522–L534) · `src/lib/friendlyErrors.ts` (L89–L90) · `src/features/payroll/components/SalaryComponentsTab.tsx` (L140–L154)
- **Langkah Reproduksi:**
  1. Buat 4 karyawan di `PI-HQ` (`hire_date <= 2026-11-30`), lalu nonaktifkan 1 karyawan (`E2E-003`) di bulan Desember (`end_date = 2026-12-27`, `status = 'inactive'`).
  2. Lengkapi komponen gaji untuk seluruh 3 karyawan aktif (`E2E-001`, `E2E-002`, `E2E-CSV1`) pada tab `Komponen gaji`.
  3. Klik `Generate draft payroll` untuk periode `2026-11`.
- **Hasil Aktual vs Ekspektasi:**
  - *Aktual:* RPC mengembalikan HTTP 400 `MISSING_SALARY: E2E-003 (...)`, lalu `friendlyErrors.ts` menelan daftar karyawan dan menampilkan pesan menyesatkan: `"Komponen gaji belum lengkap untuk seluruh karyawan aktif. Lengkapi gaji pokok di tab Komponen Gaji terlebih dahulu."` Pada dropdown `Komponen gaji`, tidak ada indikator `(Nonaktif)` maupun penanda siapa yang belum punya komponen gaji.
  - *Ekspektasi:* Pesan error wajib mencantumkan kode & nama karyawan spesifik yang belum memiliki komponen gaji pada periode tersebut (termasuk karyawan nonaktif yang masih aktif selama periode berjalan), serta dropdown/daftar `Komponen gaji` menandai status `(Nonaktif)` dan menyorot karyawan yang belum lengkap.
- **Akar Penyebab & Perbaikan Konkret:**
  1. Di `src/lib/friendlyErrors.ts` (L89–L90), ekstrak detail daftar karyawan sesudah `MISSING_SALARY:` dan tampilkan: `"Komponen gaji belum lengkap untuk karyawan yang aktif pada periode tersebut: <daftar karyawan>. Lengkapi di tab Komponen Gaji terlebih dahulu."`
  2. Di `src/features/payroll/components/SalaryComponentsTab.tsx` (L148–L151), tambahkan penanda `(Nonaktif)` pada `<option>` untuk `emp.status === 'inactive'` dan tampilkan daftar karyawan yang belum memiliki komponen gaji.

---

### Prioritas P1 — Tinggi / Cacat Fungsional & Integritas Data

#### `BUG-P1-01` — Akun `company_admin` Hasil Provision/Promote Mendarat ke `/employee/dashboard` Pasca Login
- **Severity:** **P1**
- **Modul / Rute / File:** `/login` · `src/features/auth/LoginPage.tsx` (L194–L235) · `supabase/functions/admin-account-lifecycle/index.ts` (L718–L721, L978)
- **Langkah Reproduksi:** Promosikan `E2E-002` dari `Karyawan` menjadi `Admin Perusahaan` (`company_admin`) lewat `Kelola Akun`, lalu login dengan akun tersebut.
- **Hasil Aktual vs Ekspektasi:**
  - *Aktual:* Login mengarahkan ke `/employee/dashboard` (`budiAdminLanded: "/employee/dashboard"`), walaupun akses manual ke `/admin/employees` berhasil dengan izin `company_admin`.
  - *Ekspektasi:* Pengguna yang memiliki peran admin RBAC (`company_admin`, `group_admin`, `super_admin`) atau izin portal admin diarahkan otomatis ke `/admin/dashboard` setelah login.
- **Akar Penyebab & Perbaikan Konkret:** Edge Function menjaga `profiles.role = 'employee'` untuk akun yang tertaut ke `employees`, sedangkan `LoginPage.tsx` hanya memeriksa `context.role === 'admin'`. Ubah kondisi redirect pasca login agar memeriksa peran efektif RBAC / akses portal admin.

#### `BUG-P1-02` — `admin_upsert_employee` & `admin_set_employee_status` Tidak Menyinkronkan `end_date` / `status` ke `public.employee_contracts`
- **Severity:** **P1**
- **Modul / Rute / File:** `/admin/employees` · RPC `admin_set_employee_status` & `admin_upsert_employee` (migrasi `0014`/`0019`/`0030`)
- **Langkah Reproduksi:**
  1. Ubah `end_date` karyawan `E2E-002` menjadi `2027-01-25` melalui formulir Edit Karyawan.
  2. Nonaktifkan karyawan `E2E-003` melalui aksi `Nonaktifkan`.
- **Hasil Aktual vs Ekspektasi:**
  - *Aktual:* `employees.status = 'inactive'` dan `employees.end_date = '2026-12-27'`, namun `employee_contracts` (`CTR-E2E-003-01`) tetap `status = 'active'` dengan `valid_to = NULL`. Untuk `E2E-002`, `CTR-E2E-002-01.valid_to` juga tetap `NULL` sehingga laporan `contract_expiry` menampilkan `contract_number = —`.
  - *Ekspektasi:* Menonaktifkan karyawan wajib menutup kontrak aktifnya (`status = 'terminated'` / `'ended'`, `valid_to = COALESCE(end_date, today)`), dan pembaruan `end_date` pada karyawan kontrak/probation menyinkronkan `valid_to` kontrak aktif terbaru.
- **Akar Penyebab & Perbaikan Konkret:** Tambahkan sinkronisasi `public.employee_contracts` dalam migrasi aditif berikutnya (`0038`) pada RPC `admin_set_employee_status` dan `admin_upsert_employee`.

#### `BUG-P1-03` — 24 Overlay `role="dialog"` Non-Portal di 16 File Fitur Tidak Memakai `<Modal>` (Tanpa Portal, `Escape`, Focus Trap)
- **Severity:** **P1 (Aksesibilitas & Stacking Context)**
- **Modul / Rute / File:** Diverifikasi live pada `/admin/leave-management` (`lmModalIsPortal: false, lmModalEscClosed: false`), `/admin/attendance-corrections` (`corrDrawerIsPortal: false, corrDrawerEscClosed: false`), dan `/admin/approval-monitoring` (`monLinimasaIsPortal: false, monLinimasaEscClosed: false`).  
  Daftar lengkap 16 file (24 instance):
  1. `src/features/approvals/AdminApprovalMonitoringPage.tsx` (L679, L748)
  2. `src/features/attendance/AdminAttendanceCorrectionsPage.tsx` (L577)
  3. `src/features/attendance/AdminAttendancePage.tsx` (L381)
  4. `src/features/documents/AdminDocumentsPage.tsx` (L335)
  5. `src/features/integrations/AdminIntegrationsPage.tsx` (L974)
  6. `src/features/leaves/AdminLeavesPage.tsx` (L728)
  7. `src/features/approvals/components/DelegatedApprovalModals.tsx` (L54, L104)
  8. `src/features/leaves/components/EmployeeAssignmentsPanel.tsx` (L219)
  9. `src/features/data-management/components/EtlPipelineTab.tsx` (L294, L334)
  10. `src/features/leaves/components/LeavePoliciesPanel.tsx` (L272, L334)
  11. `src/features/leaves/components/LeaveTypesPanel.tsx` (L245)
  12. `src/components/common/NotificationBell.tsx` (L126)
  13. `src/features/overtime/components/OvertimeApprovalPanel.tsx` (L440)
  14. `src/features/payroll/components/PayrollConfirmationModals.tsx` (L99, L133, L168)
  15. `src/features/workforce/components/ScheduleCalendar.tsx` (L271)
  16. `src/features/workforce/components/ShiftForm.tsx` (L80) & `src/features/workforce/components/ShiftTemplateManager.tsx` (L299, L406)
- **Hasil Aktual vs Ekspektasi:**
  - *Aktual:* Overlay dirender di dalam `<main>` (bukan `document.body`) dan menekan `Escape` tidak menutup dialog.
  - *Ekspektasi:* Seluruh dialog modal/drawer wajib menggunakan primitif `src/components/ui/modal.tsx` (`createPortal(..., document.body)`, dukungan tombol `Escape`, penutupan backdrop, dan *focus trap*).
- **Perbaikan Konkret:** Migrasikan ke-24 overlay di 16 file tersebut ke `<Modal>` (tambahkan prop opsional `variant="drawer"` bila diperlukan untuk slide-over).

#### `BUG-P1-04` — Race Condition Double-Click pada Simpan `EmployeeFormModal` Memicu HTTP 409 Palsu
- **Severity:** **P1**
- **Modul / Rute / File:** `/admin/employees` · `src/features/employees/components/EmployeeFormModal.tsx` (L148)
- **Langkah Reproduksi:** Isi form `Tambah Karyawan` baru (`E2E-002`), lalu klik ganda cepat (`dblclick()`) pada tombol `Simpan`.
- **Hasil Aktual vs Ekspektasi:**
  - *Aktual:* Dua request `admin_upsert_employee` terkirim bersamaan sebelum re-render React mendisable tombol; request #1 berhasil membuat karyawan, request #2 gagal HTTP 409 (`23505`) dan menahan modal tetap terbuka dengan error `"Kode karyawan atau tautan akun sudah digunakan."` padahal data sudah tersimpan.
  - *Ekspektasi:* Klik kedua dalam jendela submisi langsung diabaikan secara sinkron.
- **Perbaikan Konkret:** Tambahkan `const submittingRef = React.useRef(false);` di awal `handleSaveEmployee` (`if (submittingRef.current) return; submittingRef.current = true;` dan reset di `finally`), lalu terapkan pola guard sinkron yang sama pada seluruh form submit kritikal.

#### `BUG-P1-05` — Drill-Down KPI `Hadir hari ini` di Dashboard Menampilkan 0 Baris Saat Karyawan Hadir Berstatus Terlambat/Belum Lengkap
- **Severity:** **P1 (BI Drill-Down Mismatch)**
- **Modul / Rute / File:** `/admin/dashboard` → `/admin/attendance` · `src/features/dashboard/AdminDashboardPage.tsx` (L232–L240)
- **Langkah Reproduksi:** Catat 1 check-in terlambat hari ini (`E2E-001`, `late_minutes = 401`). Pada `/admin/dashboard`, KPI `Hadir hari ini` menampilkan **`1`**. Klik kartu KPI tersebut.
- **Hasil Aktual vs Ekspektasi:**
  - *Aktual:* Mengarah ke `/admin/attendance?date=2026-12-27&status=present`, yang menyaring status ketat ke `"Hadir tepat waktu"` (`status = 'present'`), sehingga tabel menampilkan **`0` baris** (`"Belum ada catatan absensi yang cocok dengan filter ini."`).
  - *Ekspektasi:* Mengklik KPI `Hadir hari ini (1)` menampilkan seluruh karyawan yang tercatat check-in pada tanggal tersebut (`present`, `late`, dan `incomplete`), yakni 1 baris `E2E-001`.
- **Perbaikan Konkret:** Ubah `to={`/admin/attendance?date=${todayLocal}&status=present`}` di `src/features/dashboard/AdminDashboardPage.tsx` (L238) menjadi `to={`/admin/attendance?date=${todayLocal}`}`.

#### `BUG-P1-06` — Kontradiksi Headcount Aktif pada Halaman `/admin/dashboard` (`4` vs `3`)
- **Severity:** **P1 (BI Cross-Page Reconciliation Mismatch)**
- **Modul / Rute / File:** `/admin/dashboard` · `src/features/dashboard/AdminDashboardPage.tsx` (L190–L265)
- **Langkah Reproduksi:** Miliki 3 karyawan `active` + 1 karyawan `inactive` (`E2E-003` yang baru dinonaktifkan via UI). Buka `/admin/dashboard`.
- **Hasil Aktual vs Ekspektasi:**
  - *Aktual:* Di satu layar yang sama: banner atas tertulis `"Hari ini · 1 dari 4 karyawan tercatat hadir"`, KPI #1 tertulis `"Individu unik aktif: 4 · Total kontrak aktif: 4"`, dan `GroupHeadcountTable` menampilkan `PI-HQ: 4`, **padahal tepat di bawahnya** `TodayAttendanceExceptionPanel` menampilkan `Belum Hadir: 2` + `Sudah Hadir: 1` = **`3`**, dan `/admin/analytics` serta `/admin/group-dashboard` menampilkan **`3`** karyawan aktif di `PI-HQ`.
  - *Ekspektasi:* Seluruh angka karyawan aktif pada banner, KPI #1, `GroupHeadcountTable`, `TodayAttendanceExceptionPanel`, dan `/admin/analytics` harus 100% konsisten (`3`).
- **Akar Penyebab & Perbaikan Konkret:** Efek berantai `BUG-P1-02` (`employee_contracts.status` tetap `'active'` saat karyawan dinonaktifkan) + `AdminDashboardPage` memakai agregat berbasis kontrak untuk banner/KPI #1 sementara `TodayAttendanceExceptionPanel` memakai `employees.status = 'active'`. Perbaiki `BUG-P1-02` sekaligus tambahkan filter `e.status = 'active'` pada RPC/view rekonsiliasi headcount aktif.

---

### Prioritas P2 — Sedang / Poles UX, Copy & Konsistensi

| ID | Modul / File | Temuan & Rekomendasi Perbaikan |
| :--- | :--- | :--- |
| **`BUG-P2-01`** | `src/features/payroll/components/SalaryComponentsTab.tsx` (L34), `src/features/payroll/components/PayrollPeriodsTab.tsx` (L76) | State bulan default masih hardcoded `'2026-11'`. Ganti ke helper bulan dinamis berbasis `activeTimezone` (konsisten dengan `CustomPayrollComponentsTab.tsx`). |
| **`BUG-P2-02`** | RPC koreksi absensi, `EmployeeLeaveBalancesTab`, `src/features/leaves/AdminLeaveManagementPage.tsx` (L33–L42) | Token enum mentah DB muncul di UI (`missing_checkin`, `both_times`, `upfront_annual`) dan 4 label tab masih campuran Inggris/jargon (`Accrual`, `Carry-Forward & Expiry`, `Penyesuaian & Reversal`, `Resolusi Legacy`). Petakan seluruh enum & label tab ke Bahasa Indonesia yang ramah pengguna. |
| **`BUG-P2-03`** | `src/features/payroll/components/SalaryComponentsTab.tsx` (L167) (`formatThousandInput`) | Memasukkan angka desimal `8000000.55` menghapus titik dan diam-diam menjadikannya `800.000.055` (×100); angka negatif `-5000000` diam-diam berubah menjadi `5.000.000`. Tolak karakter desimal/negatif dengan pesan validasi eksplisit. |
| **`BUG-P2-04`** | Clean Slate seed / `leave_policy_eligibilities` | `Kebijakan Cuti Tahunan Standar` bawaan memiliki `0` baris `leave_policy_eligibilities`, sehingga penugasan kebijakan cuti pada tenant baru gagal dengan `"Karyawan belum memenuhi syarat masa kerja atau kelayakan kebijakan"`. Seed 1 aturan kelayakan default atau izinkan penugasan bila aturan kelayakan kosong. |
| **`BUG-P2-05`** | `src/app/layouts/navigationConfig.ts` / `src/app/layouts/AppShell.tsx` | 2 tautan sidebar memiliki teks `sr-only` legacy yang dibaca ganda oleh pembaca layar (`"Monitoring PersetujuanMonitoring Approval"` dan `"Hak AksesKontrol akses"`). Hapus alias `sr-only` redundan. |
| **`BUG-P2-06`** | `src/features/payroll/AdminPayrollPage.tsx` (L281), `src/features/analytics/AdminAnalyticsPage.tsx` | Subjudul KPI `Total potongan` masih tertulis `"Potongan simulasi manual"`, padahal nominalnya (`Rp2.821.316`) sudah mencakup PPh 21 TER, BPJS, potongan kustom, dan potongan manual. Ubah menjadi `"Statutory, komponen kustom & manual"`. |
| **`BUG-P2-07`** | `get_hr_report('attendance_daily')` / `src/features/data-management/components/reportCatalog.ts` | Header kolom CSV `laporan-absensi-harian-*.csv` masih memakai kunci `check_in_wita` dan `check_out_wita` untuk semua entitas termasuk zona waktu non-WITA (`Asia/Singapore`). Ubah ke `check_in_local` / `check_out_local` (konsisten dengan laporan `daily_attendance_exceptions`). |
| **`BUG-P2-08`** | `src/features/leaves/AdminLeavesPage.tsx` | Bulk approve menampilkan dua banner status sekaligus (`"1 dari 1 pengajuan izin berhasil disetujui."` dan `"1 dari 1 pengajuan izin & cuti berhasil diproses."`). Konsolidasikan menjadi 1 ringkasan tunggal. |

---

## 4. Log Verifikasi Teknis & Hygiene

### 4.1 Local Read-Only Quality Gates (Branch `main` @ `acaa2f3`)

| Pemeriksaan | Perintah | Hasil |
| :--- | :--- | :--- |
| TypeScript Check | `npm run typecheck` | **PASS (`EXIT 0`)** |
| ESLint | `npm run lint` | **PASS (`EXIT 0`, 0 errors / 0 warnings)** |
| Unit & Regression Tests | `npm test` (Vitest) | **PASS (`EXIT 0`, 63/63 files · 263/263 tests)** |
| Production Build | `npm run build` | **PASS (`EXIT 0`)** |
| Entry Bundle Size | `dist/assets/index-BS-yJ0_e.js` | **364.34 kB** (`355.8 KiB`, gzip `113.15 kB` — `< 500 kB`) |
| Theme & Code Hygiene Lock | Scan `src/` & `dist/` | `HEX_FEAT=0`, `HEX_COMP=0`, `HEX_LAYOUT=0`, `AK_SRC=0`, `AK_DIST=0`, `ALERT_HITS=0` |

### 4.2 Log Console, React Warning & Network Errors Selama Seluruh Sesi E2E Live
- **Page Exceptions (`pageerror`):** `0` pada seluruh 21 rute Admin (`1440×900` & `1280×800`) dan 9 rute ESS Mobile (`390×844`).
- **React Warnings:** `0`.
- **Unexpected HTTP `>= 400` di Alur Normal:** `0` pada seluruh sweep 0-data, multi-company, live attendance, payroll compute/finalize/paid, BI analytics, dan 13 template ekspor.
- **HTTP `>= 400` yang Memang Terjadi (Terdokumentasi):**
  1. `400` pada `/auth/v1/token?grant_type=password` — disengaja saat uji login salah & uji akun tersuspend (**Expected**).
  2. `409` pada `/rest/v1/rpc/admin_upsert_employee` — efek cacat `BUG-P1-04` (double-click submit).
  3. `400` pada `/rest/v1/rpc/generate_payroll` — efek cacat `BUG-P0-01` (`MISSING_SALARY` untuk karyawan nonaktif `E2E-003`).
  4. `net::ERR_FAILED` (`refresh_attendance_facts`) & `500` (`admin_upsert_department`) — disengaja lewat Playwright `page.route` pada Negative Testing Pilar 5 (**Expected**, ditangani ramah tanpa kebocoran pesan internal).

### 4.3 Audit Privasi (Ekspor CSV, Client Storage & Storage Bucket)
- **22 file CSV terunduh** (`13` template + SLA monitoring): `0` koordinat GPS mentah, `0` kolom `latitude`/`longitude`/`nik_demo`/`phone`/`address`, `0` kata sandi sementara, `0` alasan medis sensitif.
- **`localStorage` & `sessionStorage`:** hanya `pi_sidebar_collapsed` dan token sesi auth Supabase resmi (`0` kebocoran kata sandi sementara, PII, GPS, atau `service_role`).
- **Private Storage Buckets:** selfie absensi (`attendance-photos`) dan bukti koreksi (`correction-evidence`) diakses ketat via short-lived signed URLs.

---

## 5. Konfirmasi Auto-Cleanup 100% Clean Slate DB & Git Bersih

### 5.1 Verifikasi Database Supabase (`peopleinsight-hris-v2` / `xucjfatrzsqcbgpzvcen`) — `0 DDL`

| Entitas / Metrik | Pasca Auto-Cleanup | Status |
| :--- | :---: | :---: |
| `auth.users` | **`1`** (`admin@peopleinsight.demo` saja) | **CLEAN** |
| `public.companies` | **`1`** (`PI-HQ` saja; `PI-E2E-2` terhapus bersih) | **CLEAN** |
| `public.employees` / `public.persons` | **`0` / `0`** | **CLEAN** |
| `attendances` / `attendance_daily_facts` / `employee_schedules` | **`0` / `0` / `0`** | **CLEAN** |
| `attendance_correction_requests` / `leave_requests` / `leave_balance_ledger` / `overtime_requests` | **`0` / `0` / `0` / `0`** | **CLEAN** |
| `payroll_periods` / `payroll_records` / `payroll_record_line_items` / `payroll_statutory_breakdowns` | **`0` / `0` / `0` / `0`** | **CLEAN** |
| `payroll_component_definitions` / `employee_custom_payroll_components` / `salary_components` | **`0` / `0` / `0`** | **CLEAN** |
| `report_export_logs` / `etl_runs` / `approval_instances` / `notifications` | **`0` / `0` / `0` / `0`** | **CLEAN** |
| Objek Storage E2E (`fe58562d-2e5a-4af3-a917-bfa8502a1ac8/*`) | **`0`** | **CLEAN** |
| Master Sistem & Referensi (`roles: 6`, `permissions: 25`, `role_permissions: 94`, `statutory_rule_sets: 2`, `pph21_ter_brackets: 125`, `departments PI-HQ: 5`, `leave_types: 3`, `leave_policies: 1`, `office_locations: 1`, `shifts: 1`, `approval_workflows: 4`) | **Utuh 100%** | **VERIFIED** |
| Migrasi DB / RLS Coverage / Edge Function | **`37/37` (`0001–0037`) · `81/81` RLS (`100%`) · `admin-account-lifecycle` v1 `ACTIVE`** | **VERIFIED** |

### 5.2 Verifikasi Git Working Tree Lokal (Sebelum Pembuatan Dokumen Laporan Ini)
- Branch aktif: `main` @ `acaa2f3`
- `git diff --stat`: **kosong (`0` file kode diubah)**

---

## 6. Rencana Aksi Prioritas (`v2.5.1` Bugfix Patch)

1. **Gelombang 1 — Penutupan P0 & Integritas Data Inti (Wajib sebelum Go-Live):**
   - **`BUG-P0-01`:** Tampilkan daftar nama/kode karyawan spesifik dari `MISSING_SALARY` di `src/lib/friendlyErrors.ts`, tambahkan label `(Nonaktif)` dan indikator kelengkapan di `src/features/payroll/components/SalaryComponentsTab.tsx`.
   - **`BUG-P1-02` + `BUG-P1-06`:** Buat migrasi aditif `0038` agar `admin_set_employee_status` & `admin_upsert_employee` menutup/menyelaraskan `employee_contracts.status` & `valid_to`, sekaligus menyelaraskan RPC rekonsiliasi headcount aktif dengan `employees.status = 'active'`.
   - **`BUG-P1-05`:** Ubah link drill-down KPI `Hadir hari ini` di `src/features/dashboard/AdminDashboardPage.tsx` (L238) menjadi `/admin/attendance?date=${todayLocal}` (tanpa `&status=present`).
   - **`BUG-P1-01`:** Perbaiki logika redirect pasca login di `src/features/auth/LoginPage.tsx` agar pengguna berizin `company_admin` langsung mendarat ke `/admin/dashboard`.
2. **Gelombang 2 — Aksesibilitas & Ketahanan Interaksi (P1):**
   - **`BUG-P1-04`:** Tambahkan synchronous `submittingRef` guard pada `src/features/employees/components/EmployeeFormModal.tsx` (dan form submit kritikal lain) untuk menutup celah double-click HTTP 409.
   - **`BUG-P1-03`:** Migrasikan 24 overlay `role="dialog"` di 16 file fitur ke primitif `<Modal>` (`createPortal`, `Escape`, focus trap) + tambah unit test regresi.
3. **Gelombang 3 — Poles UX & Konsistensi Multi-Entity (P2):**
   - Tutup `BUG-P2-01` s.d. `BUG-P2-08` (bulan default dinamis, pemetaan enum & label tab Bahasa Indonesia, validasi desimal/negatif `formatThousandInput`, default eligibility kebijakan cuti Clean Slate, hapus `sr-only` ganda, perbarui teks helper `Total potongan`, ganti kolom `check_in_wita` → `check_in_local`, dan dedup toast bulk approve cuti).
