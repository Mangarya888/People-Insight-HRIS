# G14.1 — Security Regression Validation Report

> **Tanggal Verifikasi:** 20 Desember 2026  
> **Kebijakan Pelaporan Jujur:** Hasil **Pemeriksaan Statis**, **Pengujian Unit Frontend (Mocked)**, dan **Pengujian PostgreSQL Live (Belum Dieksekusi)** dilaporkan terpisah secara tegas. Pengujian unit frontend mocked **tidak** diklaim sebagai bukti verifikasi eksekusi PostgreSQL/RLS live.

---

## 1. Pemeriksaan Statis Keamanan Kode & SQL (`PASS`)

| Pemeriksaan | Perintah / Target | Hasil | Bukti Terverifikasi |
|---|---|---|---|
| Integritas migrasi `0001`–`0016` | `git status --short supabase/migrations` | `PASS` | Nol modifikasi pada migrasi `0001`–`0016`; seluruh perubahan berada secara aditif di `0017_g14_1_tenant_isolation_hardening.sql`. |
| `SECURITY DEFINER` + `SET search_path = ''` pada `0017` | Regex scan PowerShell pada `0017` | `PASS` | `Functions=47`, `SecurityDefiner=47`, `EmptySearchPath=47` (paritas 100%). |
| Kebijakan RLS & Storage pada `0017` | Regex scan PowerShell pada `0017` | `PASS` | `Policies=51`, `Triggers=20` (+ 26 trigger dinamis via `DO $$`), `DestructiveDrops=0`. |
| Paparan `service_role` di `src/` | `Select-String -Path src/**/*.ts,src/**/*.tsx -Pattern 'service_role'` | `PASS` | `0` temuan di seluruh kode frontend. |
| Penulisan langsung (direct write) tabel sensitif di `src/` | `Select-String` pada `.from(...).(insert\|update\|delete\|upsert)` | `PASS` | `0` temuan penulisan langsung pada tabel terlindungi dari browser. |

---

## 2. Pengujian Build & Unit Frontend Mocked (`PASS — MOCKED`)

> **Konfigurasi Worker Deterministik:** `vite.config.ts` (`pool: 'forks'`, `maxForks: 4`, `minForks: 1`, `testTimeout: 15000`).

| Perintah | Exit Code | Ringkasan Hasil |
|---|---|---|
| `npm run lint` (`eslint .`) | `0` | `PASS` — 0 error, 0 warning lint |
| `npm run typecheck` (`tsc --noEmit -p tsconfig.app.json`) | `0` | `PASS` — 0 error TypeScript strict |
| `npm run test` (`vitest run`) | `0` | `PASS (Mocked)` — **21/21 file tes lulus, 101/101 tes lulus** (durasi 20,51 detik), termasuk 6 tes regresi baru pada [g14-1-security-regression.test.tsx](file:///c:/Users/angga/Downloads/PeopleInsight/tests/unit/g14-1-security-regression.test.tsx) dan 4 tes pada [g14-multi-company.test.tsx](file:///c:/Users/angga/Downloads/PeopleInsight/tests/unit/g14-multi-company.test.tsx) |
| `npm run build` (`tsc -b && vite build`) | `0` | `PASS` — 2.553 modul terkompilasi bersih dalam 10,47 detik |

### Cakupan Regresi Frontend (`tests/unit/g14-1-security-regression.test.tsx`)
1. **F01 & F14:** Legacy admin fallback terbatas pada default `PI-HQ`, menolak scope `'global'` dan Company B.
2. **F12 (`usePermission` + `ProtectedRoute`):** `company_admin` Company A tidak membawa izin `payroll.manage` saat beralih ke Company B (`member`) dan langsung diarahkan ke `/403`.
3. **F12 (`AppShell`):** Menu navigasi admin Company A (`Payroll`) langsung tersembunyi setelah berpindah ke Company B.
4. **F13 (Single-Company Admin):** Form `Tambah Perusahaan Baru`, `Tambah Grup Perusahaan`, dan opsi role `group_admin` tersembunyi dari admin perusahaan tunggal.
5. **F13 (Global Super Admin):** Form pembuatan Grup, pembuatan Perusahaan, dan opsi `group_admin` tampil hanya untuk `super_admin` eksplisit berscope `'global'`.
6. **F09 (`AdminGroupDashboardPage`):** Menampilkan label `Terkunci` dan menyembunyikan kartu total biaya payroll per mata uang saat backend memasker `finalized_payroll_net: null`.

---

## 3. Pengujian Regresi PostgreSQL / RLS Live (`NOT EXECUTED / DEFERRED`)

| Artefak SQL | Status | Alasan |
|---|---|---|
| [g14_1_security_regression.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/tests/g14_1_security_regression.sql) | `NOT EXECUTED / DEFERRED` | `TOOLS INSTALLED BY OWNER — ENVIRONMENT VERIFICATION AND DATABASE INTEGRATION DEFERRED.` Database produksi tidak boleh disentuh; eksekusi PostgreSQL lokal terisolasi dijadwalkan pada fase integrasi G9 sesuai [G14_1_SQL_ACCEPTANCE_PLAN.md](file:///c:/Users/angga/Downloads/PeopleInsight/docs/G14_1_SQL_ACCEPTANCE_PLAN.md). |
| [g14_multi_company_acceptance.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/tests/g14_multi_company_acceptance.sql) | `NOT EXECUTED / DEFERRED` | Menunggu otorisasi pemilik untuk eksekusi database lokal terisolasi. |
| Suite G7–G13D (`g7`–`g13d` `.sql`) | `NOT EXECUTED / DEFERRED` | Menunggu eksekusi berurutan migrasi `0001`–`0017` pada PostgreSQL lokal terisolasi. |
