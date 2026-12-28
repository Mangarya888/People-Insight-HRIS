# QA Regression Report — PeopleInsight HRIS 2.0 (`v2.1.0` Live HTTPS)

- **Tanggal Uji:** 26 Desember 2026, 19:15 WITA (`+08:00`)
- **Mode:** `/qa-only --regression docs/G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md` (Read-Only Codebase & Non-Destructive Functional Live E2E)
- **Target Live URL:** `https://peopleinsight.vercel.app`
- **Build Live Terverifikasi:** `v2.1.0` (`index-C7GP_jwT.js`, `index-CwLnDTrg.css`)
- **Baseline Regresi:** `docs/G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md` (25 Desember 2026)
- **Metode Eksekusi:** Google Chrome via Chrome DevTools Protocol dengan 2 isolated browser contexts terpisah — **Context 1 (Desktop `1440×900`, `admin@peopleinsight.demo`)** & **Context 2 (Mobile `390×844`, `andi@peopleinsight.demo`)**, login manual oleh pemilik di browser (`0` password, `0` JWT, `0` `service_role`, `0` perubahan kode/migrasi/database).
- **Rekaman Sesi Browser:** `C:/Users/angga/.gemini/antigravity/brain/21354603-95f1-4e16-88b3-0b1e6ff3d407/recording_6.mp4`
- **Verdict Akhir:** **CONDITIONAL PASS** — **`0` P0 Blocker**, **100% regresi baseline (`6/6` item `FAIL`/`BLOCKED` sebelumnya) kini FIXED → PASS**, seluruh Security Headers/CSP, BrandLogo SVG + Payslip PDF v2 emblem, Realtime `Live`, Payroll Nov 2026 (`Rp28.100.000`), Audit Reliabilitas `HEALTHY`, Mobile `390×844` & RBAC `3/3` `/403` lulus; ditemukan **`1` P1** (SPA navigation freeze pasca redirect `/admin/workforce-analytics`), **`1` P2** (DevTools CSP `kEvalViolation` dari probe JIT Zod v4, tertangkap aman tanpa error runtime), dan **`3` P3** polish minor.

---

## 1. Ringkasan Temuan per Severity

| Severity | Jumlah | ID Temuan | Ringkasan |
|---|---:|---|---|
| **P0 (Critical / Blocker)** | **0** | — | Tidak ada blocker. Seluruh 4 `FAIL` + 1 `BLOCKED` + 1 kosmetik favicon dari baseline `G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md` telah teratasi 100%. |
| **P1 (High)** | **1** | `QA-V21-01` | Pasca redirect `/admin/workforce-analytics` → `/admin/analytics?tab=workforce`, klik link sidebar (`Payroll & Pajak`, `Karyawan`) memperbarui URL tetapi `<main>` tertahan di `Analitik & Laporan` sampai `?tab=workforce` dibersihkan via klik tab lain. |
| **P2 (Medium)** | **1** | `QA-V21-02` | Chrome DevTools Issues mencatat 1 `kEvalViolation` CSP (`script-src`, `schemas-BWTiwi9Z.js:0:2052`) dari probe JIT `new Function` internal Zod v4 di bawah CSP ketat `script-src 'self'`. Tertangkap internal (`0` runtime error, `0` fitur rusak). |
| **P3 (Low)** | **3** | `QA-V21-03`, `QA-V21-04`, `QA-V21-05` | (1) Label bottom nav mobile `.text-xs` terkomputasi `10.5px` (akibat `html { font-size: 14px }`), (2) Dropdown `Karyawan` di tab `Revisi Terkontrol` awalnya tampil `"Tidak ada record"` saat `2026-11 (Final)` terpilih, (3) Autofill nit DevTools (`id`/`name` pada beberapa `<select>` topbar/filter). |

---

## 2. Matriks Regresi (Baseline 25 Des 2026 vs Live `v2.1.0` 26 Des 2026)

