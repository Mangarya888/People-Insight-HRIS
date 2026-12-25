# G15-B.2 — Real Chrome Browser E2E & 4-Viewport Visual QA Report

**Proyek:** PeopleInsight Enterprise HRIS 2.0  
**Fase:** MASTER TASK G15-B.2 — Browser E2E & Responsive Visual QA  
**Tanggal:** 20 Desember 2026  
**Browser:** Google Chrome `159.0.8154.112` (Headless CDP, `127.0.0.1:9222`, profil terisolasi bersih)  
**Target Aplikasi:** Vite `--mode test` (`http://127.0.0.1:5173`) → Local Supabase (`http://127.0.0.1:54321`)  
**Kebersihan Runtime:** `externalReqs = 0` · `httpErrors (>=400) = 0` · `consoleErrors = 0` · `pageExceptions = 0` · `PORT_5173_LISTEN = False` · `PORT_9222_LISTEN = False`

---

## 1. Ringkasan 7 Skenario Browser E2E (`23/23 PASS BROWSER E2E`)

| Journey | Persona | Halaman & Alur yang Diuji Nyata di Chrome `159.0.8154.112` | Assertions | Status |
| :--- | :--- | :--- | :---: | :---: |
| **J1** | `P1` (HR Admin `PI-HQ`) | `/admin/analytics`: Verifikasi `Departemen` label `display=block` (`DEF-G15B2-05`); 4 tab (`Ringkasan & Absensi`, `Karyawan & Organisasi`, `Cuti & Lembur`, `Payroll Final (IDR)` menampilkan `Rp28.250.000` net / `Rp28.350.000` gross); tangkapan 4 viewport (`1440/1280/768/390px`). | `J1_1`–`J1_5` (`5/5`) | **PASS BROWSER E2E** |
| **J2** | `P1` (HR Admin `PI-HQ`) | `/admin/data`: Tab `Pipeline ETL` KPI cards + `Mode eksekusi = Full Refresh` → muncul dialog `Konfirmasi Full Refresh ETL` → eksekusi live PostgreSQL; tab `Laporan CSV / XLSX / PDF` → `Pratinjau` terpaginasi `payroll_final` → **unduhan nyata browser** `.csv` (`PI-001`), `.xlsx` (`7.041 B`, valid ZIP `PK\x03\x04`), `.pdf` (`9.239 B`, valid `%PDF-`) → live update `Riwayat Generasi & Ekspor Laporan (Audit Trail)`; 4 viewport. | `J2_1`–`J2_6` (`6/6`) | **PASS BROWSER E2E** |
| **J3** | `P0` (Super Admin) | `/admin/group-dashboard`: Menampilkan `2` entitas (`PI-HQ` + `PI-SG`), `7` karyawan aktif, kartu payroll terpisah **`Rp28.250.000`** & **`SGD 12.550`**, tabel Perbandingan Perusahaan, Perbandingan Departemen (`4` departemen lintas perusahaan), dan grafik Tren Kehadiran Bulanan Grup; 4 viewport. | `J3_1`–`J3_3` (`3/3`) | **PASS BROWSER E2E** |
| **J4** | `P9` (Dual-Company Admin) | Company Switcher `PI-HQ → PI-SG`: `/admin/analytics` reload penuh ke **`Payroll Final (SGD)` (`SGD 12.550`, 0 bleed IDR)**; `/admin/workforce-analytics` tampil sepenuhnya **`SGD`** (termasuk `WorkforceKpiCards` `Biaya estimasi SGD 0`, 0 hardcoded `Rp`); switch balik bersih ke `PI-HQ`. | `J4_1`–`J4_2` (`2/2`) | **PASS BROWSER E2E** |
| **J5** | `P3` (Finance Approver) | `/admin/data`: Tab `Import CSV` & `Pipeline ETL` disembunyikan; hanya 3 laporan finansial tampil (`Laporan Lembur & Persetujuan`, `Laporan Payroll Final (Simulasi)`, `Payroll Final per Departemen`); `Data Master Karyawan` & `Ringkasan Pengajuan Izin` tersembunyi. | `J5_1` (`1/1`) | **PASS BROWSER E2E** |
| **J6** | `P4` (Dept Manager `ENG`) | `/admin/group-dashboard`: Terisolasi ke `1` perusahaan & `1` departemen (`PI-HQ · Teknologi Informasi`, `3` aktif), `Payroll Final = Terkunci`, `0` data `PI-SG` atau departemen lain (`DEF-G15B2-07`); navigasi `/admin/data` diarahkan ke `/403`. | `J6_1`–`J6_2` (`2/2`) | **PASS BROWSER E2E** |
| **J7** | `P5` (Employee `PI-HQ`) | Navigasi langsung ke `/admin/analytics`, `/admin/group-dashboard`, dan `/admin/data` seluruhnya diarahkan ketat ke `/403`. | `J7_1` (`1/1`) | **PASS BROWSER E2E** |
| **HYGIENE** | Global Telemetry | `externalReqs = 0`, `pageExceptions = 0`, `consoleErrors = 0`, `httpErrors (>=400) = 0`. | `HYGIENE_1`–`3` (`3/3`) | **PASS BROWSER E2E** |

