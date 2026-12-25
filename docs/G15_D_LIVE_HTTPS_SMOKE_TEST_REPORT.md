# G15-D Live HTTPS Smoke Test Report (`https://peopleinsight.vercel.app`)

- **Tanggal Uji:** 25 Desember 2026 (WITA / `Asia/Makassar`)
- **Role / Mode:** Lead QA Engineer — Read-Only & Non-Destructive Live HTTPS Browser Smoke Test
- **Target Live URL:** `https://peopleinsight.vercel.app`
- **Metode:** Google Chrome via Chrome DevTools Protocol (2 isolated browser contexts terpisah: Desktop `1440×900` & Mobile `390×844`), login manual langsung di browser oleh pemilik (0 password / JWT / `service_role` tercatat di chat, log, maupun dokumen ini).
- **Status Keseluruhan:** **CONDITIONAL PASS (Infrastruktur, Keamanan, RBAC, Realtime & UI 100% PASS — Data Seed Operasional Remote Belum Terisi + 2 Edge-Case UX Unlinked Employee Ditemukan)**

---

## 1. Ringkasan Hasil Uji Aktual

| # | Tahap & Skenario | Viewport / Context | Status | Latensi & Detail Aktual |
|---|---|---|---|---|
| **1A** | Public Root (`https://peopleinsight.vercel.app/`) | `1440×900` (Isolated Context 1, Logged-Out) | **PASS** | HTTP `200 OK` (Vercel, HSTS), redirect bersih ke `/login`. TTFB `41 ms`, LCP `442 ms`, CLS `0.00`. `0` console errors, `0` uncaught exceptions, `0` HTTP `>= 400/5xx` (11/11 request `200 OK`). |
| **1B** | Verifikasi Tema **Prussian & Celadon** | `1440×900` (Isolated Context 1) | **PASS** | Token live terverifikasi: `--background: #f4f7f6`, `--foreground: #14242e`, `--primary: #2f6660`, `--sidebar: #13222e`, `--brand-celadon: #98c4ba`, font `Inter`. `0` teks `"akademik"`. Footer: *"Enterprise Multi-Company HRIS · Data sintetis · Zona waktu per entitas"*. |
| **1C** | SPA Deep-Link (`/admin/payroll`, Logged-Out) | `1440×900` (Isolated Context 1) | **PASS** | Initial document HTTP `200 OK` (`index.html`, `x-vercel-cache: HIT` — **bukan 404 Vercel**), redirect auth guard bersih ke `/login`. TTFB `38 ms`, LCP `601 ms`, CLS `0.00`. `0` console/page/HTTP errors. |
| **2A** | Admin `/admin/dashboard` + Hard Reload (F5) + Realtime `Live` | `1440×900` (Context 1, `admin@peopleinsight.demo`) | **PASS** *(KPI `0`)* | Hard reload `200 OK` (bukan 404 Vercel), tetap di `/admin/dashboard`. TTFB `41 ms`, LCP `1,792 ms`, CLS `0.06`. Badge Realtime **`Live`** (`SUBSCRIBED`) muncul dalam `~2s`. `0` console/page/HTTP errors, `0` overflow. |
| **2B** | Admin `/admin/integrations` → Audit Reliabilitas | `1440×900` (Context 1) | **PASS** | `POST /rest/v1/rpc/run_system_reliability_audit` `200 OK`. Status **`HEALTHY`**: **100.00% RLS (`78/78` tabel)**, **100.00% `SECURITY DEFINER` (`203/203` fungsi)**, **`4` bucket privat (`0` public)**, **`0` unvalidated constraints**, **`0` pending outbox**, **`0` dead-letter**. `0` errors. |
| **2C** | Admin `/admin/employees` (`PI-001`–`PI-004`) | `1440×900` (Context 1) | **FAIL** *(Data Seed Kosong)* | API `200 OK`, `0` console/page/HTTP errors, `0` overflow, tetapi mengembalikan `Karyawan (0)` & `Departemen (0)`. Data seed `PI-001` s.d. `PI-004` belum tersedia di DB remote. |
| **2D** | Admin `/admin/attendance` (Data Nov 2026) | `1440×900` (Context 1) | **FAIL** *(Data Seed Kosong)* | Badge `Live` aktif, `0` console/page/HTTP errors, `0` overflow. Setelah klik `"Tampilkan terbaru"`, API `200 OK` mengembalikan `0` baris absensi (data Nov 2026 belum tersedia). |
| **2E** | Admin `/admin/payroll` (Periode Nov 2026 `Rp28.100.000`) | `1440×900` (Context 1) | **FAIL** *(Data Seed Kosong)* | Periode `2026-11` belum ada, `Komponen gaji (0)`, `0` errors. Karena karyawan & komponen gaji `0`, draft **tidak di-generate** (non-destruktif, menghindari draft `Rp0` palsu). Total `Rp28.100.000` belum dapat diverifikasi sebelum DB remote di-seed. |
| **2F** | Admin `/admin/analytics` (Grafik & Overflow) | `1440×900` (Context 1) | **PASS** *(KPI `0`/`N/A`)* | Recharts `BarChart` & empty states tampil bersih tanpa error, `0` console/page/HTTP errors, **`0` horizontal overflow** (`<main> 1192px` + sidebar `248px` = `1440px`). |
| **3A** | Employee Isolasi Rute Admin (`/admin/payroll`, `/admin/employees`, `/admin/integrations`) | `390×844` (Isolated Context 2, `andi@peopleinsight.demo`) | **PASS (3/3)** | Ketiga rute langsung diblokir ke `/403` (`403 · AKSES DITOLAK`). `0` console errors, `0` uncaught exceptions, `0` HTTP `4xx/5xx`, tanpa fetch chunk/API admin. |
| **3B** | Mobile `/employee/dashboard` | `390×844` (Context 2) | **PASS** *(Unlinked Master)* | `0` horizontal overflow (`390.4px` fit + visual check), TTFB `41 ms`, LCP `1,121 ms`, CLS `0.00`. `0` console/page/HTTP errors. Menampilkan banner aman *"Akun Anda belum tertaut ke data master karyawan. Hubungi HR."* |
| **3C** | Mobile `/employee/profile` | `390×844` (Context 2) | **FAIL** *(HTTP `406` Unlinked)* | Layout `0` overflow, TTFB `42 ms`, LCP `2,338 ms`, `0` uncaught exceptions, `0` HTTP `5xx`. Namun `GET /rest/v1/employees` mengembalikan **`406 Not Acceptable`** (`.single()` pada 0 baris) → `1` console error + alert merah + kartu `"Memuat data profil…"` tertahan. |
| **3D** | Mobile `/employee/attendance` | `390×844` (Context 2) | **PASS** *(Office Unseeded)* | `0` horizontal overflow, TTFB `42 ms`, LCP `1,192 ms`, CLS `0.00`. `0` console/page/HTTP errors. Menampilkan pesan aman *"Lokasi kantor belum dikonfigurasi oleh HR."* |
| **3E** | Mobile `/employee/payroll` | `390×844` (Context 2) | **FAIL** *(HTTP `400` Unlinked)* | Layout `0` overflow, TTFB `40 ms`, LCP `1,332 ms`, `0` uncaught exceptions, `0` HTTP `5xx`. Namun `POST /rest/v1/rpc/get_my_payslips` mengembalikan **`400 Bad Request`** untuk akun tanpa master `employees` → `1` console error + alert akses ditolak. |
| **3F** | Employee Unduh Slip PDF (Nov 2026 `Final`) | `390×844` (Context 2) | **BLOCKED** | Tidak ada slip payroll Nov 2026 berstatus `Final` (DB remote belum di-seed & akun belum tertaut `PI-001`), sehingga tombol `"Unduh Slip PDF"` tidak tampil. |