| ID | Area & Skenario | Baseline (`G15_D`) | Live `v2.1.0` | Bukti Aktual (`v2.1.0`) |
|---|---|---|---|---|
| **1A** | Public Root `/` & `/login` (`1440×900`) | PASS | **PASS** | HTTP `200 OK`, `0` console/page/CSP errors, `10/10` asset `200 OK` (termasuk 3 font Inter `.woff2` self-hosted), `0` overflow. |
| **1B** | Tema **Prussian & Celadon** + `BrandLogo` + Favicon | PASS *(Favicon lama `#1C3829`)* | **PASS (FIXED)** | `BrandLogo` SVG tajam di panel kiri gelap (`#13222E`) & panel form (`#F4F7F6`), favicon inline selaras (`#13222E`/`#2F6660`/`#98C4BA`), `0` teks `"akademik"`. |
| **1C** | SPA Deep-Link (`/admin/payroll`, Logged-Out) | PASS | **PASS** | HTTP `200 OK` (`index.html`, Vercel, bukan 404), redirect bersih ke `/login`. |
| **1D** | **BARU (`v2.1.0`):** Security Headers & CSP (`vercel.json`) | *N/A* | **PASS** *(catatan `QA-V21-02`)* | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`, dan `CSP` aktif penuh; **0 blokir** pada Supabase REST, Realtime `wss://`, font, maupun Blob PDF/CSV. |
| **2A** | Admin `/admin/dashboard` + Hard Reload + Realtime `Live` | PASS *(KPI `0`)* | **PASS** | Hard reload `200 OK`, badge **`Live`** (`SUBSCRIBED`) aktif, `BrandLogo` (`variant="light"`) di sidebar `#13222E`, badge bersih `"Admin Perusahaan"`, grup `SISTEM & PENGATURAN` collapsible default tertutup, `0` jargon internal, `0` overflow. |
| **2B** | Admin `/admin/integrations` → Audit Reliabilitas | PASS | **PASS** | `POST /rpc/run_system_reliability_audit [200]` → **`HEALTHY`**: **`100.00%` RLS (`78/78` tabel)**, **`100.00%` `SECURITY DEFINER` (`203/203` fungsi)**, **`4` bucket privat (`0` public)**, **`0` unvalidated constraints**, **`0 / 0` Outbox / DLQ**. |
| **2C** | Admin `/admin/employees` (`PI-001`–`PI-004`) | **FAIL** *(0 baris)* | **PASS (FIXED)** | Tepat **4 karyawan seed aktif** (`PI-001` Andi Pratama, `PI-002` Siti Rahmawati, `PI-003` Budi Santoso, `PI-004` Dewi Lestari) & **3 departemen** (`Teknologi Informasi`, `Operasional`, `Keuangan & SDM`). Kolom `"Aksi"` tergabung rapi (`Detail` + edit). Modal `Detail` (`CTR-PI-001-01 · Aktif`) menutup bersih dengan `Escape` + focus restore. |
| **2D** | Admin `/admin/attendance` (80 baris Nov 2026 + Filter + `Live`) | **FAIL** *(0 baris)* | **PASS (FIXED)** | Badge **`Live`** aktif. `"Tampilkan terbaru"` memuat tepat **80 baris** (`2 Nov`–`30 Nov 2026`). Filter pencarian `"Andi"` + status `"Terlambat"` → `2` baris (`17 Nov` & `5 Nov`, `15 mnt`); dept `"Operasional"` → `20` baris; `"Reset filter"` memulihkan `80` baris. |
| **2E** | Admin `/admin/payroll` (Nov 2026 `Rp28.100.000` + Guard + PDF + Tab) | **FAIL** *(0 baris)* | **PASS (FIXED)** | Stepper 4 langkah bersih; periode `2026-11` sudah **`Final (immutable)`**: **Gross `Rp28.100.000`** (`4` karyawan), Tunjangan `Rp4.600.000`, Potongan `Rp1.401.229`, **Net `Rp26.698.771`**. Guard `[UX-P0-1]` Komponen Gaji terverifikasi (awal kosong + tombol nonaktif → pilih `PI-001` otomatis isi `7.500.000` / `750.000` / `35.000`). `Pratinjau PDF` Blob `200 OK` (`0` CSP error). `Bank Batch CSV (1)` (`Rp26.698.771`, `SIMULATION_ONLY`). `0` teks `"SG Statutory Sim"` pada entitas `IDR`. *(Lihat nit P3 `QA-V21-04`.)* |
| **2F** | Admin `/admin/analytics` & `/admin/workforce-analytics` | PASS *(KPI `0`)* | **PARTIAL (`QA-V21-01`)** | `h1` `"Analitik & Laporan"`; Tab 1 tampilkan **5 KPI inti** + target SLA (`4` aktif, `95,2%` hadir `Target >= 95%`, `10,0%` telat `Target <= 5%`, `4,8%` alpa `Target <= 2%`, `0` cuti); **"Ringkasan berbasis aturan"** berada **DI ATAS** grafik pertama; tab `Analitik Tenaga Kerja` (`95,2%`, `721,5 jam`) & `ExportDropdown` CSV Blob (`0` CSP error) sukses; redirect `/admin/workforce-analytics` → `/admin/analytics?tab=workforce` jalan (`200`), **namun memicu `QA-V21-01` (P1)** saat klik link sidebar berikutnya. |
| **3A** | Employee Isolasi Rute Admin (`3/3` → `/403`, Mobile `390×844`) | PASS (3/3) | **PASS (3/3)** | `/admin/payroll`, `/admin/employees`, dan `/admin/integrations` seluruhnya langsung diblokir ke `/403` (`403 · AKSES DITOLAK`), `0` admin chunk/API request, `0` console error, `0` HTTP `5xx`. |
| **3B** | Mobile `/employee/dashboard` (`390×844`) | PASS *(Unlinked)* | **PASS** | Terautentikasi sebagai `Andi Pratama (PI-001 · Teknologi Informasi)`. `BrandLogo` (`variant="dark"`) di header mobile, 4 kartu `"Aksi Cepat"` (`min-height: 72px`), tombol CTA `"Absen masuk"` `44px`, `0` overflow (`390.4px`), `0` errors. *(Lihat nit P3 `QA-V21-03`.)* |
| **3C** | Mobile `/employee/profile` (`390×844`) | **FAIL** *(HTTP `406`)* | **PASS (FIXED)** | **`0` HTTP `406`** (seluruh panggilan `200 OK`: `/auth/v1/user`, `/rest/v1/employees`, `/rest/v1/employee_documents`). Biodata + info kepegawaian (`PI-001`, `Software Engineer`, `3 Feb 2025`, `Aktif`) & tab `Dokumen (0)` tampil bersih, `0` overflow. |
| **3D** | Mobile `/employee/attendance` (`390×844`) | PASS *(Office Unseeded)* | **PASS** | Menampilkan `Kantor Pusat Demo (Makassar) · Radius 100 m · Jadwal 08:00–17:00 WITA` (tanpa memicu GPS/kamera). `Riwayat (20)` merender **20 stacked cards mobile** untuk Nov 2026 (`18` Hadir, `2` Terlambat), tabel desktop tersembunyi pada `390px`, `0` horizontal overflow. |
| **3E** | Mobile `/employee/payroll` (`390×844`) | **FAIL** *(HTTP `400`)* | **PASS (FIXED)** | **`0` HTTP `400`** (`POST /rpc/get_my_payslips [200]`, `GET /rest/v1/payroll_statutory_breakdowns [200]`). Slip Nov 2026 (`Final`): Gross **`Rp8.950.000`**, Potongan **`-Rp493.180`** (`PPh 21 TER A 1.75%: -Rp163.180`, `BPJS Kes: -Rp82.500`, `BPJS TK JHT+JP: -Rp247.500`), Net **`Rp8.456.820`**. `0` overflow. |
| **3F** | Mobile Unduh & Pratinjau Slip PDF v2 Nov 2026 (`BrandLogo` Emblem) | **BLOCKED** | **PASS (FIXED)** | `Pratinjau PDF` Blob iframe termuat (`200 OK`, 1/1 halaman, `0` CSP error) dengan **emblem vektor geometris `BrandLogo` tampil tajam** di header Slip PDF v2. `Escape` menutup modal & mengembalikan fokus. Kedua tombol `"Unduh PDF"` dan `"Unduh slip PDF"` berhasil tanpa error. |