---

## 2. Matriks 19 Tangkapan Layar & Visual QA (`VQ-01` s.d. `VQ-08`)

Seluruh 19 tangkapan layar PNG diinspeksi secara visual dan metrik DOM:

| Kelompok Layar | Viewports Teruji | `overflowX` | `alerts` | `brokenImgs` | Kepatuhan `UI_UX.md` v1.1 (`VQ-01–08`) |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `j1_analytics_*` & `j1_analytics_payroll` | `1440px`, `1280px`, `768px`, `390px` | `false` (4/4) | `0` | `0` | **PASS** — Forest Green `#1C3829` + Warm Ivory `#F6F7F2`, alignment label `Departemen` rapi, tab & grafik responsif. |
| `j2_etl_*` & `j2_reports_*` | `1440px`, `1280px`, `768px`, `390px` | `false` (6/6) | `0` | `0` | **PASS** — Kartu KPI ETL jelas, modal konfirmasi full refresh aksesibel, 11 kartu laporan & audit trail rapi di desktop maupun mobile 390px. |
| `j3_group_dashboard_*` | `1440px`, `1280px`, `768px`, `390px` | `false` (4/4) | `0` | `0` | **PASS** — Pemisahan IDR vs SGD eksplisit, filter bar tersusun rapi pada 390px tanpa clipping. |
| `j4_pisg_analytics` & `j4_pisg_workforce` | `1440px` | `false` (2/2) | `0` | `0` | **PASS** — Seluruh angka & label mata uang dinamis `SGD`, nol sisa `Rp`. |
| `j5_finance_reports` & `j6_dept_mgr_group` | `1440px` | `false` (2/2) | `0` | `0` | **PASS** — RBAC UI sinkron dengan kebijakan PostgreSQL, status `Terkunci` konsisten. |

---

## 3. Temuan Nyata yang Tertangkap oleh Browser E2E & Langsung Ditutup

1. **`WorkforceKpiCards.tsx` (perluasan `DEF-G15B2-05`):** Browser E2E (`J4_2`) mendeteksi sisa pemanggilan `formatIDRCompact()` pada helper kartu KPI `Lembur disetujui` saat `P9` beralih ke `PI-SG` (`SGD`). Langsung diganti dengan `formatCurrencyCompact(summary.total_overtime_cost, currency)` dan diverifikasi ulang (`PASS`).
2. **Duplikasi label `"WITA WITA"` pada `AdminDataPage.tsx`:** Tertangkap saat inspeksi visual langsung tangkapan layar `j2_etl_1440px.png` (`01.24 WITA WITA · 162 baris`). Diperbaiki karena `formatTimeWita()` sudah menyertakan `"WITA"`, dan diverifikasi ulang (`01.25 WITA · 162 baris`).
3. **HTTP 404 `/favicon.ico` pada `index.html`:** Tertangkap oleh gerbang telemetri `HYGIENE_2`. Ditambahkan inline SVG data-URI favicon Forest Green (`PI`) tanpa aset eksternal (Rp0), menghasilkan **`0` console errors & `0` HTTP >= 400**.
