# G15-B.5 — Final Acceptance Report (Payroll Expansion & Compensation)

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR, `PI-SG` SGD)  
**Baseline Git Sebelum G15-B.5:** `752f00d` (tag `v2.0-g15-b4-complete`)  
**Target Milestone:** `G15-B.5` — Payroll Expansion & Compensation (Prorata, Attendance Lock/Queue Integration, Multi-Country Statutory `ID` PPh 21 TER + BPJS & `SG` Statutory Sim, Off-Cycle THR/Final Settlement, Controlled Revision Runs + SoD, Synthetic Bank Batch CSV, Payslip PDF v2 Prussian & Celadon)  
**Status Akhir:** **G15-B.5 COMPLETE** *(local isolated dev — **belum production-ready dan belum dideploy**; seluruh perhitungan statutory dan bank batch CSV adalah **simulasi non-filing tanpa koneksi bank/pajak riil**)*

---

## 1. Bukti Terpisah Seluruh 7 Verification Gates

| # | Gate | Hasil Aktual | Rincian Bukti Terverifikasi | Status |
|---|---|---|---|---|
| 1 | **`PASS STATIC`** | **3 / 3** | `npm run lint` (EXIT 0), `npm run typecheck` (EXIT 0), `npm run build` (`vite build`, EXIT 0). `0` legacy hardcoded hex (`#FECACA`, `#BBF7D0`, `#1C3829`), `0` `"simulasi akademik"`, `0` `"(WITA)"` di `src/features/payroll/`. | **PASS** |
| 2 | **`PASS MOCKED UNIT`** | **129 / 129** (`27 / 27` file) | `npx vitest run`: seluruh 26 file regresi eksisting (termasuk `g15b1-payroll-e2e.test.tsx`) + `4/4` tes baru `tests/unit/g15b5-payroll-expansion-ui.test.tsx` lulus 100% (0 failed, 0 unhandled errors). | **PASS** |
| 3 | **`PASS LIVE DATABASE`** | **25 / 25** SQL Acceptance | `15/15` `g15b5_prorata_statutory_acceptance.sql` (`0032`) + `10/10` `g15b5_offcycle_revision_bank_acceptance.sql` (`0033`) + backward-compat `g15b1_payroll_e2e_acceptance.sql` PASS. Baseline aktual: **`33/33`** migrasi, **`73/73`** tabel RLS aktif, **`192/192`** fungsi `SECURITY DEFINER` aman (`search_path = ''`), **`4/4`** bucket Storage privat, **`0`** unvalidated constraints, Nov 2026 final utuh (`28.250.000` IDR / `2` rec SGD). | **PASS** |
| 4 | **`PASS AUTHENTICATED`** | **22 / 22** JWT + `ANON_KEY` | `12/12` Batch 1 (`scratch/b5_b1_security.cjs`) + `10/10` Phase A (`scratch/b5_phase_a_security.cjs`) via HTTP nyata (`127.0.0.1:54321`) dengan HS256 JWT + `ANON_KEY` lintas `ANON, P0, P1, P3, P4, P5, P7, P8, P9`: isolasi penuh `PI-HQ` vs `PI-SG`, SoD `P1` self-approve ditolak `400 SOD_VIOLATION` → `P3` approve `200`, direct write ditolak `403`. | **PASS** |
| 5 | **`PASS CONCURRENCY`** | **6 / 6** (`pg_locks`) | `scratch/b5_phase_a_concurrency.cjs`: 6 skenario 2-sesi paralel nyata (`C1` dup THR, `C2` dup Final Settlement, `C3` concurrent Revision numbering `1,2`, `C4` concurrent Revision approve, `C5` concurrent Bank Batch, `C6` parallel HQ & SG) dengan bukti `pg_locks` (`advisory:ExclusiveLock`, `waiting=1`), `0` duplikat, `0` lost update, `0` deadlock. | **PASS** |
| 6 | **`PASS BROWSER E2E & VISUAL QA`** | **6 / 6 E2E** + **12 / 12 Visual QA** | Isolated Vite `127.0.0.1:5175` → `127.0.0.1:54321` + Chrome CDP `9222`: `6/6` E2E (`E2E-1..E2E-6`), `0` request ke `supabase.co`, `0` console errors, `0` page exceptions, `0` unexpected HTTP errors (`1` expected negative `400` SoD), `12/12` screenshot di `1440/1280/768/390px` dengan **`0` horizontal overflow**, **`0` `"simulasi akademik"`**, **`0` `"(WITA)"`**, palet Prussian & Celadon terverifikasi visual. | **PASS** |
| 7 | **`PERFORMANCE BENCHMARK`** | **4 / 4** Sub-ms (`0` disk read) | `EXPLAIN (ANALYZE, BUFFERS)` pada PostgreSQL `54322`: `Q1` `payroll_statutory_breakdowns` `0.268 ms` (`Index Scan`), `Q2` `payroll_offcycle_runs` `0.133 ms` (`Bitmap Index Scan`), `Q3` `payroll_revision_runs` `0.020 ms` (`Index Scan`), `Q4` `payroll_bank_batches` `0.025 ms` (`Index Scan`), seluruhnya `shared hit` murni (0 read). | **PASS** |

---

## 2. Status Defect Register & Kebersihan Baseline

- **Defect Terbuka:** **`0` P0**, **`0` P1**, **`0` P2** (`4/4` defect G15-B.5 telah ditutup dan diuji ulang: `DEF-G15B5-01..04`).
- **Kebersihan Lingkungan:** Seluruh baris uji sintetis Phase A & Phase C telah dibersihkan (`payroll_offcycle_runs=0`, `payroll_revision_runs=0`, `payroll_bank_batches=0`, `payroll_statutory_breakdowns=0`), periode final Nov 2026 utuh (`PI-HQ` net `28.250.000`, `PI-SG` `2` record), serta proses sementara Vite (`5175`) dan Chrome CDP (`9222`) telah dihentikan (`0 Listen`).

---

## 3. Batasan & Kondisi Berhenti (Stop Condition)

- Status proyek saat ini: **G15-B.5 COMPLETE pada lingkungan pengembangan lokal terisolasi (local isolated dev)**.
- Aplikasi **belum production-ready**, **belum dideploy** ke Vercel/remote Supabase, dan **tidak terhubung** ke sistem DJP, BPJS, CPF Board, atau gateway transfer bank riil.
- Menunggu review pemilik proyek sebelum checkpoint Git lokal atau arahan milestone berikutnya.
