# G15-B.4 — Final Acceptance Report

- **Milestone:** **G15-B.4 — Core HR, Lifecycle, Attendance, GPS, Scheduling, Reconciliation & Prussian/Celadon UI/UX**
- **Status Akhir:** **`G15-B.4 COMPLETE`** (lingkungan lokal terisolasi; **`0` defect P0/P1/P2 terbuka**; `2` catatan minor P3 non-blocker).
- **Pernyataan Kesiapan Produksi:** **BELUM PRODUCTION-READY / BELUM DIDEPLOY.** Seluruh verifikasi dijalankan pada lingkungan lokal terisolasi (`127.0.0.1:54321` / `127.0.0.1:54322` / `127.0.0.1:5175`), menggunakan entitas sintetis (`GRP-E2E`, `PI-HQ`, `PI-SG`) dan persona `P0–P9`. DB produksi, `.env.local`, dan deployment cloud tidak disentuh.

## 1. Ringkasan Bukti Verifikasi Terpisah

| Gerbang Bukti | Hasil Aktual | Rincian |
|---|---|---|
| **`PASS STATIC`** | **`3 / 3 PASS`** | `npm run lint` (`EXIT=0`), `npm run typecheck` (`EXIT=0`), `npm run build` (`EXIT=0`, 2 warning benign Rollup `@__PURE__` di `node_modules/zod`). |
| **`PASS MOCKED UNIT`** | **`125 / 125 PASS`** | `npx vitest run` (`EXIT=0`) pada **`26 / 26`** file tes (termasuk perbaikan `g7-employee-leave-ess.test.tsx` & tes baru `g15b4-prussian-celadon-ui.test.tsx`). |
| **`PASS LIVE DATABASE`** | **`33 / 33 PASS`** | **`18/18`** SQL acceptance Batch 1 (`0030`) + **`15/15`** SQL acceptance Batch 2 (`0031`); **`31/31`** migrasi, **`64/64`** tabel ber-RLS, **`174/174`** `SECURITY DEFINER` berset `search_path`, **`4/4`** bucket Storage privat, **`0`** unvalidated constraints. |
| **`PASS AUTHENTICATED`** | **`22 / 22 PASS`** | **`12/12`** Batch 1 + **`10/10`** Batch 2 menggunakan **HS256 JWT `authenticated` nyata + `ANON_KEY`** lintas `P0, P1, P4, P5, P7, P8, P9` (tanpa bypass `service_role`). |
| **`PASS CONCURRENCY`** | **`8 / 8 PASS`** | 2 sesi PostgreSQL paralel (`C1–C8`) dengan bukti `pg_locks` & `pg_stat_activity`; `0` duplicate attendance, `0` lost update, `0` deadlock, `0` cross-company leak. |
| **`PASS BROWSER E2E`** | **`12 / 12 PASS` + `16 / 16` Visual QA** | `J1–J12` PASS (`0` console/page/unexpected HTTP errors), `18` screenshot palet resmi **Prussian & Celadon** (`#13222E`, `#2F6660`, `#F4F7F6`) lintas `1440/1280/768/390` px dengan `0` horizontal overflow. |
| **`PERFORMANCE BENCHMARK`** | **`4 / 4` sub-ms** | `EXPLAIN (ANALYZE, BUFFERS)` Q1–Q4: `0.583 ms`, `0.092 ms`, `0.214 ms`, `0.036 ms`; **`0` disk read** (`100% shared hit`). |

## 2. Daftar Migrasi Aditif G15-B.4

1. [0030_g15b4_core_hr_lifecycle_hardening.sql](file:///c:/Users/angga/Downloads/PTI/PeopleInsight/supabase/migrations/0030_g15b4_core_hr_lifecycle_hardening.sql) (`EXP-1`, `EXP-2`, `EXP-3`, `M01–M04`).
2. [0031_g15b4_attendance_shift_reconciliation_hardening.sql](file:///c:/Users/angga/Downloads/PTI/PeopleInsight/supabase/migrations/0031_g15b4_attendance_shift_reconciliation_hardening.sql) (`DEF-G15B4-01`, `M05–M08`, `EXP-4`).

*(Migrasi lama `0001–0029` tidak diubah. Baseline DB pasca-cleanup bersih: `migrations=31`, `employees=7`, `attendances=86`, `leave_requests=9`, `employee_schedules=27`, `employee_contracts=7`, `employee_documents=0`, `employee_invitations=0`, `employee_offboardings=0`, `employee_transfer_batches=0`.)*

## 3. Indeks Laporan G15-B.4

1. [G15_B4_CORE_HR_AUDIT_REPORT.md](G15_B4_CORE_HR_AUDIT_REPORT.md)
2. [G15_B4_EMPLOYEE_LIFECYCLE_REPORT.md](G15_B4_EMPLOYEE_LIFECYCLE_REPORT.md)
3. [G15_B4_ATTENDANCE_REPORT.md](G15_B4_ATTENDANCE_REPORT.md)
4. [G15_B4_GPS_VALIDATION_REPORT.md](G15_B4_GPS_VALIDATION_REPORT.md)
5. [G15_B4_SCHEDULING_REPORT.md](G15_B4_SCHEDULING_REPORT.md)
6. [G15_B4_MULTI_COMPANY_SECURITY_REPORT.md](G15_B4_MULTI_COMPANY_SECURITY_REPORT.md)
7. [G15_B4_CONCURRENCY_REPORT.md](G15_B4_CONCURRENCY_REPORT.md)
8. [G15_B4_BROWSER_E2E_REPORT.md](G15_B4_BROWSER_E2E_REPORT.md)
9. [G15_B4_DEFECT_REGISTER.md](G15_B4_DEFECT_REGISTER.md)
10. [G15_B4_FINAL_ACCEPTANCE_REPORT.md](G15_B4_FINAL_ACCEPTANCE_REPORT.md)

## 4. Batasan Cakupan & Final Stop Condition

- **Di luar cakupan G15-B.4:** PPh 21/TER, BPJS, prorata, THR, pesangon, dan transfer bank riil tetap tidak diimplementasikan (masuk perencanaan G15-B.5+).
- **Kebersihan runtime:** Port sementara `5175` dan Chrome CDP `9222` sudah ditutup.
- **Stop Condition:** **`G15-B.4 COMPLETE`** — menunggu review dan persetujuan pemilik proyek sebelum memulai G15-B.5 atau deployment apa pun.
