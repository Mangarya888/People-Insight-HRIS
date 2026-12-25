# G15-B.5 — Payroll Expansion & Compensation Report

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR `Asia/Makassar`, `PI-SG` SGD `Asia/Singapore`)  
**Milestone:** `G15-B.5` (Payroll Expansion & Compensation)  
**Environment:** Local Isolated Dev (`127.0.0.1:54321` / PostgreSQL `127.0.0.1:54322` / isolated Vite `127.0.0.1:5175`)  
**Status:** **G15-B.5 COMPLETE** *(local isolated dev; belum production-ready / belum dideploy; seluruh perhitungan pajak/BPJS/CPF & CSV bank adalah simulasi non-filing tanpa transfer bank riil)*

---

## 1. Ringkasan 4 Pilar Implementasi (`0032` & `0033`)

Seluruh perubahan database bersifat **100% aditif** terhadap migrasi `0001–0031`, tanpa reset database dan tanpa memutasi dua periode final November 2026 (`PI-HQ` net `Rp28.250.000` & `PI-SG` 2 record SGD).

| Pilar | Migrasi | Objek Database Utama | Kemampuan Terverifikasi |
|---|---|---|---|
| **Pilar 1 — Prorata & Attendance Lock Integration** | `0032_g15b5_prorata_statutory_engine.sql` | `calculate_employee_prorata`, `compute_payroll_period_statutory`, kolom audit `post_lock_adjustment_queue.applied_payroll_period_id` | Irisan kalender efektif `[valid_from, valid_to)` dari `employee_contracts` (`0030`) & `employee_offboardings` (`0030`) secara half-open; tautan ke `attendance_locked_periods` (`0031`) dan konsumsi atomik antrean `post_lock_adjustment_queue`. |
| **Pilar 2 — Multi-Country Statutory Engine (`ID` vs `SG`)** | `0032_g15b5_prorata_statutory_engine.sql` | `employee_tax_profiles`, `statutory_rule_sets`, `pph21_ter_brackets` (125 tier PP 58/2023 TER A/B/C), `payroll_statutory_breakdowns`, `calculate_statutory_deductions`, `upsert_employee_tax_profile` | Data-driven tanpa hardcode tarif di frontend: `PI-HQ` (`ID`, IDR) menghitung PPh 21 TER kategori A/B/C (`gross` & `gross_up`) + BPJS Kesehatan (cap `Rp12.000.000`) & BPJS TK (JHT, JP cap `Rp10.042.300`, JKK, JKM). `PI-SG` (`SG`, SGD) terisolasi penuh pada SG Statutory Sim (`CPF_SG_SIM_2025`, wage ceiling `SGD 7.400`), dengan `pph21_amount = 0` & seluruh `bpjs_* = 0`. |
| **Pilar 3 — Off-Cycle Payroll (`THR`, `Bonus`, `Final Settlement`)** | `0033_g15b5_offcycle_revision_bank_batch.sql` | `payroll_offcycle_runs`, `payroll_offcycle_items`, `generate_thr_offcycle_run`, `generate_final_settlement_run`, `finalize_offcycle_run` | THR proporsional (`<1 bln = 0`, `1..11 bln = m/12`, `>=12 bln = 1.0`), Final Settlement terhubung ke `employee_offboardings`, `employee_contracts`, dan sisa `leave_balance_ledger`, idempotency replay 0 duplikat, dan trigger immutable saat `finalized`. |
| **Pilar 4 — Controlled Revision Runs & Synthetic Bank Batch CSV** | `0033_g15b5_offcycle_revision_bank_batch.sql` | `payroll_revision_runs`, `payroll_revision_items`, `payroll_bank_batches`, `create_payroll_revision_run`, `approve_and_finalize_revision_run`, `generate_synthetic_bank_batch` | Revision run append-only (`supplement`/`reversal`/`correction`, alasan `>= 10` karakter) tanpa memutasi periode final sumber; Segregation of Duties (`approved_by <> requested_by`) ditegakkan di CHECK constraint & RPC (`SOD_VIOLATION`); Bank Transfer Batch CSV menolak `draft` (`SOURCE_NOT_FINALIZED`), menghasilkan `SIMULATION_ONLY` + checksum `SHA-256` 64-hex append-only. |

---

## 2. Evolusi Baseline Database (`0031` → `0033`)

