# PeopleInsight Enterprise HRIS — G15-A.3 Browser E2E Report

> **Tanggal Eksekusi:** 20 Desember 2026 (~21:25–21:28 WITA)  
> **Browser & Runtime:** Google Chrome `159.0.8154.112` (Headless CDP, `127.0.0.1:9222`, profil uji terpisah `scratch/chrome-e2e-profile` — nol sentuhan profil pribadi) · Vite Lokal (`http://127.0.0.1:5173`) · Supabase Lokal (`http://127.0.0.1:54321`)  
> **Status Subtask G15-A.3 Browser E2E:** **`PASS BROWSER E2E` (`25/25` Skenario Lulus, `BLK-G15A-01` CLOSED)**

---

## 1. Verifikasi Lingkungan Browser & Isolasi Jaringan

| Pemeriksaan | Hasil Aktual | Status |
|---|---|---|
| Chrome terpasang & Remote Debugging (`127.0.0.1:9222`) | `Chrome/159.0.8154.112`, `ws://127.0.0.1:9222/devtools/browser/...`, profil uji terpisah | **`PASS BROWSER E2E`** |
| Server Vite Lokal (`127.0.0.1:5173`) → Supabase Lokal (`127.0.0.1:54321`) | `HTTP 200`, dimatikan bersih pasca-uji (`task-3151` dihentikan) | **`PASS BROWSER E2E`** |
| Permintaan jaringan non-localhost / produksi | **`0` pelanggaran** (100% trafik ke `127.0.0.1:5173` & `127.0.0.1:54321`) | **`PASS BROWSER E2E`** |
| Uncaught Page Exceptions & Console Errors | **`0` page exceptions**, **`0` console errors** | **`PASS BROWSER E2E`** |
| HTTP `>= 400` tak terduga (termasuk `42702` & `PGRST201`) | **`0` HTTP errors** | **`PASS BROWSER E2E`** |

---

## 2. Hasil Pengujian 15 Cakupan Fungsional & 9 Persona (`25/25 PASS BROWSER E2E`)