---

## 3. Bukti Detail per Fase

### Fase 1 — Public, SPA Deep-Link & Security Headers / CSP (`1440×900`, Unauthenticated)
- **Response Headers Aktual pada `GET https://peopleinsight.vercel.app/admin/payroll` (`HTTP 200 OK`):**
  - `x-frame-options: DENY`
  - `x-content-type-options: nosniff`
  - `referrer-policy: strict-origin-when-cross-origin`
  - `permissions-policy: camera=(self), geolocation=(self), microphone=()`
  - `strict-transport-security: max-age=63072000; includeSubDomains; preload`
  - `content-security-policy: default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https://*.supabase.co; media-src 'self' blob: https://*.supabase.co; connect-src 'self' https://*.supabase.co wss://*.supabase.co blob: data:; frame-src 'self' blob: https://*.supabase.co; worker-src 'self' blob:`
- **Console / Network:** `0` console errors, `0` uncaught exceptions, `0` CSP violations, `10/10` network requests HTTP `200`.
- **Screenshot Bukti:** `C:/Users/angga/.gemini/antigravity/brain/21354603-95f1-4e16-88b3-0b1e6ff3d407/.system_generated/steps/31/media_0.png`

### Fase 2 — Admin Desktop (`1440×900`, `admin@peopleinsight.demo`)
- **Rincian Payroll Nov 2026 (`2026-11`, status `Final (immutable)`):**
  - `PI-001` (Andi Pratama): Gross `Rp8.950.000` | Net `Rp8.456.820`
  - `PI-002` (Siti Rahmawati): Gross `Rp7.835.000` | Net `Rp7.428.640`
  - `PI-003` (Budi Santoso): Gross `Rp7.040.000` | Net `Rp6.688.311`
  - `PI-004` (Dewi Lestari): Gross `Rp4.275.000` | Net `Rp4.125.000`
  - **Total (4 karyawan):** Gross **`Rp28.100.000`**, Tunjangan `Rp4.600.000`, Potongan `Rp1.401.229`, Net **`Rp26.698.771`**