| Metrik PostgreSQL (`127.0.0.1:54322`) | Baseline G15-B.4 (`0031`) | Setelah `0032` | Setelah `0033` (Aktual) |
|---|---:|---:|---:|
| Migrasi terdaftar (`schema_migrations`) | 31 / 31 | 32 / 32 | **33 / 33** |
| Tabel `public` dengan RLS aktif | 64 / 64 | 68 / 68 | **73 / 73** |
| Fungsi `SECURITY DEFINER` aman (`search_path = ''`) | 174 / 174 | 179 / 179 | **192 / 192** |
| Bucket Storage privat (`public = false`) | 4 / 4 | 4 / 4 | **4 / 4** |
| Unvalidated constraints | 0 | 0 | **0** |
| Integritas periode final Nov 2026 (`PI-HQ` net / `PI-SG` recs) | `28.250.000` / `2` | `28.250.000` / `2` | **`28.250.000` / `2` (Utuh)** |

---

## 3. Pembaruan Frontend Payroll & Payslip PDF v2 (Prussian & Celadon)

1. **`src/features/payroll/payrollService.ts` & `src/types/domain.ts` & `src/lib/errors.ts`:**
   - Menambahkan seluruh typed wrapper untuk RPC `0032` & `0033` serta pemetaan error PostgreSQL yang aman (`SOD_VIOLATION`, `SOURCE_NOT_FINALIZED`, `RUN_FINALIZED`, `REVISION_FINALIZED`, `BANK_BATCH_IMMUTABLE`, `DUPLICATE_SETTLEMENT`, `INVALID_IDEMPOTENCY_KEY`, `RULE_SET_MISSING`).
2. **`src/features/payroll/AdminPayrollPage.tsx` & `src/features/payroll/PayrollExpansionPanels.tsx`:**
   - Menghapus seluruh sisa legacy (`border-[#FECACA]` → `var(--danger-border)`, `border-[#BBF7D0]` → `var(--success-border)`, label statis `"(WITA)"` → timezone dinamis perusahaan aktif `Asia/Makassar` / `Asia/Singapore`, teks `"Simulasi akademik"` dihapus).
   - Menambahkan tombol `Hitung Prorata & Statutory` pada periode draft, kartu rincian statutory (`PPh 21 TER & BPJS` vs `SG Statutory Sim (CPF)`), tabel profil pajak sintetis, dan 3 tab ekspansi (`Off-Cycle`, `Revisi Terkontrol` dengan SoD, `Bank Batch CSV` dengan unduhan `SIMULATION_ONLY`).
   - Memperbaiki bug `DEF-G15B5-03` agar draft baru tetap terpilih setelah `generatePayroll`.
3. **`src/features/payroll/EmployeePayrollPage.tsx` & `src/features/payroll/payslipPdf.ts` (Payslip PDF v2):**
   - Mengganti warna lama `#1C3829` ke palet resmi **Prussian & Celadon** (`#13222E` header/ink, `#2F6660` aksen & box Take-Home Pay, `#657C87` teks sekunder, `#DCE4E2` garis pemisah).
   - Menggunakan disclaimer netral WinAnsi-safe `SIMULASI - BUKAN DOKUMEN PAJAK/BANK RIIL` (0 `"simulasi akademik"`).
   - Menampilkan rincian Prorata, PPh 21 TER + BPJS (`ID`) atau SG Statutory Sim (`SG`), kontribusi perusahaan informatif, dan Take-Home Pay.

---

## 4. Ringkasan Concurrency 2-Sesi PostgreSQL (`pg_locks`)

Diujikan via `scratch/b5_phase_a_concurrency.cjs` terhadap PostgreSQL lokal `54322` dengan 2 koneksi paralel nyata:

| Skenario | Mekanisme Lock PostgreSQL | Bukti `pg_locks` / `pg_stat_activity` | Hasil Aktual | Status |
|---|---|---|---|---|
| **C1** Duplicate THR concurrent | `pg_advisory_xact_lock` + `uq_offcycle_runs_company_idem` | `1\|advisory:ExclusiveLock` (`waiting=1`) | `rows=1`, `replay=true`, 0 duplikat | **PASS** |
| **C2** Duplicate Final Settlement | `pg_advisory_xact_lock` + `DUPLICATE_SETTLEMENT` check | `1\|advisory:ExclusiveLock` (`waiting=1`) | `rows=1`, `dup_blocked=true`, 0 duplikat | **PASS** |
| **C3** Concurrent Revision numbering | `pg_advisory_xact_lock` per `(company, source_period)` | Serialized (`revision_no` berurutan) | `revision_nos=1,2`, 0 bentrok `uq_revision_runs_period_no` | **PASS** |
| **C4** Concurrent Revision approve | `pg_advisory_xact_lock` + `FOR UPDATE` | `1\|advisory:ExclusiveLock` (`waiting=1`) | `double_approve_blocked=true` (`REVISION_FINALIZED`) | **PASS** |
| **C5** Concurrent Bank Batch CSV | `pg_advisory_xact_lock` + `uq_bank_batches_company_idem` | `1\|advisory:ExclusiveLock` (`waiting=1`) | `rows=1`, `replay=true`, 0 duplikat | **PASS** |
| **C6** Parallel `PI-HQ` & `PI-SG` off-cycle | Disjoint company lock keys | `none (disjoint)` | `hq_sg_runs=2`, 0 blocking lintas entitas, 0 kebocoran | **PASS** |

---

## 5. Browser E2E, Visual QA 4 Viewport & Performance Benchmark

### 5.1 Browser E2E (`127.0.0.1:5175` → `127.0.0.1:54321`, `0` request ke `supabase.co`)
- **6/6 perjalanan PASS:** `E2E-1_HQ_STATUTORY` (`2026-10` draft + PPh 21 TER & BPJS di `Asia/Makassar`), `E2E-2_HQ_OFFCYCLE_THR` (generate + finalize immutable), `E2E-3_HQ_REVISION_SOD` (`P1` self-approve ditolak `400 SOD_VIOLATION`, `P3` approve sukses), `E2E-4_HQ_BANK_BATCH` (`SIMULATION_ONLY` + `SHA-256`), `E2E-5_SG_STATUTORY_ISOLATION` (`SGD`, `Asia/Singapore`, `SG Statutory Sim (CPF)`, 0 leak HQ & 0 ID tax), `E2E-6_EMP_PAYSLIP_PDF_V2` (ESS final slip + PDF v2 blob preview).
- **Kebersihan runtime:** `0` console errors, `0` page exceptions, `0` unexpected HTTP errors (`1` expected negative `400` untuk uji SoD).

### 5.2 Visual QA 4 Viewport (Prussian & Celadon)
- **12/12 screenshot terverifikasi** (`AdminPayroll_HQ` di `1440/1280/768/390px`, `OffCycle/Revisions/BankBatch/SG` di `1440px`, `EmployeePayroll_HQ` di `1440/1280/768/390px`):
  - **Horizontal overflow:** `0 / 12` (`scrollWidth <= innerWidth` di seluruh viewport termasuk `390px`).
  - **Palet resmi aktif:** Canvas `rgb(244, 247, 246)` (`#F4F7F6`), Primary Deep Teal `rgb(47, 102, 96)` (`#2F6660`), Sidebar Prussian `#13222E` terverifikasi visual.
  - **Kepatuhan netralitas (`BOUNDARY-1`):** `0` kemunculan `"simulasi akademik"`, `0` kemunculan label statis `"(WITA)"`.

### 5.3 Performance Benchmark (`EXPLAIN (ANALYZE, BUFFERS)`)

| Query | Tabel & Indeks | Rows | Planning (ms) | Execution (ms) | Buffers |
|---|---|---:|---:|---:|---|
| **Q1** Breakdown periode | `payroll_statutory_breakdowns` (`Index Scan` via `idx_psb_company_period`) | 4 | 1.417 | **0.268** | `shared hit=4` (0 read) |
| **Q2** Daftar off-cycle run | `payroll_offcycle_runs` (`Bitmap Index Scan` via `idx_offcycle_runs_company_date`) | 1 | 0.341 | **0.133** | `shared hit=8` (0 read) |
| **Q3** Riwayat revision run | `payroll_revision_runs` (`Index Scan` via `idx_revision_runs_company_period`) | 1 | 0.278 | **0.020** | `shared hit=2` (0 read) |
| **Q4** Log bank batch CSV | `payroll_bank_batches` (`Index Scan` via `idx_bank_batches_company_source`) | 1 | 0.143 | **0.025** | `shared hit=2` (0 read) |