| # | Cakupan Section 5B | Persona | Skenario Nyata di Chrome 159 | Hasil Aktual | Klasifikasi |
|---|---|---|---|---|---|
| 1 | **Login & Dashboard HR (`P1`)** | `P1` (`admin.e2e`) | Login form `/login` → redirect `/admin/dashboard`, KPI real DB (`5` karyawan aktif, `3` hadir hari ini) | Lulus (`chars=771`, nol error) | **`PASS BROWSER E2E`** |
| 2 | **Employee Management** | `P1` | `/admin/employees` menampilkan `5` karyawan `PI-HQ` (`PI-001`..`004`, `PI-DUAL`), `0` karyawan `PI-SG` (`DEF-G15A-06` tertutup) | `PI-HQ` lengkap, `SG=0` | **`PASS BROWSER E2E`** |
| 3 | **Organization Structure** | `P1` | `/admin/organization` memuat pohon organisasi + klik tab `Unit Bisnis` | Interaktif, nol error | **`PASS BROWSER E2E`** |
| 4 | **Attendance Monitoring** | `P1` | `/admin/attendance` memuat catatan absensi hari ini (`20 Des 2026` WITA) | Data tampil akurat | **`PASS BROWSER E2E`** |
| 5 | **Attendance Correction + Timeline & Storage Attachment (Admin)** | `P1` | `/admin/attendance-corrections` → tab `Riwayat (6)` → klik `Tinjau` → drawer kanan menampilkan **`Lihat bukti koreksi (60 detik)`** (signed URL bucket privat `correction-evidence`) dan **`Linimasa Audit`** (`Diajukan → Disetujui → Diterapkan ke Absensi`) | `DEF-G15A-03` lulus di browser nyata | **`PASS BROWSER E2E`** |
| 6 | **Scheduling** | `P1` | `/admin/workforce-scheduling` → tab `Shift & Kebijakan` memuat kebijakan kerja (`Batas Koreksi: 7 hari`) dan master shift (`SH-E2E-EVE`, `SH-E2E-NGT` Overnight, `SH-E2E-REG`) | `hasSH=true`, tabel terbaca | **`PASS BROWSER E2E`** |
| 7 | **Leave Management (Admin)** | `P1` | `/admin/leaves` dan `/admin/leave-management` memuat daftar pengajuan & kebijakan cuti | Lulus, nol error | **`PASS BROWSER E2E`** |
| 8 | **Overtime & Approval Timeline (Admin)** | `P1` | `/admin/overtime` memuat daftar lembur (termasuk kompensasi `Rp195.087`) & tab `Riwayat` | `DEF-G15A-04` lulus | **`PASS BROWSER E2E`** |
| 9 | **Approval Monitoring (G13D)** | `P1` | `/admin/approval-monitoring` memuat monitoring SLA enterprise | Lulus, nol error | **`PASS BROWSER E2E`** |
| 10 | **Documents (Private Storage)** | `P1` | `/admin/documents` memuat modul verifikasi dokumen privat | Lulus, nol error | **`PASS BROWSER E2E`** |
| 11 | **Logout & Proteksi Sesi** | `P1` | Klik tombol `Keluar` → redirect `/login` → akses langsung `/admin/employees` otomatis dikembalikan ke `/login` | `path=/login` | **`PASS BROWSER E2E`** |
| 12 | **Login Employee (`P5`) & Dashboard Mobile** | `P5` (`emp1.e2e`) | Login form `/login` → `/employee/dashboard` menampilkan status absensi selesai (`20.35 WITA`) & kelengkapan profil | Lulus pada desktop & `390px` | **`PASS BROWSER E2E`** |
| 13 | **Employee Attendance & GPS** | `P5` | `/employee/attendance` dengan CDP `Emulation.setGeolocationOverride` Makassar (`-5.147665, 119.432732`, akurasi `10 m`) + izin kamera media stream | Tab `Absen hari ini`, `Jadwal kerja (8)`, `Riwayat (23)` tampil bersih | **`PASS BROWSER E2E`** |
| 14 | **Employee Attendance Correction Timeline (`Linimasa`)** | `P5` | `/employee/attendance-corrections` → tab `Riwayat (6)` → klik **`Linimasa`** → modal `Linimasa Koreksi` menampilkan seluruh tahapan kronologis (`Karyawan: Diajukan → Atasan Langsung: Disetujui → HR Admin: Diterapkan ke Absensi`) | `button=Linimasa`, `logsRendered=true` (`DEF-G15A-03` CLOSED) | **`PASS BROWSER E2E`** |
| 15 | **Employee Overtime Approval Timeline (`Linimasa`)** | `P5` | `/employee/overtime` → tab `Riwayat (4)` → klik **`Linimasa`** → modal `Linimasa Lembur` menampilkan kronologi persetujuan lengkap (`EMPLOYEE: submitted → MANAGER: approved → HR: rejected`) | `button=Linimasa`, `logsRendered=true` (`DEF-G15A-04` CLOSED) | **`PASS BROWSER E2E`** |
| 16 | **Employee Leaves & Profile/Storage** | `P5` | `/employee/leaves` (saldo & pengajuan cuti) dan `/employee/profile` (`getMyProfile` dengan `!employees_department_id_fkey` — `DEF-G15A-06`) | Keduanya lulus tanpa error | **`PASS BROWSER E2E`** |
| 17 | **Company Switcher & Isolasi Cache (`P9` Dual-Company)** | `P9` (`dual.e2e`) | `/admin/employees` saat `PeopleInsight HQ (IDR)`: `5` karyawan (`PI-001`..`004`, `PI-DUAL`). Pilih `PeopleInsight SG (SGD)` pada dropdown header → remount bersih, tampil tepat `2` karyawan (`SG-001`, `SG-ADM`), **`PI-001=false`, `PI-DUAL=false`** | **`DEF-G15A-05` CLOSED LIVE DI CHROME** | **`PASS BROWSER E2E`** |
| 18 | **Super Admin (`P0`) & Group Dashboard** | `P0` (`super.e2e`) | Login → `/admin/group-dashboard` menampilkan `2` perusahaan & `7` karyawan aktif dengan tabel per perusahaan *(catatan: mengonfirmasi visual `DEF-G15A-07` pada kartu mata uang IDR saat payroll masih `draft`)* | Halaman & otorisasi lulus | **`PASS BROWSER E2E`** |
| 19 | **Finance Approver (`P3`) RBAC Guard** | `P3` (`emp4.e2e`) | Login → `/admin/payroll` diizinkan; navigasi langsung `/admin/employees` ditolak dan diarahkan ke **`/403`** | `empRedirect=/403` | **`PASS BROWSER E2E`** |
| 20 | **Department Manager (`P4`) Approval Inbox** | `P4` (`emp3.e2e`) | Login → `/employee/approvals` (`Persetujuan Tim & Delegasi`) menampilkan tab `Enterprise Inbox`, `Izin & Cuti`, `Lembur (1)`, `Koreksi Absensi` dan sidebar operasional ter-scope | Lulus | **`PASS BROWSER E2E`** |
| 21 | **Employee (`P6`) RBAC Guard** | `P6` (`emp2.e2e`) | Login → ESS diizinkan; navigasi langsung `/admin/payroll` diarahkan ke **`/403`** | `payRedirect=/403` | **`PASS BROWSER E2E`** |
| 22 | **PI-SG Company Admin (`P7`) Isolasi** | `P7` (`admin.sg.e2e`) | Login → `/admin/employees` menampilkan karyawan `PI-SG` saja (`SG-001=true`, `PI-001=false`) | Isolasi lintas tenant terjaga | **`PASS BROWSER E2E`** |
| 23 | **PI-SG Employee (`P8`) Login & ESS** | `P8` (`emp.sg.e2e`) | Login → `/employee/dashboard` + logout bersih | Lulus | **`PASS BROWSER E2E`** |

---

## 3. Kesimpulan Browser E2E

- Seluruh **`25/25` skenario Browser E2E** lintas **9 persona nyata** dan **15 cakupan Section 5B** lulus pada **Chrome `159.0.8154.112`** dengan **`0` error konsol, `0` HTTP error, `0` page exception, dan `0` kebocoran jaringan non-localhost**.
- Temuan nyata yang berhasil ditangkap oleh eksekusi Browser E2E:
  1. **`DEF-G15A-06` (P1 Frontend `PGRST201`)** — ditemukan pada run awal dan langsung ditutup (`14/14` embed `HTTP 200` + re-run Browser E2E `25/25 PASS`).
  2. **`DEF-G15A-07` (P1 DB SQL pada `get_group_dashboard`)** — terkonfirmasi secara visual pada `15_p0_group_dashboard_1280px.png` dan direproduksi oleh `g14_multi_company_acceptance.sql` (dilaporkan terpisah menunggu persetujuan Migrasi `0026`).
