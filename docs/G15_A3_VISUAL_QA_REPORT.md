# PeopleInsight Enterprise HRIS — G15-A.3 Visual QA Report

> **Tanggal Inspeksi:** 20 Desember 2026 (~21:26–21:29 WITA)  
> **Browser Render Nyata:** Google Chrome `159.0.8154.112` (Blink/Skia, `127.0.0.1:9222`)  
> **Cakupan Viewport:** Desktop **`1440×900`**, Laptop **`1280×800`**, Tablet **`768×1024`**, Mobile **`390×844`**  
> **Total Tangkapan Layar:** **`22` PNG resolusi penuh** (`14` diinspeksi langsung secara visual melalui citra aktual + `22/22` lolos audit geometri DOM otomatis)  
> **Status Visual QA:** **`PASS BROWSER E2E`** *(dengan 1 catatan kosmetik minor P3 `DEF-G15A-09` dan konfirmasi visual `DEF-G15A-07` pada Group Dashboard; tinjauan visual manusia oleh pemilik tetap direkomendasikan sesuai `AGENTS.md`).*

---

## 1. Inventaris 22 Tangkapan Layar & Audit Geometri DOM

Seluruh 22 tangkapan layar pada `scratch/screenshots/` diverifikasi otomatis dengan hasil **0 horizontal overflow (`overflowX = false`)**, **0 spinner macet (`spinners = 0`)**, **0 gambar rusak (`brokenImgs = 0`)**, **0 modal terpotong (`clippedModals = 0`)**, dan latar kanvas Warm Ivory konsisten `rgb(247, 246, 240)` (`#F7F6F0`):

| # | Layar / Alur | Viewport Teruji | Overflow X | Modal Terpotong | Inspeksi Visual Langsung |
|---|---|---|---|---|---|
| 1 | Login (`/login`) | `1440×900`, `390×844` | `false` | `0` | Ya (`390px`) — form bersih, label Indonesia, CTA moss green |
| 2 | HR Dashboard (`/admin/dashboard`) | `1440×900`, `1280×800`, `768×1024` | `false` | `0` | Ya (`1440px`) — Dark Forest sidebar, 4 KPI real DB, tanpa gradient dekoratif |
| 3 | Employee Management (`/admin/employees` — `P1` & `P9`) | `1440×900` (`P1`, `P9 HQ`, `P9 SG`), `768×1024` (`P9 SG`) | `false` | `0` | Ya (`1440px` HQ/SG, `768px` SG) — switch HQ (5) → SG (2) bersih; tabel scroll horizontal aman di dalam kontainer pada `768px` |
| 4 | Organization Structure (`/admin/organization`) | `1440×900` | `false` | `0` | Geometri DOM bersih |
| 5 | Admin Attendance Corrections + Drawer `Linimasa Audit` (`/admin/attendance-corrections`) | `1440×900` | `false` | `0` | Ya (`1440px`) — slide-over drawer menampilkan link signed URL 60 detik + timeline 3 tahap |
| 6 | Workforce Scheduling (`/admin/workforce-scheduling`) | `1440×900` | `false` | `0` | Ya (`1440px`) — form kebijakan kerja & tabel master shift (`SH-E2E-EVE`/`NGT`/`REG`) sejajar |
| 7 | Admin Overtime (`/admin/overtime`) | `1440×900` | `false` | `0` | Geometri DOM bersih |
| 8 | Employee Dashboard (`/employee/dashboard`) | `390×844` | `false` | `0` | Ya (`390px`) — bottom nav 4 tab, kartu absensi hari ini & progres profil |
| 9 | Employee Attendance & GPS (`/employee/attendance`) | `390×844` | `false` | `0` | Ya (`390px`) — tab `Absen hari ini`, `Jadwal kerja (8)`, `Riwayat (23)` rapi |
| 10 | Employee Correction Timeline Modal (`/employee/attendance-corrections`) | `1440×900`, `390×844` | `false` | `0` | Ya (`1440px`, `390px`) — modal `Linimasa Koreksi` pas di dalam `390px` |
| 11 | Employee Overtime Timeline Modal (`/employee/overtime`) | `1440×900`, `390×844` | `false` | `0` | Ya (`1440px`) — modal `Linimasa Lembur` menampilkan 3 tahap kronologis |
| 12 | Employee Leaves (`/employee/leaves`) | `390×844` | `false` | `0` | Geometri DOM bersih |
| 13 | Group Management Dashboard (`/admin/group-dashboard`, `P0`) | `1280×800` | `false` | `0` | Ya (`1280px`) — layout & tabel lintas perusahaan rapi; **mengonfirmasi visual `DEF-G15A-07`** (kartu `IDR` tidak tampil karena payroll HQ masih `draft`) |
| 14 | Manager Approval Inbox (`/employee/approvals`, `P4`) | `1440×900` | `false` | `0` | Ya (`1440px`) — tab antrean terpadu + sidebar operasional ter-scope rapi |

