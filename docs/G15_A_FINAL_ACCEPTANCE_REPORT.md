# PeopleInsight Enterprise HRIS — G15-A Final Acceptance Report

> **Tanggal Penilaian:** 20 Desember 2026, ~21:35 WITA (`+08:00`)  
> **Lingkungan Terverifikasi:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Docker Context `desktop-linux` · Google Chrome `159.0.8154.112` (`127.0.0.1:9222`, profil uji terpisah) · Migrasi `0001`–`0025` · Anggaran Rp0 · Nol sentuhan produksi.

---

## 1. Keputusan Status Akhir G15-A

> **STATUS AKHIR G15-A:** **`PARTIAL / CONDITIONAL — BELUM FULL COMPLETE (MENUNGGU PERSETUJUAN MIGRASI 0026 UNTUK DEF-G15A-07)`**  
> **PENILAIAN KESIAPAN PRODUKSI:** **`BELUM SIAP PRODUKSI`** (G15-B belum dilaksanakan, produksi belum dibackup/diuji staging cloud, dan 1 defect SQL P1 baru `DEF-G15A-07` masih terbuka).  
> **TINDAK LANJUT:** **STOP** sebelum G15-B — menunggu persetujuan pemilik proyek untuk Migrasi `0026` guna menutup `DEF-G15A-07` dan mencapai `18/18` SQL acceptance.

---

## 2. Matriks Pemenuhan Kriteria Penerimaan Akhir (Section 9)

| # | Kriteria Penerimaan Akhir (Section 9) | Status Aktual | Klasifikasi Bukti | Catatan Verifikasi |
|---|---|---|---|---|
| 1 | `DEF-G15A-03` CLOSED | **`PASS`** | `PASS LIVE DATABASE` + `PASS AUTHENTICATED` + `PASS BROWSER E2E` | Migrasi `0025` + 16/16 auth + modal `Linimasa Koreksi` Chrome 159 |
| 2 | `DEF-G15A-04` CLOSED | **`PASS`** | `PASS LIVE DATABASE` + `PASS AUTHENTICATED` + `PASS BROWSER E2E` | Migrasi `0025` + 16/16 auth + modal `Linimasa Lembur` Chrome 159 |
| 3 | `DEF-G15A-05` CLOSED | **`PASS`** | `PASS MOCKED UNIT TEST` + `PASS AUTHENTICATED` + `PASS BROWSER E2E` | `employeeService.ts` + 7 pemanggil + `ProtectedRoute` key + 6 unit test + Chrome `P9` Switcher (`0 PI-DUAL` di `PI-SG`) |
| 4 | Migrasi `0025` diterapkan secara lokal | **`PASS`** | `PASS LIVE DATABASE` | `25/25` migrasi, idempoten 2×, `145/145` `SECURITY DEFINER` (`search_path=""`), `proacl` identik |
| 5 | Approval history tampil benar | **`PASS`** | `PASS BROWSER E2E` + `PASS AUTHENTICATED` | Izin, Koreksi Absensi, Lembur, dan Approval Inbox terverifikasi live |
| 6 | Attendance correction timeline tampil benar | **`PASS`** | `PASS BROWSER E2E` + `PASS AUTHENTICATED` | Terverifikasi di `/employee/attendance-corrections` & `/admin/attendance-corrections` |
| 7 | Overtime approval timeline tampil benar | **`PASS`** | `PASS BROWSER E2E` + `PASS AUTHENTICATED` | Terverifikasi di `/employee/overtime` & `/admin/overtime` |
| 8 | Employee listing terisolasi per perusahaan | **`PASS`** | `PASS BROWSER E2E` + `PASS AUTHENTICATED` + `PASS MOCKED UNIT TEST` | Termasuk penutupan `DEF-G15A-06` (`PGRST201` disambiguasi FK `employees -> departments`) |
| 9 | Browser E2E lulus | **`PASS`** | `PASS BROWSER E2E` | `BLK-G15A-01` CLOSED; **`25/25`** skenario Chrome 159 lulus, `0` error konsol/HTTP/halaman |
| 10 | Visual QA selesai | **`PASS`** | `PASS BROWSER E2E` | **`22`** PNG lintas `1440`/`1280`/`768`/`390` px, `0` overflow, `0` modal terpotong, `VQ-01`–`08` lulus *(catatan kosmetik P3 `DEF-G15A-09`)* |
| 11 | Regression frontend lulus | **`PASS`** | `PASS STATIC` + `PASS MOCKED UNIT TEST` | `lint` 0, `typecheck` 0, `22/22` file / `107/107` tes Vitest lulus, `build` 0 (`12,27s`) |
| 12 | Security regression lulus | **`PASS`** | `PASS LIVE DATABASE` + `PASS AUTHENTICATED` | `52/52` RLS, `145/145` `SECURITY DEFINER`, `4/4` bucket privat, `9/9` persona & `5/5` Storage RLS negatif lulus |
| 13 | SQL acceptance lulus | **`FAIL (17/18)`** | `FAIL LIVE DATABASE` | `17/18` PASS (termasuk `g6`, `g8_attendance_corrections`, `g8_overtime`); **`g14_multi_company_acceptance.sql:156` GAGAL** akibat `DEF-G15A-07` |
| 14 | Tidak ada P0/P1 terbuka | **`FAIL (1 P1 Terbuka)`** | `FAIL LIVE DATABASE` + `PASS BROWSER E2E` (visual confirm) | **`DEF-G15A-07` (P1)** pada `public.get_group_dashboard(uuid, uuid)` (`0017`) terbuka; menunggu persetujuan Migrasi `0026` |