- **Audit Reliabilitas (`/admin/integrations`):** Status **`HEALTHY`** — `78/78` RLS (`100.00%`), `203/203` `SECURITY DEFINER` (`100.00%`), `4` private buckets (`0` public), `0` unvalidated constraints, `0` pending outbox, `0` dead-letter.
- **Screenshot Bukti:**
  - Dashboard: `.../steps/85/media_0.png`
  - Analytics: `.../steps/204/media_0.png`
  - Payroll: `.../steps/266/media_0.png`
  - Integrations Audit: `.../steps/314/media_0.png`

### Fase 3 — Employee Mobile (`390×844`, `andi@peopleinsight.demo` / `PI-001`)
- **Verifikasi Overflow & Touch Target:**
  - *Catatan metodologi:* `evaluate_script` diblokir oleh kebijakan izin MCP lokal sehingga `scrollWidth` tidak dipanggil via JS; verifikasi `0` horizontal overflow dilakukan melalui inspeksi geometri CSS DevTools (`get_css_styles` pada `<main>` & `<header>` tepat `390.4px` dengan `html, body { overflow-x: clip }`) dan tinjauan visual penuh seluruh screenshot mobile.
  - Tombol CTA utama `"Absen masuk"` terverifikasi `height: 44px` (`min-height: 44px`); 4 kartu `"Aksi Cepat"` terverifikasi `min-height: 72px`.
  - Riwayat absensi Nov 2026 (`20` baris) tampil sebagai 20 **stacked cards** mobile dengan tabel desktop tersembunyi.
- **Screenshot Bukti:**
  - Dashboard Mobile: `.../steps/352/media_0.png`
  - Profile Mobile: `.../steps/376/media_0.png`
  - Attendance Mobile (Stacked Cards): `.../steps/432/media_0.png`
  - Payroll Mobile & Pratinjau Slip PDF v2 (`BrandLogo` Emblem): `.../steps/449/media_0.png`, `.../steps/460/media_0.png`
  - RBAC `/403` Block: `.../steps/489/media_0.png`

---

## 4. Register Temuan & Rekomendasi Perbaikan (Di Luar Cakupan `/qa-only`)

### `QA-V21-01` — `[P1 / High]` Navigasi Sidebar Tertahan Setelah Redirect `/admin/workforce-analytics` → `/admin/analytics?tab=workforce`
- **Lokasi Terkait:** `src/app/router.tsx:287-293`, `src/features/analytics/AdminAnalyticsPage.tsx:76-97`
- **Langkah Reproduksi:**
  1. Login sebagai admin (`1440×900`).
  2. Buka langsung `https://peopleinsight.vercel.app/admin/workforce-analytics` → sistem redirect ke `/admin/analytics?tab=workforce` (HTTP `200`, tab `Analitik Tenaga Kerja` aktif).
  3. Klik tautan sidebar **`Payroll & Pajak`** (`/admin/payroll`) atau **`Karyawan`** (`/admin/employees`).