---

## 2. Verifikasi Kontrak Kualitas Desain (`UI_UX.md` v1.1 `VQ-01`–`VQ-08`)

| Kriteria | Hasil Inspeksi Aktual | Status |
|---|---|---|
| **VQ-01 — Palet Forest Green & Warm Ivory** | Sidebar Dark Forest (`#1B3B2B`), kanvas Warm Ivory (`rgb(247, 246, 240)`), tombol primer Moss Green, status chip semantik hijau/kuning/merah lembut. | **`PASS BROWSER E2E`** |
| **VQ-02 — Anti-AI-Slop** | Nol gradient dekoratif, nol glassmorphism, nol giant welcome hero, nol KPI palsu, nol kartu bertumpuk berlebihan. | **`PASS BROWSER E2E`** |
| **VQ-03 — Tipografi & Bahasa Indonesia** | Font Inter termuat, seluruh label utama berbahasa Indonesia, format WITA & IDR/SGD jelas. | **`PASS BROWSER E2E`** |
| **VQ-04 — Responsivitas Desktop (`1440`/`1280`), Tablet (`768`), Mobile (`390`)** | `0/22` overflow halaman; sidebar berganti ke tombol drawer pada `768px`/`390px`; bottom nav karyawan 4 tab tampil di `390px`. | **`PASS BROWSER E2E`** |
| **VQ-05 — Keterbacaan Tabel & Form** | Tabel karyawan, shift, koreksi, dan group dashboard terbaca; pada `768px` tabel karyawan memiliki scroll horizontal internal yang aman tanpa memotong viewport. | **`PASS BROWSER E2E`** |
| **VQ-06 — Modal, Drawer & Dropdown** | Modal `Linimasa Koreksi`, `Linimasa Lembur`, drawer `Manajemen Koreksi Absensi`, dan dropdown `Company Switcher` tampil utuh (`clippedModals = 0`). | **`PASS BROWSER E2E`** |
| **VQ-07 — Loading, Error & Empty States** | Seluruh loading selesai (`spinners = 0`), nol alert error tak terduga (`alerts = []`), dan state kosong tampil eksplisit. | **`PASS BROWSER E2E`** |
| **VQ-08 — Konsistensi Data Aktual DB** | KPI dashboard, jadwal, absensi, dan timeline berasal 100% dari database lokal nyata. *(Catatan data: `DEF-G15A-07` pada kartu mata uang IDR di Group Dashboard berasal dari query SQL `0017`, bukan layout UI.)* | **`PASS BROWSER E2E`** *(catatan `DEF-G15A-07`)* |

---

## 3. Catatan Kosmetik Minor dari Inspeksi Visual Langsung

- **`DEF-G15A-09` (P3 Kosmetik):** Pada tangkapan layar `13_p9_switcher_hq_1440px.png` dan `14_p9_switcher_sg_1440px.png`, avatar inisial untuk nama sintetis bertanda kurung seperti `Raka Mahendra (Demo)`, `Daniel Lim (Demo)`, dan `Evelyn Tan (Demo)` menampilkan `R(`, `D(`, dan `E(` karena utilitas `getInitials()` di `src/lib/format.ts` mengambil karakter pertama dari kata terakhir (`(Demo)`). Tidak memengaruhi fungsionalitas; disarankan membersihkan tanda baca/kurung di `getInitials()` pada iterasi polish berikutnya.