---

## 3. Ringkasan Defect Terbuka & Proposal Migrasi `0026`

- **P0 Terbuka:** **`0`**
- **P1 Terbuka:** **`1` (`DEF-G15A-07`)** — `public.get_group_dashboard(uuid, uuid)` (`0017_g14_1_tenant_isolation_hardening.sql`) menggunakan filter `WHERE ... AND (pr.id IS NULL OR pp.id IS NOT NULL)` pada `LEFT JOIN payroll_records` → `LEFT JOIN payroll_periods (status='finalized')`. Akibatnya, saat perusahaan (`PI-HQ`) memiliki periode payroll `draft` (`pr.id IS NOT NULL`) dan belum memiliki periode `finalized` (`pp.id IS NULL`), seluruh baris perusahaan tersebut tereliminasi dari agregasi `payroll_by_currency` (kartu mata uang `IDR` menghilang di `/admin/group-dashboard` dan `g14_multi_company_acceptance.sql` baris 156 gagal).
  - **Solusi Aditif Usulan (Migrasi `0026_g15a_fix_group_dashboard_draft_payroll_currency.sql` — BELUM DIBUAT, MENUNGGU PERSETUJUAN PEMILIK):** Ubah urutan join pada blok `payroll_by_currency` menjadi `LEFT JOIN public.payroll_periods pp ON pp.company_id = c.id AND pp.status = 'finalized' LEFT JOIN public.payroll_records pr ON pr.period_id = pp.id` dan hapus klausa `AND (pr.id IS NULL OR pp.id IS NOT NULL)`. Detail lengkap ada di [G15_A_DEFECT_REGISTER.md](G15_A_DEFECT_REGISTER.md).
- **P3 Terbuka:** **`1` (`DEF-G15A-09`)** — Kosmetik inisial avatar `getInitials()` menampilkan `R(`/`D(`/`E(` untuk nama berakhiran `(Demo)`.

---

## 4. Kepatuhan Kondisi Berhenti (Section 10)

1. Server dev Vite lokal (`task-3151`) telah **dihentikan bersih**; instance Chrome headless uji (`PID 3676`) telah berhenti bersih; profil pribadi Chrome tidak disentuh.
2. Docker Desktop & kontainer lokal Supabase tetap berjalan sehat tanpa menghapus volume.
3. Database lokal dalam keadaan konsisten (`0001`–`0025`, `PRE_BASELINE = POST_BASELINE` pasca-uji konkurensi).
4. **Tidak ada migrasi `0026` yang dibuat** dan **tidak melanjutkan ke G15-B** sebelum review & persetujuan pemilik.