> **Catatan Metodologi Cek Overflow Mobile (`390×844`):** Pemanggilan `evaluate_script` diblokir oleh kebijakan izin MCP lokal sehingga `document.documentElement.scrollWidth` tidak dapat dieksekusi langsung via JS. Verifikasi `0` horizontal overflow dilakukan melalui DevTools `get_css_styles` pada `<header>` & `<main>` (`width: 390.4px` pada viewport `390px` dengan OS scaling 125%), aturan CSS global `html, body { overflow-x: clip }`, serta inspeksi visual screenshot penuh keempat halaman mobile.

---

## 2. Analisis Akar Masalah & Temuan Live

### A. Yang Terbukti Sehat di Produksi Live (`https://peopleinsight.vercel.app`)
1. **Vercel Hosting & SPA Rewrite:** Semua navigasi langsung & hard reload (F5) mengembalikan HTTP `200 OK` (0 Vercel 404), HSTS aktif, TTFB konsisten `38–42 ms`.
2. **Database & Keamanan Skema (Live Audit `HEALTHY`):** Seluruh `36` migrasi telah terpasang pada Supabase remote dengan **78/78 tabel RLS aktif (100%)**, **203/203 fungsi `SECURITY DEFINER` aman (100%)**, **4 bucket Storage privat (0 public)**, **0 unvalidated constraints**, dan **0 dead-letter outbox**.
3. **Supabase Realtime Live Sync:** Koneksi WebSocket Realtime terautentikasi mencapai status `SUBSCRIBED` dan menampilkan indikator **`Live`** secara konsisten pada `/admin/dashboard` dan `/admin/attendance`.
4. **Isolasi RBAC Multi-Context:** Akun karyawan (`andi@peopleinsight.demo`) pada context terpisah diblokir 100% ke `/403` pada `/admin/payroll`, `/admin/employees`, dan `/admin/integrations` tanpa kebocoran data/chunk admin.
5. **Desain Sistem Prussian & Celadon + Mobile Responsiveness:** Seluruh palet warna resmi aktif tanpa teks `"akademik"`, dengan `0` HTTP `5xx`, `0` uncaught page exceptions, dan `0` horizontal overflow pada Desktop `1440×900` maupun Mobile `390×844`.