- **Hasil Aktual:** `window.location.pathname` berubah ke `/admin/payroll` / `/admin/employees`, tetapi konten `<main>` tetap membeku di `Analitik & Laporan` (`0` chunk baru diambil, `0` console error).
- **Workaround Terverifikasi:** Klik tab `"Ringkasan & Absensi"` (membersihkan `?tab=workforce` via `setSearchParams`), setelah itu klik tautan sidebar kembali menavigasi halaman secara normal.
- **Hipotesis Akar Masalah & Rekomendasi Fix:** Interaksi `<Navigate to="/admin/analytics?tab=workforce" replace />` di dalam `<Suspense><Routes>` bersama sinkronisasi `useSearchParams` pada `AdminAnalyticsPage.tsx`. Disarankan menambahkan unit/integration test React Router untuk urutan `navigate('/admin/workforce-analytics')` → klik `<Link to="/admin/payroll">` dan memperbaiki sinkronisasi route/tab (mis. mengembalikan komponen wrapper route atau memindahkan `Suspense` ke level elemen route individual agar transisi React Router tidak tertahan).

### `QA-V21-02` — `[P2 / Medium]` DevTools CSP `kEvalViolation` dari Probe JIT Zod v4 (`script-src 'self'`)
- **Lokasi Terkait:** Chunk `schemas-BWTiwi9Z.js:0:2052` (konfigurasi `zod` + `vercel.json` CSP `script-src 'self'`)
- **Hasil Aktual:** Chrome DevTools Issues melaporkan `1` pelanggaran `kEvalViolation` ketika Zod v4 mencoba `new Function(...)` untuk mengecek dukungan JIT. Exception tertangkap aman di internal Zod sehingga **`0` runtime console error** dan **`0` fitur terdampak**.
- **Rekomendasi Fix:** Pertahankan CSP ketat `script-src 'self'` (JANGAN tambahkan `'unsafe-eval'`); aktifkan mode jitless pada Zod (`z.config({ jitless: true })` di bootstrap `src/main.tsx`) agar DevTools Issues bersih `0` CSP issue.

### `QA-V21-03` — `[P3 / Low]` Ukuran Font Bottom Nav Mobile `.text-xs` Terkomputasi `10.5px`
- **Lokasi Terkait:** `src/styles/index.css:117` (`html, body { font-size: 14px }`) & `src/app/layouts/AppShell.tsx` (bottom nav `.text-xs`)
- **Hasil Aktual:** Karena root `html` menetapkan `font-size: 14px`, kelas Tailwind `.text-xs` (`0.75rem`) terkomputasi menjadi `10.5px` alih-alih `12px`.
- **Rekomendasi Fix:** Gunakan `text-[12px]` eksplisit pada label bottom nav mobile di `AppShell.tsx` bila target tipografi ketat `>= 12px` tetap diinginkan.

### `QA-V21-04` — `[P3 / Low]` Dropdown `Karyawan` di Tab `Revisi Terkontrol` Menampilkan `"Tidak ada record"` Awal
- **Lokasi Terkait:** `src/features/payroll/PayrollExpansionPanels.tsx:446-482`
- **Hasil Aktual:** Saat membuka tab `Revisi Terkontrol (0)` pada `/admin/payroll`, `Periode final sumber` sudah memilih `2026-11 (Final)`, tetapi dropdown `Karyawan` awalnya menampilkan `"Tidak ada record"`.
- **Rekomendasi Fix:** Periksa sinkronisasi `sourcePeriodId` & `listPayrollRecordsByPeriod(sourcePeriodId)` saat tab `Revisi Terkontrol` dimount, serta tampilkan indikator loading singkat atau fallback pesan yang akurat hingga record termuat.

### `QA-V21-05` — `[P3 / Low]` DevTools Autofill/Accessibility Nit pada `<select>` Tanpa `id`/`name`
- **Lokasi Terkait:** Topbar company switcher (`Pilih perusahaan aktif`) di `AppShell.tsx` dan beberapa `<select>` filter halaman admin.
- **Hasil Aktual:** Chrome DevTools Issues melaporkan pesan informasional *"A form field element should have an id or name attribute"*.
- **Rekomendasi Fix:** Tambahkan atribut `id` dan `name` deterministik pada `<select>` switcher perusahaan dan filter dropdown.