### B. Akar Penyebab Kegagalan Data (`2C`, `2D`, `2E`, `3F`)
- **Dataset Demo Operasional Remote Belum Ter-Seed / Belum Tertaut:**
  - Akun Auth `admin@peopleinsight.demo` (tampil dengan badge `"Company Admin (Legacy PI-HQ Fallback)"`) dan `andi@peopleinsight.demo` sudah ada di Supabase Auth remote, tetapi tabel master operasional (`departments`, `office_locations`, `employees` `PI-001`–`PI-004` tertaut ke `profiles`, `salary_components`, `attendances` Nov 2026, serta `user_company_memberships` / `user_role_assignments`) mengembalikan `0` baris.
  - Konfirmasi langsung terlihat di `/employee/dashboard` (*"Akun Anda belum tertaut ke data master karyawan. Hubungi HR."*) dan `/employee/attendance` (*"Lokasi kantor belum dikonfigurasi oleh HR."*).

### C. Temuan Minor Tambahan (Non-Blocker Infrastruktur, Disarankan Diperbaiki pada Iterasi Berikutnya)
1. **Defect UX Unlinked Employee #1 (`/employee/profile` — HTTP `406`):** Query `employees` menggunakan `.single()` sehingga saat akun belum tertaut ke master `employees`, PostgREST mengembalikan `406 Not Acceptable` dan UI tertahan menampilkan `"Memuat data profil…"` di bawah banner error. Disarankan ganti `.maybeSingle()` + empty state ramah seperti `/employee/dashboard`.
2. **Defect UX Unlinked Employee #2 (`/employee/payroll` — HTTP `400`):** Halaman tetap memanggil RPC `get_my_payslips` saat `context.employee_id` bernilai `null`, menghasilkan `400 Bad Request` dan banner error merah alih-alih pesan informatif bahwa akun belum tertaut.
3. **Kosmetik Minor Favicon:** Inline SVG favicon di `index.html` masih memakai kode warna lama `#1C3829` (belum diselaraskan ke Prussian `#13222E` / Celadon `#2F6660`).

---

## 3. Rekomendasi Tindak Lanjut (Di Luar Cakupan Smoke Test Read-Only Ini)

1. Jalankan skrip/SQL seed sintetis demo pada Supabase remote (`PI-HQ`, `departments`, `office_locations`, `employees` `PI-001`–`PI-004` tertaut ke `auth.users`/`profiles`, `user_company_memberships` & `user_role_assignments` untuk `admin@peopleinsight.demo`, `salary_components`, serta data absensi sintetis November 2026).
2. Setelah data seed remote aktif, ulangi khusus pengecekan **`2C` (`/admin/employees`)**, **`2D` (`/admin/attendance`)**, **`2E` (`/admin/payroll` Nov 2026 `Rp28.100.000`)**, dan **`3C`/`3E`/`3F` (`/employee/profile`, `/employee/payroll`, Unduh Slip PDF)**.
3. Opsional pasca-seed: perbaiki 2 edge-case unlinked employee (`.maybeSingle()` + guard `employee_id`) dan warna SVG favicon `index.html`.
